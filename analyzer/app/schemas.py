from typing import Literal

from pydantic import BaseModel, Field


class Item(BaseModel):
    id: str = Field(max_length=64)
    label: str | None = Field(default=None, max_length=200)
    description: str = Field(default="", max_length=5000)


class Sections(BaseModel):
    summary: str = Field(default="", max_length=5000)
    skills: list[str] = Field(default_factory=list, max_length=100)
    experience: list[Item] = Field(default_factory=list, max_length=50)
    project: list[Item] = Field(default_factory=list, max_length=50)


class AnalyzeRequest(BaseModel):
    sections: Sections
    job_description: str | None = Field(default=None, max_length=20000)


class Evidence(BaseModel):
    matched: str
    start: int
    end: int


class Finding(BaseModel):
    rule_id: str
    severity: Literal["info", "warn"]
    message: str
    evidence: Evidence | None = None
    suggestions: list[str] = Field(default_factory=list)


class BulletResult(BaseModel):
    section: Literal["experience", "project"]
    item_id: str
    item_label: str | None = None
    index: int
    text: str
    word_count: int
    findings: list[Finding]


class KeywordHit(BaseModel):
    term: str
    weight: float
    jd_count: int
    found_in: list[str] = Field(default_factory=list)


class KeywordResult(BaseModel):
    extracted: int
    matched: list[KeywordHit]
    partial: list[KeywordHit]
    missing: list[KeywordHit]
    coverage: float | None  # matched / extracted; None when nothing could be extracted
    note: str


class Summary(BaseModel):
    bullets_analyzed: int
    bullets_with_findings: int
    findings_by_rule: dict[str, int]


class AnalyzeResponse(BaseModel):
    analyzer_version: str
    rules_version: str
    mode: Literal["spacy", "lite"]
    summary: Summary
    bullets: list[BulletResult]
    keywords: KeywordResult | None = None
