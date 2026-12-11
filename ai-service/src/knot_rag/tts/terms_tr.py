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
