import hmac
import logging
from collections import Counter
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException

from . import config, nlp
from .rules import bullets as bullet_rules
from .rules import keywords as keyword_rules
from .schemas import AnalyzeRequest, AnalyzeResponse, BulletResult, Summary

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    nlp.load()  # load the model once at startup so the first request isn't slow
    yield


app = FastAPI(title="Resume Builder with NLP Feedback analyzer", version=config.ANALYZER_VERSION, lifespan=lifespan,
              docs_url=None, redoc_url=None, openapi_url=None)


def require_api_key(x_api_key: str | None = Header(default=None)) -> None:
    expected = config.api_key()
    if not expected:
        raise HTTPException(503, "Analyzer is not configured (ANALYZER_API_KEY is not set).")
    if not x_api_key or not hmac.compare_digest(x_api_key.encode(), expected.encode()):
        raise HTTPException(401, "Invalid or missing API key.")


@app.get("/health")
def health():
    return {"status": "ok", "mode": nlp.mode(), "analyzer_version": config.ANALYZER_VERSION}


@app.post("/v1/analyze", response_model=AnalyzeResponse, dependencies=[Depends(require_api_key)])
def analyze(req: AnalyzeRequest) -> AnalyzeResponse:
    # (section, item, line index, text) for every bullet
    lines: list[tuple[str, object, int, str]] = []
    for section in ("experience", "project"):
        for item in getattr(req.sections, section):
            for i, text in enumerate(bullet_rules.split_bullets(item.description)):
                lines.append((section, item, i, text))
    if len(lines) > config.MAX_BULLETS:
        raise HTTPException(413, f"Too many bullets (max {config.MAX_BULLETS}).")

    tagged = nlp.tag_texts([text for *_, text in lines])

    # repeated-opener check works per item
    repeats: dict[tuple[str, str], dict[int, object]] = {}
    by_item: dict[tuple[str, str], list[int]] = {}
    for n, (section, item, _, _) in enumerate(lines):
        by_item.setdefault((section, item.id), []).append(n)
    for key, idxs in by_item.items():
        repeats[key] = bullet_rules.repeated_openers([(lines[n][3], tagged[n]) for n in idxs])

    results = []
    for n, (section, item, i, text) in enumerate(lines):
        findings, words = bullet_rules.analyze_bullet(text, tagged[n])
        local = by_item[(section, item.id)].index(n)
        extra = repeats[(section, item.id)].get(local)
        if extra:
            findings.append(extra)
        results.append(BulletResult(section=section, item_id=item.id, item_label=item.label, index=i,
                                    text=text, word_count=words, findings=findings))

    keywords = None
    if req.job_description and req.job_description.strip():
        sections_text = {
            "summary": req.sections.summary,
            "skills": ", ".join(req.sections.skills),
            "experience": "\n".join(it.description for it in req.sections.experience),
            "project": "\n".join(it.description for it in req.sections.project),
        }
        keywords = keyword_rules.match(req.job_description, sections_text)

    by_rule = Counter(f.rule_id for r in results for f in r.findings)
    return AnalyzeResponse(
        analyzer_version=config.ANALYZER_VERSION, rules_version=config.RULES_VERSION, mode=nlp.mode(),
        summary=Summary(bullets_analyzed=len(results),
                        bullets_with_findings=sum(1 for r in results if r.findings),
                        findings_by_rule=dict(by_rule)),
        bullets=results, keywords=keywords)
