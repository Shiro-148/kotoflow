# Đặc tả Kỹ thuật Hệ thống Web Học Tiếng Nhật — **KotoFlow**

> **Tài liệu Thiết kế Đặc tả (Software Specification Suite) cho Đồ án Tốt nghiệp (ĐATN)**
> - **Tên hệ thống đề xuất**: **KotoFlow** *(có thể điều chỉnh theo tên đề tài đăng ký với khoa/bộ môn)*
> - **Phạm vi trình độ hỗ trợ**: Chuẩn JLPT **N5 – N2** (Sơ cấp đến Trung cấp)
> - **Quy mô thực hiện**: **1 sinh viên thực hiện trong 16 tuần** (~3.5 – 4 tháng)
> - **Phiên bản tài liệu**: `v1.1`

---

## 1. Giới thiệu & Bài toán

Người học tiếng Nhật hướng tới chứng chỉ **JLPT (N5–N2)** tại Việt Nam thường gặp phải tình trạng phân mảnh công cụ:
- Học từ vựng/Kanji trên app đại trà (như Duolingo) thiếu chiều sâu ngữ pháp JLPT và cấu trúc đề thi chuẩn.
- Dùng công cụ lặp lại ngắt quãng thuần túy (như Anki) đòi hỏi tự cấu hình phức tạp và thiếu ngữ cảnh bài đọc/hội thoại liên kết.
- Đọc hiểu bài tiếng Nhật gặp rào cản tra từ thủ công từng chữ và không có công cụ chuyển câu vừa tra thành thẻ ôn tập tức thì (*Sentence Mining*).
- Tự học trực tuyến thiếu môi trường sản sinh ngôn ngữ (viết câu, hội thoại) có phản hồi tức thì, sửa lỗi tự nhiên và giải thích rõ bằng tiếng Việt.

**KotoFlow** giải quyết bài toán này bằng một nền tảng web khép kín (**Closed-loop Japanese Learning Platform**), kết nối chặt chẽ giữa **Lộ trình học JLPT**, **Đọc & Nghe thông minh (Japanese NLP)**, **Ôn tập ngắt quãng FSRS-5**, **Trợ lý AI theo trình độ JLPT**, **Thi thử chuẩn cấu trúc JLPT**, và **Gamification duy trì thói quen**.

---

## 2. Bốn Đóng góp Kỹ thuật Trọng tâm (Academic Differentiators)

Để đáp ứng yêu cầu chất lượng của một Đồ án Tốt nghiệp ngành Công nghệ Thông tin / Kỹ thuật Phần mềm, hệ thống tập trung vào 4 điểm nhấn kỹ thuật có thể đo lường và thực nghiệm:

1. **Thuật toán Ôn tập Ngắt quãng FSRS-5 (*Free Spaced Repetition Scheduler*)**: Thay thế thuật toán SM-2 cổ điển bằng mô hình DSR (Difficulty – Stability – Retrievability) hiện đại, cá nhân hóa lịch ôn theo xác suất ghi nhớ mục tiêu (`request_retention = 0.90`), tự động phát hiện thẻ khó (*Leech*) và lưu nhật ký ôn tập đầy đủ để thực nghiệm so sánh định lượng với SM-2.
2. **Pipeline Xử lý Ngôn ngữ Tiếng Nhật (Japanese NLP với SudachiPy) & Shadowing Studio**: Tách từ hình thái tiếng Nhật, chuyển đổi Katakana sang Hiragana, **căn chỉnh Furigana chính xác ở cấp ký tự Kanji** (loại bỏ phần *okurigana* dư thừa), đối chiếu cấp độ JLPT, hỗ trợ **luyện nói nhại theo (Shadowing)** đồng bộ từng câu (lặp câu, tự dừng chờ lặp lại, ghi âm đối chiếu A/B với giọng mẫu bản xứ) và cho phép lưu từ/câu ngữ cảnh vào SRS chỉ với 1 cú nhấp chuột (*1-click Sentence Mining*).
3. **AI Tutor Kiểm soát Trình độ, Đề xuất Phương án Trả lời & Structured Output**: Ứng dụng LLM Orchestrator với ràng buộc từ vựng/ngữ pháp theo mục tiêu JLPT (N5–N2), Streaming hội thoại Roleplay qua SSE kèm **3 phương án trả lời đề xuất phân cấp sắc thái (Cơ bản / Lịch sự / Mở rộng) có Furigana & nghĩa tiếng Việt**, xuất kết quả chấm viết theo JSON Schema chuẩn hóa (Pydantic), kết hợp cơ chế cache hash và giới hạn quota theo ngày để tối ưu chi phí vận hành.
4. **Động cơ Thi thử & Chẩn đoán Năng lực JLPT**: Mô phỏng chặt chẽ 3 phần thi chuẩn JLPT (Từ vựng/Chữ Hán, Ngữ pháp & Đọc hiểu, Nghe hiểu *Choukai*), tính điểm theo quy tắc điểm liệt từng phần (≥ 19/60) và tổng điểm đạt từng cấp (N5 ≥ 80, N4 ≥ 90, N3 ≥ 95, N2 ≥ 90), tự động đề xuất chuyển câu sai vào bộ thẻ FSRS.

