# 02. Kiến trúc Hệ thống & Luồng Kỹ thuật — KotoFlow

> Tài liệu mô tả kiến trúc tổng thể, lý do lựa chọn mô hình lai (*Hybrid Modular Monolith + Microservice*), 4 luồng xử lý tuần tự trọng yếu, cấu trúc Monorepo, chiến lược ETL dữ liệu mở và kiến trúc triển khai.
>
> Liên kết liên quan: [01-product-requirements.md](./01-product-requirements.md) | [03-database-design.md](./03-database-design.md) | [04-api-and-ai-spec.md](./04-api-and-ai-spec.md)

---

## 1. Kiến trúc Tổng thể: Hybrid Modular Monolith + Python AI/NLP Service

### 1.1. Lý do lựa chọn kiến trúc cho Đồ án Tốt nghiệp (1 sinh viên)
- **Không lạm dụng Microservices phân tán quá mức**: Tách Auth, SRS, Exam, Curriculum, Gamification thành 6–8 microservices độc lập sẽ tạo gánh nặng lớn về distributed transactions, message broker, DevOps và kiểm thử cho 1 sinh viên trong 16 tuần. Thay vào đó, **NestJS Modular Monolith** giữ ranh giới module sạch sẽ qua Domain Events nội bộ nhưng dùng chung transaction PostgreSQL khi cần thiết (ví dụ: chấm FSRS + ghi log + cộng XP + cập nhật Quest trong 1 ACID transaction).
- **Tách riêng 1 Python FastAPI Service cho AI & Japanese NLP**: Hệ sinh thái xử lý ngôn ngữ tự nhiên tiếng Nhật chuẩn công nghiệp (`SudachiPy`, `sudachidict-core`, `jaconv`) và AI orchestration (`Pydantic` structured output, SDK Gemini/OpenAI) hoạt động ổn định và nhanh nhất trên Python. Việc giao tiếp qua REST/SSE nội bộ giúp 2 stack phát huy đúng thế mạnh mà vẫn gọn nhẹ (chỉ 2 backend services).

### 1.2. Sơ đồ Kiến trúc 4 Tầng

```mermaid
flowchart TD
    subgraph ClientLayer["1. Client Tier (Next.js App Router)"]
        WEB["Next.js Web App (React, TS, Tailwind, shadcn/ui)"]
        STATE["TanStack Query + Zustand + SSE Client + Web Audio / MediaRecorder (Shadowing)"]
        WEB --- STATE
    end

    subgraph CoreTier["2. Core Backend Tier (NestJS Modular Monolith)"]
        GW["API Gateway / Auth Guard / Rate Limit"]
        MOD_CURR["Curriculum & Dict Module"]
        MOD_SRS["FSRS-5 Engine Module (ts-fsrs)"]
        MOD_EXAM["JLPT Mock Exam Module"]
        MOD_READ["Smart Reading & Shadowing Module"]
        MOD_AI["AI Proxy & Quota Module"]
        MOD_GAME["Gamification Module & Event Bus"]
        QUEUE["BullMQ Worker (Async Jobs)"]

        GW --> MOD_CURR & MOD_SRS & MOD_EXAM & MOD_READ & MOD_AI & MOD_GAME
        MOD_SRS -.->|"Event: srs.reviewed"| MOD_GAME
        MOD_EXAM -.->|"Event: exam.submitted"| MOD_GAME
        MOD_READ -.->|"Event: article.completed / shadowing.logged"| MOD_GAME
        MOD_AI -.->|"Event: ai.turn_completed"| MOD_GAME
        MOD_GAME --> QUEUE
    end

    subgraph AiNlpTier["3. AI & Japanese NLP Microservice (Python FastAPI)"]
        NLP["Japanese NLP Engine (SudachiPy + jaconv + Furigana Aligner)"]
        LLM_ORCH["LLM Orchestrator (Roleplay SSE + Suggested Replies, Writing JSON, Explain)"]
        TTS["TTS & Audio Aligner (Edge-TTS + ffmpeg Sentence Timestamps)"]
    end

    subgraph DataInfraTier["4. Data & Infrastructure Tier"]
        PG[("PostgreSQL 16 (pg_trgm + JSONB)")]
        REDIS[("Redis 7 (Cache, Rate Limit, ZSET Leaderboard, BullMQ)")]
        OBJ[("MinIO / Cloudflare R2 (Audio MP3 & KanjiVG SVG)")]
        LLM_EXT["External LLM API (Gemini / OpenAI-compatible)"]
    end

    WEB -->|"HTTPS REST / SSE (/api/v1)"| GW
    MOD_READ -->|"Internal HTTP (X-Internal-API-Key)"| NLP
    MOD_AI -->|"Internal HTTP / SSE Stream"| LLM_ORCH
    MOD_READ -->|"Internal HTTP (Audio Gen)"| TTS

    MOD_CURR & MOD_SRS & MOD_EXAM & MOD_READ & MOD_GAME --> PG
    GW & MOD_AI & MOD_GAME & QUEUE --> REDIS
    MOD_CURR & MOD_READ & MOD_EXAM & TTS --> OBJ
    LLM_ORCH -->|"HTTPS API"| LLM_EXT
```

