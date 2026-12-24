import os

ANALYZER_VERSION = "0.1.0"
RULES_VERSION = "1"


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


# Thresholds are starting points, not standards: tune them against real resume bullets.
MIN_WORDS = _int("ANALYZER_MIN_WORDS", 6)
MAX_WORDS = _int("ANALYZER_MAX_WORDS", 30)
MAX_COMMAS = _int("ANALYZER_MAX_COMMAS", 3)
MAX_BULLETS = _int("ANALYZER_MAX_BULLETS", 300)
MAX_KEYWORDS = _int("ANALYZER_MAX_KEYWORDS", 25)


def use_spacy() -> bool:
    return os.environ.get("ANALYZER_USE_SPACY", "true").lower() != "false"


def api_key() -> str | None:
    return os.environ.get("ANALYZER_API_KEY") or None
