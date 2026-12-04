# 03. Thiết kế Cơ sở Dữ liệu & ERD — KotoFlow

> Tài liệu đặc tả mô hình dữ liệu quan hệ trên **PostgreSQL 16** (kèm extension `pg_trgm` và kiểu `JSONB`), 2 sơ đồ ERD trực quan, chi tiết từng bảng cho 8 nhóm nghiệp vụ và chiến lược Indexing.
>
> Liên kết liên quan: [02-system-architecture.md](./02-system-architecture.md) | [04-api-and-ai-spec.md](./04-api-and-ai-spec.md)

---

## 1. Quy ước Thiết kế Cơ sở Dữ liệu

1. **Khóa chính (Primary Key)**: Sử dụng `UUID` (UUIDv7 hoặc `gen_random_uuid()`) cho tất cả bảng nghiệp vụ chính; dùng `BIGSERIAL` cho bảng log khối lượng lớn hoặc khóa tổ hợp cho bảng nối (`lesson_items`, `user_badges`).
2. **Thời gian**: Tất cả cột thời gian dùng `TIMESTAMPTZ` lưu chuẩn **UTC**; việc quy đổi ngày học (Streak, Daily Quest) dựa vào `timezone` trong `user_profiles`.
3. **Đặt tên**: `snake_case` nhất quán cho tên bảng (số nhiều) và tên cột; khóa ngoại đặt theo `<singular_table>_id`.
4. **Dữ liệu bán cấu trúc (`JSONB`)**: Sử dụng cho mảng token SudachiPy (`tokens_json`), cấu trúc câu đồng bộ audio (`sentences_json`), phân tích phản hồi AI (`feedback_json`), chẩn đoán đề thi (`diagnostic_json`).
5. **Nhật ký bất biến (Append-only / Immutable Logs)**: Bảng `srs_review_logs` và `xp_transactions` chỉ `INSERT`, không `UPDATE/DELETE` để đảm bảo tính kiểm toán và phục vụ dữ liệu thực nghiệm cho báo cáo ĐATN.

---

## 2. Sơ đồ Thực thể Liên kết (ERD)

### 2.1. ERD Phần 1: Identity, Dictionary, JLPT Curriculum, FSRS-5 & Mock Exam

```mermaid
erDiagram
    users ||--o| user_profiles : "has"
    users ||--o{ refresh_tokens : "owns"
    users ||--o{ user_lesson_progress : "tracks"
    users ||--o{ srs_decks : "owns"
    users ||--o{ srs_cards : "studies"
    users ||--o{ srs_review_logs : "generates"
    users ||--o{ exam_attempts : "takes"

    courses ||--o{ units : "contains"
    units ||--o{ lessons : "contains"
    lessons ||--o{ lesson_items : "links"
    lessons ||--o{ user_lesson_progress : "tracked_in"

    vocab_items }o--o| dict_entries : "references"
    srs_decks ||--o{ srs_cards : "groups"
    srs_cards ||--o{ srs_review_logs : "logs"

    exams ||--o{ exam_sections : "has"
    exam_sections ||--o{ exam_questions : "contains"
    exams ||--o{ exam_attempts : "attempted_in"
    exam_attempts ||--o{ exam_answers : "records"
    exam_questions ||--o{ exam_answers : "answered_by"
```

### 2.2. ERD Phần 2: Smart Reading, Shadowing, AI Assistant & Gamification

```mermaid
erDiagram
    users ||--o{ user_reading_progress : "reads"
    reading_articles ||--o{ user_reading_progress : "tracked_by"
    users ||--o{ shadowing_logs : "practices"
    reading_articles ||--o{ shadowing_logs : "practiced_in"

    users ||--o{ ai_sessions : "starts"
    ai_scenarios ||--o{ ai_sessions : "templates"
    ai_sessions ||--o{ ai_messages : "contains"
    users ||--o{ ai_writing_submissions : "submits"
    users ||--o{ ai_usage_daily : "quotas"

    users ||--o{ daily_activity_logs : "logs"
    users ||--o{ user_daily_quests : "assigned"
    quest_definitions ||--o{ user_daily_quests : "defines"
    users ||--o{ user_badges : "earns"
    badges ||--o{ user_badges : "awarded_as"
    users ||--o{ xp_transactions : "earns"
```