---

## 2. Các Sơ đồ Tuần tự Trọng yếu (Sequence Diagrams)

### 2.1. Luồng 1: Tokenize Bài đọc (SudachiPy) & 1-Click Sentence Mining vào SRS

```mermaid
sequenceDiagram
    actor Admin as Admin / Learner
    participant Web as Next.js Client
    participant API as NestJS Core API
    participant NLP as FastAPI (SudachiPy)
    participant DB as PostgreSQL

    Admin->>Web: Tạo bài đọc tiếng Nhật (hoặc dán văn bản)
    Web->>API: POST /api/v1/admin/articles (hoặc /reading/analyze)
    API->>NLP: POST /internal/nlp/analyze { text, target_level }
    NLP->>NLP: Tách câu -> SudachiPy SplitMode.C/A -> Căn chỉnh Furigana
    NLP-->>API: Tokens[] + Sentences[] + JLPT tags
    API->>DB: Lưu reading_articles (raw_content, tokens_json, sentences_json)
    API-->>Web: 201 Created (Bài đọc sẵn sàng hiển thị)

    Note over Web,DB: Khi Learner đọc bài & click từ muốn học
    Learner->>Web: Click token "食べる" trong câu "毎日パンを食べます。"
    Web->>API: GET /api/v1/dictionary/lookup?lemma=食べる
    API->>DB: Truy vấn dict_entries + kanji_entries
    DB-->>API: Nghĩa Việt/Anh, cấp JLPT N5, bộ Kanji
    API-->>Web: Trả về dữ liệu Popover (<150ms)
    Learner->>Web: Bấm nút "Lưu vào SRS"
    Web->>API: POST /api/v1/srs/cards { word, reading, meaning, context_sentence }
    API->>DB: Insert srs_cards (state=New, source_type=reading)
    API-->>Web: 201 Created (Đã thêm vào bộ ôn tập)
```

### 2.2. Luồng 2: Phiên Ôn tập FSRS-5 & Cập nhật Gamification Đồng bộ

```mermaid
sequenceDiagram
    actor Learner
    participant Web as Next.js Flashcard UI
    participant API as NestJS SRS & Gamification
    participant DB as PostgreSQL
    participant Redis as Redis 7

    Learner->>Web: Mở phiên ôn tập hôm nay
    Web->>API: GET /api/v1/srs/due
    API->>DB: Query srs_cards (Learning/Review đến hạn + New theo định mức)
    API-->>Web: Danh sách thẻ + preview intervals (Again/Hard/Good/Easy)

    Learner->>Web: Lật thẻ & chọn đánh giá (VD: 3 - Good)
    Web->>API: POST /api/v1/srs/cards/:id/review { rating: 3, durationMs } (Idempotency-Key)
    API->>Redis: Kiểm tra Idempotency-Key tránh double-submit
    API->>API: ts-fsrs tính stability', difficulty', due', state'
    API->>DB: BEGIN TRANSACTION
    API->>DB: Update srs_cards (check lapses >= 8 -> is_leech=true)
    API->>DB: Insert srs_review_logs (lưu before/after để thực nghiệm ĐATN)
    API->>DB: Update daily_activity_logs, streak, user_daily_quests, xp_transactions
    API->>DB: COMMIT
    API->>Redis: ZINCRBY lb:weekly:{isoWeek} +XP userId
    API-->>Web: 200 OK { nextDue, xpEarned, streakUpdated, questProgress }
```

### 2.3. Luồng 3: AI Roleplay Streaming (SSE) & Kiểm soát Quota

```mermaid
sequenceDiagram
    actor Learner
    participant Web as Next.js AI Chat
    participant API as NestJS AI Proxy
    participant Redis as Redis Quota
    participant FastAPI as FastAPI LLM Orch
    participant LLM as External LLM API
    participant DB as PostgreSQL

    Learner->>Web: Gửi câu trả lời tiếng Nhật trong kịch bản Konbini
    Web->>API: POST /api/v1/ai/sessions/:id/messages (Accept: text/event-stream)
    API->>Redis: Kiểm tra Rate Limit & ai_usage_daily (remaining > 0?)
    alt Hết quota ngày
        API-->>Web: 429 Too Many Requests (AI_QUOTA_EXCEEDED)
    else Hợp lệ
        API->>DB: Lưu tin nhắn của Learner vào ai_messages
        API->>FastAPI: POST /internal/ai/roleplay/stream { history, level, scenario }
        FastAPI->>LLM: Gọi LLM Stream (kèm System Prompt ràng buộc JLPT + Guardrails)
        loop Từng chunk token
            LLM-->>FastAPI: Token delta
            FastAPI-->>API: SSE event: token
            API-->>Web: Proxy SSE event: token (TTFT < 1.5s)
        end
        FastAPI-->>API: SSE event: done { fullText, tokensJson, suggestedReplies[3], usage }
        API->>DB: Lưu tin nhắn AI + 3 phương án đề xuất trả lời + trừ quota ai_usage_daily
        API-->>Web: SSE event: done (hiển thị nút "Xem 3 gợi ý trả lời")
    end
```