---

## 3. Tóm tắt Tech Stack & Kiến trúc

Hệ thống sử dụng kiến trúc **Hybrid Modular Monolith + Python AI/NLP Microservice** — tối ưu cho 1 sinh viên phát triển trong 16 tuần nhưng vẫn đảm bảo tính tách biệt trách nhiệm cho tác vụ AI/NLP:

| Tầng (Layer) | Công nghệ lựa chọn | Vai trò chính |
| :--- | :--- | :--- |
| **Frontend** | **Next.js (App Router)**, React, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, Zustand | Giao diện học tập SSR/CSR, trình đọc Furigana tương tác, Flashcard FSRS phím tắt, phòng thi JLPT, AI chat SSE |
| **Core Backend API** | **NestJS** (TypeScript), Prisma ORM, Swagger/OpenAPI, BullMQ | Nghiệp vụ cốt lõi: Auth, Curriculum, FSRS-5 Engine (`ts-fsrs`), JLPT Exam, Gamification, Admin, AI Proxy/Quota |
| **AI & NLP Service** | **Python FastAPI**, SudachiPy, `jaconv`, Pydantic, Gemini API / OpenAI-compatible SDK, Edge-TTS/Cloud TTS | Tách từ tiếng Nhật, gắn Furigana cấp ký tự Kanji, AI Roleplay streaming, Chấm viết JSON có cấu trúc, Giải thích câu |
| **Cơ sở dữ liệu & Cache** | **PostgreSQL 16** (`pg_trgm`), **Redis 7** | Lưu trữ dữ liệu quan hệ + JSONB + Full-text/trigram search từ điển; Rate limit, Leaderboard ZSET, AI cache, BullMQ |
| **Lưu trữ đối tượng & Hạ tầng** | **MinIO / Cloudflare R2**, **Docker Compose** | Lưu file audio bài nghe, phát âm TTS, SVG nét viết KanjiVG; đóng gói triển khai thống nhất |

---

## 4. Mục lục Bộ Tài liệu Đặc tả