---

## 3. Đặc tả Chi tiết Các Bảng

### Nhóm 1: Identity & Hồ sơ Người dùng

#### Bảng `users`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK, DEFAULT `gen_random_uuid()` | Định danh người dùng |
| `email` | `VARCHAR(255)` | UNIQUE, NOT NULL | Email đăng nhập (chuẩn hóa lowercase) |
| `password_hash` | `TEXT` | NULLABLE | Băm Argon2id/bcrypt (nullable nếu dùng OAuth Google P1) |
| `role` | `VARCHAR(20)` | NOT NULL, DEFAULT `'learner'` | `'learner'` hoặc `'admin'` |
| `is_active` | `BOOLEAN` | NOT NULL, DEFAULT `true` | Trạng thái kích hoạt tài khoản |
| `failed_login_attempts` | `SMALLINT` | NOT NULL, DEFAULT `0` | Đếm số lần sai mật khẩu liên tiếp |
| `locked_until` | `TIMESTAMPTZ` | NULLABLE | Thời điểm hết khóa tạm thời |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` | Ngày tạo |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` | Ngày cập nhật |

#### Bảng `refresh_tokens`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh phiên refresh |
| `user_id` | `UUID` | FK -> `users(id)` ON DELETE CASCADE | Chủ sở hữu token |
| `token_hash` | `CHAR(64)` | UNIQUE, NOT NULL | SHA-256 của Refresh Token |
| `family_id` | `UUID` | NOT NULL | Nhóm chuỗi token để phát hiện Token Reuse |
| `expires_at` | `TIMESTAMPTZ` | NOT NULL | Thời điểm hết hạn |
| `revoked_at` | `TIMESTAMPTZ` | NULLABLE | Thời điểm bị thu hồi |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` | Thời điểm cấp |

#### Bảng `user_profiles`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `user_id` | `UUID` | PK, FK -> `users(id)` ON DELETE CASCADE | 1-1 với `users` |
| `display_name` | `VARCHAR(100)` | NOT NULL | Tên hiển thị |
| `avatar_url` | `TEXT` | NULLABLE | Ảnh đại diện |
| `current_level` | `VARCHAR(5)` | NOT NULL, DEFAULT `'N5'` | Trình độ hiện tại: `'N5'`, `'N4'`, `'N3'`, `'N2'` |
| `target_level` | `VARCHAR(5)` | NOT NULL, DEFAULT `'N5'` | Mục tiêu JLPT (`'N5'`–`'N2'`) |
| `daily_new_cards` | `SMALLINT` | NOT NULL, DEFAULT `15` | Giới hạn thẻ SRS mới/ngày |
| `daily_xp_goal` | `SMALLINT` | NOT NULL, DEFAULT `50` | Mục tiêu XP hằng ngày |
| `furigana_mode` | `VARCHAR(20)` | NOT NULL, DEFAULT `'above_level'` | `'all'`, `'above_level'`, `'off'` |
| `timezone` | `VARCHAR(64)` | NOT NULL, DEFAULT `'Asia/Ho_Chi_Minh'` | Múi giờ tính Streak & Daily Quest |
| `total_xp` | `INTEGER` | NOT NULL, DEFAULT `0` | Tổng XP tích lũy |
| `current_streak` | `INTEGER` | NOT NULL, DEFAULT `0` | Chuỗi ngày học liên tiếp hiện tại |
| `longest_streak` | `INTEGER` | NOT NULL, DEFAULT `0` | Chuỗi dài nhất đạt được |
| `streak_freeze_count` | `SMALLINT` | NOT NULL, DEFAULT `1` | Số vật phẩm bảo vệ chuỗi hiện có |
| `last_study_date` | `DATE` | NULLABLE | Ngày học gần nhất theo `timezone` |

---

### Nhóm 2: Từ điển & Hán tự (Dictionary & Kanji)

#### Bảng `dict_entries`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh mục từ (JMdict) |
| `jmdict_seq` | `INTEGER` | UNIQUE, NULLABLE | Mã `ent_seq` gốc của JMdict |
| `lemma` | `VARCHAR(120)` | NOT NULL | Dạng nguyên thể ưu tiên hiển thị (VD: `食べる`) |
| `reading` | `VARCHAR(120)` | NOT NULL | Cách đọc Hiragana/Katakana (VD: `たべる`) |
| `romaji` | `VARCHAR(180)` | NOT NULL | Phiên âm Romaji phục vụ tìm kiếm |
| `kanji_forms` | `TEXT[]` | NOT NULL, DEFAULT `'{}'` | Danh sách các biến thể Kanji |
| `kana_forms` | `TEXT[]` | NOT NULL, DEFAULT `'{}'` | Danh sách các biến thể Kana |
| `part_of_speech` | `TEXT[]` | NOT NULL, DEFAULT `'{}'` | Từ loại (`v1`, `n`, `adj-i`, `prt`...) |
| `meanings_vi` | `JSONB` | NOT NULL, DEFAULT `'[]'` | Nghĩa tiếng Việt (mảng chuỗi/sense) |
| `meanings_en` | `JSONB` | NOT NULL, DEFAULT `'[]'` | Nghĩa tiếng Anh tham chiếu từ JMdict |
| `jlpt_level` | `VARCHAR(5)` | NULLABLE | `'N5'`, `'N4'`, `'N3'`, `'N2'`, `'N1'` |
| `frequency_rank` | `INTEGER` | NULLABLE | Xếp hạng tần suất phổ biến |

#### Bảng `kanji_entries`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `character` | `CHAR(1)` | PK | Ký tự Kanji duy nhất (VD: `食`) |
| `han_viet` | `VARCHAR(80)` | NULLABLE | Âm Hán Việt (VD: `THỰC`) |
| `meaning_vi` | `TEXT` | NOT NULL | Nghĩa tiếng Việt ngắn gọn |
| `onyomi` | `TEXT[]` | NOT NULL, DEFAULT `'{}'` | Âm On (Katakana) |
| `kunyomi` | `TEXT[]` | NOT NULL, DEFAULT `'{}'` | Âm Kun (Hiragana) |
| `stroke_count` | `SMALLINT` | NOT NULL | Số nét viết |
| `radicals` | `TEXT[]` | NOT NULL, DEFAULT `'{}'` | Bộ thủ cấu thành |
| `jlpt_level` | `VARCHAR(5)` | NULLABLE | Cấp độ JLPT (`N5`–`N1`) |
| `svg_path_key` | `VARCHAR(255)` | NOT NULL | Key tới file SVG KanjiVG trên MinIO/R2 |

#### Bảng `example_sentences`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh câu ví dụ |
| `tatoeba_id` | `INTEGER` | UNIQUE, NULLABLE | ID gốc từ Tatoeba |
| `japanese_text` | `TEXT` | NOT NULL | Câu tiếng Nhật |
| `tokens_json` | `JSONB` | NOT NULL | Token + Furigana đã xử lý sẵn |
| `vietnamese_text` | `TEXT` | NULLABLE | Bản dịch tiếng Việt |
| `english_text` | `TEXT` | NULLABLE | Bản dịch tiếng Anh |
| `jlpt_level` | `VARCHAR(5)` | NULLABLE | Cấp độ JLPT ước lượng |
| `audio_url` | `TEXT` | NULLABLE | Link audio câu ví dụ |

---

### Nhóm 3: Lộ trình Học Chuẩn JLPT (Curriculum)

#### Bảng `courses`, `units`, `lessons`
- **`courses`**: `id (UUID PK)`, `code (VARCHAR UNIQUE, VD: 'JLPT-N5')`, `title (VARCHAR)`, `description (TEXT)`, `jlpt_level (VARCHAR(5))`, `sort_order (SMALLINT)`, `is_published (BOOLEAN)`.
- **`units`**: `id (UUID PK)`, `course_id (FK -> courses)`, `title (VARCHAR)`, `description (TEXT)`, `sort_order (SMALLINT)`.
- **`lessons`**: `id (UUID PK)`, `unit_id (FK -> units)`, `title (VARCHAR)`, `lesson_type (VARCHAR: 'mixed'|'vocab'|'kanji'|'grammar')`, `estimated_minutes (SMALLINT)`, `sort_order (SMALLINT)`, `quiz_json (JSONB)` (lưu 3–5 câu kiểm tra nhanh cuối bài).

#### Bảng `vocab_items`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh mục từ vựng trong bài |
| `dict_entry_id` | `UUID` | FK -> `dict_entries(id)`, NULLABLE | Liên kết từ điển gốc |
| `word` | `VARCHAR(120)` | NOT NULL | Từ hiển thị (VD: `図書館`) |
| `reading` | `VARCHAR(120)` | NOT NULL | Cách đọc Kana (`としょかん`) |
| `meaning_vi` | `TEXT` | NOT NULL | Nghĩa tiếng Việt chuẩn giáo trình |
| `part_of_speech` | `VARCHAR(40)` | NOT NULL | Từ loại |
| `jlpt_level` | `VARCHAR(5)` | NOT NULL | `'N5'`, `'N4'`, `'N3'`, `'N2'` |
| `audio_url` | `TEXT` | NULLABLE | File phát âm MP3 |
| `example_jp` | `TEXT` | NULLABLE | Câu ví dụ ngắn |
| `example_vi` | `TEXT` | NULLABLE | Nghĩa câu ví dụ |

#### Bảng `grammar_points`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh điểm ngữ pháp |
| `slug` | `VARCHAR(100)` | UNIQUE, NOT NULL | Định danh URL (VD: `n5-te-imasu`) |
| `title` | `VARCHAR(150)` | NOT NULL | Tên mẫu ngữ pháp (VD: `〜ています`) |
| `structure` | `TEXT` | NOT NULL | Công thức kết hợp (VD: `V-て + います`) |
| `meaning_vi` | `TEXT` | NOT NULL | Ý nghĩa tóm tắt |
| `explanation_vi` | `TEXT` | NOT NULL | Giải thích chi tiết cách dùng & lưu ý |
| `jlpt_level` | `VARCHAR(5)` | NOT NULL | `'N5'`, `'N4'`, `'N3'`, `'N2'` |
| `examples_json` | `JSONB` | NOT NULL | Danh sách câu ví dụ `{ jp, tokens, vi }` |

#### Bảng `lesson_items` & `user_lesson_progress`
- **`lesson_items`**: `lesson_id (FK -> lessons)`, `item_type (VARCHAR: 'vocab'|'kanji'|'grammar')`, `item_id (VARCHAR)` (UUID hoặc `CHAR(1)` Kanji), `sort_order (SMALLINT)`, PK `(lesson_id, item_type, item_id)`.
- **`user_lesson_progress`**: `user_id (FK -> users)`, `lesson_id (FK -> lessons)`, `status (VARCHAR: 'in_progress'|'completed')`, `quiz_score (SMALLINT)`, `completed_at (TIMESTAMPTZ)`, PK `(user_id, lesson_id)`.

---

### Nhóm 4: Hệ thống Lặp lại Ngắt quãng FSRS-5 (SRS Engine)

#### Bảng `srs_decks`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh bộ thẻ |
| `user_id` | `UUID` | FK -> `users(id)` ON DELETE CASCADE | Chủ sở hữu deck |
| `name` | `VARCHAR(120)` | NOT NULL | Tên deck (VD: `Mặc định N5`, `Câu đọc hiểu đã lưu`) |
| `is_default` | `BOOLEAN` | NOT NULL, DEFAULT `false` | Deck mặc định nhận thẻ từ Sentence Mining |
| `request_retention` | `REAL` | NOT NULL, DEFAULT `0.90` | Xác suất nhớ mục tiêu FSRS (0.80–0.97) |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` | Ngày tạo |

