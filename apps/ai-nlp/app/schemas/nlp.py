from typing import Literal, Optional
from pydantic import BaseModel, Field


JlptLevel = Literal["N5", "N4", "N3", "N2"]


class RubySegment(BaseModel):
    text: str
    furigana: Optional[str] = None


class AnalyzedToken(BaseModel):
    surface: str
    lemma: str
    reading: str
    pos: str
    jlpt_level: Optional[str] = None
    ruby_segments: list[RubySegment]


class AnalyzedSentence(BaseModel):
    index: int
    text: str
    speaker: Optional[str] = None
    start_ms: Optional[int] = None
    end_ms: Optional[int] = None
    tokens: list[AnalyzedToken]


class AnalyzeTextRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    target_level: JlptLevel = "N5"


class AnalyzeTextResponse(BaseModel):
    target_level: JlptLevel = "N5"
    sentences: list[AnalyzedSentence]
    word_count: int


class EnrichTermRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=200)


class EnrichTermToken(BaseModel):
    surface: str
    lemma: str
    reading: str
    pos: str


class EnrichTermResponse(BaseModel):
    surface: str
    lemma: str
    reading: str
    surface_reading: str
    pos: str
    ruby_segments: list[RubySegment]
    tokens: list[EnrichTermToken]
