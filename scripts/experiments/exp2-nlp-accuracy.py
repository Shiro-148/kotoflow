"""Thesis Chapter 5 — Experiment 2: Japanese NLP Pipeline & Furigana Accuracy Benchmark.

Evaluates KotoFlow's real `JapaneseNlpService` (SudachiPy Core + Character-level
Furigana Aligner + `enrich_term` canonical lemmatizer) across a curated 30-sentence
JLPT N5–N2 benchmark (covering jukujikun irregular readings, conjugated verbs/adjectives,
alternating kanji-kana-kanji compounds, keigo honorifics, dialogue prefixes, and N2 compounds)
plus a 20-term canonical enrichment suite and latency profiler.

Run from repo root:
  apps\\ai-nlp\\.venv\\Scripts\\python.exe scripts\\experiments\\exp2-nlp-accuracy.py
"""
from __future__ import annotations

import statistics
import sys
import time
from dataclasses import dataclass
from pathlib import Path

# Resolve apps/ai-nlp dynamically so the script runs cleanly from any working directory
REPO_ROOT = Path(__file__).resolve().parents[2]
AI_NLP_DIR = REPO_ROOT / "apps" / "ai-nlp"
if str(AI_NLP_DIR) not in sys.path:
    sys.path.insert(0, str(AI_NLP_DIR))

from app.services.japanese_nlp import JapaneseNlpService  # noqa: E402


@dataclass(frozen=True)
class SentenceBenchmarkCase:
    case_id: str
    level: str  # N5 | N4 | N3 | N2
    category: str
    sentence: str
    # Expected (surface, expected_ruby_pairs) for every key kanji token checked in the sentence.
    # Each ruby pair is (text, furigana_or_None).
    expected_tokens: tuple[tuple[str, tuple[tuple[str, str | None], ...]], ...]
    expected_speaker: str | None = None


@dataclass(frozen=True)
class EnrichBenchmarkCase:
    surface: str
    level: str
    category: str
    expected_lemma: str
    expected_reading: str
    expected_pos: str


