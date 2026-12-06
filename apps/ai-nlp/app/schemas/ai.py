"""Pydantic schemas for Sprint 6 AI Tutor endpoints."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.schemas.nlp import AnalyzedToken, JlptLevel

AiMode = Literal["live", "demo_mock"]
AiProvider = Literal["deepseek", "gemini", "demo_mock"]
RoleplayRole = Literal["user", "assistant"]
SuggestedReplyTone = Literal["basic", "polite", "advanced"]
AssistantPageType = Literal["exam_taking", "exam_review", "lesson", "reading", "general"]
AssistantAiMode = Literal["live", "demo"]
WritingDiffCategory = Literal[
    "particle",
    "conjugation",
    "vocab",
    "keigo",
    "naturalness",
    "orthography",
]


class TokenUsage(BaseModel):
    input_tokens: int = Field(default=0, ge=0)
    output_tokens: int = Field(default=0, ge=0)


class RoleplayMessageItem(BaseModel):
    role: RoleplayRole
    content: str = Field(..., min_length=1, max_length=2000)

    @field_validator("content")
    @classmethod
    def validate_non_empty_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("content must be a non-empty string")
        return cleaned


class RoleplayRequest(BaseModel):
    scenario_code: str = Field(..., min_length=1, max_length=64)
    scenario_title: str = Field(..., min_length=1, max_length=160)
    persona: str = Field(..., min_length=1, max_length=200)
    scenario_context: Optional[str] = Field(default=None, max_length=2000)
    jlpt_level: JlptLevel = "N4"
    history: list[RoleplayMessageItem] = Field(default_factory=list, max_length=20)
    user_message: str = Field(..., min_length=1, max_length=1000)

    @field_validator("scenario_code", "scenario_title", "persona", "user_message")
    @classmethod
    def validate_non_empty_strings(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field must be a non-empty string")
        return cleaned

    @field_validator("scenario_context")
    @classmethod
    def normalize_optional_scenario_context(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class SuggestedReplyItem(BaseModel):
    tone: SuggestedReplyTone
    tone_label_vi: str
    jp: str
    reading: str
    vi: str


class RoleplayResponse(BaseModel):
    reply_jp: str
    reply_vi: str
    tokens_json: list[AnalyzedToken]
    suggested_replies: list[SuggestedReplyItem] = Field(..., min_length=3, max_length=3)
    mode: AiMode
    usage: TokenUsage


class WritingGradeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    jlpt_level: JlptLevel = "N4"
    topic: Optional[str] = Field(default=None, max_length=200)

    @field_validator("text")
    @classmethod
    def validate_non_empty_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("text must be a non-empty string")
        return cleaned

    @field_validator("topic")
    @classmethod
    def normalize_optional_topic(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class WritingDiffItem(BaseModel):
    original: str
    corrected: str
    reason_vi: str
    category: WritingDiffCategory


class WritingGradeResponse(BaseModel):
    original_text: str
    corrected_text: str
    score: int = Field(..., ge=0, le=100)
    diffs: list[WritingDiffItem]
    overall_feedback_vi: str
    tokens_json: list[AnalyzedToken]
    mode: AiMode
    usage: TokenUsage


class ExplainSentenceRequest(BaseModel):
    sentence: str = Field(..., min_length=1, max_length=500)
    jlpt_level: JlptLevel = "N4"
    context: Optional[str] = Field(default=None, max_length=500)

    @field_validator("sentence")
    @classmethod
    def validate_non_empty_sentence(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("sentence must be a non-empty string")
        return cleaned

    @field_validator("context")
    @classmethod
    def normalize_optional_context(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ExplainGrammarItem(BaseModel):
    pattern: str
    meaning_vi: str
    role_vi: str


class ExplainSentenceResponse(BaseModel):
    sentence: str
    translation_vi: str
    grammar_points: list[ExplainGrammarItem]
    nuance_vi: str
    tokens_json: list[AnalyzedToken]
    mode: AiMode
    usage: TokenUsage


class AssistantOption(BaseModel):
    key: str = Field(..., min_length=1, max_length=16)
    text: str = Field(..., min_length=1, max_length=600)

    @field_validator("key", "text")
    @classmethod
    def validate_non_empty_option_fields(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Option key and text must be non-empty")
        return cleaned


class AssistantContext(BaseModel):
    page_type: AssistantPageType = "general"
    title: Optional[str] = Field(default=None, max_length=240)
    level: Optional[JlptLevel] = None
    section_name: Optional[str] = Field(default=None, max_length=180)
    question_number: Optional[int] = Field(default=None, ge=1, le=500)
    question_prompt: Optional[str] = Field(default=None, max_length=2000)
    passage: Optional[str] = Field(default=None, max_length=6000)
    options: Optional[list[AssistantOption]] = Field(default=None, max_length=8)
    user_answer: Optional[str] = Field(default=None, max_length=120)
    correct_answer: Optional[str] = Field(default=None, max_length=120)
    spoiler_safe: Optional[bool] = None

    @field_validator(
        "title",
        "section_name",
        "question_prompt",
        "passage",
        "user_answer",
        "correct_answer",
    )
    @classmethod
    def normalize_optional_context_strings(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class AssistantHistoryMessage(BaseModel):
    role: RoleplayRole
    content: str = Field(..., min_length=1, max_length=2000)

    @field_validator("content")
    @classmethod
    def validate_non_empty_history_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("history content must be non-empty")
        return cleaned


class AssistantChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=1500)
    level: Optional[JlptLevel] = None
    history: list[AssistantHistoryMessage] = Field(default_factory=list, max_length=12)
    context: Optional[AssistantContext] = None

    @field_validator("message")
    @classmethod
    def validate_non_empty_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("message must be a non-empty string")
        return cleaned


class AssistantChatResponse(BaseModel):
    reply: str
    suggestions: list[str] = Field(default_factory=list, max_length=4)
    spoiler_protected: bool
    ai_mode: AssistantAiMode
    provider: str = "demo"
    usage: TokenUsage = Field(default_factory=TokenUsage)
