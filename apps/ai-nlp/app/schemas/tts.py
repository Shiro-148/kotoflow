from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator

VOICE_NAME_PATTERN = r"^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9]+Neural$"
MAX_ARTICLE_SENTENCES = 100
MAX_SENTENCE_CHARS = 500
MAX_ARTICLE_TOTAL_CHARS = 10_000

ArticleSentence = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_SENTENCE_CHARS),
]


class SynthesizeArticleRequest(BaseModel):
    sentences: list[ArticleSentence] = Field(
        ...,
        min_length=1,
        max_length=MAX_ARTICLE_SENTENCES,
    )
    voice: str = Field(
        default="ja-JP-NanamiNeural",
        min_length=1,
        max_length=100,
        pattern=VOICE_NAME_PATTERN,
    )
    gap_ms: int = Field(default=350, ge=0, le=3000)

    @model_validator(mode="after")
    def validate_total_characters(self) -> "SynthesizeArticleRequest":
        total_chars = sum(len(s) for s in self.sentences)
        if total_chars > MAX_ARTICLE_TOTAL_CHARS:
            raise ValueError(
                f"Total characters across sentences must not exceed {MAX_ARTICLE_TOTAL_CHARS}"
            )
        return self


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
    voice: str = Field(
        default="ja-JP-NanamiNeural",
        min_length=1,
        max_length=100,
        pattern=VOICE_NAME_PATTERN,
    )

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
