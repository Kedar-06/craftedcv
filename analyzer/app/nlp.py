"""Tokenising and tagging. Uses spaCy (tagger + lemmatizer only) when available, otherwise a
lexicon-only "lite" mode. Both modes produce the same Tok objects, so the rules don't care which ran."""
import logging
import re
from dataclasses import dataclass

from . import config
from .lexicon import IRREGULAR_LEMMAS, IRREGULAR_PARTICIPLES, OUTCOME_VERBS, WEAK_PHRASES

log = logging.getLogger("analyzer")


@dataclass(frozen=True)
class Tok:
    text: str
    lemma: str
    tag: str  # Penn tag in spaCy mode, "" in lite mode
    start: int
    end: int

    @property
    def is_word(self) -> bool:
        return any(c.isalnum() for c in self.text)


_TOKEN_RE = re.compile(r"[A-Za-z0-9]+(?:['’][A-Za-z]+)?|[^\sA-Za-z0-9]")
_BASES = {w for p in WEAK_PHRASES for w in p.pattern} | set(OUTCOME_VERBS)

_NOT_PARTICIPLES = frozenset({"need", "feed", "seed", "speed", "bleed", "breed", "weed", "indeed"})

_nlp = None
_mode = "lite"


def load() -> str:
    """Load spaCy once (called at startup). Falls back to lite mode if it is disabled or unavailable."""
    global _nlp, _mode
    if _nlp is not None or not config.use_spacy():
        return _mode
    try:
        import spacy

        # Parser and NER are not needed (passive voice uses tags) and cost memory.
        _nlp = spacy.load("en_core_web_sm", disable=["parser", "ner"])
        _mode = "spacy"
    except Exception as exc:  # noqa: BLE001 - any failure means "use lite mode"
        log.warning("spaCy unavailable (%s); running in lite mode", exc)
        _nlp, _mode = None, "lite"
    return _mode


def mode() -> str:
    return _mode


def lite_lemma(word: str) -> str:
    w = word.lower()
    if w in IRREGULAR_LEMMAS:
        return IRREGULAR_LEMMAS[w]
    if w in _BASES:
        return w
    if w.endswith("ies") and (w[:-3] + "y") in _BASES:
        return w[:-3] + "y"
    for suf in ("ing", "ed", "es", "s"):
        if w.endswith(suf) and len(w) > len(suf) + 1:
            stem = w[: -len(suf)]
            for cand in (stem, stem + "e", stem[:-1] if len(stem) > 2 and stem[-1] == stem[-2] else stem):
                if cand in _BASES:
                    return cand
    return w


def _lite(text: str) -> list[Tok]:
    toks = []
    for m in _TOKEN_RE.finditer(text):
        t = m.group()
        toks.append(Tok(t, lite_lemma(t) if t[0].isalpha() else t.lower(), "", m.start(), m.end()))
    return toks


def tag_texts(texts: list[str]) -> list[list[Tok]]:
    if _nlp is None:
        return [_lite(t) for t in texts]
    out = []
    for doc in _nlp.pipe(texts, batch_size=32):
        out.append([Tok(t.text, t.lemma_.lower(), t.tag_, t.idx, t.idx + len(t.text))
                    for t in doc if not t.is_space])
    return out


def looks_like_participle(tok: Tok) -> bool:
    if tok.tag:
        return tok.tag == "VBN"
    w = tok.text.lower()
    return w in IRREGULAR_PARTICIPLES or (len(w) >= 4 and w.endswith("ed") and w not in _NOT_PARTICIPLES)
