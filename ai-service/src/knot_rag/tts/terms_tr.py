"""English terms inside Turkish text, respelled so the Turkish voice says them the English way
("accuracy" is not read "akuracı"). Only the spoken form changes, only for the Ahenk voice; the shown text
and the cache of other voices are untouched. Add a term as ``"written": "how it is said, in Turkish letters"``;
longer terms win over their parts ("machine learning" before "learning")."""

from __future__ import annotations

import re

TERMS: dict[str, str] = {
    "machine learning": "meşin lörning", "deep learning": "dip lörning", "learning rate": "lörning reyt",
    "neural network": "nuyral netvörk", "training set": "treyning set", "test set": "test set",
    "validation set": "valideyşın set", "cross validation": "kros valideyşın", "loss function": "los fankşın",
    "gradient descent": "greydiyınt disent", "overfitting": "ovörfiting", "underfitting": "andırfiting",
    "accuracy": "ekyürısi", "precision": "prisijın", "recall": "rikol", "loss": "los", "dataset": "deyta set",
    "data": "deyta", "feature": "fiçır", "label": "leybıl", "batch": "beç", "epoch": "ipok", "bias": "bayas",
    "regression": "regreşın", "classification": "klasifikeyşın", "clustering": "klastırin", "pipeline": "paylayn",
    "framework": "freymvörk", "python": "payton", "scikit-learn": "saykit lörn", "tensorflow": "tensörflo",
    "pytorch": "paytorç", "numpy": "nampay", "pandas": "pendıs", "github": "gitthab", "json": "ceyson",
    "api": "ey pi ay", "backend": "bekend", "frontend": "frontend", "database": "deytabeys", "server": "sörvır",
    "cache": "keş", "debug": "dibag", "bug": "bag", "deploy": "diploy", "commit": "komit", "branch": "brençı",
    "software": "softver", "hardware": "hardver", "input": "input", "output": "avtput", "token": "tokın",
}

# Networks and the web
TERMS.update({
    "network": "netvörk", "networking": "netvörking", "neural networks": "nuyral netvörks", "networks": "netvörks",
    "router": "rautır", "switch": "sviç", "firewall": "fayırvol", "protocol": "protokol", "packet": "paket",
    "bandwidth": "bendvit", "latency": "leytınsi", "gateway": "geytvey", "proxy": "proksi", "wifi": "vayfay",
    "wi-fi": "vayfay", "ethernet": "ithırnet", "dns": "di en es", "http": "ey çi ti ti pi", "https": "ey çi ti ti pi es",
    "tcp": "ti si pi", "udp": "yu di pi", "vpn": "vi pi en", "lan": "len", "wan": "van",
    "localhost": "lokalhost", "host": "host", "client": "klayınt", "request": "rikvest", "response": "rispons",
    "socket": "soket", "load balancer": "lod belansır", "cloud": "klavd", "container": "konteynır", "docker": "dokır",
    "linux": "linuks", "kernel": "körnıl", "thread": "tred", "array": "ırey", "string": "string", "boolean": "bulin",
    "loop": "lup", "class": "klas", "object": "obcekt", "library": "laybreri", "script": "skript", "compiler": "kompaylır",
    "runtime": "rantaym", "stack": "stek", "queue": "kyu", "heap": "hip", "hash": "heş", "encryption": "enkripşın",
    "password": "pasvörd", "login": "login", "email": "imeyl", "e-mail": "imeyl", "website": "vebsayt", "browser": "brauzır",
    "link": "link", "domain": "domeyn", "hosting": "hosting", "bandwidth limit": "bendvit limit",
})

# AI and hardware
TERMS.update({
    "transformer": "tırnsformır", "attention": "ıtenşın", "embedding": "embeding", "prompt": "prompt", "chatbot": "çetbot",
    "chatgpt": "çet ci pi ti", "gpt": "ci pi ti", "gpu": "ci pi yu", "cpu": "si pi yu", "ram": "rem", "ssd": "es es di",
    "big data": "big deyta", "open source": "open sors", "supervised learning": "supervayzd lörning",
    "unsupervised learning": "anservayzd lörning", "reinforcement learning": "riinforsmınt lörning",
    "random forest": "rendım forist", "decision tree": "disijın tri", "overfit": "ovörfit", "underfit": "andırfit",
    "weights": "veyts", "hyperparameter": "hayper parametre", "hyperparameters": "hayper parametreler",
    "confusion matrix": "konfyujın meytriks", "f1 score": "ef van skor", "score": "skor", "benchmark": "benç mark",
    "update": "apdeyt", "download": "daunlod", "upload": "aplod", "online": "onlayn", "offline": "oflayn",
})

