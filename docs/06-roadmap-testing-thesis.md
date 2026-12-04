# 06. Lộ trình 16 Tuần, Kiểm thử & Định hướng Báo cáo ĐATN — KotoFlow

> Tài liệu lập kế hoạch thực hiện cho **1 sinh viên trong 16 tuần** (8 Sprint x 2 tuần), quản trị rủi ro, chiến lược kiểm thử đa tầng và hướng dẫn thực nghiệm định lượng phục vụ viết báo cáo & bảo vệ trước Hội đồng.
>
> Liên kết liên quan: [README.md](./README.md) | [01-product-requirements.md](./01-product-requirements.md) | [04-api-and-ai-spec.md](./04-api-and-ai-spec.md)

---

## 1. Lộ trình Triển khai 16 Tuần (1 Sinh viên — 8 Sprint)

### 1.1. Sơ đồ 5 Cột mốc Chính (Milestones)

```mermaid
flowchart LR
    M1["M1 (Tuần 1-4): Nền tảng, DB & Lộ trình JLPT N5-N2"] --> M2["M2 (Tuần 5-6): FSRS-5 Engine & Flashcard UI"]
    M2 --> M3["M3 (Tuần 7-10): SudachiPy, Shadowing Studio & Thi thử JLPT"]
    M3 --> M4["M4 (Tuần 11-14): AI Tutor (+ Gợi ý trả lời), Gamification & P1"]
    M4 --> M5["M5 (Tuần 15-16): Kiểm thử, Thực nghiệm & Bảo vệ ĐATN"]
```

### 1.2. Kế hoạch Chi tiết theo Sprint (2 tuần/Sprint)

| Sprint | Thời gian | Phạm vi công việc chính | Đầu ra (Deliverables) & Tiêu chí Hoàn thành (DoD) |
| :--- | :--- | :--- | :--- |
| **Sprint 1** | Tuần 1–2 | Khởi tạo Monorepo, Docker Compose (Postgres, Redis, MinIO), Prisma Schema, ETL Seed dữ liệu mở | - Chạy `docker compose up` lên đủ dịch vụ.<br>- Seed thành công `dict_entries` (JMdict), `kanji_entries` (KANJIDIC2), KanjiVG SVG & khóa học mẫu N5–N2. |
| **Sprint 2** | Tuần 3–4 | Auth (JWT + Refresh Rotation), Profile/Onboarding, Curriculum Viewer, KanjiVG Animator, Dictionary Search | - Đăng ký/đăng nhập bảo mật, xem bài học từ vựng/Kanji/ngữ pháp (N5–N2), tra từ điển có `pg_trgm`. |
| **Sprint 3** | Tuần 5–6 | **FSRS-5 Engine** (`ts-fsrs`), Hàng đợi thẻ đến hạn, Phiên ôn tập Flashcard (phím tắt), Ghi `srs_review_logs` | - Hoàn thành vòng đời thẻ New/Learning/Review/Relearning; lưu log trước/sau; giao diện ôn tập mượt mà. |
| **Sprint 4** | Tuần 7–8 | **Python FastAPI NLP** (SudachiPy + Căn chỉnh Furigana + Edge-TTS/ffmpeg timestamps), **Smart Reading & Shadowing Studio**, 1-click Sentence Mining | - Bài đọc hiển thị `<ruby>` chính xác 3 chế độ; click từ tra popover < 150ms; lưu từ + câu vào SRS; hoàn thành **Shadowing Studio** (đồng bộ câu, Loop, Echo Dừng-Nhại, ghi âm & so sánh A/B). |
| **Sprint 5** | Tuần 9–10 | **JLPT Mock Exam** (3 phần, Strict audio 1 lần, auto-save), Chấm điểm 180 + điểm liệt (N5–N2), Chẩn đoán & Đẩy câu sai sang SRS | - Làm trọn vẹn 1 đề mẫu mỗi cấp N5/N4/N3/N2, tự nộp khi hết giờ, tính đúng điều kiện liệt 19/60 và xuất thẻ SRS. |
| **Sprint 6** | Tuần 11–12 | **AI Tutor**: Roleplay (SSE streaming + **3 phương án trả lời đề xuất theo sắc thái** + Furigana), Writing Grader (JSON diff), Sentence Explainer (Redis cache + Quota) | - Kết thúc **toàn bộ P0 MVP** cuối tuần 12. Sẵn sàng test nội bộ toàn bộ luồng khép kín. |
| **Sprint 7** | Tuần 13–14 | **Hoàn thiện P1**: Người dùng dán văn bản tự phân tích, Chấm độ khớp Shadowing qua Web Speech API (`ja-JP`), Bảng xếp hạng tuần (Redis ZSET), Huy hiệu, Heatmap, Leech view, Admin CRUD | - Hoàn thiện các tính năng điểm nhấn P1, giao diện Responsive Mobile, xử lý IME tiếng Nhật hoàn chỉnh. |
| **Sprint 8** | Tuần 15–16 | Kiểm thử (Unit, Integration, E2E, k6), Chạy **4 thực nghiệm định lượng**, Deploy bản Demo, Viết Báo cáo & Slide | - Tất cả test pass; hoàn thành số liệu thực nghiệm FSRS-5 vs SM-2, NLP accuracy, SUS survey; đóng băng code bảo vệ. |