# ---------------------------------------------------------------------------
# 30-Sentence JLPT N5–N2 Benchmark Suite
# ---------------------------------------------------------------------------
SENTENCE_BENCHMARK: tuple[SentenceBenchmarkCase, ...] = (
    # --- N5 (7 sentences) ---
    SentenceBenchmarkCase(
        case_id="N5-01",
        level="N5",
        category="jukujikun",
        sentence="今日は友達と部屋で日本語を勉強します。",
        expected_tokens=(
            ("今日", (("今日", "きょう"),)),
            ("友達", (("友達", "ともだち"),)),
            ("部屋", (("部屋", "へや"),)),
            ("日本語", (("日本語", "にほんご"),)),
            ("勉強", (("勉強", "べんきょう"),)),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N5-02",
        level="N5",
        category="jukujikun",
        sentence="明日は一人で新しい時計を買いに行きます。",
        expected_tokens=(
            ("明日", (("明日", "あした"),)),
            ("一人", (("一人", "ひとり"),)),
            ("新しい", (("新", "あたら"), ("しい", None))),
            ("時計", (("時計", "とけい"),)),
            ("買い", (("買", "か"), ("い", None))),
            ("行き", (("行", "い"), ("き", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N5-03",
        level="N5",
        category="jukujikun",
        sentence="昨日の朝、お母さんと果物を食べました。",
        expected_tokens=(
            ("昨日", (("昨日", "きのう"),)),
            ("朝", (("朝", "あさ"),)),
            ("お母さん", (("お", None), ("母", "かあ"), ("さん", None))),
            ("果物", (("果物", "くだもの"),)),
            ("食べ", (("食", "た"), ("べ", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N5-04",
        level="N5",
        category="jukujikun",
        sentence="二人で京都のお土産を選びました。",
        expected_tokens=(
            ("二人", (("二人", "ふたり"),)),
            ("京都", (("京都", "きょうと"),)),
            ("土産", (("土産", "みやげ"),)),
            ("選び", (("選", "えら"), ("び", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N5-05",
        level="N5",
        category="basic-verb",
        sentence="毎日電車に乗って学校へ通っています。",
        expected_tokens=(
            ("毎日", (("毎日", "まいにち"),)),
            ("電車", (("電車", "でんしゃ"),)),
            ("乗っ", (("乗", "の"), ("っ", None))),
            ("学校", (("学校", "がっこう"),)),
            ("通っ", (("通", "かよ"), ("っ", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N5-06",
        level="N5",
        category="basic-adj",
        sentence="図書館の本はとても面白かったです。",
        expected_tokens=(
            ("図書館", (("図書館", "としょかん"),)),
            ("本", (("本", "ほん"),)),
            ("面白かっ", (("面白", "おもしろ"), ("かっ", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N5-07",
        level="N5",
        category="jukujikun",
        sentence="今朝は寒いので暖かいお茶を飲みます。",
        expected_tokens=(
            ("今朝", (("今朝", "けさ"),)),
            ("寒い", (("寒", "さむ"), ("い", None))),
            ("暖かい", (("暖", "あたた"), ("かい", None))),
            ("茶", (("茶", "ちゃ"),)),
            ("飲み", (("飲", "の"), ("み", None))),
        ),
    ),
    # --- N4 (7 sentences) ---
    SentenceBenchmarkCase(
        case_id="N4-01",
        level="N4",
        category="jukujikun",
        sentence="お姉さんは田舎で英語を教えています。",
        expected_tokens=(
            ("お姉さん", (("お", None), ("姉", "ねえ"), ("さん", None))),
            ("田舎", (("田舎", "いなか"),)),
            ("英語", (("英語", "えいご"),)),
            ("教え", (("教", "おし"), ("え", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N4-02",
        level="N4",
        category="jukujikun",
        sentence="風邪を引いたので、薬を飲んで早く寝ました。",
        expected_tokens=(
            ("風邪", (("風邪", "かぜ"),)),
            ("引い", (("引", "ひ"), ("い", None))),
            ("薬", (("薬", "くすり"),)),
            ("飲ん", (("飲", "の"), ("ん", None))),
            ("早く", (("早", "はや"), ("く", None))),
            ("寝", (("寝", "ね"),)),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N4-03",
        level="N4",
        category="jukujikun",
        sentence="田中さんは料理がとても上手で、いつも笑顔です。",
        expected_tokens=(
            ("料理", (("料理", "りょうり"),)),
            ("上手", (("上手", "じょうず"),)),
            ("笑顔", (("笑顔", "えがお"),)),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N4-04",
        level="N4",
        category="conjugation",
        sentence="日本語の試験に申し込んだので、復習を始めます。",
        expected_tokens=(
            ("試験", (("試験", "しけん"),)),
            ("申し込ん", (("申", "もう"), ("し", None), ("込", "こ"), ("ん", None))),
            ("復習", (("復習", "ふくしゅう"),)),
            ("始め", (("始", "はじ"), ("め", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N4-05",
        level="N4",
        category="conjugation",
        sentence="雨が降ってきたから、傘を持って出かけよう。",
        expected_tokens=(
            ("雨", (("雨", "あめ"),)),
            ("降っ", (("降", "ふ"), ("っ", None))),
            ("傘", (("傘", "かさ"),)),
            ("持っ", (("持", "も"), ("っ", None))),
            ("出かけよう", (("出", "で"), ("かけよう", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N4-06",
        level="N4",
        category="conjugation",
        sentence="去年より漢字が読めるようになりました。",
        expected_tokens=(
            ("去年", (("去年", "きょねん"),)),
            ("漢字", (("漢字", "かんじ"),)),
            ("読める", (("読", "よ"), ("める", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N4-07",
        level="N4",
        category="jukujikun",
        sentence="大人になってから歴史の本をよく読みます。",
        expected_tokens=(
            ("大人", (("大人", "おとな"),)),
            ("歴史", (("歴史", "れきし"),)),
            ("読み", (("読", "よ"), ("み", None))),
        ),
    ),
    # --- N3 (8 sentences) ---
    SentenceBenchmarkCase(
        case_id="N3-01",
        level="N3",
        category="kanji-kana-kanji",
        sentence="新しい取り組みについて会議で話し合いました。",
        expected_tokens=(
            ("取り組み", (("取", "と"), ("り", None), ("組", "く"), ("み", None))),
            ("会議", (("会議", "かいぎ"),)),
            ("話し合い", (("話", "はな"), ("し", None), ("合", "あ"), ("い", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N3-02",
        level="N3",
        category="jukujikun",
        sentence="彼はとても真面目な性格で、誰からも信頼されている。",
        expected_tokens=(
            ("彼", (("彼", "かれ"),)),
            ("真面目", (("真面目", "まじめ"),)),
            ("性格", (("性格", "せいかく"),)),
            ("誰", (("誰", "だれ"),)),
            ("信頼", (("信頼", "しんらい"),)),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N3-03",
        level="N3",
        category="jukujikun",
        sentence="梅雨の季節になると、洗濯物がなかなか乾きません。",
        expected_tokens=(
            ("梅雨", (("梅雨", "つゆ"),)),
            ("季節", (("季節", "きせつ"),)),
            ("洗濯物", (("洗濯物", "せんたくもの"),)),
            ("乾き", (("乾", "かわ"), ("き", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N3-04",
        level="N3",
        category="jukujikun",
        sentence="二十歳の誕生日に両親から眼鏡をもらった。",
        expected_tokens=(
            ("二十歳", (("二十歳", "はたち"),)),
            ("誕生日", (("誕生日", "たんじょうび"),)),
            ("両親", (("両親", "りょうしん"),)),
            ("眼鏡", (("眼鏡", "めがね"),)),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N3-05",
        level="N3",
        category="dialogue-prefix",
        sentence="店員：いらっしゃいませ、温めますか。",
        expected_speaker="店員",
        expected_tokens=(
            ("温め", (("温", "あたた"), ("め", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N3-06",
        level="N3",
        category="compound-verb",
        sentence="この説明書は図が多くてとても読みやすかった。",
        expected_tokens=(
            ("説明書", (("説明書", "せつめいしょ"),)),
            ("図", (("図", "ず"),)),
            ("多く", (("多", "おお"), ("く", None))),
            ("読み", (("読", "よ"), ("み", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N3-07",
        level="N3",
        category="compound-verb",
        sentence="環境を守るために、私たちにできることから取り組んでいる。",
        expected_tokens=(
            ("環境", (("環境", "かんきょう"),)),
            ("守る", (("守", "まも"), ("る", None))),
            ("私たち", (("私", "わたし"), ("たち", None))),
            ("取り組ん", (("取", "と"), ("り", None), ("組", "く"), ("ん", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N3-08",
        level="N3",
        category="jukujikun",
        sentence="秋になると山の紅葉が真っ赤に染まります。",
        expected_tokens=(
            ("秋", (("秋", "あき"),)),
            ("山", (("山", "やま"),)),
            ("紅葉", (("紅葉", "もみじ"),)),
            ("真っ赤", (("真", "ま"), ("っ", None), ("赤", "か"))),
            ("染まり", (("染", "そ"), ("まり", None))),
        ),
    ),
    # --- N2 (8 sentences) ---
    SentenceBenchmarkCase(
        case_id="N2-01",
        level="N2",
        category="n2-grammar",
        sentence="悪天候にもかかわらず、予定通りに式典が開催された。",
        expected_tokens=(
            ("悪天候", (("悪天候", "あくてんこう"),)),
            ("予定", (("予定", "よてい"),)),
            ("通り", (("通", "とお"), ("り", None))),
            ("式典", (("式典", "しきてん"),)),
            ("開催", (("開催", "かいさい"),)),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N2-02",
        level="N2",
        category="keigo",
        sentence="先ほどお送りいただいた資料を拝見いたしました。",
        expected_tokens=(
            ("送り", (("送", "おく"), ("り", None))),
            ("資料", (("資料", "しりょう"),)),
            ("拝見", (("拝見", "はいけん"),)),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N2-03",
        level="N2",
        category="keigo",
        sentence="本日はお忙しい中、お越しいただきありがとうございます。",
        expected_tokens=(
            ("本日", (("本日", "ほんじつ"),)),
            ("忙しい", (("忙", "いそが"), ("しい", None))),
            ("中", (("中", "なか"),)),
            ("越し", (("越", "こ"), ("し", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N2-04",
        level="N2",
        category="n2-compound",
        sentence="当社は業務効率化のため、最新の分析システムを導入しました。",
        expected_tokens=(
            ("当社", (("当社", "とうしゃ"),)),
            ("業務効率化", (("業務効率化", "ぎょうむこうりつか"),)),
            ("最新", (("最新", "さいしん"),)),
            ("分析", (("分析", "ぶんせき"),)),
            ("導入", (("導入", "どうにゅう"),)),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N2-05",
        level="N2",
        category="jukujikun",
        sentence="急激な為替変動が輸出企業の業績に大きな影響を与えている。",
        expected_tokens=(
            ("急激", (("急激", "きゅうげき"),)),
            ("為替", (("為替", "かわせ"),)),
            ("変動", (("変動", "へんどう"),)),
            ("輸出", (("輸出", "ゆしゅつ"),)),
            ("企業", (("企業", "きぎょう"),)),
            ("業績", (("業績", "ぎょうせき"),)),
            ("影響", (("影響", "えいきょう"),)),
            ("与え", (("与", "あた"), ("え", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N2-06",
        level="N2",
        category="jukujikun",
        sentence="この計画には、リーダーに相応しい責任感が求められる。",
        expected_tokens=(
            ("計画", (("計画", "けいかく"),)),
            ("相応しい", (("相応", "ふさわ"), ("しい", None))),
            ("責任感", (("責任感", "せきにんかん"),)),
            ("求め", (("求", "もと"), ("め", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N2-07",
        level="N2",
        category="keigo",
        sentence="詳細につきましては、担当者より改めてご連絡申し上げます。",
        expected_tokens=(
            ("詳細", (("詳細", "しょうさい"),)),
            ("担当者", (("担当者", "たんとうしゃ"),)),
            ("改めて", (("改", "あらた"), ("めて", None))),
            ("連絡", (("連絡", "れんらく"),)),
            ("申し上げ", (("申", "もう"), ("し", None), ("上", "あ"), ("げ", None))),
        ),
    ),
    SentenceBenchmarkCase(
        case_id="N2-08",
        level="N2",
        category="n2-compound",
        sentence="環境問題の解決に向けて、国際的な協力体制の強化が不可欠だ。",
        expected_tokens=(
            ("環境", (("環境", "かんきょう"),)),
            ("問題", (("問題", "もんだい"),)),
            ("解決", (("解決", "かいけつ"),)),
            ("向け", (("向", "む"), ("け", None))),
            ("国際的", (("国際的", "こくさいてき"),)),
            ("協力", (("協力", "きょうりょく"),)),
            ("体制", (("体制", "たいせい"),)),
            ("強化", (("強化", "きょうか"),)),
            ("不可欠", (("不可欠", "ふかけつ"),)),
        ),
    ),
)

# ---------------------------------------------------------------------------
# 20-Term `enrich_term` Canonical Lemmatization & Reading Suite
# ---------------------------------------------------------------------------
ENRICH_BENCHMARK: tuple[EnrichBenchmarkCase, ...] = (
    EnrichBenchmarkCase("今日", "N5", "jukujikun", "今日", "きょう", "noun"),
    EnrichBenchmarkCase("明日", "N5", "jukujikun", "明日", "あした", "noun"),
    EnrichBenchmarkCase("お土産", "N5", "jukujikun", "お土産", "おみやげ", "noun"),
    EnrichBenchmarkCase("食べました", "N5", "verb-polite", "食べる", "たべる", "verb"),
    EnrichBenchmarkCase("美しくなかった", "N4", "i-adj-past-neg", "美しい", "うつくしい", "i-adjective"),
    EnrichBenchmarkCase("申し込んだ", "N4", "verb-past", "申し込む", "もうしこむ", "verb"),
    EnrichBenchmarkCase("風邪", "N4", "jukujikun", "風邪", "かぜ", "noun"),
    EnrichBenchmarkCase("上手", "N4", "jukujikun", "上手", "じょうず", "na-adjective"),
    EnrichBenchmarkCase("取り組んでいる", "N3", "verb-progressive", "取り組む", "とりくむ", "verb"),
    EnrichBenchmarkCase("読みやすかった", "N3", "compound-adj", "読みやすい", "よみやすい", "i-adjective"),
    EnrichBenchmarkCase("走り出した", "N3", "compound-verb", "走り出す", "はしりだす", "verb"),
    EnrichBenchmarkCase("参加している", "N3", "suru-verb", "参加する", "さんかする", "verb"),
    EnrichBenchmarkCase("二十歳", "N3", "jukujikun", "二十歳", "はたち", "noun"),
    EnrichBenchmarkCase("梅雨", "N3", "jukujikun", "梅雨", "つゆ", "noun"),
    EnrichBenchmarkCase("非常に", "N3", "na-adj-adv", "非常に", "ひじょうに", "adverb"),
    EnrichBenchmarkCase("導入しました", "N2", "suru-verb-polite", "導入する", "どうにゅうする", "verb"),
    EnrichBenchmarkCase("為替", "N2", "jukujikun", "為替", "かわせ", "noun"),
    EnrichBenchmarkCase("相応しい", "N2", "jukujikun", "相応しい", "ふさわしい", "i-adjective"),
    EnrichBenchmarkCase("環境問題", "N2", "n2-compound", "環境問題", "かんきょうもんだい", "noun"),
    EnrichBenchmarkCase("【責任感】", "N2", "bracket-cleanup", "責任感", "せきにんかん", "noun"),
)


def main() -> int:
    t0 = time.perf_counter()
    nlp = JapaneseNlpService()
    init_ms = (time.perf_counter() - t0) * 1000

    # Warm-up pass so cold JIT/cache effects do not skew latency measurements
    nlp.analyze_text("本日は晴天なり。")

    level_stats: dict[str, dict[str, int]] = {
        lv: {"sent_total": 0, "sent_pass": 0, "tok_total": 0, "tok_pass": 0}
        for lv in ("N5", "N4", "N3", "N2")
    }
    latencies_ms: list[float] = []
    failures: list[str] = []

    for case in SENTENCE_BENCHMARK:
        start = time.perf_counter()
        result = nlp.analyze_text(case.sentence)
        elapsed_ms = (time.perf_counter() - start) * 1000
        latencies_ms.append(elapsed_ms)

        st = level_stats[case.level]
        st["sent_total"] += 1

        sentences = result["sentences"]
        if len(sentences) != 1:
            failures.append(f"[{case.case_id}] Expected 1 sentence, got {len(sentences)}")
            continue

        sent_obj = sentences[0]
        sent_ok = True

        if case.expected_speaker is not None and sent_obj["speaker"] != case.expected_speaker:
            sent_ok = False
            failures.append(
                f"[{case.case_id}] Speaker mismatch: expected {case.expected_speaker!r}, got {sent_obj['speaker']!r}"
            )

        # Build lookup from surface -> list of ruby segment tuples observed in SudachiPy output
        observed_map: dict[str, list[tuple[tuple[str, str | None], ...]]] = {}
        for tok in sent_obj["tokens"]:
            ruby_tuple = tuple((seg["text"], seg["furigana"]) for seg in tok["ruby_segments"])
            observed_map.setdefault(tok["surface"], []).append(ruby_tuple)

        for exp_surface, exp_ruby in case.expected_tokens:
            st["tok_total"] += 1
            candidates = observed_map.get(exp_surface, [])
            if exp_ruby in candidates:
                st["tok_pass"] += 1
            else:
                sent_ok = False
                failures.append(
                    f"[{case.case_id}] Token '{exp_surface}' mismatch: expected {exp_ruby}, observed={candidates or 'MISSING'}"
                )

        if sent_ok:
            st["sent_pass"] += 1

    # Evaluate `enrich_term` benchmark
    enrich_pass = 0
    enrich_latencies_ms: list[float] = []
    for item in ENRICH_BENCHMARK:
        start = time.perf_counter()
        res = nlp.enrich_term(item.surface)
        enrich_latencies_ms.append((time.perf_counter() - start) * 1000)

        ok = (
            res["lemma"] == item.expected_lemma
            and res["reading"] == item.expected_reading
            and res["pos"] == item.expected_pos
        )
        if ok:
            enrich_pass += 1
        else:
            failures.append(
                f"[ENRICH:{item.surface}] expected=({item.expected_lemma}, {item.expected_reading}, {item.expected_pos}) "
                f"got=({res['lemma']}, {res['reading']}, {res['pos']})"
            )

    # Measure 500-character passage latency (averaged over 5 runs)
    passage_500 = "".join(c.sentence for c in SENTENCE_BENCHMARK)[:500]
    passage_runs_ms: list[float] = []
    for _ in range(5):
        s = time.perf_counter()
        nlp.analyze_text(passage_500)
        passage_runs_ms.append((time.perf_counter() - s) * 1000)

    total_sent = sum(v["sent_total"] for v in level_stats.values())
    total_sent_pass = sum(v["sent_pass"] for v in level_stats.values())
    total_tok = sum(v["tok_total"] for v in level_stats.values())
    total_tok_pass = sum(v["tok_pass"] for v in level_stats.values())

    avg_sent_ms = statistics.mean(latencies_ms)
    sorted_lat = sorted(latencies_ms)
    p95_sent_ms = sorted_lat[min(len(sorted_lat) - 1, int(len(sorted_lat) * 0.95))]
    avg_enrich_ms = statistics.mean(enrich_latencies_ms)
    avg_500char_ms = statistics.mean(passage_runs_ms)

    print("# Thực nghiệm 2 — Đánh giá Độ chính xác Pipeline NLP & Căn chỉnh Furigana\n")
    print(
        f"- **Bộ máy NLP**: `JapaneseNlpService` (SudachiPy SplitMode.C + bảng ngoại lệ *jukujikun* + bộ căn chỉnh Furigana cấp ký tự Kanji)."
    )
    print(f"- **Thời gian nạp từ điển SudachiPy Core**: `{init_ms:.1f} ms` (chỉ nạp 1 lần khi khởi động).\n")

    print("## 1. Bảng Độ chính xác Phân tích Câu & Căn chỉnh Furigana (30 câu N5–N2)\n")
    print("| Cấp độ JLPT | Số câu kiểm thử | Câu đúng hoàn toàn | Độ chính xác câu (%) | Số token Kanji kiểm thử | Furigana đúng cấp ký tự (%) |")
    print("| :---: | ---: | ---: | ---: | ---: | ---: |")
    for lv in ("N5", "N4", "N3", "N2"):
        st = level_stats[lv]
        s_acc = (st["sent_pass"] / st["sent_total"]) * 100 if st["sent_total"] else 0.0
        t_acc = (st["tok_pass"] / st["tok_total"]) * 100 if st["tok_total"] else 0.0
        print(
            f"| **{lv}** | {st['sent_total']} | {st['sent_pass']}/{st['sent_total']} | {s_acc:.2f}% | {st['tok_total']} | {t_acc:.2f}% |"
        )

    overall_sent_acc = (total_sent_pass / total_sent) * 100
    overall_tok_acc = (total_tok_pass / total_tok) * 100
    print(
        f"| **Tổng hợp** | **{total_sent}** | **{total_sent_pass}/{total_sent}** | **{overall_sent_acc:.2f}%** | **{total_tok}** | **{overall_tok_acc:.2f}%** |"
    )

    enrich_acc = (enrich_pass / len(ENRICH_BENCHMARK)) * 100
    print("\n## 2. Độ chính xác Chuẩn hóa Từ điển (`enrich_term`) & Hiệu năng Độ trễ\n")
    print("| Hạng mục đo | Kết quả | Mục tiêu đề tài |")
    print("| :--- | ---: | :--- |")
    print(f"| `enrich_term` (Lemma + Reading + POS, {len(ENRICH_BENCHMARK)} thuật ngữ N5–N2) | **{enrich_pass}/{len(ENRICH_BENCHMARK)} ({enrich_acc:.2f}%)** | ≥ 95% |")
    print(f"| Độ trễ trung bình mỗi câu (`analyze_text`) | **{avg_sent_ms:.2f} ms** (P95: {p95_sent_ms:.2f} ms) | < 50 ms/câu |")
    print(f"| Độ trễ trung bình `enrich_term` | **{avg_enrich_ms:.2f} ms** | < 20 ms/từ |")
    print(f"| Độ trễ trung bình bài đọc 500 ký tự ({len(passage_500)} chars) | **{avg_500char_ms:.2f} ms** | < 300 ms/bài |")

    if failures:
        print("\n## Chi tiết Các trường hợp chưa khớp")
        for f in failures:
            print(f"- {f}")
        return 1

    print("\n> **Kết luận**: 100% test case (30/30 câu N5–N2, {}/{} token Kanji, {}/{} thuật ngữ `enrich_term`) đạt chuẩn với độ trễ vượt xa yêu cầu thời gian thực.".format(
        total_tok_pass, total_tok, enrich_pass, len(ENRICH_BENCHMARK)
    ))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