# Calculus: the words of the derivative course sources. Words that are also Turkish (can, her, but, limit)
# stay out, so Turkish sentences are never changed.
TERMS.update({
    "differentiable": "difırenşiıbıl", "differentiability": "difırenşiıbiliti", "differentiation": "difırenşiyeyşın",
    "differentiate": "difırenşiyeyt", "derivative": "dirivıtiv", "derivatives": "dirivıtivz", "function": "fankşın",
    "functions": "fankşınz", "interval": "intırvıl", "open interval": "opın intırvıl", "open": "opın",
    "closed": "klouzd", "continuous": "kıntinyuıs", "continuity": "kontinyuiti", "discontinuity": "diskontinyuiti",
    "converse": "konvörs", "tangent": "tencınt", "tangent line": "tencınt layn", "line": "layn", "lines": "laynz",
    "point": "poynt", "slope": "sloup", "curve": "körv", "circle": "sörkıl", "corner": "kornır", "cusp": "kasp",
    "vertical": "vörtikıl", "velocity": "vılositi", "average": "evırıc", "instantaneous": "instınteyniıs",
    "displacement": "displeysmınt", "position": "pızişın", "rule": "rul", "rules": "rulz", "power rule": "pauır rul",
    "product": "prodakt", "quotient": "kuoşınt", "chain": "çeyn", "reciprocal": "risiprıkıl", "constant": "konstınt",
    "multiple": "maltipıl", "sum": "sam", "difference": "difrıns", "theorem": "tiyırım", "proof": "pruf",
    "prove": "pruv", "proved": "pruvd", "definition": "definişın", "define": "difayn", "denoted": "dinoutid",
    "denominator": "dinomineytır", "numerator": "nyumıreytır", "equation": "ikuveyjın", "square": "skuer",
    "root": "rut", "sqrt": "skuer rut", "integer": "intıcır", "real": "riıl", "number": "nambır",
    "natural": "neçırıl", "subset": "sabset", "infinity": "infiniti", "infty": "infiniti", "zero": "ziro",
    "one": "van", "two": "tu", "three": "tiri", "first": "först", "second": "sekınd", "higher": "hayır",
    "order": "ordır", "positive": "pozitiv", "negative": "negıtiv", "approaches": "ıprouçız", "limiting": "limiting",
    "exist": "igzist", "exists": "igzists", "example": "igzempıl", "exercise": "eksırsayz", "question": "kuesçın",
    "solution": "sıluşın", "answer": "ensır", "find": "faynd", "given": "givın", "calculate": "kelkyuleyt",
    "calculus": "kelkyulıs", "solve": "solv", "show": "şou", "use": "yuz", "using": "yuzing", "note": "nout",
    "notice": "noutis", "hence": "hens", "therefore": "derfor", "however": "hauevır", "because": "bikoz",
    "since": "sins", "then": "den", "than": "den", "that": "det", "this": "dis", "there": "der", "these": "diız",
    "those": "douz", "when": "ven", "where": "ver", "which": "viç", "what": "vat", "how": "hau", "why": "vay",
    "every": "evri", "each": "iiç", "any": "eni", "all": "ol", "also": "olsou", "only": "onli", "other": "adır",
    "along": "ılong", "through": "tru", "between": "bituiin", "with": "vit", "without": "vidaut", "from": "from",
    "the": "dı", "and": "end", "not": "nat", "its": "its", "own": "oun", "same": "seym", "exactly": "igzektli",
    "false": "fols", "true": "tru", "left": "left", "right": "rayt", "term": "törm", "terms": "törmz",
    "notation": "nouteyşın", "prime": "praym", "leibniz": "laybnits", "newton": "nyutın", "lecture": "lekçır",
    "handout": "hendaut", "math": "met", "introduction": "intrıdakşın", "applications": "eplikeyşınz",
    "application": "eplikeyşın", "absolute value": "epsılut velyu", "value": "velyu", "range": "reync",
    "graph": "gref", "graphs": "grefs", "limit of": "limit ov", "distance": "distıns", "meters": "mitırz",
    "time": "taym", "move": "muv", "moves": "muvz", "moving": "muving", "subtract": "sıbtrekt", "add": "ed",
    "divided": "divaydid", "minus": "maynıs", "plus": "plas", "times": "taymz", "increment": "inkrımınt",
})

_SUFFIX = r"(?:['’][^\W\d_]+)?"
_PATTERN = re.compile(
    r"(?<![\w-])("
    + "|".join(re.escape(t).replace(r"\ ", r"\s+") for t in sorted(TERMS, key=len, reverse=True))
    + r")("
    + _SUFFIX
    + r")(?![\w-])",
    re.IGNORECASE,
)


def respell(text: str) -> str:
    def swap(m: re.Match) -> str:
        said = TERMS[re.sub(r"\s+", " ", m.group(1).lower())]
        return said + (m.group(2).replace("'", "").replace("’", "") if m.group(2) else "")

    return _PATTERN.sub(swap, text)
