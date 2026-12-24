"""Rule-based checks on single resume bullets. Every finding carries a plain-language reason."""
import re

from .. import config
from ..lexicon import (LEAD_SKIP, METRIC_PROMPTS, OUTCOME_VERBS, QUANTITY_WORDS, VERSION_WORDS,
                       WEAK_PHRASES)
from ..nlp import Tok, lite_lemma, looks_like_participle
from ..schemas import Evidence, Finding

_GLYPHS = re.compile(r"^[\s\-\*•·▪●◦‣–—>]+|^\(?\d{1,2}[.)]\s+")
_NUM = re.compile(r"(?<![A-Za-z0-9.])([$€£₹])?\d[\d,]*(?:\.\d+)?\s?(%|x|k|m|b|bn|\+)?(?![A-Za-z0-9])", re.I)
_SENTENCES = re.compile(r"(?<=[.!?])\s+(?=[A-Z])")
_FIRST_PERSON = re.compile(r"\b(I|I'm|I've|my|me|we|our)\b")


def split_bullets(description: str) -> list[str]:
    """One bullet per non-empty line, with leading bullet glyphs and list numbers removed."""
    out = []
    for line in description.splitlines():
        text = _GLYPHS.sub("", line).strip()
        if text:
            out.append(text)
    return out


def _span(text: str, toks: list[Tok]) -> Evidence:
    start, end = toks[0].start, toks[-1].end
    return Evidence(matched=text[start:end], start=start, end=end)


def _weak_phrase(text: str, toks: list[Tok]) -> Finding | None:
    words = [t for t in toks if t.is_word]
    for skip in range(0, 3):
        if skip and (skip > len(words) or words[skip - 1].lemma not in LEAD_SKIP
                     and lite_lemma(words[skip - 1].text) not in LEAD_SKIP):
            break
        for phrase in WEAK_PHRASES:
            n = len(phrase.pattern)
            window = words[skip: skip + n]
            # spaCy mis-tags some sentence-initial verbs ("Assisted senior…" -> adjective), so a
            # word also matches if the lexicon's own lemma for its surface form fits.
            if len(window) == n and all(t.lemma == p or lite_lemma(t.text) == p
                                        for t, p in zip(window, phrase.pattern)):
                return Finding(rule_id="weak_verb", severity=phrase.severity, message=phrase.why,
                               evidence=_span(text, words[: skip + n] if skip else window),
                               suggestions=list(phrase.suggestions))
    return None


def _passive(text: str, toks: list[Tok]) -> Finding | None:
    words = [t for t in toks if t.is_word]
    for i, t in enumerate(words):
        if t.lemma != "be":
            continue
        for nxt in words[i + 1: i + 3]:  # allow one adverb: "was quickly deployed"
            if looks_like_participle(nxt):
                return Finding(
                    rule_id="passive_voice", severity="info",
                    message="Passive voice hides who did the work. Start with what you did.",
                    evidence=_span(text, [t, nxt]),
                    suggestions=["Rewrite as “<verb> <what you built or changed>”, e.g. “Deployed …”."])
            if not nxt.text.lower().endswith("ly"):
                break
    return None


def _has_metric(toks: list[Tok], text: str) -> bool:
    for m in _NUM.finditer(text):
        digits = re.sub(r"\D", "", m.group())
        suffix, symbol = m.group(2), m.group(1)
        if len(digits) == 4 and digits[:2] in ("19", "20") and "," not in m.group() and not (suffix or symbol):
            continue  # a year, not a quantity
        prev = re.findall(r"[A-Za-z#+]+", text[: m.start()])
        if prev and prev[-1].lower() in VERSION_WORDS and not (suffix or symbol):
            continue  # "Python 3", "version 2"
        return True
    return any(t.lemma in QUANTITY_WORDS or t.text.lower() in QUANTITY_WORDS for t in toks)


def _metrics(text: str, toks: list[Tok]) -> Finding | None:
    if _has_metric(toks, text):
        return None
    outcome = next((t for t in toks if t.lemma in OUTCOME_VERBS), None)
    if outcome:
        return Finding(rule_id="missing_metric", severity="info",
                       message="States an outcome but not its size. If you know the figure, add it; if not, leave it out.",
                       evidence=_span(text, [outcome]), suggestions=list(METRIC_PROMPTS))
    return Finding(rule_id="missing_metric", severity="warn",
                   message="No measurable result or outcome stated. Say what changed because of your work, with real figures if you have them.",
                   suggestions=list(METRIC_PROMPTS))


def _quality(text: str, toks: list[Tok], word_count: int) -> list[Finding]:
    out = []
    if word_count < config.MIN_WORDS:
        out.append(Finding(rule_id="too_short", severity="warn",
                           message=f"Only {word_count} words. A bullet usually needs the action, what it applied to, and the result.",
                           suggestions=["Add what you built or changed and why it mattered."]))
    if word_count > config.MAX_WORDS:
        out.append(Finding(rule_id="too_long", severity="warn",
                           message=f"{word_count} words is hard to scan. Aim for one idea per bullet.",
                           suggestions=["Split it into two bullets, or cut detail that isn't the result."]))
    if len(_SENTENCES.split(text)) > 1:
        out.append(Finding(rule_id="multiple_sentences", severity="info",
                           message="Contains more than one sentence. Bullets read best as a single line.",
                           suggestions=["Make each sentence its own bullet."]))
    if text.count(",") > config.MAX_COMMAS:
        out.append(Finding(rule_id="dense_clauses", severity="info",
                           message=f"{text.count(',')} commas suggests a long chain of clauses.",
                           suggestions=["Keep the main action and result; move the rest to another bullet."]))
    m = _FIRST_PERSON.search(text)
    if m:
        out.append(Finding(rule_id="first_person", severity="info",
                           message="Resume bullets usually leave out “I/we/my”. Start with the action.",
                           evidence=Evidence(matched=m.group(), start=m.start(), end=m.end()),
                           suggestions=["Drop the pronoun and start with a verb."]))
    return out


def analyze_bullet(text: str, toks: list[Tok]) -> tuple[list[Finding], int]:
    word_count = sum(1 for t in toks if t.is_word)
    findings: list[Finding] = []
    weak = _weak_phrase(text, toks)
    if weak:
        findings.append(weak)
    else:  # a weak opener already explains the problem; avoid a second flag for the same words
        passive = _passive(text, toks)
        if passive:
            findings.append(passive)
    metric = _metrics(text, toks)
    if metric:
        findings.append(metric)
    findings += _quality(text, toks, word_count)
    return findings, word_count


def repeated_openers(bullets: list[tuple[str, list[Tok]]]) -> dict[int, Finding]:
    """Flags a bullet that opens with the same word as an earlier bullet in the same item."""
    seen: dict[str, int] = {}
    out: dict[int, Finding] = {}
    for i, (text, toks) in enumerate(bullets):
        first = next((t for t in toks if t.is_word), None)
        if not first:
            continue
        key = first.lemma
        if key in seen and key not in LEAD_SKIP:
            out[i] = Finding(rule_id="repeated_opener", severity="info",
                             message=f"Starts with “{first.text}” like an earlier bullet in this role. Varying openers reads better.",
                             evidence=_span(text, [first]), suggestions=[])
        seen.setdefault(key, i)
    return out
