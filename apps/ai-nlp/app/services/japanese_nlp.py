"""Japanese Morphological Analyzer & Character-level Furigana Aligner (SudachiPy)."""
from __future__ import annotations

import re
from typing import Any

import jaconv
from sudachipy import dictionary, tokenizer

KANJI_RE = re.compile(r"[\u4e00-\u9faf\u3400-\u4dbf々〆ヵヶ]")
NON_KANJI_SPLIT_RE = re.compile(r"([^\u4e00-\u9faf\u3400-\u4dbf々〆ヵヶ]+)")

# Match optional dialogue speaker prefix at start of a line, e.g.:
#   店員：いらっしゃいませ！
#   客：はい、お願いします。
#   田中: こんにちは。
# Guards against URLs (https://...) and clock times (10:30).
SPEAKER_PREFIX_RE = re.compile(
    r"^(?!https?$)([^\s：:。！？、，「」『』（）()]{1,12})(?:：|:\s+)(.+)$"
)
# Also allow ASCII colon without trailing space if speaker is non-numeric and body starts with Japanese/quote
SPEAKER_PREFIX_COMPACT_RE = re.compile(
    r"^(?!https?$)([^\s：:。！？、，「」『』（）()0-9０-９]{1,12}):([\u3040-\u30ff\u4e00-\u9faf「『（].+)$"
)

CLOSING_QUOTES = {"」", "』", "）", ")", '"', "’", "】"}
SENTENCE_END_PUNCT = {"。", "！", "？"}
POST_QUOTE_CONTINUERS = {"と", "っ", "な", "の", "が", "を", "は", "も", "に", "で", "や", "、"}

# Common irregular readings (jukujikun / gikun) to guarantee learner-friendly,
# unambiguous Furigana readings and prevent misalignment.
JUKUJIKUN_READINGS: dict[str, str] = {
    "今日": "きょう",
    "明日": "あした",
    "昨日": "きのう",
    "今朝": "けさ",
    "今年": "ことし",
    "大人": "おとな",
    "一人": "ひとり",
    "二人": "ふたり",
    "お姉さん": "おねえさん",
    "お兄さん": "おにいさん",
    "お母さん": "おかあさん",
    "お父さん": "おとうさん",
    "二十歳": "はたち",
    "二十日": "はつか",
    "時計": "とけい",
    "眼鏡": "めがね",
    "果物": "くだもの",
    "土産": "みやげ",
    "お土産": "おみやげ",
    "田舎": "いなか",
    "梅雨": "つゆ",
    "部屋": "へや",
    "友達": "ともだち",
    "上手": "じょうず",
    "下手": "へた",
    "風邪": "かぜ",
    "笑顔": "えがお",
    "真面目": "まじめ",
    "八百屋": "やおや",
    "相撲": "すもう",
    "紅葉": "もみじ",
    "為替": "かわせ",
    "浴衣": "ゆかた",
    "草履": "ぞうり",
    "真っ赤": "まっか",
    "可愛い": "かわいい",
    "可笑しい": "おかしい",
    "相応しい": "ふさわしい",
    "五月蝿い": "うるさい",
}

POS_MAP = {
    "名詞": "noun",
    "代名詞": "pronoun",
    "動詞": "verb",
    "形容詞": "i-adjective",
    "形状詞": "na-adjective",
    "副詞": "adverb",
    "連体詞": "adnominal",
    "接続詞": "conjunction",
    "感動詞": "interjection",
    "助動詞": "auxiliary",
    "助詞": "particle",
    "接頭辞": "prefix",
    "接尾辞": "suffix",
    "補助記号": "punctuation",
    "記号": "symbol",
}


