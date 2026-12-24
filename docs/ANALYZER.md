# The NLP analyzer

A small, independent FastAPI service (`analyzer/`) that gives rule-based feedback on resume content. It does **not** use an LLM, so its feedback is deterministic, free to run and explainable: every finding names the rule that fired, quotes the words that triggered it, and says why.

It is deliberately narrow. It checks *wording and structure*. It cannot tell whether a bullet is true, relevant or impressive, and it never writes achievements or numbers for you.

## How it is called

The browser never talks to it. The flow is: Feedback tab -> `POST /api/analysis` on the Node API (authenticated, validated, rate limited) -> `POST /v1/analyze` on the analyzer with an `X-API-Key` header -> result returned under `analysis`.

`GET /health` on the analyzer is open (status, mode and version only). `/docs` and the OpenAPI schema are disabled.

### Request

```json
{
  "sections": {
    "summary": "…",
    "skills": ["Python", "Docker"],
    "experience": [{ "id": "e0", "label": "Dev @ Acme", "description": "line 1\nline 2" }],
    "project": []
  },
  "job_description": "optional pasted text"
}
```

A bullet is one non-empty line of `description`, with leading `•`, `-`, `*` and list numbers removed. Limits: 5,000 characters per description, 20,000 for the job description, 300 bullets in total (413 beyond that).

### Response (abridged)

```json
{
  "analyzer_version": "0.1.0", "rules_version": "1", "mode": "spacy",
  "summary": { "bullets_analyzed": 6, "bullets_with_findings": 5, "findings_by_rule": { "weak_verb": 3 } },
  "bullets": [{
    "section": "experience", "item_id": "e0", "item_label": "Dev @ Acme", "index": 0,
    "text": "Responsible for the login service", "word_count": 5,
    "findings": [{
      "rule_id": "weak_verb", "severity": "warn",
      "message": "“Responsible for” describes a duty, not what you actually did or achieved.",
      "evidence": { "matched": "Responsible for", "start": 0, "end": 15 },
      "suggestions": ["Led", "Managed", "Owned", "Delivered", "Maintained"]
    }]
  }],
  "keywords": { "extracted": 9, "matched": [], "partial": [], "missing": [], "coverage": 0.25, "note": "…" }
}
```

There is intentionally **no overall score**. A single number would suggest a precision these rules don't have; counts per rule are reported instead.

## Rules

| `rule_id` | Severity | Fires when | Why it is flagged |
|---|---|---|---|
| `weak_verb` | warn / info | The bullet opens (after an optional "I", "was", "also"…) with a phrase from the curated list | Names a duty or presence instead of an action. Suggestions come from the same list |
| `passive_voice` | info | A form of "be" is followed (allowing one adverb) by a past participle, and no weak opener already matched | Hides who did the work |
| `missing_metric` | warn / info | No standalone number, %, currency amount, multiplier (`3x`, `10k`) or scale word (thousands, doubled…). `info` if the bullet names an outcome verb (reduced, improved…) without a size | Results are easier to judge with a size. The suggestions are questions, never numbers |
| `too_short` | warn | Fewer than 6 words | Usually lacks the object or the result |
| `too_long` | warn | More than 30 words | Hard to scan |
| `multiple_sentences` | info | More than one sentence | Bullets read best as one line |
| `dense_clauses` | info | More than 3 commas | Long chain of clauses |
| `first_person` | info | Contains I / my / we / our | Resume bullets normally leave pronouns out |
| `repeated_opener` | info | Starts with the same word as an earlier bullet in the same role or project | Variety reads better |

Thresholds (6, 30, 3) are starting points set from general resume advice, **not measured against real resumes**. They can be changed with `ANALYZER_MIN_WORDS`, `ANALYZER_MAX_WORDS`, `ANALYZER_MAX_COMMAS`.

Weak phrases: responsible for, worked on / with, helped, assisted, participated in, involved in, took part in, part of, duties included, tasked with, handled, dealt with, attended, did, made, got, utilized. They live in `analyzer/app/lexicon.py`; adding one is a one-entry change plus a test.

What counts as a number is deliberately careful: digits attached to letters (`S3`, `HTML5`), version numbers after a product name (`Python 3`) and plain years (`2023`) do **not** count as results. `2,000` and `$5k` do.

## Keyword matching

1. Split the job description at punctuation and stopwords and keep 1-3 word phrases.
2. Score = how often it appears x phrase length weight x 1.5 if it looks technical (known tool, or contains `+ # . / digit`). Filler words ("experience", "strong", "team", "plus"…) never start or end a phrase. A shorter phrase that only ever appears inside a longer one is dropped.
3. Normalize both sides the same way: lower-case, a small alias map (JS = JavaScript, k8s = Kubernetes, Postgres = PostgreSQL, APIs = API), plural stripping.
4. A phrase is **found** if it appears in your resume; if it contains technical words, finding those is enough ("Kubernetes engineer" is found when your skills list Kubernetes). It is **partly found** if all its words appear but not together, and **not found** otherwise. Each match says which section it was found in.

"Not found" never means "add this". The panel says to add a term only if it describes something you have actually done.

No ML library is used for this. TF-IDF needs a corpus (a single job description is not one), scikit-learn adds about 111 MB at import, and YAKE about 40 MB, both measured ([MEASUREMENTS.md](MEASUREMENTS.md)). The dependency-free approach is less sophisticated than YAKE, which is the trade-off.

## Modes

- **spaCy mode** (default): `en_core_web_sm` with the parser and NER disabled. It supplies lemmas and part-of-speech tags, used for weak-phrase matching and passive voice.
- **lite mode** (`ANALYZER_USE_SPACY=false`, or automatic if the model can't load): a lexicon-based tokenizer and lemmatizer. Uses much less memory. The test suite runs every analyzer test in both modes and asserts they agree on a fixed sample.

The response reports which mode ran.

## Known limitations

- English only. Other languages are accepted without crashing but not meaningfully analyzed.
- spaCy's tagger is trained on full sentences and sometimes mislabels resume fragments (for example it tagged a sentence-initial "Assisted senior…" as an adjective). A lexicon fallback covers the listed weak phrases; passive-voice detection has no such fallback and can miss or over-flag fragments.
- The weak-phrase list is finite. A weak verb that isn't on it is not flagged, and there is no rule for "doesn't start with a verb" because tagging fragments is too unreliable to do fairly.
- `missing_metric` cannot recognise every way of stating a result ("one hundred", "a third") and cannot tell a trivial number from a meaningful one.
- Keyword extraction is frequency-based. It can pick up noise (a company name, an odd phrase) and can miss a one-off skill mentioned once in passing. The alias map is small.
- The summary section and skills are used for keyword matching only; the bullet rules apply to experience and project descriptions.
- Findings are about style. A bullet with no findings isn't necessarily good, and one with findings isn't necessarily wrong.

## Testing

`cd analyzer && python -m pytest -q`: table-driven tests per rule (positive, negative, edge cases such as empty input, bullet glyphs, non-Latin text, 4,000-character lines), keyword matching, aliases, authentication, request limits, the response contract, and a test that no suggestion contains a number. Counts and dates: [MEASUREMENTS.md](MEASUREMENTS.md).