#### Bảng `srs_cards`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh thẻ ôn tập |
| `user_id` | `UUID` | FK -> `users(id)` ON DELETE CASCADE | Người học |
| `deck_id` | `UUID` | FK -> `srs_decks(id)` ON DELETE CASCADE | Bộ thẻ chứa |
| `source_type` | `VARCHAR(20)` | NOT NULL | `'lesson'`, `'reading'`, `'exam'`, `'ai'`, `'custom'` |
| `source_ref_id` | `VARCHAR(100)` | NULLABLE | ID bài học / bài đọc / câu hỏi gốc (tránh trùng lặp) |
| `front_text` | `TEXT` | NOT NULL | Mặt trước (Từ vựng / Kanji / Câu hỏi) |
| `reading` | `VARCHAR(255)` | NULLABLE | Cách đọc Hiragana |
| `meaning_vi` | `TEXT` | NOT NULL | Mặt sau: Nghĩa tiếng Việt |
| `context_sentence` | `TEXT` | NULLABLE | Câu ngữ cảnh gốc (Sentence Mining) |
| `audio_url` | `TEXT` | NULLABLE | Âm thanh phát âm |
| `state` | `SMALLINT` | NOT NULL, DEFAULT `0` | FSRS State: `0=New`, `1=Learning`, `2=Review`, `3=Relearning` |
| `due` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` | Thời điểm đến hạn ôn kế tiếp |
| `stability` | `DOUBLE PRECISION` | NOT NULL, DEFAULT `0` | Tham số $S$ (số ngày để $R$ giảm từ 100% xuống 90%) |
| `difficulty` | `DOUBLE PRECISION` | NOT NULL, DEFAULT `0` | Tham số $D \in [1, 10]$ |
| `elapsed_days` | `INTEGER` | NOT NULL, DEFAULT `0` | Số ngày đã trôi qua từ lần ôn trước |
| `scheduled_days` | `INTEGER` | NOT NULL, DEFAULT `0` | Khoảng thời gian đã lên lịch |
| `reps` | `INTEGER` | NOT NULL, DEFAULT `0` | Tổng số lần đã ôn |
| `lapses` | `INTEGER` | NOT NULL, DEFAULT `0` | Số lần bấm `Again` khi đang ở trạng thái `Review` |
| `last_review` | `TIMESTAMPTZ` | NULLABLE | Thời điểm ôn gần nhất |
| `is_leech` | `BOOLEAN` | NOT NULL, DEFAULT `false` | Tự động bật khi `lapses >= 8` |
| `is_suspended` | `BOOLEAN` | NOT NULL, DEFAULT `false` | Tạm ẩn thẻ khỏi hàng đợi |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` | Ngày tạo thẻ |