### 2.4. Luồng 4: Nộp bài Thi thử JLPT & Chẩn đoán Điểm liệt

```mermaid
sequenceDiagram
    actor Learner
    participant Web as Next.js Exam Runner
    participant API as NestJS Exam Module
    participant DB as PostgreSQL

    Learner->>Web: Làm bài thi N4 (tự động lưu nháp mỗi 15s)
    Web->>API: PUT /api/v1/exams/attempts/:id/answers (Draft auto-save)
    API->>DB: Upsert exam_answers
    Learner->>Web: Bấm "Nộp bài" (hoặc hết giờ tự nộp)
    Web->>API: POST /api/v1/exams/attempts/:id/submit
    API->>DB: Lấy đáp án đúng từ exam_questions
    API->>API: Tính điểm 3 section (0-60đ/section), kiểm tra điểm liệt (>=19/60) & tổng điểm (>=90/180)
    API->>DB: Update exam_attempts (scores, passed, diagnostic_json) + Cộng XP
    API-->>Web: Trả về kết quả & danh sách câu sai theo kỹ năng
    Learner->>Web: Bấm "Thêm tất cả câu sai vào SRS"
    Web->>API: POST /api/v1/exams/attempts/:id/export-srs
    API->>DB: Bulk insert srs_cards (bỏ qua thẻ trùng)
    API-->>Web: 201 Created { addedCount }
```

---

## 3. Cấu trúc Monorepo Đề xuất

Sử dụng `pnpm workspaces` kết hợp `Turborepo` (hoặc npm workspaces) để chia sẻ DTO/TypeScript types giữa Frontend và Backend:

```text
kotoflow/
├── apps/
│   ├── web/                        # Next.js (App Router, Tailwind, shadcn/ui)
│   │   ├── src/app/                # Routes: /(public), /(app), /admin
│   │   ├── src/components/         # UI components: FuriganaText, KanjiPlayer, Flashcard...
│   │   ├── src/hooks/              # TanStack Query hooks, IME composition hook
│   │   └── src/stores/             # Zustand (exam timer, reader settings)
│   ├── api/                        # NestJS Core Backend
│   │   ├── prisma/                 # schema.prisma, migrations, seed scripts
│   │   └── src/modules/
│   │       ├── auth/
│   │       ├── curriculum/
│   │       ├── dictionary/
│   │       ├── srs/                # FSRS-5 engine (ts-fsrs)
│   │       ├── exam/               # JLPT scoring & attempt runner
│   │       ├── reading/            # Smart reading & NLP bridge
│   │       ├── ai-proxy/           # SSE proxy, cache & daily quota
│   │       ├── gamification/       # Streak, XP, Quests, Leaderboard
│   │       └── admin/
│   └── ai-nlp/                     # Python FastAPI Service
│       ├── app/
│       │   ├── main.py
│       │   ├── routers/            # nlp.py, ai.py, tts.py
│       │   ├── services/
│       │   │   ├── japanese_nlp.py # SudachiPy + Furigana Aligner
│       │   │   ├── llm_client.py   # Gemini / OpenAI-compatible client
│       │   │   └── prompts/        # Roleplay, Writing Grader, Explainer templates
│       │   └── schemas/            # Pydantic v2 models
│       ├── tests/                  # Pytest NLP & schema validation tests
│       └── requirements.txt
├── packages/
│   └── shared-types/               # TypeScript DTOs, Enums (JLPTLevel, Rating, Token...)
├── data/
│   └── seeds/                      # Raw open datasets (JMdict, KANJIDIC2, KanjiVG, JLPT JSON)
├── infra/
│   ├── docker-compose.yml          # Postgres 16, Redis 7, MinIO, api, ai-nlp, web
│   └── nginx/                      # Reverse proxy config (nếu deploy VPS)
└── docs/                           # Bộ tài liệu đặc tả này
```

---

## 4. Chiến lược Nguồn Dữ liệu Mở & Seeding (Open Data Pipeline)

