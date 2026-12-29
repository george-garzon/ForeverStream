"""Suggest where the webcam sits in a stream frame. Optional: needs MediaPipe and its face model.
The user always checks the box in the dashboard before it is used."""

from __future__ import annotations

import os
from pathlib import Path

FACE_MODEL = os.environ.get("FACE_MODEL", "/models/blaze_face_short_range.tflite")


class DetectUnavailable(Exception):
    pass


def _detector():
    try:
        import mediapipe as mp  # type: ignore
        from mediapipe.tasks import python as mpt  # type: ignore
        from mediapipe.tasks.python import vision  # type: ignore
    except Exception as exc:  # pragma: no cover - optional install
        raise DetectUnavailable("Webcam detection needs MediaPipe, which isn't installed. Draw the box by hand instead.") from exc
    if not Path(FACE_MODEL).exists():
        raise DetectUnavailable("The face model file is missing (FACE_MODEL). Draw the box by hand instead.")
    opts = vision.FaceDetectorOptions(base_options=mpt.BaseOptions(model_asset_path=FACE_MODEL), min_detection_confidence=0.5)
    return mp, vision.FaceDetector.create_from_options(opts)


def detect(frame_paths: list[Path]) -> dict | None:  # pragma: no cover - needs the optional model
    """Look for faces in each frame and in its four quarters (a webcam face is small in a full frame),
    take the middle result, and grow it into a webcam-sized box in 0-1 coordinates."""
    mp, detector = _detector()
    import numpy as np  # type: ignore
    from PIL import Image  # type: ignore

    found = []
    for p in frame_paths:
        img = Image.open(p).convert("RGB")
        W, H = img.size
        regions = [(0, 0, W, H)] + [(x, y, x + W // 2 + W // 8, y + H // 2 + H // 8) for x in (0, W // 2 - W // 8) for y in (0, H // 2 - H // 8)]
        for (x0, y0, x1, y1) in regions:
            part = img.crop((x0, y0, x1, y1))
            scale = 2 if (x1 - x0) < W else 1
            if scale > 1:
                part = part.resize(((x1 - x0) * scale, (y1 - y0) * scale))
            res = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(part)))
            for d in res.detections or []:
                b = d.bounding_box
                found.append(((x0 + b.origin_x / scale) / W, (y0 + b.origin_y / scale) / H, b.width / scale / W, b.height / scale / H))
    if not found:
        return None
    found.sort(key=lambda b: (round(b[0], 1), round(b[1], 1)))
    x, y, w, h = found[len(found) // 2]
    # A webcam frame is usually about 2.4x the face width and 2.8x its height, centred a little above the face.
    cw, ch = min(1.0, w * 2.4), min(1.0, h * 2.8)
    cx = min(max(0.0, x + w / 2 - cw / 2), 1 - cw)
    cy = min(max(0.0, y + h * 0.45 - ch / 2), 1 - ch)
    return {"x": round(cx, 4), "y": round(cy, 4), "w": round(cw, 4), "h": round(ch, 4)}