#### Bảng `srs_review_logs`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PK | Khóa tự tăng tối ưu ghi log tuần tự |
| `card_id` | `UUID` | FK -> `srs_cards(id)` ON DELETE CASCADE | Thẻ được ôn |
| `user_id` | `UUID` | FK -> `users(id)` ON DELETE CASCADE | Người ôn |
| `rating` | `SMALLINT` | NOT NULL | `1=Again`, `2=Hard`, `3=Good`, `4=Easy` |
| `review_duration_ms` | `INTEGER` | NULLABLE | Thời gian suy nghĩ trước khi chấm (ms) |
| `state_before` | `SMALLINT` | NOT NULL | Trạng thái trước khi chấm |
| `state_after` | `SMALLINT` | NOT NULL | Trạng thái sau khi chấm |
| `stability_before` | `DOUBLE PRECISION` | NOT NULL | $S$ trước khi cập nhật |
| `stability_after` | `DOUBLE PRECISION` | NOT NULL | $S$ sau khi cập nhật |
| `difficulty_before` | `DOUBLE PRECISION` | NOT NULL | $D$ trước khi cập nhật |
| `difficulty_after` | `DOUBLE PRECISION` | NOT NULL | $D$ sau khi cập nhật |
| `elapsed_days` | `INTEGER` | NOT NULL | Khoảng cách thực tế từ lần ôn trước |
| `scheduled_days` | `INTEGER` | NOT NULL | Khoảng cách mới được lên lịch |
| `reviewed_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` | Mốc thời gian ôn |

