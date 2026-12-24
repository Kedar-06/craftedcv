"""Job-description keyword extraction and matching.

No ML library: candidates are stopword-delimited 1-3 word phrases scored by frequency, phrase length
and "looks technical". This keeps the service light (see docs for measured import costs of YAKE and
scikit-learn) and makes every keyword explainable: it appears N times in the description you pasted."""
import re
from collections import Counter

from .. import config
from ..lexicon import ALIASES, GENERIC_TERMS, NO_STRIP, STOPWORDS, TECH_TERMS
from ..schemas import KeywordHit, KeywordResult

_WORD = re.compile(r"[A-Za-z][A-Za-z0-9]*(?:[+#]+|(?:[./-][A-Za-z0-9]+)+)?")
_BREAK = re.compile(r"[,;:()\[\]\n•|]|[.!?](?=\s)")
_LEN_WEIGHT = {1: 1.0, 2: 1.6, 3: 2.0}


def norm(token: str) -> str:
    """Canonical form used on both sides of the comparison: lower-case, alias-mapped, plural-stripped."""
    t = token.lower().strip(".-/")
    t = ALIASES.get(t, t)
    if t in NO_STRIP or len(t) <= 3:
        return t
    if t.endswith("ies"):
        return t[:-3] + "y"
    if t.endswith("s") and not t.endswith(("ss", "us", "is")):
        return t[:-1]
    return t


def _tokens(segment: str) -> list[tuple[str, str]]:
    return [(m.group(), norm(m.group())) for m in _WORD.finditer(segment)]


def _blocked(norm_tok: str) -> bool:
    return norm_tok in STOPWORDS or norm_tok in GENERIC_TERMS or len(norm_tok) < 2


def _technical(raw: list[str], normed: list[str]) -> bool:
    return any(n in TECH_TERMS or re.search(r"[+#./\d]", r) for r, n in zip(raw, normed))


def extract(job_description: str, limit: int) -> list[tuple[str, tuple[str, ...], float, int]]:
    """Returns [(display term, normalized tokens, score, count)] best first."""
    counts: Counter[tuple[str, ...]] = Counter()
    display: dict[tuple[str, ...], Counter[str]] = {}
    tech: dict[tuple[str, ...], bool] = {}
    first_seen: dict[tuple[str, ...], int] = {}
    order = 0

    for segment in _BREAK.split(job_description):
        toks = _tokens(segment)
        # runs of consecutive non-blocked tokens
        run: list[tuple[str, str]] = []
        for tok in toks + [("", "the")]:  # sentinel flushes the last run
            if _blocked(tok[1]):
                for n in (1, 2, 3):
                    for i in range(len(run) - n + 1):
                        gram = run[i: i + n]
                        key = tuple(g[1] for g in gram)
                        counts[key] += 1
                        display.setdefault(key, Counter())[" ".join(g[0] for g in gram)] += 1
                        tech[key] = tech.get(key, False) or _technical([g[0] for g in gram], list(key))
                        if key not in first_seen:
                            first_seen[key] = order
                            order += 1
                run = []
            else:
                run.append(tok)

    scored = []
    for key, c in counts.items():
        score = c * _LEN_WEIGHT[len(key)] * (1.5 if tech[key] else 1.0)
        scored.append((key, c, score))

    # drop a shorter phrase that only ever appears inside a longer one with the same count
    kept = []
    for key, c, score in scored:
        subsumed = any(len(o) > len(key) and oc == c and _contains(o, key) for o, oc, _ in scored)
        if not subsumed:
            kept.append((key, c, score))

    kept.sort(key=lambda x: (-x[2], first_seen[x[0]]))
    top = kept[:limit]
    best = top[0][2] if top else 1.0
    return [(display[k].most_common(1)[0][0], k, round(s / best, 2), c) for k, c, s in top]


def _is_tech_token(n: str) -> bool:
    return n in TECH_TERMS or bool(re.search(r"[+#./\d]", n))


def _core(key: tuple[str, ...]) -> tuple[str, ...]:
    """The part of a phrase that identifies it: its technical words if it has any ("kubernetes engineer"
    -> "kubernetes"), otherwise all of it ("backend engineer"). A resume that lists Kubernetes should not be
    told that "Kubernetes engineer" is missing just because it never uses the word "engineer"."""
    tech = tuple(n for n in key if _is_tech_token(n))
    return tech or key


def _contains(big: tuple[str, ...], small: tuple[str, ...]) -> bool:
    return any(big[i: i + len(small)] == small for i in range(len(big) - len(small) + 1))


def match(job_description: str, resume_sections: dict[str, str]) -> KeywordResult:
    cands = extract(job_description, config.MAX_KEYWORDS)
    if not cands:
        return KeywordResult(extracted=0, matched=[], partial=[], missing=[], coverage=None,
                             note="No usable keywords found in the job description. Paste the full text of the posting.")

    seqs = {name: [n for _, n in _tokens(text)] for name, text in resume_sections.items() if text.strip()}
    whole = {n for seq in seqs.values() for n in seq}
    matched, partial, missing = [], [], []
    for term, key, weight, count in cands:
        core = _core(key)
        found_in = [name for name, seq in seqs.items() if _contains(tuple(seq), core)]
        hit = KeywordHit(term=term, weight=weight, jd_count=count, found_in=found_in)
        if found_in:
            matched.append(hit)
        elif len(core) > 1 and all(k in whole for k in core):
            partial.append(hit)
        else:
            missing.append(hit)
    return KeywordResult(
        extracted=len(cands), matched=matched, partial=partial, missing=missing,
        coverage=round(len(matched) / len(cands), 2),
        note="Keywords come from the text you pasted. “Missing” means the exact term was not found in your resume; "
             "add a term only if it describes something you have actually done.")
