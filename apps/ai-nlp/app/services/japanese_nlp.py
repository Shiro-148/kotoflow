"""Japanese Morphological Analyzer & Character-level Furigana Aligner (SudachiPy)."""
from __future__ import annotations

import re
import threading
from typing import Any

import jaconv
from sudachipy import dictionary, tokenizer

KANJI_RE = re.compile(r"[\u4e00-\u9faf\u3400-\u4dbf々〆ヵヶ]")
NON_KANJI_SPLIT_RE = re.compile(r"([^\u4e00-\u9faf\u3400-\u4dbf々〆ヵヶ]+)")
JAPANESE_CHAR_RE = re.compile(
    r"[\u3041-\u3096\u309d-\u309f\u30a1-\u30fa\u30fd-\u30ff\u4e00-\u9faf\u3400-\u4dbf々〆ヵヶ]"
)
TERM_WRAPPER_BRACKETS_RE = re.compile(r"[【】「」『』（）()［］\[\]]")
TERM_EDGE_PUNCT_RE = re.compile(r"^[、。,.!?！？・\s\u3000]+|[、。,.!?！？・\s\u3000]+$")
WHITESPACE_RUN_RE = re.compile(r"\s+")

ASPECTUAL_SUBSIDIARY_VERBS = frozenset({"いる", "おる"})
INFLECTION_PARTICLE_SUBPOS = frozenset({"接続助詞", "係助詞", "副助詞"})
COMPOUND_STEM_POS = frozenset({"名詞", "動詞", "形容詞", "形状詞", "接頭辞", "接尾辞"})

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
        self._dictionary = dictionary.Dictionary(dict="core")
        self._local = threading.local()
        self._mode_c = tokenizer.Tokenizer.SplitMode.C
        # Warm up a tokenizer on the initializing thread so dictionary errors fail fast.
        self._get_tokenizer()

    def _get_tokenizer(self) -> Any:
        """Return a thread-local SudachiPy Tokenizer backed by the shared read-only dictionary."""
        tok = getattr(self._local, "tokenizer", None)
        if tok is None:
            tok = (
                self._dictionary.tokenizer()
                if hasattr(self._dictionary, "tokenizer")
                else self._dictionary.create()
            )
            self._local.tokenizer = tok
        return tok

    @staticmethod
    def _has_kanji(text: str) -> bool:
        return bool(KANJI_RE.search(text))

    @staticmethod
    def _has_japanese(text: str) -> bool:
        return bool(JAPANESE_CHAR_RE.search(text))

    @staticmethod
    def normalize_term(text: str) -> str:
        """Trim whitespace and strip Japanese/ASCII wrapper brackets and edge punctuation."""
        if not text:
            return ""
        cleaned = TERM_WRAPPER_BRACKETS_RE.sub("", text)
        cleaned = WHITESPACE_RUN_RE.sub(" ", cleaned)
        cleaned = TERM_EDGE_PUNCT_RE.sub("", cleaned).strip()
        return cleaned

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

        tok = self._get_tokenizer()
        for idx, (speaker, sentence) in enumerate(segmented):
            morphemes = tok.tokenize(sentence, self._mode_c)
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

    def _morpheme_reading(self, morpheme: Any) -> str:
        """Return a clean Hiragana reading for a single SudachiPy morpheme."""
        surface = morpheme.surface()
        pos0 = morpheme.part_of_speech()[0]
        if pos0 == "空白" or surface.isspace():
            return ""

        raw_kata = morpheme.reading_form()
        if pos0 in ("補助記号", "記号") and (not raw_kata or raw_kata == "キゴウ"):
            return ""

        raw_hira = jaconv.kata2hira(raw_kata) if raw_kata else ""
        resolved = self.resolve_reading(surface, raw_hira)
        if not resolved and not self._has_kanji(surface):
            return jaconv.kata2hira(surface)
        return resolved

    @staticmethod
    def _is_inflection_tail(morphemes: list[Any], start_idx: int) -> bool:
        """Return True when morphemes[start_idx:] are solely inflectional/aspectual auxiliaries."""
        if start_idx >= len(morphemes):
            return False

        for idx in range(start_idx, len(morphemes)):
            m = morphemes[idx]
            pos = m.part_of_speech()
            pos0 = pos[0]
            pos1 = pos[1] if len(pos) > 1 else "*"

            if pos0 == "助動詞":
                continue

            if pos0 == "助詞":
                if pos1 in INFLECTION_PARTICLE_SUBPOS:
                    continue
                # Allow 格助詞 `に` after an auxiliary such as `〜ずに`
                if pos1 == "格助詞" and m.surface() == "に" and idx > start_idx:
                    continue
                return False

            if pos0 == "形容詞" and pos1 == "非自立可能" and m.dictionary_form() == "ない":
                continue

            if (
                pos0 == "動詞"
                and pos1 == "非自立可能"
                and m.dictionary_form() in ASPECTUAL_SUBSIDIARY_VERBS
                and idx > 0
                and morphemes[idx - 1].part_of_speech()[0] == "助詞"
                and morphemes[idx - 1].surface() in ("て", "で")
            ):
                continue

            return False

        return True

    @classmethod
    def _resolve_canonical_lemma(
        cls, surface: str, morphemes: list[Any]
    ) -> tuple[str, str]:
        """Derive the canonical dictionary lemma and top-level English POS for a term."""
        if not morphemes:
            return surface, ""

        if len(morphemes) == 1:
            head = morphemes[0]
            pos0 = head.part_of_speech()[0]
            return head.dictionary_form(), POS_MAP.get(pos0, "other")

        head = morphemes[0]
        head_pos = head.part_of_speech()
        head_pos0 = head_pos[0]
        head_pos2 = head_pos[2] if len(head_pos) > 2 else "*"

        is_verb_or_i_adj = head_pos0 in ("動詞", "形容詞")
        is_na_adj = head_pos0 == "形状詞" or (
            head_pos0 == "名詞" and head_pos2 == "形状詞可能"
        )

        # Case 1: Single predicate head + inflectional/aspectual tail
        # e.g. 申し込んだ -> 申し込む, 取り組んでいる -> 取り組む, 美しくなかった -> 美しい, 乱れて -> 乱れる
        if is_verb_or_i_adj and cls._is_inflection_tail(morphemes, 1):
            return head.dictionary_form(), POS_MAP.get(head_pos0, "other")

        if is_na_adj:
            # Preserve adverbial `<na-adj> + に` forms such as 非常に / 急に / 確かに
            if len(morphemes) == 2 and morphemes[1].surface() == "に":
                return surface, "adverb"
            if (
                morphemes[1].part_of_speech()[0] == "助動詞"
                and cls._is_inflection_tail(morphemes, 1)
            ):
                return head.dictionary_form(), "na-adjective"

        # Case 2: Compound stem (no internal particles) ending in an inflected verb/adj suffix
        # e.g. 導入しました -> 導入する, 参加している -> 参加する, 読みやすかった -> 読みやすい, 走り出した -> 走り出す
        for idx in range(len(morphemes) - 1, 0, -1):
            m = morphemes[idx]
            pos = m.part_of_speech()
            pos0 = pos[0]
            pos1 = pos[1] if len(pos) > 1 else "*"

            is_compound_verb_suffix = pos0 == "動詞" and pos1 == "非自立可能"
            is_derivational_pred_suffix = pos0 == "接尾辞" and pos1 in (
                "形容詞的",
                "動詞的",
            )
            if not (is_compound_verb_suffix or is_derivational_pred_suffix):
                continue

            prefix_tokens = morphemes[:idx]
            if not all(
                t.part_of_speech()[0] in COMPOUND_STEM_POS for t in prefix_tokens
            ):
                continue

            if idx == len(morphemes) - 1 or cls._is_inflection_tail(morphemes, idx + 1):
                lemma = "".join(t.surface() for t in prefix_tokens) + m.dictionary_form()
                out_pos = "i-adjective" if pos1 == "形容詞的" else "verb"
                return lemma, out_pos

        # Case 3: Noun compounds / prefix+word / nominalized derivations / multi-word phrases
        has_particle_or_aux = any(
            m.part_of_speech()[0] in ("助詞", "助動詞") for m in morphemes
        )
        if not has_particle_or_aux:
            last_pos = morphemes[-1].part_of_speech()
            last_pos0 = last_pos[0]
            last_pos1 = last_pos[1] if len(last_pos) > 1 else "*"
            if last_pos0 == "接尾辞" and last_pos1 == "名詞的":
                return surface, "noun"
            if all(
                m.part_of_speech()[0] in ("名詞", "接頭辞", "接尾辞") for m in morphemes
            ):
                return surface, "noun"
            if all(m.part_of_speech()[0] == "接頭辞" for m in morphemes[:-1]):
                return surface, POS_MAP.get(last_pos0, "other")

        return surface, "phrase"

    def enrich_term(self, text: str) -> dict[str, Any]:
        """Extract canonical dictionary lemma, exact lemma reading, surface reading, POS, ruby segments, and tokens."""
        surface = self.normalize_term(text)
        if not surface or not self._has_japanese(surface):
            return {
                "surface": surface,
                "lemma": surface,
                "reading": "",
                "surface_reading": "",
                "pos": "",
                "ruby_segments": [],
                "tokens": [],
            }

        # Pass 1: Analyze normalized surface
        tok = self._get_tokenizer()
        raw_morphemes = list(tok.tokenize(surface, self._mode_c))
        morphemes = [
            m
            for m in raw_morphemes
            if m.part_of_speech()[0] != "空白" and not m.surface().isspace()
        ]

        tokens_out: list[dict[str, str]] = []
        surface_reading_parts: list[str] = []
        for m in morphemes:
            tok_surface = m.surface()
            tok_pos_en = POS_MAP.get(m.part_of_speech()[0], "other")
            tok_reading = self._morpheme_reading(m)
            surface_reading_parts.append(tok_reading)
            tokens_out.append(
                {
                    "surface": tok_surface,
                    "lemma": m.dictionary_form(),
                    "reading": tok_reading,
                    "pos": tok_pos_en,
                }
            )

        if surface in JUKUJIKUN_READINGS:
            surface_reading = JUKUJIKUN_READINGS[surface]
        else:
            surface_reading = "".join(surface_reading_parts)

        lemma, pos = self._resolve_canonical_lemma(surface, morphemes)

        # Pass 2: Tokenize canonical lemma so `reading` and `ruby_segments` match `lemma` exactly
        if lemma in JUKUJIKUN_READINGS:
            lemma_reading = JUKUJIKUN_READINGS[lemma]
            ruby_segments = self.align_furigana(lemma, lemma_reading)
        else:
            lemma_morphemes = list(tok.tokenize(lemma, self._mode_c))
            lemma_reading_parts: list[str] = []
            ruby_segments = []
            for lm in lemma_morphemes:
                lm_surface = lm.surface()
                lm_reading = self._morpheme_reading(lm)
                if lm_reading:
                    lemma_reading_parts.append(lm_reading)
                if lm_surface.isspace() or not self._has_kanji(lm_surface):
                    ruby_segments.append({"text": lm_surface, "furigana": None})
                else:
                    ruby_segments.extend(self.align_furigana(lm_surface, lm_reading))
            lemma_reading = "".join(lemma_reading_parts)

        return {
            "surface": surface,
            "lemma": lemma,
            "reading": lemma_reading,
            "surface_reading": surface_reading,
            "pos": pos,
            "ruby_segments": ruby_segments,
            "tokens": tokens_out,
        }