---

### Nhóm 5: Hệ thống Thi thử JLPT (Mock Exam)

- **`exams`**: `id (UUID PK)`, `title (VARCHAR)`, `jlpt_level (VARCHAR(5): 'N5'|'N4'|'N3'|'N2')`, `total_duration_minutes (SMALLINT)`, `pass_total_score (SMALLINT)` (`80`/`90`/`95`/`90`), `pass_section_min_score (SMALLINT)` (`19`), `is_published (BOOLEAN)`, `created_at (TIMESTAMPTZ)`.
- **`exam_sections`**: `id (UUID PK)`, `exam_id (FK -> exams)`, `section_type (VARCHAR: 'vocab_kanji'|'grammar_reading'|'listening')`, `title (VARCHAR)`, `duration_minutes (SMALLINT)`, `max_score (SMALLINT DEFAULT 60)`, `sort_order (SMALLINT)`.
- **`exam_questions`**: `id (UUID PK)`, `section_id (FK -> exam_sections)`, `skill_tag (VARCHAR: 'kanji'|'vocab'|'grammar'|'reading'|'listening')`, `prompt_text (TEXT)`, `passage_text (TEXT NULLABLE)`, `audio_url (TEXT NULLABLE)`, `options_json (JSONB)` (4 lựa chọn `A/B/C/D`), `correct_option_index (SMALLINT)`, `weight (REAL DEFAULT 1.0)`, `explanation_vi (TEXT)`, `sort_order (SMALLINT)`.
- **`exam_attempts`**: `id (UUID PK)`, `user_id (FK -> users)`, `exam_id (FK -> exams)`, `mode (VARCHAR: 'strict'|'practice')`, `status (VARCHAR: 'in_progress'|'submitted')`, `started_at (TIMESTAMPTZ)`, `submitted_at (TIMESTAMPTZ NULLABLE)`, `score_section_1 (SMALLINT NULLABLE)`, `score_section_2 (SMALLINT NULLABLE)`, `score_section_3 (SMALLINT NULLABLE)`, `total_score (SMALLINT NULLABLE)`, `is_passed (BOOLEAN NULLABLE)`, `diagnostic_json (JSONB NULLABLE)`.
- **`exam_answers`**: `attempt_id (FK -> exam_attempts)`, `question_id (FK -> exam_questions)`, `selected_option_index (SMALLINT NULLABLE)`, `is_correct (BOOLEAN NULLABLE)`, `audio_played_count (SMALLINT DEFAULT 0)`, PK `(attempt_id, question_id)`.