---

## 2. Quản trị Rủi ro cho Đề tài Cá nhân (Risk Register)

| Rủi ro | Mức độ | Dấu hiệu nhận biết | Phương án Giảm thiểu & Dự phòng |
| :--- | :---: | :--- | :--- |
| **Quá tải biên soạn nội dung N5–N2** | Cao | Tốn quá nhiều thời gian nhập bài học/đề thi thay vì code | Dùng Pipeline ETL dữ liệu mở (JMdict, KANJIDIC2, KanjiVG, Tatoeba). Giới hạn dữ liệu mẫu chất lượng: 8–12 bài học/cấp, 10–15 bài đọc & hội thoại Shadowing trải đều N5–N2, 1–2 đề thi thử mỗi cấp N5–N2. |
| **Chi phí / Độ trễ / Lỗi định dạng từ LLM API** | Cao | Trả về JSON hỏng khi chấm viết; hết quota miễn phí khi demo | Dùng Pydantic structured output / JSON mode; cache câu giải thích trên Redis; giới hạn quota ngày/user; chuẩn bị bản ghi mock fallback nếu mất mạng tại phòng bảo vệ. |
| **Sai sót căn chỉnh Furigana với từ ghép hiếm** | Trung bình | Furigana lệch ký tự ở các từ ngoại lệ (VD: *jukujikun* như `今日 -> きょう`) | Đưa danh sách các từ bất quy tắc phổ biến vào bảng ngoại lệ; các từ không tách khít *okurigana* sẽ fallback gắn Furigana chung cho cả từ gốc Kanji. |
| **Chậm tiến độ do làm 1 mình** | Trung bình | Sprint 4 hoặc 6 bị lố sang tuần sau | Tuân thủ cứng ranh giới **P0 vs P1**: nếu hết Tuần 12 chưa xong P0 thì cắt toàn bộ P1 sang phần "Hướng phát triển" để tập trung test & báo cáo. |
| **Thiếu timestamp đồng bộ audio bài đọc** | Thấp | Khó khớp `start_ms`/`end_ms` từng câu thủ công | Sinh audio theo từng câu bằng Edge-TTS rồi ghép file bằng `ffmpeg` -> biết chính xác tuyệt đối `start_ms`/`end_ms` từng câu tự động 100%! |
| **Chấm điểm JLPT không sát thực tế** | Thấp | Điểm thô khác cách quy đổi IRT của kỳ thi JLPT thật | Ghi rõ trong báo cáo ĐATN: áp dụng mô hình tính điểm trọng số theo section (thang 60/phần, điểm liệt ≥ 19/60) mô phỏng cấu trúc JLPT chuẩn. |

---

## 3. Chiến lược Kiểm thử & Đảm bảo Chất lượng

