from app.rules.keywords import extract, norm

from .conftest import analyze_bullets

JD = ("We are looking for a Backend Engineer with strong Python, FastAPI and PostgreSQL experience. "
      "You will build REST APIs, work with Docker and Kubernetes and maintain CI/CD pipelines on AWS. "
      "Experience with Redis is a plus. Python and PostgreSQL are essential.")


def terms(items):
    return {h["term"].lower() for h in items}


def test_extracts_technical_terms_and_drops_generic_ones():
    got = {t.lower() for t, *_ in extract(JD, 25)}
    assert {"python", "postgresql", "fastapi", "docker", "kubernetes", "aws", "redis"} <= got
    assert not got & {"experience", "strong", "essential", "plus", "looking"}


def test_more_frequent_and_technical_terms_rank_higher():
    ranked = [t.lower() for t, *_ in extract(JD, 25)]
    assert ranked.index("python") < ranked.index("redis")


def test_matched_partial_and_missing(client):
    data = analyze_bullets(client, "Built a REST API with Python and Docker for 3 teams",
                           jd=JD, skills=["Python", "Redis"])
    k = data["keywords"]
    assert {"python", "docker", "redis"} <= terms(k["matched"])
    assert {"kubernetes", "aws", "fastapi"} <= terms(k["missing"])
    assert "rest apis" in terms(k["matched"])            # API / APIs normalise together
    assert 0 < k["coverage"] < 1 and k["extracted"] == len(k["matched"]) + len(k["partial"]) + len(k["missing"])
    assert "actually done" in k["note"]                  # the "only add what's true" caveat is always present


def test_found_in_reports_where_the_term_appears(client):
    k = analyze_bullets(client, "Built things with Docker for 3 teams", jd=JD, skills=["Python"])["keywords"]
    by = {h["term"].lower(): h["found_in"] for h in k["matched"]}
    assert by["python"] == ["skills"] and by["docker"] == ["experience"]


def test_aliases_and_plurals_match():
    assert norm("JS") == norm("JavaScript") and norm("Postgres") == norm("PostgreSQL")
    assert norm("K8s") == norm("Kubernetes") and norm("APIs") == norm("API")
    assert norm("Kubernetes") == "kubernetes" and norm("AWS") == "aws"


def test_alias_match_end_to_end(client):
    k = analyze_bullets(client, "Wrote JS services on k8s for 5 teams", jd="Need JavaScript and Kubernetes skills", skills=[])["keywords"]
    assert {"javascript", "kubernetes"} <= terms(k["matched"])


def test_partial_match_when_words_present_but_not_together(client):
    k = analyze_bullets(client, "Built machine tools and a learning portal for 4 teams",
                        jd="machine learning machine learning engineer")["keywords"]
    assert "machine learning" in terms(k["partial"] + k["missing"] + k["matched"])


def test_empty_and_tiny_job_descriptions(client):
    assert analyze_bullets(client, "Built a thing for 3 teams", jd="   ")["keywords"] is None
    k = analyze_bullets(client, "Built a thing for 3 teams", jd="the and of")["keywords"]
    assert k["extracted"] == 0 and k["coverage"] is None and k["note"]


def test_special_character_terms(client):
    k = analyze_bullets(client, "Wrote C++ and Node.js services for 3 teams", jd="Looking for C++, C# and Node.js")["keywords"]
    assert {"c++", "node.js"} <= terms(k["matched"]) and "c#" in terms(k["missing"])


def test_no_job_description_means_no_keyword_section(client):
    assert analyze_bullets(client, "Built a thing for 3 teams")["keywords"] is None


def test_phrase_with_a_technical_word_matches_on_that_word(client):
    """Regression (found by the end-to-end test): "Kubernetes engineer" must count as found when the resume lists Kubernetes."""
    k = analyze_bullets(client, "Built things for 3 teams", jd="Looking for a Kubernetes engineer", skills=["Kubernetes"])["keywords"]
    assert "kubernetes engineer" in terms(k["matched"]) and not k["missing"]


def test_phrase_without_technical_words_needs_the_whole_phrase(client):
    k = analyze_bullets(client, "Built things for 3 teams", jd="Looking for a backend engineer", skills=["Engineer"])["keywords"]
    assert "backend engineer" not in terms(k["matched"])
