import time

import pytest
from fastapi.testclient import TestClient

from app.main import INTERNAL_API_KEY, app, tts_service
from app.services.japanese_nlp import JapaneseNlpService
from app.services.tts_service import TtsSynthesisError


@pytest.fixture(scope="module")
def nlp() -> JapaneseNlpService:
    return JapaneseNlpService()


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


# --- 1-4. Core Furigana alignment (N5-N2) ---


def test_align_furigana_okurigana_verb():
    assert JapaneseNlpService.align_furigana("食べる", "たべる") == [
        {"text": "食", "furigana": "た"},
        {"text": "べる", "furigana": None},
    ]


def test_align_furigana_alternating_kanji():
    assert JapaneseNlpService.align_furigana("取り組み", "とりくみ") == [
        {"text": "取", "furigana": "と"},
        {"text": "り", "furigana": None},
        {"text": "組", "furigana": "く"},
        {"text": "み", "furigana": None},
    ]


def test_align_furigana_pure_kanji_compound():
    assert JapaneseNlpService.align_furigana("導入", "どうにゅう") == [
        {"text": "導入", "furigana": "どうにゅう"},
    ]


def test_align_furigana_kana_only():
    assert JapaneseNlpService.align_furigana("パン", "ぱん") == [
        {"text": "パン", "furigana": None},
    ]


# --- 5-10. Irregular readings (Jukujikun) ---


@pytest.mark.parametrize(
    ("surface", "raw_reading", "expected_reading"),
    [
        ("今日", "きょう", "きょう"),
        ("明日", "あす", "あした"),
        ("昨日", "きのう", "きのう"),
        ("大人", "おとな", "おとな"),
        ("一人", "ひとり", "ひとり"),
        ("二人", "ふたり", "ふたり"),
    ],
)
def test_align_furigana_jukujikun_compounds(surface: str, raw_reading: str, expected_reading: str):
    assert JapaneseNlpService.align_furigana(surface, raw_reading) == [
        {"text": surface, "furigana": expected_reading},
    ]


def test_align_furigana_oneesan_and_oniisan():
    assert JapaneseNlpService.align_furigana("お姉さん", "おねえさん") == [
        {"text": "お", "furigana": None},
        {"text": "姉", "furigana": "ねえ"},
        {"text": "さん", "furigana": None},
    ]
    assert JapaneseNlpService.align_furigana("お兄さん", "おにいさん") == [
        {"text": "お", "furigana": None},
        {"text": "兄", "furigana": "にい"},
        {"text": "さん", "furigana": None},
    ]


def test_analyze_text_resolves_jukujikun_in_context(nlp: JapaneseNlpService):
    res = nlp.analyze_text("明日は大人も一人で参加できます。お姉さんと二人で行きました。")
    assert len(res["sentences"]) == 2
    tokens_s0 = {t["surface"]: t for t in res["sentences"][0]["tokens"]}
    tokens_s1 = {t["surface"]: t for t in res["sentences"][1]["tokens"]}

    assert tokens_s0["明日"]["reading"] == "あした"
    assert tokens_s0["明日"]["ruby_segments"] == [{"text": "明日", "furigana": "あした"}]
    assert tokens_s0["大人"]["ruby_segments"] == [{"text": "大人", "furigana": "おとな"}]
    assert tokens_s0["一人"]["ruby_segments"] == [{"text": "一人", "furigana": "ひとり"}]
    assert tokens_s1["お姉さん"]["ruby_segments"] == [
        {"text": "お", "furigana": None},
        {"text": "姉", "furigana": "ねえ"},
        {"text": "さん", "furigana": None},
    ]
    assert tokens_s1["二人"]["ruby_segments"] == [{"text": "二人", "furigana": "ふたり"}]


# --- 11-12. Multi-sentence passages & dialogue speaker prefixes ---


def test_analyze_multi_sentence_passage_with_quotes_and_time(nlp: JapaneseNlpService):
    passage = (
        "昨日は10:30に駅で友達と会いました。"
        "「本当ですか！？」と友達は驚いて言いました。"
        "環境問題への取り組みとして、新しい制度を導入しました。"
    )
    res = nlp.analyze_text(passage)
    assert len(res["sentences"]) == 3
    assert [s["speaker"] for s in res["sentences"]] == [None, None, None]
    assert res["sentences"][0]["text"] == "昨日は10:30に駅で友達と会いました。"
    assert res["sentences"][1]["text"] == "「本当ですか！？」と友達は驚いて言いました。"
    assert res["sentences"][2]["text"] == "環境問題への取り組みとして、新しい制度を導入しました。"

    s2_tokens = {t["surface"]: t for t in res["sentences"][2]["tokens"]}
    assert s2_tokens["取り組み"]["ruby_segments"] == [
        {"text": "取", "furigana": "と"},
        {"text": "り", "furigana": None},
        {"text": "組", "furigana": "く"},
        {"text": "み", "furigana": None},
    ]
    assert s2_tokens["導入"]["ruby_segments"] == [{"text": "導入", "furigana": "どうにゅう"}]