class JapaneseNlpService:
    def __init__(self) -> None:
        dict_obj = dictionary.Dictionary(dict="core")
        self._tokenizer = dict_obj.tokenizer() if hasattr(dict_obj, "tokenizer") else dict_obj.create()
        self._mode_c = tokenizer.Tokenizer.SplitMode.C

    @staticmethod
    def _has_kanji(text: str) -> bool:
        return bool(KANJI_RE.search(text))

    @classmethod
    def extract_speaker_prefix(cls, line: str) -> tuple[str | None, str]:
        """Extract an optional dialogue speaker prefix (e.g., `店員：...`, `客：...`)."""
        stripped = line.strip()
        if not stripped:
            return None, ""

        match = SPEAKER_PREFIX_RE.match(stripped) or SPEAKER_PREFIX_COMPACT_RE.match(stripped)
        if match:
            speaker = match.group(1).strip()
            body = match.group(2).strip()
            if speaker and body:
                return speaker, body
        return None, stripped

    @classmethod
    def split_sentences(cls, text: str) -> list[tuple[str | None, str]]:
        """Split multi-sentence passages and dialogue lines into `(speaker, sentence_text)` pairs."""
        normalized = text.replace("\r\n", "\n").replace("\r", "\n")
        results: list[tuple[str | None, str]] = []

        for raw_line in normalized.split("\n"):
            line = raw_line.strip()
            if not line:
                continue

            speaker, body = cls.extract_speaker_prefix(line)
            for sent in cls._split_line_sentences(body):
                results.append((speaker, sent))

        return results

    @classmethod
    def _split_line_sentences(cls, line: str) -> list[str]:
        """Split a single line on Japanese terminal punctuation while respecting quotation marks."""
        sentences: list[str] = []
        buf: list[str] = []
        quote_depth = 0
        n = len(line)
        i = 0

        while i < n:
            ch = line[i]
            buf.append(ch)

            if ch in ("「", "『"):
                quote_depth += 1
            elif ch in ("」", "』"):
                quote_depth = max(0, quote_depth - 1)

            if ch in SENTENCE_END_PUNCT:
                # Consume any consecutive terminal punctuation (e.g. ！？)
                while i + 1 < n and line[i + 1] in SENTENCE_END_PUNCT:
                    i += 1
                    buf.append(line[i])

                # Consume immediately following closing quotes/brackets
                closed_quote = False
                while i + 1 < n and line[i + 1] in CLOSING_QUOTES:
                    i += 1
                    c = line[i]
                    buf.append(c)
                    if c in ("」", "』"):
                        quote_depth = max(0, quote_depth - 1)
                        closed_quote = True

                next_char = line[i + 1] if i + 1 < n else ""
                # Do not split inside an unclosed quotation, nor right before `と言った`
                if quote_depth == 0 and not (closed_quote and next_char in POST_QUOTE_CONTINUERS):
                    piece = "".join(buf).strip()
                    if piece:
                        sentences.append(piece)
                    buf = []

            i += 1

        tail = "".join(buf).strip()
        if tail:
            sentences.append(tail)

        return sentences

    @classmethod
    def resolve_reading(cls, surface: str, reading_hira: str) -> str:
        """Apply jukujikun exception table and normalize reading to hiragana."""
        if surface in JUKUJIKUN_READINGS:
            return JUKUJIKUN_READINGS[surface]
        return jaconv.kata2hira(reading_hira) if reading_hira else ""

    @classmethod
    def align_furigana(cls, surface: str, reading_hira: str) -> list[dict[str, str | None]]:
        """Align hiragana reading to kanji spans only (strips matching okurigana)."""
        if not surface or not cls._has_kanji(surface):
            return [{"text": surface, "furigana": None}]

        reading_hira = cls.resolve_reading(surface, reading_hira)
        if not reading_hira:
            return [{"text": surface, "furigana": None}]

        surface_hira = jaconv.kata2hira(surface)

        # Strip common leading kana prefix
        prefix_len = 0
        while (
            prefix_len < len(surface)
            and prefix_len < len(reading_hira)
            and not cls._has_kanji(surface[prefix_len])
            and surface_hira[prefix_len] == reading_hira[prefix_len]
        ):
            prefix_len += 1

        # Strip common trailing okurigana suffix
        suffix_len = 0
        while (
            suffix_len < len(surface) - prefix_len
            and suffix_len < len(reading_hira) - prefix_len
            and not cls._has_kanji(surface[len(surface) - 1 - suffix_len])
            and surface_hira[len(surface) - 1 - suffix_len]
            == reading_hira[len(reading_hira) - 1 - suffix_len]
        ):
            suffix_len += 1

        segments: list[dict[str, str | None]] = []
        if prefix_len > 0:
            segments.append({"text": surface[:prefix_len], "furigana": None})

        core_surface = surface[prefix_len : len(surface) - suffix_len if suffix_len else len(surface)]
        core_reading = reading_hira[
            prefix_len : len(reading_hira) - suffix_len if suffix_len else len(reading_hira)
        ]

        if core_surface:
            # Handle jukujikun pure-kanji compounds as atomic blocks so irregular
            # multi-kanji readings (e.g. 今日->きょう, 大人->おとな) never split awkwardly.
            if surface in JUKUJIKUN_READINGS and not NON_KANJI_SPLIT_RE.search(core_surface):
                segments.append({"text": core_surface, "furigana": core_reading or None})
            else:
                # Handle alternating kanji-kana-kanji patterns (e.g., 取り組み -> 取[と]り組[く]み)
                parts = [p for p in NON_KANJI_SPLIT_RE.split(core_surface) if p]
                if len(parts) > 1:
                    pattern_chunks = []
                    for p in parts:
                        if cls._has_kanji(p):
                            pattern_chunks.append("(.+?)")
                        else:
                            pattern_chunks.append(re.escape(jaconv.kata2hira(p)))
                    match = re.fullmatch("".join(pattern_chunks), core_reading)
                    if match:
                        g_idx = 1
                        for p in parts:
                            if cls._has_kanji(p):
                                segments.append({"text": p, "furigana": match.group(g_idx)})
                                g_idx += 1
                            else:
                                segments.append({"text": p, "furigana": None})
                    else:
                        segments.append({"text": core_surface, "furigana": core_reading or None})
                else:
                    segments.append({"text": core_surface, "furigana": core_reading or None})

        if suffix_len > 0:
            segments.append({"text": surface[len(surface) - suffix_len :], "furigana": None})

        return segments

    def analyze_text(self, text: str) -> dict[str, Any]:
        segmented = self.split_sentences(text)
        sentences_out: list[dict[str, Any]] = []
        total_words = 0

        for idx, (speaker, sentence) in enumerate(segmented):
            morphemes = self._tokenizer.tokenize(sentence, self._mode_c)
            tokens_out: list[dict[str, Any]] = []
            for m in morphemes:
                surface = m.surface()
                pos_jp = m.part_of_speech()[0]
                pos_en = POS_MAP.get(pos_jp, "other")
                raw_reading = jaconv.kata2hira(m.reading_form())
                reading_hira = self.resolve_reading(surface, raw_reading)
                ruby_segments = self.align_furigana(surface, reading_hira)

                if pos_en not in ("punctuation", "symbol"):
                    total_words += 1

                tokens_out.append(
                    {
                        "surface": surface,
                        "lemma": m.dictionary_form(),
                        "reading": reading_hira,
                        "pos": pos_en,
                        "jlpt_level": None,
                        "ruby_segments": ruby_segments,
                    }
                )

            sentences_out.append(
                {
                    "index": idx,
                    "text": sentence,
                    "speaker": speaker,
                    "start_ms": None,
                    "end_ms": None,
                    "tokens": tokens_out,
                }
            )

        return {"sentences": sentences_out, "word_count": total_words}
