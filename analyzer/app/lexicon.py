"""Curated, human-editable word lists. Everything the analyzer says traces back to a list in this file."""
from dataclasses import dataclass


@dataclass(frozen=True)
class WeakPhrase:
    pattern: tuple[str, ...]  # lemmas, matched near the start of a bullet
    severity: str
    why: str
    suggestions: tuple[str, ...]


# Suggestions are alternatives to consider; use one only if it accurately describes what you did.
WEAK_PHRASES: tuple[WeakPhrase, ...] = (
    WeakPhrase(("responsible", "for"), "warn",
               "“Responsible for” describes a duty, not what you actually did or achieved.",
               ("Led", "Managed", "Owned", "Delivered", "Maintained")),
    WeakPhrase(("work", "on"), "warn",
               "“Worked on” does not say what your part was.",
               ("Built", "Designed", "Implemented", "Developed", "Improved")),
    WeakPhrase(("work", "with"), "info",
               "“Worked with” is vague about your role.",
               ("Collaborated with", "Partnered with", "Integrated")),
    WeakPhrase(("help",), "warn",
               "“Helped” hides your own contribution.",
               ("Enabled", "Supported", "Accelerated", "Contributed to")),
    WeakPhrase(("assist",), "warn",
               "“Assisted” hides your own contribution.",
               ("Supported", "Contributed to", "Co-developed")),
    WeakPhrase(("participate", "in"), "warn",
               "“Participated in” shows presence, not impact.",
               ("Contributed to", "Delivered", "Presented")),
    WeakPhrase(("involve", "in"), "warn",
               "“Involved in” does not say what you did.",
               ("Contributed to", "Built", "Led")),
    WeakPhrase(("take", "part", "in"), "warn",
               "“Took part in” shows presence, not impact.",
               ("Contributed to", "Delivered")),
    WeakPhrase(("part", "of"), "warn",
               "“Part of” describes membership, not your contribution.",
               ("Contributed to", "Built", "Delivered")),
    WeakPhrase(("duty", "include"), "warn",
               "A list of duties does not show results.",
               ("Led", "Managed", "Delivered")),
    WeakPhrase(("task", "with"), "info",
               "“Tasked with” says what you were given, not what you did.",
               ("Led", "Delivered", "Owned")),
    WeakPhrase(("handle",), "info",
               "“Handled” is general; a more specific verb reads stronger.",
               ("Managed", "Resolved", "Processed")),
    WeakPhrase(("deal", "with"), "info",
               "“Dealt with” is vague.",
               ("Resolved", "Managed", "Addressed")),
    WeakPhrase(("attend",), "info",
               "Attending shows presence, not impact.",
               ("Presented at", "Contributed to")),
    WeakPhrase(("do",), "info", "“Did” is a very general verb.", ("Built", "Created", "Produced")),
    WeakPhrase(("make",), "info", "“Made” is a very general verb.", ("Built", "Created", "Produced")),
    WeakPhrase(("get",), "info", "“Got” is a very general verb.", ("Earned", "Secured", "Obtained")),
    WeakPhrase(("utilize",), "info", "“Utilized” is wordier than “used”.", ("Used", "Applied")),
)

# Tokens that may precede a weak phrase ("I was responsible for…", "Also helped…").
LEAD_SKIP = frozenset({"i", "we", "be", "also", "have", "be", "often", "mainly"})

OUTCOME_VERBS = frozenset({
    "reduce", "increase", "improve", "save", "grow", "boost", "cut", "accelerate", "eliminate",
    "double", "triple", "halve", "decrease", "lower", "raise", "speed", "streamline", "optimize",
    "optimise", "enhance", "achieve", "generate", "drive", "win", "launch", "scale",
})

QUANTITY_WORDS = frozenset({
    "hundred", "hundreds", "thousand", "thousands", "million", "millions", "billion", "dozen",
    "dozens", "double", "doubled", "triple", "tripled", "halved",
})

# A number right after one of these is usually part of a name or version, not a result ("Python 3").
VERSION_WORDS = frozenset({
    "python", "version", "v", "ios", "android", "angular", "http", "es", "node", "java", "php",
    "windows", "vue", "react", "django", "ecmascript", "oauth", "html", "css", "tls", "ssl",
    "ubuntu", "macos", "c",
})

IRREGULAR_LEMMAS = {
    "was": "be", "were": "be", "is": "be", "are": "be", "been": "be", "being": "be", "am": "be",
    "did": "do", "does": "do", "done": "do", "made": "make", "got": "get", "gotten": "get",
    "took": "take", "taken": "take", "had": "have", "has": "have", "led": "lead", "built": "build",
    "ran": "run", "wrote": "write", "written": "write", "won": "win", "grew": "grow", "cut": "cut",
}

IRREGULAR_PARTICIPLES = frozenset({
    "built", "made", "done", "given", "taken", "written", "known", "shown", "chosen", "led",
    "held", "run", "driven", "sent", "kept", "set", "put", "seen", "found", "won", "grown",
})

STOPWORDS = frozenset("""
a about above after again all also am an and any are as at be because been before being below
between both but by can could did do does doing down during each few for from further had has
have having he her here hers him his how i if in into is it its itself just me more most my
no nor not now of off on once only or other our out over own same she should so some such than
that the their them then there these they this those through to too under until up very was we
were what when where which while who whom why will with would you your yours
""".split())

# Words that appear in nearly every job description and say nothing about fit.
GENERIC_TERMS = frozenset("""
experience experienced ability able skills skill work working works team teams strong years year
looking join role position candidate candidates responsibilities responsibility requirements
required requirement preferred plus including include includes etc knowledge understanding
excellent good great passion passionate company opportunity opportunities benefits salary apply
must new using use used ensure related relevant various environment fast paced minimum degree
bachelor bachelors field equivalent proven track record offer offers seeking need needs
across within well help helping make making build building like many based high highly
essential desirable bonus ideal ideally responsible responsibly strongly nice
""".split())

TECH_TERMS = frozenset("""
python java javascript typescript react angular vue node express django flask fastapi spring
sql nosql postgresql mysql mongodb redis aws azure gcp docker kubernetes terraform ansible
jenkins git github gitlab linux bash rest graphql grpc kafka rabbitmq html css sass tailwind
webpack vite jest pytest selenium cypress agile scrum jira figma tableau excel pandas numpy
tensorflow pytorch spark hadoop airflow c++ c# go rust kotlin swift php ruby rails
""".split())

# Variant spellings mapped to one canonical form, applied to both the job description and resume.
ALIASES = {
    "js": "javascript", "ts": "typescript", "nodejs": "node", "node.js": "node",
    "reactjs": "react", "react.js": "react", "vuejs": "vue", "vue.js": "vue",
    "postgres": "postgresql", "k8s": "kubernetes", "mongo": "mongodb", "golang": "go",
    "ci/cd": "ci/cd", "cicd": "ci/cd", "ml": "machine-learning", "nlp": "nlp",
    "restful": "rest", "gh": "github", "apis": "api",
}

# Plural-stripping must not touch these.
NO_STRIP = frozenset({"kubernetes", "aws", "ios", "css", "sass", "analytics", "dns", "tls", "nlp",
                      "express", "class", "business", "process", "access", "series", "canvas"})

# Short, factual prompts shown when a bullet has no measurable outcome. They never contain numbers.
METRIC_PROMPTS = (
    "How many people, requests, records or dollars were involved?",
    "How much faster, cheaper or more reliable did it become?",
    "Who benefited (users, teammates, customers) and how?",
)