| STT | Tài liệu | Nội dung chính | Ánh xạ Báo cáo ĐATN |
| :---: | :--- | :--- | :--- |
| 01 | [01-product-requirements.md](./01-product-requirements.md) | Phân tích khoảng trống sản phẩm, Actors, Luồng học khép kín, 8 nhóm yêu cầu chức năng (`FR-01`..`FR-08`) với Use Cases, NFRs và ma trận P0/P1/P2 | Chương 1 (Tổng quan) & Chương 2 (Phân tích yêu cầu) |
| 02 | [02-system-architecture.md](./02-system-architecture.md) | Kiến trúc tổng thể 4 tầng, 4 Sequence Diagrams chi tiết, cấu trúc Monorepo, Pipeline dữ liệu mở (JMdict, KANJIDIC2, KanjiVG, Tatoeba), bảo mật & triển khai | Chương 3 (Thiết kế kiến trúc hệ thống) |
| 03 | [03-database-design.md](./03-database-design.md) | Quy ước thiết kế, 2 sơ đồ ERD Mermaid hoàn chỉnh, đặc tả chi tiết hơn 25 bảng dữ liệu PostgreSQL và chiến lược Indexing | Chương 3 (Thiết kế cơ sở dữ liệu) |
| 04 | [04-api-and-ai-spec.md](./04-api-and-ai-spec.md) | Quy chuẩn REST API `/api/v1`, hợp đồng nội bộ NestJS ↔ FastAPI, công thức & máy trạng thái FSRS-5, pipeline SudachiPy + căn chỉnh Furigana, AI Prompting & Guardrails | Chương 3 & Chương 4 (Thuật toán lõi & Tích hợp AI/NLP) |
| 05 | [05-ui-ux-and-pages.md](./05-ui-ux-and-pages.md) | Design System cho tiếng Nhật (`Noto Sans JP`, `<ruby>` CSS), Sitemap App Router, Wireframe ASCII & đặc tả 7 màn hình trọng tâm, Accessibility | Chương 4 (Cài đặt giao diện & Trải nghiệm người dùng) |
| 06 | [06-roadmap-testing-thesis.md](./06-roadmap-testing-thesis.md) | Kế hoạch 16 tuần (8 Sprint x 2 tuần), quản trị rủi ro, chiến lược kiểm thử (Unit/Integration/E2E/k6), đề cương báo cáo & 4 thực nghiệm định lượng | Chương 5 (Kiểm thử, Thực nghiệm & Kết luận) |

---

## 5. Tóm tắt Phân cấp Phạm vi (1 Sinh viên — 16 Tuần)

Để đảm bảo bảo vệ ĐATN đúng hạn với chất lượng cao, toàn bộ tính năng được chia làm 3 mức độ ưu tiên:

| Mức ưu tiên | Ý nghĩa | Các hạng mục thuộc phạm vi |
| :---: | :--- | :--- |
| **P0 (MVP Cốt lõi — Bắt buộc)** | Đảm bảo hệ thống hoàn chỉnh vòng lặp học tập để bảo vệ trước Hội đồng | Auth (JWT), Seeding từ điển JMdict/KANJIDIC2/KanjiVG & lộ trình mẫu N5–N2, FSRS-5 hoàn chỉnh (`ts-fsrs`), Smart Reader & **Shadowing** (SudachiPy Furigana + popup tra từ + 1-click SRS + đồng bộ audio câu + lặp câu + ghi âm so sánh A/B), Thi thử JLPT tối thiểu 1–2 đề mỗi cấp N5–N2 + chấm điểm liệt, AI Roleplay (kèm **3 phương án trả lời đề xuất**) + AI Writing Grader + AI Explain, Streak & XP & Daily Quests cơ bản, Lightweight Admin CRUD |
| **P1 (Hoàn thiện điểm nhấn)** | Nâng cao trải nghiệm & giá trị học thuật sau khi P0 chạy ổn định | OAuth Google, Người học tự dán văn bản tiếng Nhật để phân tích Furigana, Chấm khớp phát âm Shadowing bằng Web Speech API (`ja-JP`), Bảng xếp hạng tuần (Redis ZSET) & Huy hiệu, Heatmap 365 ngày, Leech detection nâng cao |
| **P2 (Mở rộng / Future Work)** | Nêu trong phần Hướng phát triển của báo cáo (hoặc làm thêm nếu dư thời gian) | Nhận diện giọng nói STT (Whisper) chấm phát âm/ngữ điệu chuyên sâu, Chế độ thi N1, Thanh toán gói Pro, Ứng dụng di động React Native / PWA offline đầy đủ |
