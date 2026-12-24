import pytest

from app.lexicon import METRIC_PROMPTS, WEAK_PHRASES
from app.rules.bullets import split_bullets

from .conftest import analyze_bullets, rules_for

LONG_OK = "Built a billing service handling {} invoices per month for 12 enterprise customers"


@pytest.mark.parametrize("bullet,expected", [
    ("Responsible for the login service and its release process", "responsible for"),
    ("Was responsible for the login service and its release process", "responsible for"),
    ("I was responsible for onboarding new engineers to the codebase", "responsible for"),
    ("Worked on the dashboard UI for the analytics team in React", "worked on"),
    ("Helped the support team with customer tickets every week", "helped"),
    ("Assisted senior engineers during production incidents", "assisted"),
    ("Participated in sprint planning and daily standups", "participated in"),
    ("Was involved in migrating the database to a new region", "involved in"),
    ("Duties included answering customer emails and updating records", "duties included"),
])
def test_weak_phrases_flagged_with_evidence_and_suggestions(client, bullet, expected):
    data = analyze_bullets(client, bullet)
    weak = [f for f in data["bullets"][0]["findings"] if f["rule_id"] == "weak_verb"]
    assert weak, data
    assert expected in weak[0]["evidence"]["matched"].lower()
    assert weak[0]["suggestions"] and weak[0]["message"]
    s, e = weak[0]["evidence"]["start"], weak[0]["evidence"]["end"]
    assert bullet[s:e] == weak[0]["evidence"]["matched"]


@pytest.mark.parametrize("bullet", [
    "Built a REST API serving 10k users with FastAPI and PostgreSQL",
    "Led a team of 5 engineers to ship the mobile app",
    "Reduced page load time by 40% by lazy-loading images",
    "Developed a helpful onboarding checklist used by every new hire",   # 'helpful' is not 'help'
    "Workflow automation scripts cut manual work by 3x for the finance team",
])
def test_strong_bullets_not_flagged_as_weak(client, bullet):
    assert "weak_verb" not in rules_for(analyze_bullets(client, bullet))


def test_passive_voice_flagged_but_not_double_counted_with_weak_phrase(client):
    assert "passive_voice" in rules_for(analyze_bullets(client, "The checkout flow was redesigned and shipped to all users in 2023"))
    both = rules_for(analyze_bullets(client, "Was responsible for the deployment pipeline across three teams"))
    assert "weak_verb" in both and "passive_voice" not in both


def test_active_sentences_with_be_verbs_not_passive(client):
    assert "passive_voice" not in rules_for(analyze_bullets(client, "Built tools that are fast and reliable for 200 analysts across the company"))
    # a passive relative clause is still passive, and is reported as such in both modes
    assert "passive_voice" in rules_for(analyze_bullets(client, "Built tools that are used by 200 analysts across the company"))


@pytest.mark.parametrize("bullet", [
    "Reduced page load time by 40% by lazy-loading images",
    "Saved the team $5k per quarter by cancelling unused licenses",
    "Served 10k users with a single small instance and zero downtime",
    "Cut release time by 3x with a new CI pipeline for the mobile app",
    "Processed 2,000 support tickets and closed them within the target window",
    "Grew the newsletter to several thousand readers through weekly content",
])
def test_quantified_bullets_have_no_missing_metric(client, bullet):
    assert "missing_metric" not in rules_for(analyze_bullets(client, bullet))


@pytest.mark.parametrize("bullet", [
    "Developed the settings page for the customer admin portal",
    "Built internal tools using Python 3 and the S3 API for the team",   # version/name digits are not results
    "Redesigned the HTML5 landing page for the 2023 product launch",     # year / HTML5 are not results
])
def test_digits_that_are_not_results_do_not_count(client, bullet):
    assert "missing_metric" in rules_for(analyze_bullets(client, bullet))


def test_outcome_without_number_is_soft_info_and_prompts_have_no_numbers(client):
    f = next(f for f in analyze_bullets(client, "Improved the performance of the search feature for all customers")["bullets"][0]["findings"]
             if f["rule_id"] == "missing_metric")
    assert f["severity"] == "info" and f["suggestions"]


def test_analyzer_never_suggests_numbers_or_metrics():
    texts = list(METRIC_PROMPTS) + [s for p in WEAK_PHRASES for s in p.suggestions]
    assert not [t for t in texts if any(c.isdigit() or c in "%$" for c in t)]


@pytest.mark.parametrize("bullet,rule", [
    ("Built API", "too_short"),
    ("Built a service " + "that handles many different kinds of requests " * 4 + "for customers", "too_long"),
    ("Built the API. Wrote the docs. Shipped it to production.", "multiple_sentences"),
    ("Built the API, wrote tests, added docs, set up CI, deployed to staging, and monitored it", "dense_clauses"),
    ("I built the API for our team and wrote the docs for it", "first_person"),
])
def test_quality_rules(client, bullet, rule):
    assert rule in rules_for(analyze_bullets(client, bullet))


def test_well_formed_bullet_has_no_quality_findings(client):
    assert not rules_for(analyze_bullets(client, LONG_OK.format("4,000")))


def test_repeated_openers_flagged_only_within_an_item(client):
    data = analyze_bullets(client, "Built the API for 3 teams", "Built the UI for 3 teams", "Led a team of 4 engineers")
    assert "repeated_opener" not in rules_for(data, 0)
    assert "repeated_opener" in rules_for(data, 1)
    assert "repeated_opener" not in rules_for(data, 2)


@pytest.mark.parametrize("raw,expected", [
    ("• Built X\n- Led Y\n* Fixed Z", ["Built X", "Led Y", "Fixed Z"]),
    ("1. First thing\n2) Second thing", ["First thing", "Second thing"]),
    ("\n\n  Spaced bullet  \n\n", ["Spaced bullet"]),
    ("", []),
    ("   \n  ", []),
    ("– Dash bullet ünïcödé ✓", ["Dash bullet ünïcödé ✓"]),
])
def test_split_bullets(raw, expected):
    assert split_bullets(raw) == expected


def test_each_bullet_reports_stable_shape(client):
    b = analyze_bullets(client, "Helped the team")["bullets"][0]
    assert {"section", "item_id", "index", "text", "word_count", "findings"} <= set(b)
    assert b["word_count"] == 3
