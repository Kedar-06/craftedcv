from .conftest import HEADERS, analyze_bullets

BODY = {"sections": {"experience": [{"id": "e0", "description": "Helped the team"}]}}


def test_health_is_open_and_reports_mode(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok" and r.json()["mode"] in ("spacy", "lite")


def test_missing_and_wrong_api_key_rejected(client):
    assert client.post("/v1/analyze", json=BODY).status_code == 401
    assert client.post("/v1/analyze", json=BODY, headers={"X-API-Key": "nope"}).status_code == 401


def test_unconfigured_service_refuses_requests(client, monkeypatch):
    monkeypatch.delenv("ANALYZER_API_KEY")
    assert client.post("/v1/analyze", json=BODY, headers=HEADERS).status_code == 503


def test_docs_endpoints_not_exposed(client):
    assert client.get("/docs").status_code == 404 and client.get("/openapi.json").status_code == 404


def test_response_contract(client):
    d = analyze_bullets(client, "Helped the team", jd="Python developer")
    assert {"analyzer_version", "rules_version", "mode", "summary", "bullets", "keywords"} <= set(d)
    assert {"bullets_analyzed", "bullets_with_findings", "findings_by_rule"} == set(d["summary"])
    assert {"extracted", "matched", "partial", "missing", "coverage", "note"} == set(d["keywords"])


def test_empty_resume_is_fine(client):
    r = client.post("/v1/analyze", json={"sections": {}}, headers=HEADERS)
    assert r.status_code == 200 and r.json()["bullets"] == [] and r.json()["summary"]["bullets_analyzed"] == 0


def test_invalid_payloads_rejected(client):
    for bad in ({}, {"sections": {"experience": [{"description": "x"}]}},          # item id missing
                {"sections": {"experience": [{"id": "e", "description": "x" * 5001}]}},
                {"sections": {"summary": 5}}, {"sections": {}, "job_description": "x" * 20001}):
        assert client.post("/v1/analyze", json=bad, headers=HEADERS).status_code == 422, bad


def test_too_many_bullets_rejected(client, monkeypatch):
    monkeypatch.setattr("app.config.MAX_BULLETS", 3)
    r = client.post("/v1/analyze", json={"sections": {"experience": [{"id": "e", "description": "\n".join(["Built x for 3 teams"] * 4)}]}}, headers=HEADERS)
    assert r.status_code == 413


def test_non_english_and_odd_input_do_not_crash(client):
    d = analyze_bullets(client, "构建了一个系统", "Построил систему для 3 команд", "😀😀😀", "!!!", "a" * 4000)
    assert d["summary"]["bullets_analyzed"] == 5


def test_both_modes_agree_on_findings(client):
    """The same fixed sample must produce the same rule ids in lite and spaCy mode (run once per mode, compared to a golden set)."""
    d = analyze_bullets(client, "Responsible for the login service", "Reduced API latency by 40% by adding Redis caching",
                        "The report was generated and sent to all managers each week", "Helped the team")
    assert [sorted({f["rule_id"] for f in b["findings"]}) for b in d["bullets"]] == [
        ["missing_metric", "too_short", "weak_verb"], [], ["missing_metric", "passive_voice"], ["missing_metric", "too_short", "weak_verb"]]
