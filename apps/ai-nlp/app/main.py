import hmac
import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse, StreamingResponse

from app.schemas.ai import (
    AssistantChatRequest,
    AssistantChatResponse,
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
MIN_INTERNAL_API_KEY_LENGTH = 32
MAX_INTERNAL_BODY_BYTES = 2 * 1024 * 1024  # 2 MiB

_DEV_TEST_ENVS = frozenset({"development", "test"})
_INSECURE_KEY_PREFIXES = ("dev-", "change-me", "replace_with_")
_KNOWN_INSECURE_KEYS = frozenset(
    {
        DEFAULT_INTERNAL_API_KEY,
        "secret",
        "kotoflow-secret",
        "internal-api-key",
    }
)

nlp_service: JapaneseNlpService | None = None
ai_tutor_service: AiTutorService | None = None
tts_service: TtsService = TtsService()


def _get_effective_app_env(app_env: str | None = None) -> str:
    """Resolve effective runtime environment.

    - Explicit `APP_ENV` (even empty) is authoritative and fails closed unless it
      is `"development"` or `"test"`.
    - When `APP_ENV` is unset, honors `NODE_ENV` if set, otherwise defaults to
      `"development"` for local non-container execution (Dockerfiles explicitly
      set `ENV APP_ENV=production`).
    """
    if app_env is not None:
        raw = app_env.strip().lower()
        return raw or "production"
    env_var = os.getenv("APP_ENV")
    if env_var is not None:
        raw = env_var.strip().lower()
        return raw or "production"
    node_env = (os.getenv("NODE_ENV") or "").strip().lower()
    if node_env:
        return node_env
    return "development"


def _is_strict_env(app_env: str | None = None) -> bool:
    return _get_effective_app_env(app_env) not in _DEV_TEST_ENVS


def _check_internal_api_key_strength(raw_key: str | None) -> str | None:
    key = (raw_key or "").strip()
    if not key:
        return "is missing or empty"
    if len(key) < MIN_INTERNAL_API_KEY_LENGTH:
        return f"must be at least {MIN_INTERNAL_API_KEY_LENGTH} characters"
    lower = key.lower()
    if (
        hmac.compare_digest(key.encode("utf-8"), DEFAULT_INTERNAL_API_KEY.encode("utf-8"))
        or lower in _KNOWN_INSECURE_KEYS
        or any(lower.startswith(prefix) for prefix in _INSECURE_KEY_PREFIXES)
    ):
        return "uses an insecure default or placeholder value"
    return None


def validate_internal_api_key_config(
    app_env: str | None = None,
    internal_key: str | None = None,
) -> None:
    """Reject missing, short, default, or placeholder INTERNAL_API_KEY outside development/test."""
    env = _get_effective_app_env(app_env)
    if env in _DEV_TEST_ENVS:
        return

    raw_key = internal_key if internal_key is not None else os.getenv("INTERNAL_API_KEY", "")
    issue = _check_internal_api_key_strength(raw_key)
    if issue is not None:
        raise RuntimeError(
            f"INTERNAL_API_KEY {issue} when APP_ENV={env!r}; configure a strong secret (>= {MIN_INTERNAL_API_KEY_LENGTH} chars)"
        )


class _RequestBodyTooLargeError(Exception):
    """Internal signal raised when a streamed request body exceeds MAX_INTERNAL_BODY_BYTES."""


class MaxBodySizeMiddleware:
    """Pure ASGI middleware enforcing max request body size on /internal/* without buffering responses."""

    def __init__(self, app, max_body_bytes: int = MAX_INTERNAL_BODY_BYTES) -> None:
        self.app = app
        self.max_body_bytes = max_body_bytes

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        if not path.startswith("/internal/"):
            await self.app(scope, receive, send)
            return

        for name, value in scope.get("headers", ()):
            if name.lower() == b"content-length":
                try:
                    content_length = int(value.decode("ascii").strip())
                except (UnicodeDecodeError, ValueError):
                    response = JSONResponse(
                        status_code=400,
                        content={"detail": "Invalid Content-Length header"},
                    )
                    await response(scope, receive, send)
                    return
                if content_length < 0:
                    response = JSONResponse(
                        status_code=400,
                        content={"detail": "Invalid Content-Length header"},
                    )
                    await response(scope, receive, send)
                    return
                if content_length > self.max_body_bytes:
                    response = JSONResponse(
                        status_code=413,
                        content={"detail": "Request body too large"},
                    )
                    await response(scope, receive, send)
                    return
                break

        received_bytes = 0
        response_started = False

        async def send_wrapper(message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        async def limited_receive():
            nonlocal received_bytes
            message = await receive()
            if message["type"] == "http.request":
                body = message.get("body", b"")
                received_bytes += len(body)
                if received_bytes > self.max_body_bytes:
                    raise _RequestBodyTooLargeError()
            return message

        try:
            await self.app(scope, limited_receive, send_wrapper)
        except _RequestBodyTooLargeError:
            if not response_started:
                response = JSONResponse(
                    status_code=413,
                    content={"detail": "Request body too large"},
                )
                await response(scope, receive, send)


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
    try:
        yield
    finally:
        if ai_tutor_service is not None:
            await ai_tutor_service.aclose()


def verify_internal_key(x_internal_api_key: str = Header(default="")) -> None:
    if _is_strict_env():
        expected_key = (os.getenv("INTERNAL_API_KEY") or "").strip()
        if _check_internal_api_key_strength(expected_key) is not None:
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


def health():
    ready = nlp_service is not None and ai_tutor_service is not None
    status_code = 200 if ready else 503
    if _is_strict_env():
        payload = {
            "service": "kotoflow-ai-nlp",
            "ready": ready,
            "ai_mode": AiTutorService.get_ai_mode(),
        }
    else:
        payload = {
            "service": "kotoflow-ai-nlp",
            "nlp_engine": "sudachipy-core",
            "ready": ready,
            "ai_mode": AiTutorService.get_ai_mode(),
            "ai_provider": AiTutorService.get_active_provider(),
            "ai_model": AiTutorService.get_active_model(),
            "deepseek_configured": AiTutorService.is_deepseek_configured(),
            "gemini_configured": AiTutorService.is_gemini_configured(),
            "ffmpeg_available": TtsService.is_ffmpeg_available(),
        }
    return JSONResponse(status_code=status_code, content=payload)


def analyze_japanese(req: AnalyzeTextRequest):
    if nlp_service is None:
        raise HTTPException(status_code=503, detail="NLP engine not initialized")
    result = nlp_service.analyze_text(req.text)
    return {
        "target_level": req.target_level,
        **result,
    }


def enrich_japanese_term(req: EnrichTermRequest):
    if nlp_service is None:
        raise HTTPException(status_code=503, detail="NLP engine not initialized")
    return nlp_service.enrich_term(req.text)


async def synthesize_article(req: SynthesizeArticleRequest):
    try:
        return await tts_service.synthesize_article(
            sentences=req.sentences,
            voice=req.voice,
            gap_ms=req.gap_ms,
        )
    except TtsSynthesisError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


async def synthesize_single(req: SynthesizeSingleRequest):
    try:
        return await tts_service.synthesize_single(
            text=req.text,
            voice=req.voice,
        )
    except TtsSynthesisError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


async def ai_roleplay(req: RoleplayRequest):
    if ai_tutor_service is None:
        raise HTTPException(status_code=503, detail="AI Tutor service not initialized")
    return await ai_tutor_service.roleplay(req)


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


async def ai_writing_grade(req: WritingGradeRequest):
    if ai_tutor_service is None:
        raise HTTPException(status_code=503, detail="AI Tutor service not initialized")
    return await ai_tutor_service.grade_writing(req)


async def ai_explain_sentence(req: ExplainSentenceRequest):
    if ai_tutor_service is None:
        raise HTTPException(status_code=503, detail="AI Tutor service not initialized")
    return await ai_tutor_service.explain_sentence(req)


async def ai_assistant_chat(req: AssistantChatRequest):
    if ai_tutor_service is None:
        raise HTTPException(status_code=503, detail="AI Tutor service not initialized")
    return await ai_tutor_service.assistant_chat(req)


def create_app(app_env: str | None = None) -> FastAPI:
    disable_docs = _is_strict_env(app_env)
    application = FastAPI(
        title="KotoFlow AI & Japanese NLP Service",
        version="0.3.0",
        lifespan=lifespan,
        docs_url=None if disable_docs else "/docs",
        redoc_url=None if disable_docs else "/redoc",
        openapi_url=None if disable_docs else "/openapi.json",
    )
    # Register body-size guard inside SecurityHeadersMiddleware so 413/400 also receive security headers
    application.add_middleware(MaxBodySizeMiddleware, max_body_bytes=MAX_INTERNAL_BODY_BYTES)
    application.add_middleware(SecurityHeadersMiddleware)

    internal_deps = [Depends(verify_internal_key)]
    application.add_api_route("/health", health, methods=["GET"])
    application.add_api_route(
        "/internal/nlp/analyze",
        analyze_japanese,
        methods=["POST"],
        response_model=AnalyzeTextResponse,
        dependencies=internal_deps,
    )
    application.add_api_route(
        "/internal/nlp/enrich-term",
        enrich_japanese_term,
        methods=["POST"],
        response_model=EnrichTermResponse,
        dependencies=internal_deps,
    )
    application.add_api_route(
        "/internal/tts/synthesize-article",
        synthesize_article,
        methods=["POST"],
        response_model=SynthesizeArticleResponse,
        dependencies=internal_deps,
    )
    application.add_api_route(
        "/internal/tts/synthesize",
        synthesize_single,
        methods=["POST"],
        response_model=SynthesizeSingleResponse,
        dependencies=internal_deps,
    )
    application.add_api_route(
        "/internal/ai/roleplay",
        ai_roleplay,
        methods=["POST"],
        response_model=RoleplayResponse,
        dependencies=internal_deps,
    )
    application.add_api_route(
        "/internal/ai/roleplay/stream",
        ai_roleplay_stream,
        methods=["POST"],
        dependencies=internal_deps,
    )
    application.add_api_route(
        "/internal/ai/writing/grade",
        ai_writing_grade,
        methods=["POST"],
        response_model=WritingGradeResponse,
        dependencies=internal_deps,
    )
    application.add_api_route(
        "/internal/ai/explain",
        ai_explain_sentence,
        methods=["POST"],
        response_model=ExplainSentenceResponse,
        dependencies=internal_deps,
    )
    application.add_api_route(
        "/internal/ai/assistant/chat",
        ai_assistant_chat,
        methods=["POST"],
        response_model=AssistantChatResponse,
        dependencies=internal_deps,
    )
    return application


app = create_app()
