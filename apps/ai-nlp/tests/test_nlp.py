import pytest
from fastapi.testclient import TestClient

from app.main import INTERNAL_API_KEY, app
from app.services.japanese_nlp import JapaneseNlpService


@pytest.fixture(scope="module")
def nlp() -> JapaneseNlpService:
    return JapaneseNlpService()


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


# --- 1. Core deinflection & 2-pass lemma reading ---


@pytest.mark.parametrize(
    ("raw_text", "expected_surface", "expected_lemma", "expected_reading", "expected_surface_reading", "expected_pos"),
    [
        ("申し込んだ", "申し込んだ", "申し込む", "もうしこむ", "もうしこんだ", "verb"),
        ("取り組んでいる", "取り組んでいる", "取り組む", "とりくむ", "とりくんでいる", "verb"),
        ("美しくなかった", "美しくなかった", "美しい", "うつくしい", "うつくしくなかった", "i-adjective"),
        ("環境問題", "環境問題", "環境問題", "かんきょうもんだい", "かんきょうもんだい", "noun"),
        ("【乱れて】", "乱れて", "乱れる", "みだれる", "みだれて", "verb"),
    ],
)
def test_enrich_term_core_cases(
    nlp: JapaneseNlpService,
    raw_text: str,
    expected_surface: str,
    expected_lemma: str,
    expected_reading: str,
    expected_surface_reading: str,
    expected_pos: str,
):
    res = nlp.enrich_term(raw_text)

    assert res["surface"] == expected_surface
    assert res["lemma"] == expected_lemma
    assert res["reading"] == expected_reading
    assert res["surface_reading"] == expected_surface_reading
    assert res["pos"] == expected_pos
    assert len(res["tokens"]) >= 1
    assert "".join(seg["text"] for seg in res["ruby_segments"]) == expected_lemma


def test_enrich_term_ruby_segments_align_with_lemma(nlp: JapaneseNlpService):
    res = nlp.enrich_term("申し込んだ")
    assert res["ruby_segments"] == [
        {"text": "申", "furigana": "もう"},
        {"text": "し", "furigana": None},
        {"text": "込", "furigana": "こ"},
        {"text": "む", "furigana": None},
    ]

    res_torikumu = nlp.enrich_term("取り組んでいる")
    assert res_torikumu["ruby_segments"] == [
        {"text": "取", "furigana": "と"},
        {"text": "り", "furigana": None},
        {"text": "組", "furigana": "く"},
        {"text": "む", "furigana": None},
    ]

    res_compound = nlp.enrich_term("環境問題")
    assert res_compound["ruby_segments"] == [
        {"text": "環境", "furigana": "かんきょう"},
        {"text": "問題", "furigana": "もんだい"},
    ]


# --- 2. Additional morphological, bracket normalization, and jukujikun edge cases ---


@pytest.mark.parametrize(
    ("raw_text", "expected_lemma", "expected_reading", "expected_pos"),
    [
        ("「申し込んだ。」", "申し込む", "もうしこむ", "verb"),
        ("【取り組んで】いる", "取り組む", "とりくむ", "verb"),
        ("（環境問題）、", "環境問題", "かんきょうもんだい", "noun"),
        ("静かだった", "静か", "しずか", "na-adjective"),
        ("静かではない", "静か", "しずか", "na-adjective"),
        ("経済的な", "経済的", "けいざいてき", "na-adjective"),
        ("導入しました", "導入する", "どうにゅうする", "verb"),
        ("参加している", "参加する", "さんかする", "verb"),
        ("読みやすかった", "読みやすい", "よみやすい", "i-adjective"),
        ("食べ方", "食べ方", "たべかた", "noun"),
        ("美しさ", "美しさ", "うつくしさ", "noun"),
        ("非常に", "非常に", "ひじょうに", "adverb"),
        ("環境問題について", "環境問題について", "かんきょうもんだいについて", "phrase"),
        ("明日", "明日", "あした", "noun"),
        ("二十日", "二十日", "はつか", "noun"),
        ("お土産", "お土産", "おみやげ", "noun"),
        ("環境 問題", "環境 問題", "かんきょうもんだい", "noun"),
        ("〜について", "〜について", "について", "phrase"),
    ],
)
def test_enrich_term_extended_cases(
    nlp: JapaneseNlpService,
    raw_text: str,
    expected_lemma: str,
    expected_reading: str,
    expected_pos: str,
):
    res = nlp.enrich_term(raw_text)
    assert res["lemma"] == expected_lemma
    assert res["reading"] == expected_reading
    assert res["pos"] == expected_pos
    assert "きごう" not in res["reading"]
    assert "きごう" not in res["surface_reading"]
    assert "".join(seg["text"] for seg in res["ruby_segments"]) == expected_lemma


