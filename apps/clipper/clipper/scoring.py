"""Turn per-second signals into ranked clip moments.

Chat: messages in a 5 second window against the 2 minutes before it.
Volume: short-term loudness above the stream's own median, so a loud streamer doesn't fire constantly.
Words: keywords and emotes from the preset in the same 5 second window.
"""

from __future__ import annotations

import bisect
import statistics
from dataclasses import dataclass, field

from .signals import Signals


@dataclass
class Moment:
    start: float
    end: float
    peak: float
    score: float
    reasons: list[str] = field(default_factory=list)
    signals: dict = field(default_factory=dict)


def _norm(text: str) -> str:
    return " " + " ".join(text.lower().split()) + " "


def _count_terms(text: str, terms: list[str]) -> int:
    t = _norm(text)
    n = 0
    for term in terms:
        term = term.lower().strip()
        if not term:
            continue
        if term.isascii() and term.replace(" ", "").replace("'", "").isalnum():
            n += t.count(f" {term} ")
        else:
            n += t.count(term)
    return n


def per_second(sig: Signals, preset: dict):
    d = sig.duration
    msgs = [0] * d
    users: list[set] = [set() for _ in range(d)]
    words = [0] * d
    for m in sig.chat:
        s = int(m.t)
        if 0 <= s < d:
            msgs[s] += 1
            users[s].add(m.user.lower())
            words[s] += _count_terms(m.text, preset.get("keywords", [])) + _count_terms(m.text, preset.get("emotes", []))
    return msgs, users, words


def score(sig: Signals, preset: dict, max_clips: int = 5, min_score: float = 0.3) -> list[Moment]:
    d = sig.duration
    msgs, users, words = per_second(sig, preset)
    has_chat = len(sig.chat) >= 20
    loud_trigger = preset.get("loudLU")
    known = [v for v in sig.loudness if v is not None]
    has_loud = loud_trigger is not None and len(known) >= 30
    w = preset.get("weights", {})
    wc, wl, ww = (w.get("chat", 1.0) if has_chat else 0.0), (w.get("loud", 1.0) if has_loud else 0.0), (w.get("words", 0.5) if has_chat else 0.0)
    if wc + wl + ww == 0:
        return []

    # Prefix sums for fast windows.
    pm = [0]
    pw = [0]
    for i in range(d):
        pm.append(pm[-1] + msgs[i])
        pw.append(pw[-1] + words[i])

    def win(prefix, a, b):
        a, b = max(0, a), min(d, b)
        return prefix[b] - prefix[a] if b > a else 0

    total_rate = (pm[-1] / d) * 5 if d else 0
    floor = max(1.0, total_rate * 0.5)

    # Loudness median over a 10 minute centred window, sampled every 30 s for speed.
    median_at: list[float] = [0.0] * d
    if has_loud:
        step = 30
        anchors = {}
        for c in range(0, d, step):
            vals = [v for v in sig.loudness[max(0, c - 300): c + 300] if v is not None]
            anchors[c] = statistics.median(vals) if vals else statistics.median(known)
        for i in range(d):
            median_at[i] = anchors[(i // step) * step]

    chat_trigger = float(preset.get("chatSpike", 2.0))
    scores = [0.0] * d
    hot = [False] * d
    detail = [None] * d
    for t in range(d):
        n5 = win(pm, t - 4, t + 1)
        base = max(floor, win(pm, t - 125, t - 5) / 24)  # average per 5 s over the 2 minutes before
        ratio = n5 / base if has_chat else 0.0
        kw5 = win(pw, t - 4, t + 1)
        excess = 0.0
        if has_loud and sig.loudness[t] is not None:
            excess = sig.loudness[t] - median_at[t]
        n_chat = min(1.0, ratio / (2 * chat_trigger)) if has_chat else 0.0
        n_loud = min(1.0, max(0.0, excess) / (2 * loud_trigger)) if has_loud else 0.0
        n_words = min(1.0, kw5 / 6) if has_chat else 0.0
        s = (wc * n_chat + wl * n_loud + ww * n_words) / (wc + wl + ww)
        scores[t] = s
        chat_hot = has_chat and ratio >= chat_trigger and n5 >= 3
        loud_hot = has_loud and excess >= loud_trigger
        words_hot = has_chat and kw5 >= 3
        hot[t] = chat_hot or loud_hot or words_hot
        detail[t] = (ratio, excess, kw5, chat_hot, loud_hot, words_hot)

    # Group hot seconds that sit within 5 s of each other.
    groups: list[tuple[int, int]] = []
    t = 0
    while t < d:
        if not hot[t]:
            t += 1
            continue
        a = t
        b = t
        gap = 0
        while t < d and gap <= 5:
            if hot[t]:
                b = t
                gap = 0
            else:
                gap += 1
            t += 1
        groups.append((a, b))

    cuts = sorted(sig.scene_cuts)

    def snap(x: float, limit: float = 2.0) -> float:
        """Move a clip edge onto a nearby scene cut so it starts and ends cleanly."""
        i = bisect.bisect_left(cuts, x)
        near = [cuts[j] for j in (i - 1, i) if 0 <= j < len(cuts) and abs(cuts[j] - x) <= limit]
        return min(near, key=lambda c: abs(c - x)) if near else x

    candidates: list[Moment] = []
    lead, tail = float(preset["leadIn"]), 5.0
    min_len, max_len = float(preset["minLen"]), float(preset["maxLen"])
    for a, b in groups:
        peak = max(range(a, b + 1), key=lambda i: scores[i])
        start = max(0.0, a - lead)
        end = min(float(d), b + tail)
        if end - start < min_len:
            end = min(float(d), start + min_len)
            if end - start < min_len:
                start = max(0.0, end - min_len)
        if end - start > max_len:
            start = max(0.0, min(start, peak - lead))
            end = min(float(d), start + max_len)
        start, end = snap(start), snap(end)
        if end - start < min(min_len, d) * 0.8:
            continue
        ratio, excess, kw5, ch, lo, wo = detail[peak]
        reasons = []
        if ch:
            reasons.append(f"Chat {ratio:.1f}x busier than usual")
        if lo:
            reasons.append(f"Volume {excess:.0f} LU above normal")
        if wo:
            reasons.append(f"{kw5} keywords or emotes in 5 seconds")
        candidates.append(Moment(
            start=round(start, 2), end=round(end, 2), peak=float(peak), score=round(scores[peak], 3), reasons=reasons,
            signals={"chatRatio": round(ratio, 2), "loudExcessLU": round(excess, 1), "words": kw5},
        ))

    # Best first, keeping a cooldown between picks.
    picked: list[Moment] = []
    cooldown = float(preset["cooldown"])
    for m in sorted(candidates, key=lambda m: m.score, reverse=True):
        if m.score < min_score:
            continue
        if any(abs(m.peak - p.peak) < cooldown for p in picked):
            continue
        picked.append(m)
        if len(picked) >= max_clips:
            break
    return sorted(picked, key=lambda m: m.start)
