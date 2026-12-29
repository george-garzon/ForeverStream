"""Scoring presets. Starting values from the research doc, meant to be tuned on real streams."""

LAUGH = ["lul", "lol", "lmao", "kekw", "omegalul", "haha", "hahaha", "😂", "🤣", "icant", "dead"]
HYPE = ["pog", "pogchamp", "poggers", "w", "lets go", "let's go", "hype", "omg", "no way", "insane", "🔥"]

PRESETS: dict[str, dict] = {
    "hype": {
        "label": "Hype",
        "chatSpike": 2.0, "loudLU": 8.0, "minLen": 20, "maxLen": 45, "leadIn": 15, "cooldown": 90,
        "keywords": ["clip", "clip it", "no way", "what"], "emotes": HYPE,
        "weights": {"chat": 1.0, "loud": 1.0, "words": 0.6},
    },
    "funny": {
        "label": "Funny",
        "chatSpike": 1.6, "loudLU": 6.0, "minLen": 15, "maxLen": 30, "leadIn": 10, "cooldown": 60,
        "keywords": ["clip", "clip it"], "emotes": LAUGH,
        "weights": {"chat": 0.8, "loud": 0.6, "words": 1.2},
    },
    "clutch": {
        "label": "Clutch (gaming)",
        "chatSpike": 2.5, "loudLU": 10.0, "minLen": 30, "maxLen": 60, "leadIn": 25, "cooldown": 120,
        "keywords": ["clip", "clutch", "no way", "insane"], "emotes": HYPE,
        "weights": {"chat": 1.0, "loud": 1.2, "words": 0.5},
    },
    "chill": {
        "label": "Chill or talk",
        "chatSpike": 1.5, "loudLU": None, "minLen": 30, "maxLen": 60, "leadIn": 10, "cooldown": 300,
        "keywords": ["clip", "clip it", "story", "advice"], "emotes": LAUGH,
        "weights": {"chat": 1.0, "loud": 0.0, "words": 1.0},
    },
}

TUNABLE = ("chatSpike", "loudLU", "minLen", "maxLen", "leadIn", "cooldown", "keywords", "emotes", "weights")


def resolve(name: str, overrides: dict | None) -> dict:
    base = dict(PRESETS.get(name) or PRESETS["hype"])
    for key, value in (overrides or {}).items():
        if key in TUNABLE and value is not None:
            base[key] = value
    base["minLen"] = max(5, int(base["minLen"]))
    base["maxLen"] = max(base["minLen"], min(180, int(base["maxLen"])))
    return base
