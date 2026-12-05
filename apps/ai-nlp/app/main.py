import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException

from app.schemas.nlp import (
    AnalyzeTextRequest,
    AnalyzeTextResponse,
    EnrichTermRequest,
    EnrichTermResponse,
)
from app.schemas.tts import (
    SynthesizeArticleRequest,
    SynthesizeArticleResponse,
    SynthesizeSingleRequest,
    SynthesizeSingleResponse,
)
from app.services.japanese_nlp import JapaneseNlpService
from app.services.tts_service import TtsService, TtsSynthesisError

load_dotenv()

INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "dev-internal-shared-secret")
nlp_service: JapaneseNlpService | None = None
tts_service: TtsService = TtsService()


@asynccontextmanager
async def lifespan(_: FastAPI):
    global nlp_service
    nlp_service = JapaneseNlpService()
    yield


app = FastAPI(
    title="KotoFlow AI & Japanese NLP Service",
    version="0.2.0",
    lifespan=lifespan,
)


def verify_internal_key(x_internal_api_key: str = Header(default="")):
    if x_internal_api_key != INTERNAL_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid internal API key")


@app.get("/health")
def health():
    return {
        "service": "kotoflow-ai-nlp",
        "nlp_engine": "sudachipy-core",
        "ready": nlp_service is not None,
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY")),
        "ffmpeg_available": TtsService.is_ffmpeg_available(),
    }


@app.post(
    "/internal/nlp/analyze",
    response_model=AnalyzeTextResponse,
    dependencies=[Depends(verify_internal_key)],
)
def analyze_japanese(req: AnalyzeTextRequest):
    if nlp_service is None:
        raise HTTPException(status_code=503, detail="NLP engine not initialized")
    result = nlp_service.analyze_text(req.text)
    return {
        "target_level": req.target_level,
        **result,
    }


@app.post(
    "/internal/nlp/enrich-term",
    response_model=EnrichTermResponse,
    dependencies=[Depends(verify_internal_key)],
)
def enrich_japanese_term(req: EnrichTermRequest):
    if nlp_service is None:
        raise HTTPException(status_code=503, detail="NLP engine not initialized")
    return nlp_service.enrich_term(req.text)


@app.post(
    "/internal/tts/synthesize-article",
    response_model=SynthesizeArticleResponse,
    dependencies=[Depends(verify_internal_key)],
)
async def synthesize_article(req: SynthesizeArticleRequest):
    try:
        return await tts_service.synthesize_article(
            sentences=req.sentences,
            voice=req.voice,
            gap_ms=req.gap_ms,
        )
    except TtsSynthesisError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@app.post(
    "/internal/tts/synthesize",
    response_model=SynthesizeSingleResponse,
    dependencies=[Depends(verify_internal_key)],
)
async def synthesize_single(req: SynthesizeSingleRequest):
    try:
        return await tts_service.synthesize_single(
            text=req.text,
            voice=req.voice,
        )
    except TtsSynthesisError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