| Tầng kiểm thử | Công cụ | Đối tượng & Kịch bản kiểm thử trọng tâm |
| :--- | :--- | :--- |
| **Unit Test** | Jest / Vitest (NestJS), Pytest (FastAPI) | - Máy trạng thái FSRS-5 (`Again/Hard/Good/Easy` qua nhiều chu kỳ, kích hoạt `is_leech` tại `lapses = 8`).<br>- Logic tính điểm liệt JLPT (test case tổng điểm 120 nhưng 1 phần đạt 18/60 -> vẫn `FAILED`).<br>- Bộ 50 test case tiếng Nhật khó cho thuật toán căn chỉnh Furigana (`食べる`, `取り組み`, `今日`, `お姉さん`). |
| **Integration Test** | Supertest + Test DB (Postgres/Redis) | - Luồng Transaction: Chấm thẻ FSRS -> ghi `srs_review_logs` -> cộng XP -> cập nhật `daily_activity_logs`.<br>- Hợp đồng API nội bộ NestJS ↔ FastAPI và kiểm tra `Idempotency-Key`, `AI_QUOTA_EXCEEDED`. |
| **E2E Test** | Playwright | 5 luồng End-to-End: (1) Đăng ký & Onboarding -> (2) Học bài & thêm thẻ -> (3) Ôn tập FSRS bằng phím tắt -> (4) Đọc bài & 1-click Sentence Mining -> (5) Nộp bài thi thử JLPT. |
| **Performance Test** | k6 | Kiểm thử tải `GET /dictionary/search`, `GET /srs/due` (p95 < 200ms với 50 VUs) và `POST /internal/nlp/analyze` (< 300ms). |

---

## 4. Định hướng Viết Báo cáo & Bảo vệ Đồ án Tốt nghiệp

### 4.1. Gợi ý Tên Đề tài Chuẩn Học thuật
1. **Tiếng Việt**: *Xây dựng hệ thống web hỗ trợ học và luyện thi tiếng Nhật chuẩn JLPT tích hợp thuật toán lặp lại ngắt quãng FSRS-5, xử lý ngôn ngữ tự nhiên tiếng Nhật và trợ lý AI*
   **Tiếng Anh**: *Design and Implementation of a JLPT Japanese Learning Web Platform Integrating FSRS-5 Spaced Repetition, Japanese NLP, and AI Tutoring*
2. **Tiếng Việt (Nhấn mạnh AI/NLP)**: *Nghiên cứu và phát triển nền tảng học tiếng Nhật thông minh ứng dụng phân tích hình thái học và mô hình ngôn ngữ lớn*

### 4.2. Đề cương Báo cáo ĐATN (5 Chương)
- **Chương 1 — Tổng quan**: Bài toán học tiếng Nhật JLPT, khảo sát hiện trạng (Duolingo, Anki, Bunpro, Mazii, Satori Reader), mục tiêu và phạm vi đề tài.
- **Chương 2 — Cơ sở lý thuyết**: Mô hình lặp lại ngắt quãng (SM-2 vs **FSRS-5 DSR**), xử lý hình thái tiếng Nhật (**SudachiPy**), mô hình ngôn ngữ lớn (LLM) & kỹ thuật **Structured Output / Prompt Guardrails**, kiến trúc **Next.js / NestJS / FastAPI**.
- **Chương 3 — Phân tích và Thiết kế Hệ thống**: Use Cases, luồng học khép kín, kiến trúc 4 tầng, thiết kế CSDL (2 sơ đồ ERD + từ điển dữ liệu), đặc tả API & các thuật toán lõi.
- **Chương 4 — Cài đặt và Triển khai**: Tổ chức Monorepo, Pipeline ETL dữ liệu mở (JMdict, KANJIDIC2, KanjiVG), thuật toán căn chỉnh Furigana, đồng bộ audio theo câu, cấu hình Docker & triển khai.
- **Chương 5 — Kiểm thử, Thực nghiệm và Đánh giá**: Kết quả kiểm thử chức năng/hiệu năng, **4 thực nghiệm định lượng** dưới đây, kết luận và hướng phát triển (P2).

### 4.3. Bốn Thực nghiệm Định lượng Ghi điểm với Hội đồng

Để báo cáo có tính nghiên cứu và định lượng thuyết phục thay vì chỉ mô tả chức năng web:

