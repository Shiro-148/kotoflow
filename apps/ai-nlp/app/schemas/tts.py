from pydantic import BaseModel, Field, field_validator


class SynthesizeArticleRequest(BaseModel):
    sentences: list[str] = Field(..., min_length=1, max_length=100)
    voice: str = Field(default="ja-JP-NanamiNeural", min_length=1, max_length=100)
    gap_ms: int = Field(default=350, ge=0, le=3000)

    @field_validator("sentences")
    @classmethod
    def validate_non_empty_sentences(cls, value: list[str]) -> list[str]:
        cleaned = [s.strip() for s in value]
        if any(not s for s in cleaned):
            raise ValueError("All sentences must be non-empty strings")
        return cleaned


class SentenceTimestamp(BaseModel):
    index: int
    start_ms: int
    end_ms: int


class SynthesizeArticleResponse(BaseModel):
    audio_bytes_base64: str
    total_duration_ms: int
    timestamps: list[SentenceTimestamp]


class SynthesizeSingleRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)
    voice: str = Field(default="ja-JP-NanamiNeural", min_length=1, max_length=100)

    @field_validator("text")
    @classmethod
    def validate_non_empty_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("text must be a non-empty string")
        return cleaned


class SynthesizeSingleResponse(BaseModel):
    audio_bytes_base64: str
    duration_ms: int
