# syntax=docker/dockerfile:1.7
# ==============================================
# KotoFlow AI & Japanese NLP Service (FastAPI + SudachiPy + Gemini + Edge-TTS)
# Build from apps/ai-nlp directory:
#   docker build -t kotoflow-ai-nlp apps/ai-nlp
# ==============================================

FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /build

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY requirements.txt ./
RUN pip install --upgrade pip \
  && pip install --no-cache-dir -r requirements.txt

# ----------------------------------------------
# Stage 2: Minimal production runtime with ffmpeg & non-root appuser
# ----------------------------------------------
FROM python:3.12-slim AS runner

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    APP_ENV=production \
    AI_NLP_PORT=8000 \
    UVICORN_WORKERS=1

# Install ffmpeg (required for Shadowing Studio sentence-level MP3 concatenation)
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

# Create non-root system user
RUN groupadd --system --gid 1001 appuser \
  && useradd --system --uid 1001 --gid appuser --create-home appuser

WORKDIR /app

COPY --from=builder --chown=appuser:appuser /opt/venv /opt/venv
COPY --chown=appuser:appuser app ./app

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD python -c "import os, sys, urllib.request; port = os.getenv('AI_NLP_PORT', '8000'); urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=3); sys.exit(0)"

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${AI_NLP_PORT:-8000} --workers ${UVICORN_WORKERS:-1} --proxy-headers"]
