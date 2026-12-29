# ForeverStream auto clips worker. Python standard library plus FFmpeg; captions and webcam finding are optional.
FROM python:3.12-slim

# FFmpeg does all decoding, loudness metering, scene detection and rendering.
# Note: Debian's FFmpeg includes GPL parts (libx264). See README before you sell a product built on this image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

ARG WITH_ML=1
WORKDIR /app
COPY requirements-ml.txt ./
RUN if [ "$WITH_ML" = "1" ]; then \
      pip install --no-cache-dir -r requirements-ml.txt \
      && mkdir -p /models \
      && curl -fsSL -o /models/blaze_face_short_range.tflite \
         https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite ; \
    fi

COPY clipper ./clipper
ENV CLIPPER_DATA_DIR=/data CLIPS_DIR=/clips MEDIA_DIR=/media CLIPPER_PORT=8090 \
    HF_HOME=/data/models PYTHONUNBUFFERED=1
VOLUME ["/data", "/clips"]
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s CMD curl -fs http://127.0.0.1:8090/health || exit 1
CMD ["python", "-m", "clipper"]