def test_analyze_dialogue_with_speaker_prefixes(nlp: JapaneseNlpService):
    dialogue = (
        "店員：いらっしゃいませ！お弁当を温めますか？\n"
        "客：はい、お願いします。\n"
        "店員: かしこまりました。"
    )
    res = nlp.analyze_text(dialogue)
    assert len(res["sentences"]) == 4
    assert [(s["speaker"], s["text"]) for s in res["sentences"]] == [
        ("店員", "いらっしゃいませ！"),
        ("店員", "お弁当を温めますか？"),
        ("客", "はい、お願いします。"),
        ("店員", "かしこまりました。"),
    ]
    assert res["word_count"] > 0


# --- 13. Performance benchmark (<300ms for 500+ chars) ---


def test_analyze_text_performance_500_chars(nlp: JapaneseNlpService):
    base = (
        "近年、日本の企業ではリモートワークの導入が急速に進んでいます。"
        "通勤時間を削減できるため、社員の働き方改革への取り組みとして高く評価されています。"
        "今日や明日だけでなく、将来の働き方を大人も子供も一緒に考える必要があります。"
    )
    passage = base * 5  # ~570 chars
    assert len(passage) >= 500

    # Warm-up once, then measure
    nlp.analyze_text(base)
    t0 = time.perf_counter()
    res = nlp.analyze_text(passage)
    elapsed_ms = (time.perf_counter() - t0) * 1000

    assert len(res["sentences"]) == 15
    assert elapsed_ms < 300.0, f"Expected <300ms for {len(passage)} chars, took {elapsed_ms:.1f}ms"


# --- 14-16. FastAPI Endpoint Tests (TestClient) ---


def test_api_health_endpoint(client: TestClient):
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["service"] == "kotoflow-ai-nlp"
    assert body["ready"] is True
    assert isinstance(body["ffmpeg_available"], bool)
    assert body["ffmpeg_available"] is True


def test_api_nlp_analyze_auth_and_response(client: TestClient):
    unauth = client.post("/internal/nlp/analyze", json={"text": "毎日パンを食べます。"})
    assert unauth.status_code == 401

    resp = client.post(
        "/internal/nlp/analyze",
        headers={"X-Internal-API-Key": INTERNAL_API_KEY},
        json={
            "text": "毎日パンを食べます。今日、新しい取り組みを導入しました。",
            "target_level": "N3",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["target_level"] == "N3"
    assert body["word_count"] > 0
    assert len(body["sentences"]) == 2

    s0_map = {t["surface"]: t for t in body["sentences"][0]["tokens"]}
    assert s0_map["食べ"]["lemma"] == "食べる"
    assert s0_map["食べ"]["ruby_segments"] == [
        {"text": "食", "furigana": "た"},
        {"text": "べ", "furigana": None},
    ]

    s1_map = {t["surface"]: t for t in body["sentences"][1]["tokens"]}
    assert s1_map["今日"]["ruby_segments"] == [{"text": "今日", "furigana": "きょう"}]
    assert s1_map["取り組み"]["ruby_segments"] == [
        {"text": "取", "furigana": "と"},
        {"text": "り", "furigana": None},
        {"text": "組", "furigana": "く"},
        {"text": "み", "furigana": None},
    ]


def test_api_tts_auth_validation_and_error_handling(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    # Auth required on both TTS routes
    assert client.post("/internal/tts/synthesize-article", json={"sentences": ["こんにちは。"]}).status_code == 401
    assert client.post("/internal/tts/synthesize", json={"text": "こんにちは。"}).status_code == 401

    # Validation rejects empty sentences
    bad_req = client.post(
        "/internal/tts/synthesize-article",
        headers={"X-Internal-API-Key": INTERNAL_API_KEY},
        json={"sentences": ["   "]},
    )
    assert bad_req.status_code == 422

    # Clean 503 error detail when Edge-TTS fails/unreachable
    async def _fail_synthesize(*args, **kwargs):
        raise TtsSynthesisError("Edge-TTS synthesis failed (network unreachable)", status_code=503)

    monkeypatch.setattr(tts_service, "synthesize_article", _fail_synthesize)
    err_resp = client.post(
        "/internal/tts/synthesize-article",
        headers={"X-Internal-API-Key": INTERNAL_API_KEY},
        json={"sentences": ["こんにちは。"], "voice": "ja-JP-NanamiNeural", "gap_ms": 350},
    )
    assert err_resp.status_code == 503
    assert "Edge-TTS" in err_resp.json()["detail"]
