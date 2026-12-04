"""Text pre-processing shared by duplicate detection and classification."""
import re

STOPWORDS = set("""a an the and or but is are was were be been being has have had do does did of to in on at by for with from
into onto over under near beside next opposite behind front around about this that these those there here it its i we
you they my our your their me us them very quite too also just so as if then than which who whom what when where while
not no yes can could should would will shall may might must please kindly request regards sir madam hello hi since
since still again many much some any all one two three several lot lots more most main""".split())

# Phrase and word normalisation: different citizens use different words for the same thing.
PHRASES = [
    (r"bus\s+(stand|station|shelter|terminus)", "bus stop"),
    (r"street\s*light", "streetlight"),
    (r"street\s*lamp", "streetlight"),
    (r"light\s*pole", "streetlight"),
    (r"water\s*log(ging|ged)?", "waterlogging"),
    (r"man\s*hole", "manhole"),
    (r"dust\s*bin", "garbage bin"),
    (r"pot\s+hole", "pothole"),
    (r"foot\s*path", "footpath"),
    (r"side\s*walk", "footpath"),
]
SYNONYMS = {
    "hole": "pothole", "holes": "pothole", "potholes": "pothole", "crater": "pothole", "craters": "pothole",
    "pit": "pothole", "pits": "pothole",
    "trash": "garbage", "rubbish": "garbage", "waste": "garbage", "litter": "garbage", "refuse": "garbage",
    "dump": "garbage", "dumped": "garbage", "dumping": "garbage",
    "leaking": "leak", "leaks": "leak", "leakage": "leak", "leaked": "leak", "seepage": "leak", "burst": "leak",
    "flooded": "flood", "flooding": "flood", "floods": "flood", "inundated": "flood", "stagnant": "flood",
    "sewage": "drain", "sewer": "drain", "drainage": "drain", "drains": "drain", "gutter": "drain", "canal": "drain",
    "clogged": "blocked", "choked": "blocked", "blockage": "blocked", "jammed": "blocked", "obstructed": "blocked",
    "lamp": "streetlight", "lamps": "streetlight", "streetlights": "streetlight", "lights": "light",
    "dark": "light", "darkness": "light", "unlit": "light", "bulb": "light",
    "road": "road", "roads": "road", "street": "road", "lane": "road", "highway": "road",
    "tap": "water", "pipeline": "pipe", "pipes": "pipe", "pipelines": "pipe",
    "smelly": "smell", "stink": "smell", "stench": "smell", "odour": "smell", "odor": "smell",
    "broken": "damage", "damaged": "damage", "cracked": "damage", "collapsed": "damage", "crack": "damage",
    "cracks": "damage", "destroyed": "damage",
}

_TOKEN = re.compile(r"[a-z]+")

def _stem(w):
    for suf in ("ing", "ed", "es", "s"):
        if len(w) > len(suf) + 3 and w.endswith(suf):
            return w[: -len(suf)]
    return w

def preprocess(text: str):
    """Return list of normalised tokens."""
    t = (text or "").lower()
    for pat, rep in PHRASES:
        t = re.sub(pat, rep, t)
    out = []
    for w in _TOKEN.findall(t):
        if w in STOPWORDS or len(w) < 2:
            continue
        w = SYNONYMS.get(w, w)
        w = SYNONYMS.get(_stem(w), _stem(w))
        if w in STOPWORDS:
            continue
        out.append(w)
    return out

def analyzer(text: str):
    """Unigrams + bigrams of the normalised tokens (used by TfidfVectorizer)."""
    toks = preprocess(text)
    return toks + [f"{a}_{b}" for a, b in zip(toks, toks[1:])]
