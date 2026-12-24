import importlib.util
import os

import pytest

os.environ.setdefault("ANALYZER_API_KEY", "test-key")
from fastapi.testclient import TestClient  # noqa: E402

from app import nlp  # noqa: E402
from app.main import app  # noqa: E402

HAS_SPACY_MODEL = importlib.util.find_spec("en_core_web_sm") is not None
HEADERS = {"X-API-Key": "test-key"}


@pytest.fixture(params=["lite", "spacy"])
def mode(request, monkeypatch):
    """Runs a test once per tagging mode, so lite mode can't silently drift from spaCy mode."""
    if request.param == "spacy" and not HAS_SPACY_MODEL:
        pytest.skip("en_core_web_sm is not installed")
    monkeypatch.setenv("ANALYZER_USE_SPACY", "true" if request.param == "spacy" else "false")
    nlp._nlp, nlp._mode = None, "lite"
    nlp.load()
    assert nlp.mode() == request.param
    yield request.param
    nlp._nlp, nlp._mode = None, "lite"


def tag(text):
    return nlp.tag_texts([text])[0]


@pytest.fixture
def client(mode):
    with TestClient(app) as c:
        yield c


def analyze_bullets(client, *bullets, jd=None, skills=None, summary=""):
    body = {"sections": {"summary": summary, "skills": skills or [],
                         "experience": [{"id": "e0", "description": "\n".join(bullets)}], "project": []},
            "job_description": jd}
    r = client.post("/v1/analyze", json=body, headers=HEADERS)
    assert r.status_code == 200, r.text
    return r.json()


def rules_for(data, i=0):
    return {f["rule_id"] for f in data["bullets"][i]["findings"]}
