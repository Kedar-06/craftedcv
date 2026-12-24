# Measurements

Everything here was measured, not estimated, and each number says where. **None of it was measured on Render**, and several things that matter for deployment have not been measured at all (see the end).

## Analyzer service: memory, startup, latency

Measured on 2026-12-21 with `analyzer/scripts/measure.py` (starts the real server with one uvicorn worker, then sends 40 requests per payload size). Environment: Linux container, **1 CPU, Python 3.12.3**, spaCy 3.8.21, `en_core_web_sm` 3.8.0. Raw output: `analyzer/benchmarks/sandbox-2026-12-21.json`.

| Mode | Startup to healthy | Memory after startup | Peak memory after 80 requests | 30 bullets + 3 KB job description (p50 / p95) | 150 bullets + 3 KB job description (p50 / p95) |
|---|---|---|---|---|---|
| spaCy | 1.13 s | 168.4 MB | 181.5 MB | 31 ms / 42 ms | 86 ms / 97 ms |
| lite | 0.37 s | 47.1 MB | 48.6 MB | 17 ms / 24 ms | 23 ms / 36 ms |

Memory is resident set size of the server process (`VmRSS`; peak is `VmHWM`). The payload repeats 6 sample bullets; real resumes will differ.

**What this does and doesn't show for a 512 MB limit.** In this container the spaCy mode peaked at about 182 MB, leaving about 330 MB of headroom, and lite mode is far smaller. That is encouraging evidence, not proof for Render: a different Python version, CPU and memory accounting can change the result. Render's free tier is documented at 512 MB RAM and 0.1 CPU, so **latency on Render will be much higher than above** (these requests are CPU-bound) and has not been measured. To check, deploy and read the memory graph in Render's dashboard, and compare with `python scripts/measure.py` on a comparable machine.

### Import costs of candidate libraries

Single-process measurements, Python 3.12, baseline interpreter 13 MB, using `psutil`:

| Import | Added resident memory |
|---|---|
| `fastapi` + `uvicorn` | +31 MB |
| `yake` | +40 MB |
| `sklearn.feature_extraction.text` (TF-IDF) | +111 MB |
| `spacy` | +90 MB |
| `spacy` + `en_core_web_sm` loaded (parser and NER disabled) | 158 MB total process, loaded in 0.23 s |

`en_core_web_sm` is 15 MB on disk. These figures are why keyword extraction is dependency-free.

## Tests

Run on 2026-12-21.

| Suite | Result |
|---|---|
| Server (Jest + Supertest), 8 files, including the 2 live end-to-end tests against the real Python analyzer | 167 passed, 0 failed |
| Analyzer (pytest), every analyzer test runs in both spaCy and lite mode | 116 passed, 0 failed |
| Client `eslint .` | 0 errors, 3 warnings (react-hooks/exhaustive-deps; the original project had 4) |
| Client `vite build` | succeeds |

Server and client commands were also run from a clean `npm ci`, and the analyzer from a fresh virtual environment built from `requirements-dev.txt` (`pip check`: no broken requirements).

### What the automated tests don't cover

- **MongoDB.** Models are stubbed, so real queries, the new `{ userId, updatedAt }` index and schema validation against a live database are untested.
- **A real LLM provider.** AI behavior is tested against a fake client, including 429, timeout, 5xx, empty and malformed responses. Compatibility with your chosen provider (JSON mode, reasoning tags) is untested until you try one.
- **GitHub Actions itself.** The workflow YAML parses and each job's commands pass locally, but the workflow has never run. CI uses Python 3.11; local runs used 3.12.
- **Render and Vercel.** `render.yaml` and `vercel.json` parse, but nothing was deployed.
- **PDF export of multi-page resumes.** The print stylesheet sets a fixed page height with hidden overflow, which may clip long resumes. This was not tested and should be checked by hand.
- **Browser behavior.** The React changes were linted and built but not clicked through in a browser.