1. **Thực nghiệm 1 — So sánh Hiệu quả Thuật toán FSRS-5 và SM-2**:
   - **Cách làm**: Chạy mô phỏng (hoặc sử dụng tập dữ liệu `srs_review_logs` kết hợp bộ benchmark mở FSRS) so sánh lịch ôn của FSRS-5 (`ts-fsrs`) với SM-2 truyền thống trên cùng chuỗi hành vi người học.
   - **Chỉ số đo**: **Log-Loss**, **RMSE** (sai số dự đoán xác suất nhớ), và **tổng số lượt ôn tập cần thiết** để duy trì tỷ lệ nhớ 90% trong 90 ngày (chứng minh FSRS-5 giảm 15–25% số lượt ôn dư thừa so với SM-2).
2. **Thực nghiệm 2 — Đánh giá Độ chính xác Pipeline NLP & Căn chỉnh Furigana**:
   - **Cách làm**: Xây dựng tập chuẩn (*ground truth*) gồm **100 câu tiếng Nhật** trải đều từ **N5 đến N2** (có chứa động từ chia thể, từ ghép Hán tự N2, kính ngữ, từ ngoại lệ).
   - **Chỉ số đo**: Độ chính xác tách từ (*Tokenization Accuracy / F1*), độ chính xác gán Furigana đúng đến từng ký tự Kanji (*Character-level Furigana Accuracy*), và độ trễ trung bình (`ms`/bài 500 chữ).
3. **Thực nghiệm 3 — Đánh giá Chất lượng & Chi phí Trợ lý AI**:
   - **Cách làm**: Chạy kiểm thử trên **30 câu viết có lỗi cố ý** (sai trợ từ, sai thì, sai chia thể, sai kính ngữ Keigo) ở cấp **N5–N2** và 10 phiên Roleplay kiểm tra tính phù hợp của **3 phương án trả lời đề xuất**.
   - **Chỉ số đo**: Tỷ lệ tuân thủ JSON Schema (`100%` không lỗi parse), tỷ lệ phát hiện và sửa đúng lỗi (*Correction Precision*), tính phù hợp trình độ của 3 phương án trả lời đề xuất, *Time-to-First-Token (TTFT)* của SSE Roleplay, và chi phí token trung bình mỗi phiên (kèm tỷ lệ tiết kiệm nhờ Redis cache).
4. **Thực nghiệm 4 — Khảo sát Trải nghiệm Người dùng (SUS — System Usability Scale)**:
   - **Cách làm**: Mời **10–15 sinh viên/người đang học tiếng Nhật** dùng thử đủ 1 vòng học khép kín (học bài -> đọc bài & luyện Shadowing -> ôn FSRS -> chat AI dùng gợi ý trả lời -> làm mini-test) và trả lời bảng hỏi chuẩn **10 câu SUS** (thang điểm 0–100).

### 4.4. Kịch bản Demo 10 Phút Trước Hội đồng
1. *(Phút 0–2)*: Giới thiệu bài toán (JLPT N5–N2), kiến trúc Hybrid & mở Dashboard cho thấy Streak, Daily Quests, số thẻ FSRS đến hạn.
2. *(Phút 2–4)*: Demo **Smart Reading & Shadowing Studio**: Bật/tắt 3 chế độ Furigana -> Bật chế độ **Echo (Dừng-Nhại)**, ghi âm 1 câu & phát đối chiếu A/B giọng mẫu/giọng người học -> Click 1 từ N2 bấm **1-click Lưu vào SRS** kèm câu ngữ cảnh.
3. *(Phút 4–6)*: Vào **Phiên ôn tập FSRS-5**: Lật thẻ vừa lưu, chỉ rõ thời gian ôn dự kiến thay đổi khác nhau ở 4 nút, chấm điểm bằng phím tắt và cho xem log `stability/difficulty` cập nhật.
4. *(Phút 6–8)*: Demo **AI Tutor**: Nhắn 2 lượt Roleplay (kịch bản N2 Keigo hoặc N5 Konbini) -> mở **3 phương án trả lời đề xuất theo sắc thái** (Cơ bản / Lịch sự / Mở rộng), bấm điền nhanh để phản hồi; sau đó nộp 1 câu sai ở **Writing Lab** để thấy diff sửa lỗi tiếng Việt.
5. *(Phút 8–10)*: Trình bày màn hình **Kết quả Thi thử JLPT** (chỉ rõ cơ chế điểm liệt 19/60 và chuẩn tổng đạt N5–N2) và **Số liệu 4 thực nghiệm định lượng** trên slide.