---

### Nhóm 6: Đọc hiểu, Nghe & Luyện nói Shadowing (Smart Reading & Shadowing)

#### Bảng `reading_articles`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Định danh bài đọc / bài Shadowing |
| `title` | `VARCHAR(200)` | NOT NULL | Tiêu đề bài đọc (tiếng Nhật) |
| `title_vi` | `VARCHAR(200)` | NOT NULL | Tiêu đề dịch tiếng Việt |
| `jlpt_level` | `VARCHAR(5)` | NOT NULL | `'N5'`, `'N4'`, `'N3'`, `'N2'` |
| `topic` | `VARCHAR(60)` | NOT NULL | Chủ đề (`daily_life`, `business`, `culture`, `news`, `travel`) |
| `content_format` | `VARCHAR(20)` | NOT NULL, DEFAULT `'article'` | `'article'` (bài đọc) hoặc `'dialogue'` (hội thoại Shadowing) |
| `raw_content` | `TEXT` | NOT NULL | Văn bản tiếng Nhật gốc |
| `tokens_json` | `JSONB` | NOT NULL | Mảng token SudachiPy kèm Furigana & `dict_entry_id` |
| `sentences_json` | `JSONB` | NOT NULL | Mảng câu kèm bản dịch Việt, speaker (nếu hội thoại) & `{ start_ms, end_ms }` |
| `audio_url` | `TEXT` | NULLABLE | File audio đọc toàn bài |
| `word_count` | `INTEGER` | NOT NULL | Số từ/token thống kê |
| `is_published` | `BOOLEAN` | NOT NULL, DEFAULT `false` | Trạng thái xuất bản |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` | Ngày tạo |

#### Bảng `user_reading_progress`
- `user_id (FK -> users)`, `article_id (FK -> reading_articles)`, `status (VARCHAR: 'started'|'completed')`, `saved_words_count (INTEGER DEFAULT 0)`, `last_position_ms (INTEGER DEFAULT 0)`, `shadowing_count (INTEGER DEFAULT 0)`, `completed_at (TIMESTAMPTZ NULLABLE)`, PK `(user_id, article_id)`.

#### Bảng `shadowing_logs`
| Cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | PK | Định danh phiên luyện Shadowing |
| `user_id` | `UUID` | FK -> `users(id)` ON DELETE CASCADE | Người học |
| `article_id` | `UUID` | FK -> `reading_articles(id)` ON DELETE CASCADE | Bài đọc/hội thoại luyện |
| `mode` | `VARCHAR(20)` | NOT NULL | `'continuous'`, `'loop'`, `'echo'` (Pause-and-Repeat) |
| `playback_rate` | `REAL` | NOT NULL, DEFAULT `1.0` | Tốc độ phát (`0.75`, `0.85`, `1.0`, `1.25`) |
| `sentences_practiced` | `SMALLINT` | NOT NULL, DEFAULT `0` | Số câu đã thực hành lặp lại/ghi âm |
| `duration_seconds` | `INTEGER` | NOT NULL | Thời lượng luyện tập (giây) |
| `transcript_match_avg` | `REAL` | NULLABLE | *(P1)* Độ khớp trung bình Web Speech API (`0.0–1.0`) |
| `practiced_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` | Thời điểm ghi nhận *(bản ghi âm giọng nói lưu tạm trên trình duyệt để tối ưu riêng tư & dung lượng)* |

---

### Nhóm 7: Trợ lý Học tập AI (AI Assistant)

- **`ai_scenarios`**: `id (UUID PK)`, `slug (VARCHAR UNIQUE)`, `title_vi (VARCHAR)`, `description_vi (TEXT)`, `jlpt_level (VARCHAR(5): 'N5'|'N4'|'N3'|'N2')`, `ai_role_name (VARCHAR)`, `system_prompt_context (TEXT)`, `starter_message_jp (TEXT)`, `starter_suggestions_json (JSONB)` (3 phương án trả lời đề xuất cho câu mở đầu), `is_active (BOOLEAN DEFAULT true)`.
- **`ai_sessions`**: `id (UUID PK)`, `user_id (FK -> users)`, `scenario_id (FK -> ai_scenarios NULLABLE)`, `jlpt_level (VARCHAR(5))`, `status (VARCHAR: 'active'|'completed')`, `turn_count (SMALLINT DEFAULT 0)`, `evaluation_json (JSONB NULLABLE)`, `created_at (TIMESTAMPTZ)`, `ended_at (TIMESTAMPTZ NULLABLE)`.
- **`ai_messages`**: `id (UUID PK)`, `session_id (FK -> ai_sessions ON DELETE CASCADE)`, `sender (VARCHAR: 'user'|'assistant')`, `content_jp (TEXT)`, `tokens_json (JSONB NULLABLE)` (để render Furigana trên tin nhắn AI), `suggestions_json (JSONB NULLABLE)` (mảng **3 phương án trả lời đề xuất**: `{ style, label_vi, text_jp, tokens, meaning_vi }`), `used_suggestion_style (VARCHAR(20) NULLABLE)` (ghi nhận user có dùng gợi ý hay tự gõ), `token_usage (INTEGER DEFAULT 0)`, `created_at (TIMESTAMPTZ)`.
- **`ai_writing_submissions`**: `id (UUID PK)`, `user_id (FK -> users)`, `jlpt_level (VARCHAR(5))`, `target_grammar (VARCHAR(120) NULLABLE)`, `original_text (TEXT)`, `corrected_text (TEXT)`, `naturalness_score (SMALLINT)`, `feedback_json (JSONB)`, `token_usage (INTEGER DEFAULT 0)`, `created_at (TIMESTAMPTZ)`.
- **`ai_usage_daily`**: `user_id (FK -> users)`, `usage_date (DATE)`, `roleplay_turns (SMALLINT DEFAULT 0)`, `writing_evals (SMALLINT DEFAULT 0)`, `explain_calls (SMALLINT DEFAULT 0)`, `total_tokens (INTEGER DEFAULT 0)`, PK `(user_id, usage_date)`.

---

### Nhóm 8: Gamification & Thống kê Học tập

- **`daily_activity_logs`**: `user_id (FK -> users)`, `activity_date (DATE)` (theo múi giờ user), `reviews_count (INTEGER DEFAULT 0)`, `lessons_completed (SMALLINT DEFAULT 0)`, `articles_read (SMALLINT DEFAULT 0)`, `shadowing_seconds (INTEGER DEFAULT 0)`, `ai_turns (SMALLINT DEFAULT 0)`, `xp_earned (INTEGER DEFAULT 0)`, `study_seconds (INTEGER DEFAULT 0)`, PK `(user_id, activity_date)`.
- **`quest_definitions`**: `id (UUID PK)`, `code (VARCHAR UNIQUE)`, `title_vi (VARCHAR)`, `metric_type (VARCHAR: 'srs_reviews'|'lessons'|'reading'|'shadowing'|'ai_turns')`, `target_count (INTEGER)`, `reward_xp (SMALLINT)`, `is_active (BOOLEAN)`.
- **`user_daily_quests`**: `id (UUID PK)`, `user_id (FK -> users)`, `quest_id (FK -> quest_definitions)`, `quest_date (DATE)`, `progress_count (INTEGER DEFAULT 0)`, `is_completed (BOOLEAN DEFAULT false)`, `claimed_at (TIMESTAMPTZ NULLABLE)`, UNIQUE `(user_id, quest_id, quest_date)`.
- **`badges`** & **`user_badges`**: `badges(id, code, title_vi, description_vi, icon_key, rule_json)`; `user_badges(user_id, badge_id, awarded_at)` PK `(user_id, badge_id)`.
- **`xp_transactions`**: `id (BIGSERIAL PK)`, `user_id (FK -> users)`, `source_type (VARCHAR: 'srs'|'lesson'|'reading'|'shadowing'|'exam'|'ai'|'quest')`, `source_id (VARCHAR(100))`, `xp_amount (INTEGER)`, `created_at (TIMESTAMPTZ DEFAULT now())`.

---

## 4. Chiến lược Indexing & Tối ưu Truy vấn

Các chỉ mục quan trọng nhất cần khai báo trong Prisma Migration / Raw SQL:

| Tên Index | Bảng & Cột | Loại Index | Mục đích tối ưu |
| :--- | :--- | :--- | :--- |
| `idx_srs_cards_user_due` | `srs_cards (user_id, is_suspended, state, due)` | B-Tree Composite | Truy vấn hàng đợi thẻ đến hạn hằng ngày (`< 5ms`) |
| `idx_srs_cards_leech` | `srs_cards (user_id, is_leech) WHERE is_leech = true` | Partial Index | Lọc nhanh danh sách thẻ khó cần ôn đặc biệt |
| `uq_srs_cards_source` | `srs_cards (user_id, source_type, source_ref_id) WHERE source_ref_id IS NOT NULL` | Partial Unique | Ngăn tạo trùng thẻ từ cùng 1 bài học hoặc câu hỏi thi thử |
| `idx_srs_logs_user_time` | `srs_review_logs (user_id, reviewed_at DESC)` | B-Tree | Thống kê Retention Rate & xuất log thực nghiệm FSRS |
| `idx_dict_lemma_trgm` | `dict_entries USING GIN (lemma gin_trgm_ops)` | GIN (`pg_trgm`) | Tìm kiếm từ vựng tiếng Nhật theo tiền tố/chuỗi con |
| `idx_dict_reading_trgm` | `dict_entries USING GIN (reading gin_trgm_ops)` | GIN (`pg_trgm`) | Tìm kiếm theo cách đọc Kana |
| `idx_dict_romaji_trgm` | `dict_entries USING GIN (romaji gin_trgm_ops)` | GIN (`pg_trgm`) | Tìm kiếm bằng Romaji (VD: gõ `taberu` ra `食べる`) |
| `idx_exam_attempts_user` | `exam_attempts (user_id, created_at DESC)` | B-Tree | Lịch sử làm bài thi thử và biểu đồ tiến bộ |
| `idx_daily_activity_heatmap` | `daily_activity_logs (user_id, activity_date DESC)` | B-Tree | Lấy dữ liệu Heatmap 365 ngày chỉ với 1 range scan |