# --- 3. ASCII, Vietnamese, punctuation-only, and whitespace fallbacks ---


@pytest.mark.parametrize(
    ("raw_text", "expected_surface"),
    [
        ("Hello World", "Hello World"),
        ("Xin chào tiếng Việt", "Xin chào tiếng Việt"),
        ("  (JLPT N2)!  ", "JLPT N2"),
        ("【】", ""),
        ("   ", ""),
        ("、。！？・", ""),
    ],
)
def test_enrich_term_non_japanese_fallback(
    nlp: JapaneseNlpService,
    raw_text: str,
    expected_surface: str,
):
    res = nlp.enrich_term(raw_text)
    assert res == {
        "surface": expected_surface,
        "lemma": expected_surface,
        "reading": "",
        "surface_reading": "",
        "pos": "",
        "ruby_segments": [],
        "tokens": [],
    }


# --- 4. FastAPI Endpoint Contract & Auth Tests ---


def test_api_enrich_term_auth_and_validation(client: TestClient):
    # Requires internal API key
    unauth = client.post("/internal/nlp/enrich-term", json={"text": "申し込んだ"})
    assert unauth.status_code == 401

    wrong_key = client.post(
        "/internal/nlp/enrich-term",
        headers={"X-Internal-API-Key": "wrong-key"},
        json={"text": "申し込んだ"},
    )
    assert wrong_key.status_code == 401

    # Rejects empty string and strings > 200 chars
    empty_resp = client.post(
        "/internal/nlp/enrich-term",
        headers={"X-Internal-API-Key": INTERNAL_API_KEY},
        json={"text": ""},
    )
    assert empty_resp.status_code == 422

    too_long_resp = client.post(
        "/internal/nlp/enrich-term",
        headers={"X-Internal-API-Key": INTERNAL_API_KEY},
        json={"text": "あ" * 201},
    )
    assert too_long_resp.status_code == 422


def test_api_enrich_term_contract_and_fallback(client: TestClient):
    resp = client.post(
        "/internal/nlp/enrich-term",
        headers={"X-Internal-API-Key": INTERNAL_API_KEY},
        json={"text": "【取り組んでいる】"},
    )
    assert resp.status_code == 200
    body = resp.json()

    assert set(body.keys()) == {
        "surface",
        "lemma",
        "reading",
        "surface_reading",
        "pos",
        "ruby_segments",
        "tokens",
    }
    assert body["surface"] == "取り組んでいる"
    assert body["lemma"] == "取り組む"
    assert body["reading"] == "とりくむ"
    assert body["surface_reading"] == "とりくんでいる"
    assert body["pos"] == "verb"
    assert body["ruby_segments"] == [
        {"text": "取", "furigana": "と"},
        {"text": "り", "furigana": None},
        {"text": "組", "furigana": "く"},
        {"text": "む", "furigana": None},
    ]
    assert body["tokens"][0] == {
        "surface": "取り組ん",
        "lemma": "取り組む",
        "reading": "とりくん",
        "pos": "verb",
    }

    vi_resp = client.post(
        "/internal/nlp/enrich-term",
        headers={"X-Internal-API-Key": INTERNAL_API_KEY},
        json={"text": "Từ vựng ôn thi"},
    )
    assert vi_resp.status_code == 200
    assert vi_resp.json() == {
        "surface": "Từ vựng ôn thi",
        "lemma": "Từ vựng ôn thi",
        "reading": "",
        "surface_reading": "",
        "pos": "",
        "ruby_segments": [],
        "tokens": [],
    }