Để **1 sinh viên** có thể xây dựng kho từ điển, Kanji và bài học chất lượng cao mà không vi phạm bản quyền hay mất thời gian nhập liệu thủ công:

| Dữ liệu cần thiết | Nguồn dữ liệu mở / hợp pháp | Giấy phép | Quy trình ETL vào hệ thống |
| :--- | :--- | :--- | :--- |
| **Từ điển Nhật – Anh/Việt** | **JMdict / EDICT2** (EDRDG) + bộ đối chiếu nghĩa tiếng Việt mở | CC BY-SA 4.0 | Script Python parse XML `JMdict`, trích xuất `kanji_forms`, `kana_readings`, `pos`, `meanings`, map nhãn JLPT -> Nạp vào `dict_entries` |
| **Từ điển Kanji & Âm Hán Việt** | **KANJIDIC2** + bảng âm Hán Việt cộng đồng | CC BY-SA 4.0 | Parse XML trích `literal`, `grade`, `jlpt`, `stroke_count`, `on_readings`, `kun_readings`, `radicals` -> Nạp vào `kanji_entries` |
| **Thứ tự nét viết Kanji** | **KanjiVG** (SVG stroke paths) | CC BY-SA 3.0 | Lưu bộ SVG (khoảng 2.200 Jōyō Kanji) lên MinIO/R2 hoặc static assets; chỉ lưu `svg_path_key` trong `kanji_entries` |
| **Câu ví dụ song ngữ** | **Tatoeba Project** (câu Nhật – Anh/Việt kèm tag JLPT) | CC BY 2.0 | Lọc câu ngắn phù hợp N5–N2, chạy qua SudachiPy để sinh sẵn Furigana -> Nạp vào `example_sentences` |
| **Danh sách Từ vựng/Ngữ pháp N5–N2** | Danh mục từ vựng/Kanji/Ngữ pháp chuẩn tham chiếu (Tanos / Jisho JLPT tags) | Mở / Giáo dục | Seed có chọn lọc: 8–12 bài học mẫu hoàn chỉnh mỗi cấp (N5, N4, N3, N2) để demo & kiểm thử |
| **Audio phát âm, Bài nghe & Shadowing** | **Edge-TTS** (`ja-JP-NanamiNeural`, `ja-JP-KeitaNeural`) hoặc Cloud TTS + audio tự thu/công khai | Theo điều khoản dịch vụ | Sinh trước (pre-generate) MP3 từng câu và ghép bằng `ffmpeg` khi Admin publish -> tự động xuất chính xác `start_ms`/`end_ms` từng câu cho Shadowing, lưu lên MinIO/R2 |

---

## 5. Kiến trúc Bảo mật, Caching & Triển khai (Deployment)

### 5.1. Thiết kế Key trên Redis 7

| Pattern Key | Kiểu dữ liệu | TTL | Mục đích |
| :--- | :--- | :--- | :--- |
| `rl:auth:{ip}` | String (Counter) | 15 phút | Chống brute-force đăng nhập |
| `rl:ai:{userId}:{yyyy-mm-dd}` | Hash | 48 giờ | Theo dõi nhanh số lượt dùng AI trong ngày song song với DB |
| `idem:srs:{userId}:{key}` | String | 5 phút | Ngăn double-submit chấm điểm thẻ FSRS |
| `cache:dict:{queryHash}` | String (JSON) | 24 giờ | Cache kết quả tra từ điển phổ biến |
| `cache:explain:{sha256}` | String (JSON) | 7 ngày | Cache giải thích ngữ pháp/câu AI theo `(text + jlpt_level)` |
| `lb:weekly:{isoYearWeek}` | Sorted Set (`ZSET`) | 14 ngày | Bảng xếp hạng XP tuần (P1) |

### 5.2. Kiến trúc Triển khai (Dev / Demo Hội đồng / Cloud)
- **Môi trường Phát triển & Demo Offline tại Hội đồng**: Toàn bộ stack đóng gói trong `infra/docker-compose.yml` gồm 6 container (`postgres`, `redis`, `minio`, `api`, `ai-nlp`, `web`). Có thể chạy độc lập trên laptop khi bảo vệ (riêng phần AI cần Internet gọi LLM API hoặc fallback mock/local model Ollama nếu mất mạng).
- **Môi trường Production chi phí thấp (~0–10 USD/tháng)**:
  - Frontend (`apps/web`): **Vercel** (Free Hobby tier).
  - Backend (`apps/api` + `apps/ai-nlp`): **1 VPS (2 vCPU, 4GB RAM)** hoặc **Railway / Render**.
  - Database & Redis & Storage: **Neon/Supabase** (PostgreSQL), **Upstash** (Redis), **Cloudflare R2** (10GB miễn phí cho audio & KanjiVG SVG).
