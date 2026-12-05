import hmac
import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse

from app.schemas.ai import (
    ExplainSentenceRequest,
    ExplainSentenceResponse,
    RoleplayRequest,
    RoleplayResponse,
    WritingGradeRequest,
    WritingGradeResponse,
)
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
from app.services.ai_tutor import AiTutorService
from app.services.japanese_nlp import JapaneseNlpService
from app.services.tts_service import TtsService, TtsSynthesisError

load_dotenv(Path(__file__).resolve().parents[1] / ".env", override=False)

DEFAULT_INTERNAL_API_KEY = "dev-internal-shared-secret"
INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", DEFAULT_INTERNAL_API_KEY)

nlp_service: JapaneseNlpService | None = None
ai_tutor_service: AiTutorService | None = None
tts_service: TtsService = TtsService()


def validate_internal_api_key_config(
    app_env: str | None = None,
    internal_key: str | None = None,
) -> None:
    """Reject missing or default INTERNAL_API_KEY when APP_ENV=production."""
    env = (app_env if app_env is not None else os.getenv("APP_ENV", "development")).strip().lower()
    if env != "production":
        return

    raw_key = internal_key if internal_key is not None else os.getenv("INTERNAL_API_KEY", "")
    key = (raw_key or "").strip()
    if not key or hmac.compare_digest(key.encode("utf-8"), DEFAULT_INTERNAL_API_KEY.encode("utf-8")):
        raise RuntimeError(
            "INTERNAL_API_KEY must be configured with a non-default secret when APP_ENV=production"
        )


class SecurityHeadersMiddleware:
    """Lightweight ASGI middleware adding standard security headers without buffering streams."""

    _HEADERS: tuple[tuple[bytes, bytes], ...] = (
        (b"x-content-type-options", b"nosniff"),
        (b"x-frame-options", b"DENY"),
        (b"referrer-policy", b"strict-origin-when-cross-origin"),
    )

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_security_headers(message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                existing = {name.lower() for name, _ in headers}
                for header_name, header_value in self._HEADERS:
                    if header_name not in existing:
                        headers.append((header_name, header_value))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_security_headers)


@asynccontextmanager
async def lifespan(_: FastAPI):
    global nlp_service, ai_tutor_service
    validate_internal_api_key_config()
    nlp_service = JapaneseNlpService()
    ai_tutor_service = AiTutorService(nlp_service)
    yield


app = FastAPI(
    title="KotoFlow AI & Japanese NLP Service",
    version="0.3.0",
    lifespan=lifespan,
)
app.add_middleware(SecurityHeadersMiddleware)


def verify_internal_key(x_internal_api_key: str = Header(default="")) -> None:
    app_env = os.getenv("APP_ENV", "development").strip().lower()
    if app_env == "production":
        expected_key = (os.getenv("INTERNAL_API_KEY") or "").strip()
        if not expected_key or hmac.compare_digest(
            expected_key.encode("utf-8"),
            DEFAULT_INTERNAL_API_KEY.encode("utf-8"),
        ):
            raise HTTPException(
                status_code=503,
                detail="Internal API key is not securely configured for production",
            )
    else:
        expected_key = (os.getenv("INTERNAL_API_KEY") or INTERNAL_API_KEY).strip()

    provided = (x_internal_api_key or "").strip()
    if not provided or not expected_key or not hmac.compare_digest(
        provided.encode("utf-8"),
        expected_key.encode("utf-8"),
    ):
        raise HTTPException(status_code=401, detail="Invalid internal API key")


@app.get("/health")
def health():
    return {
        "service": "kotoflow-ai-nlp",
        "nlp_engine": "sudachipy-core",
        "ready": nlp_service is not None and ai_tutor_service is not None,
        "ai_mode": AiTutorService.get_ai_mode(),
        "ai_provider": AiTutorService.get_active_provider(),
        "ai_model": AiTutorService.get_active_model(),
        "deepseek_configured": AiTutorService.is_deepseek_configured(),
        "gemini_configured": AiTutorService.is_gemini_configured(),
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


@app.post(
    "/internal/ai/roleplay",
    response_model=RoleplayResponse,
    dependencies=[Depends(verify_internal_key)],
)
async def ai_roleplay(req: RoleplayRequest):
    if ai_tutor_service is None:
        raise HTTPException(status_code=503, detail="AI Tutor service not initialized")
    return await ai_tutor_service.roleplay(req)


@app.post(
    "/internal/ai/roleplay/stream",
    dependencies=[Depends(verify_internal_key)],
)
async def ai_roleplay_stream(req: RoleplayRequest):
    if ai_tutor_service is None:
        raise HTTPException(status_code=503, detail="AI Tutor service not initialized")
    return StreamingResponse(
        ai_tutor_service.stream_roleplay(req),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post(
    "/internal/ai/writing/grade",
    response_model=WritingGradeResponse,
    dependencies=[Depends(verify_internal_key)],
)
async def ai_writing_grade(req: WritingGradeRequest):
    if ai_tutor_service is None:
        raise HTTPException(status_code=503, detail="AI Tutor service not initialized")
    return await ai_tutor_service.grade_writing(req)


@app.post(
    "/internal/ai/explain",
    response_model=ExplainSentenceResponse,
    dependencies=[Depends(verify_internal_key)],
)
async def ai_explain_sentence(req: ExplainSentenceRequest):
    if ai_tutor_service is None:
        raise HTTPException(status_code=503, detail="AI Tutor service not initialized")
    return await ai_tutor_service.explain_sentence(req)
