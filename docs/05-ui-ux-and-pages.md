# 05. Đặc tả Giao diện, Sitemap & Trải nghiệm Người dùng (UI/UX) — KotoFlow

> Tài liệu đặc tả Hệ thống Thiết kế (Design System) tối ưu cho chữ Nhật, Sitemap trên Next.js App Router, Wireframe ASCII cho 7 màn hình trọng tâm và tiêu chuẩn Accessibility (A11y) / Xử lý IME tiếng Nhật.
>
> Liên kết liên quan: [01-product-requirements.md](./01-product-requirements.md) | [04-api-and-ai-spec.md](./04-api-and-ai-spec.md)

---

## 1. Hệ thống Thiết kế (Design System) — Phong cách *Warm Editorial Soft-Brutalism (Washi & Ink)*

### 1.1. Định hướng Thẩm mỹ & Cảm hứng
KotoFlow áp dụng ngôn ngữ thiết kế **Warm Editorial Soft-Brutalism** (lấy cảm hứng từ sổ tay học thuật / giấy *Washi* Nhật Bản kết hợp đường viền mực sắc nét hiện đại):
- **Nền kem ấm (Warm Cream Canvas)** thay cho nền trắng chói giúp giảm mỏi mắt khi học Kanji, đọc hiểu và ôn thẻ FSRS thời gian dài.
- **Đường viền mực than rõ nét (`1.5px solid #1E293B`)** kết hợp **đổ bóng cứng nhẹ (Hard-offset Shadow `3px–4px`)** tạo cảm giác nút bấm vật lý, thẻ flashcard và khối khóa học có chiều sâu rõ ràng, trẻ trung nhưng vẫn nghiêm túc chuẩn học thuật.
- **Điều chỉnh cân bằng cho màn hình tập trung cao**: Giữ trọn nét *Soft-Brutalism* ở Landing Page, Dashboard, Card khóa học, Nút CTA chính và Flashcard FSRS; tại các không gian dày đặc chữ như **Smart Reading**, **AI Chat** và **Phòng thi thử JLPT**, giảm độ dày đổ bóng (`1px`–`2px` hoặc chỉ dùng viền mảnh `#D6CEB8` / `#1E293B`) để không gây rối thị giác.

### 1.2. Bảng màu Chủ đạo & Ngữ nghĩa (Design Tokens)

| Nhóm Token | Tên biến CSS | Mã màu (Light — Mặc định) | Mã màu (Dark Mode) | Ứng dụng chính |
| :--- | :--- | :---: | :---: | :--- |
| **Nền chính (Canvas)** | `--bg-cream` | `#FCF9F0` | `#161512` | Nền tổng thể toàn trang (*Warm Ivory / Washi*) |
| **Nền phân khu ấm** | `--bg-butter` | `#FBF2D5` | `#211E17` | Dải nền phân tách khu vực (Hero accent, Featured Courses) |
| **Bề mặt thẻ (Card)** | `--bg-surface` | `#FFFFFF` | `#1F1D19` | Thẻ khóa học, Flashcard, khung bài đọc, bảng dữ liệu |
| **Mực chính (Ink)** | `--ink-primary` | `#1E293B` | `#F5F0E1` | Tiêu đề đậm, chữ Nhật chính, đường viền `1.5px`, nút CTA đậm |
| **Chữ phụ (Muted Ink)** | `--ink-secondary` | `#57534E` | `#A8A29E` | Mô tả phụ, metadata, phiên âm phụ, placeholder |
| **Vàng nhấn (Signature)** | `--accent-gold` | `#FACC15` (nền nhạt `#FEF3C7`) | `#EAB308` | Điểm nhấn đặc trưng: Bento tiles, Streak, XP, Highlight câu đang Shadowing |
| **Xanh trời phụ trợ** | `--accent-sky` | `#38BDF8` (nền nhạt `#E0F2FE`) | `#0EA5E9` | Minh họa thẻ khóa học, nút Easy FSRS, trạng thái đang phát |
| **Đỏ son Nhật (Hanko)** | `--accent-vermilion` | `#DC2626` (nền nhạt `#FEE2E2`) | `#F87171` | Con dấu logo Nhật, nút Again FSRS, cảnh báo điểm liệt JLPT |
| **Xanh ngọc (Success)** | `--accent-emerald` | `#059669` (nền nhạt `#D1FAE5`) | `#34D399` | Nút Good FSRS, trạng thái Đạt (Pass), hoàn thành Daily Quest |
| **Viền & Bóng cứng** | `--border-ink` / `--shadow-ink` | `#1E293B` / `4px 4px 0 #1E293B` | `#44403C` / `4px 4px 0 #000000` | Viền thẻ nổi bật, thanh tính năng 3 cột, nút bấm tương tác |

- **Màu ngữ nghĩa cho 4 nút đánh giá FSRS-5** (tất cả đều có viền `1.5px solid var(--ink-primary)` và bóng cứng `2px 2px 0` khi hover):
  - `1 - Again` (Quên): Nền `#FEE2E2`, chữ/nhấn `#DC2626`
  - `2 - Hard` (Khó): Nền `#FEF3C7`, chữ/nhấn `#B45309`
  - `3 - Good` (Tốt): Nền `#D1FAE5`, chữ/nhấn `#047857`
  - `4 - Easy` (Dễ): Nền `#E0F2FE`, chữ/nhấn `#0369A1`
- **Màu nhãn cấp độ JLPT** (dạng pill viền mực mảnh, nền pastel ấm đồng bộ):
  - `N5`: Nền `#D1FAE5`, chữ `#065F46` (Xanh ngọc)
  - `N4`: Nền `#E0F2FE`, chữ `#075985` (Xanh trời)
  - `N3`: Nền `#FEF3C7`, chữ `#92400E` (Vàng hổ phách)
  - `N2`: Nền `#FFE4E6`, chữ `#9F1239` (Đỏ son / Hoa anh đào đậm)

### 1.3. Motifs & Thành phần Giao diện Đặc trưng (Signature Components)
1. **Nút bấm xúc giác (Tactile Editorial Buttons)**:
   - *Primary CTA*: Nền mực đậm `#1E293B`, chữ trắng, bo góc `10px`, bóng nhấn khi hover.
   - *Secondary / Outlined CTA*: Nền trắng `#FFFFFF`, viền `1.5px solid #1E293B`, bóng đáy `0 4px 0 #1E293B` (khi nhấn trượt xuống `translateY(2px)` và bóng co lại `0 2px 0`).
2. **Thanh Giới thiệu / Thống kê Nổi (Floating Feature Bar)**:
   - Hộp ngang nền trắng bo góc `16px`, viền `1.5px solid #1E293B`, bóng cứng `0 5px 0 #1E293B`, chia 3 cột có đường ngăn dọc mảnh và icon nét mảnh `1.5px` đặt trong ô vuông bo góc.
3. **Lưới Bento Bo Góc Bất Đối Xứng (Asymmetric Bento Hero Grid)**:
   - Lưới hình học 6 ô kết hợp góc bo lớn (`28px`) và góc vuông nhẹ (`6px`), xen kẽ nền trắng `#FFFFFF` và nền kem vàng `#FEF6D8`, ở tâm là huy hiệu tròn xoay nhẹ (VD: nút Play **Shadowing / JLPT N5–N2**) cùng icon nét mực mảnh đại diện cho Kanji, FSRS, Audio, AI, Thi thử.
4. **Thẻ Khóa học & Bài đọc (Editorial Cards)**:
   - Thẻ nền trắng `#FFFFFF`, viền `1.5px solid #1E293B`, bo góc `16px`, phần đầu có khối minh họa màu tương phản (Vàng mù tạt `#FACC15`, Xanh trời `#38BDF8`, Đen mực `#1E293B`, Hồng đào `#FDA4AF`), phần chân có nút CTA đậm `#1E293B` bên trái và thông số bài học/thẻ bên phải.

### 1.4. Typography & Quy chuẩn Hiển thị `<ruby>` (Furigana)
- **Font Stack**:
  - Tiêu đề & UI tiếng Việt: `Plus Jakarta Sans` (trọng lượng `600/700/800`, letter-spacing `-0.02em`), fallback `Inter`, `system-ui`, `sans-serif`.
  - Tiếng Nhật (từ vựng, hội thoại, flashcard): `Noto Sans JP`, `Hiragino Kaku Gothic ProN`, `Yu Gothic`, `sans-serif`.
  - Chế độ đọc bài dài (*Reading Mode*): Tùy chọn chuyển giữa `Noto Sans JP` và `Shippori Mincho` (chữ có chân dễ đọc văn bản dài trên nền giấy kem *Washi*).
- **Quy tắc CSS bắt buộc cho Furigana (`<ruby>` / `<rt>`)**:
  - `line-height` của đoạn văn có Furigana phải đạt tối thiểu **`2.2` – `2.4`** để chữ `<rt>` ở dòng dưới không chạm vào chân chữ dòng trên.
  - Cỡ chữ `<rt>`: `0.55em`, màu nâu mực ấm (`#92400E` hoặc `#475569`), `user-select: none` (khi người dùng copy câu tiếng Nhật sẽ không bị dính lẫn phần phiên âm Hiragana).
- **Xử lý Bộ gõ tiếng Nhật (IME Guard)**:
  - Trên các ô nhập liệu tiếng Nhật (AI Roleplay chat, Writing Lab, Tra từ điển), lắng nghe `onCompositionStart` / `onCompositionEnd`: khi `isComposing === true`, phím `Enter` chỉ dùng để xác nhận chọn chữ Kanji trong IME, **không** kích hoạt submit form.

---

## 2. Sitemap & Ma trận Route (Next.js App Router)

| Route Path | Quyền truy cập | Mô tả trang |
| :--- | :---: | :--- |
| `/` | Public | Landing page giới thiệu tính năng, so sánh lộ trình N5–N2, CTA dùng thử |
| `/login`, `/register` | Public | Đăng nhập, Đăng ký |
| `/onboarding` | Learner | Chọn trình độ, mục tiêu JLPT (N5–N2), số thẻ mới/ngày |
| `/dashboard` | Learner | Tổng quan: Streak, Daily Quests, nút Ôn FSRS đến hạn, Tiến độ lộ trình, Heatmap |
| `/courses` | Learner | Danh sách khóa học N5, N4, N3, N2 |
| `/courses/[code]` | Learner | Cây Chương -> Bài học của 1 khóa |
| `/lessons/[id]` | Learner | Học Từ vựng, KanjiVG, Ngữ pháp & Quiz cuối bài |
| `/dictionary` | Public / Learner | Tra cứu Từ điển JMdict & Chi tiết Kanji |
| `/srs` | Learner | Tổng quan bộ thẻ, thống kê Retention, quản lý thẻ Leech |
| `/srs/review` | Learner | Phiên ôn tập Flashcard FSRS-5 toàn màn hình |
| `/reading` | Learner | Thư viện bài đọc & hội thoại Shadowing phân cấp N5–N2 & dán văn bản phân tích (P1) |
| `/reading/[id]` | Learner | Smart Reading & Shadowing Studio Workbench |
| `/exams` | Learner | Danh sách đề thi thử JLPT N5–N2 & lịch sử điểm |
| `/exams/[id]/take` | Learner | Phòng thi thử JLPT tính giờ 3 phần |
| `/exams/attempts/[attemptId]` | Learner | Báo cáo kết quả, kiểm tra điểm liệt & chẩn đoán kỹ năng |
| `/ai` | Learner | Hub Trợ lý AI: Chọn kịch bản Roleplay (N5–N2) & Writing Lab |
| `/ai/roleplay/[sessionId]` | Learner | Phòng hội thoại AI Roleplay streaming + Furigana + 3 Đề xuất phương án trả lời |
| `/ai/writing` | Learner | Writing Lab chấm câu & hiển thị diff sửa lỗi |
| `/leaderboard` & `/profile` | Learner | Bảng xếp hạng tuần (P1), Huy hiệu, Cài đặt tài khoản |
| `/admin` | Admin | Dashboard quản trị: Bài đọc (auto-tokenize), Khóa học, Đề thi, AI Usage |

---

## 3. Đặc tả & Wireframe ASCII Cho 7 Màn hình Trọng tâm

### Màn 1: Learner Dashboard (`/dashboard`)
- **Mục đích**: Cung cấp điểm xuất phát rõ ràng mỗi ngày trong vòng 3 giây (Hôm nay cần ôn bao nhiêu thẻ? Nhiệm vụ gì? Chuỗi ngày ra sao?).

```text
+-----------------------------------------------------------------------------+
| [Logo] KotoFlow   [Lộ trình] [Ôn FSRS (24)] [Đọc] [Thi thử] [AI]  [🔥12] |
+-----------------------------------------------------------------------------+
| Chào Minh Anh! Mục tiêu: [JLPT N4]            Quota AI hôm nay: 25/30 lượt  |
+---------------------------------------+-------------------------------------+
| KHU VỰC ÔN TẬP HÔM NAY                | NHIỆM VỤ HÀNG NGÀY (Daily Quests)   |
| +-----------------------------------+ | [x] Ôn tập 15 thẻ SRS      (+20 XP) |
| | Cần ôn: 24 thẻ (18 Ôn + 6 Mới)    | | [ ] Đọc xong 1 bài N4      (+25 XP) |
| | Thời gian dự kiến: ~7 phút        | | [ ] Thực hành 1 phiên AI   (+30 XP) |
| | [ === BẮT ĐẦU ÔN TẬP FSRS === ]   | | Tiến độ XP ngày: 35 / 50 XP       |
| +-----------------------------------+ +-------------------------------------+
| LỘ TRÌNH HIỆN TẠI                     | THÓI QUEN HỌC TẬP (Heatmap 365 ngày)|
| JLPT N4 - Chương 3: Thể Khả Năng      | [][■][■][■][ ][■][■]...             |
| [████████████░░░░░░] 62%  [Học tiếp]  | Chuỗi hiện tại: 12 ngày | Freeze: 1 |
+---------------------------------------+-------------------------------------+
```

### Màn 2: Màn hình Học Bài / KanjiVG & Ngữ pháp (`/lessons/[id]`)
- **Thành phần chính**:
  - Tab chuyển đổi: `Từ vựng` | `Kanji` | `Ngữ pháp` | `Kiểm tra nhanh`.
  - Tại tab **Kanji**: Khung bên trái hiển thị **SVG Animator (KanjiVG)** có thanh điều khiển `[Phát lại] [Từng nét] [Tốc độ]`, bên phải hiển thị Âm Hán Việt, Âm On/Kun, Bộ thủ và nút `[+ Thêm vào SRS]`.

### Màn 3: Phiên Ôn tập FSRS-5 (`/srs/review`)
- **Trải nghiệm không xao nhãng (Distraction-free)**: Ẩn thanh sidebar chính, chỉ giữ thanh tiến độ ở trên cùng (`12 / 24 thẻ`).
- **Phím tắt bàn phím**: `Space` (Lật thẻ), `R` (Nghe lại Audio), `1` (`Again`), `2` (`Hard`), `3` (`Good`), `4` (`Easy`).

```text
+-----------------------------------------------------------------------------+
| [<- Thoát]   Tiến độ: [████████████░░░░░░░░] 12 / 24     [Học mới: 4 | Ôn:8] |
+-----------------------------------------------------------------------------+
|                                                                             |
|                   +-------------------------------------+                   |
|                   |  [Từ vựng · N4]           [🔊 Audio]|                   |
|                   |                                     |                   |
|                   |               図書館                |                   |
|                   |             (としょかん)            |                   |
|                   | ----------------------------------- |                   |
|                   | Nghĩa: Thư viện                     |                   |
|                   | Ví dụ: 毎日図書館で勉強します。     |                   |
|                   | (Mỗi ngày tôi học ở thư viện.)      |                   |
|                   |           [✨ Hỏi AI giải thích]    |                   |
|                   +-------------------------------------+                   |
|                                                                             |
|    [ 1. Again ]         [ 2. Hard ]         [ 3. Good ]         [ 4. Easy ] |
|     (< 10 phút)          (1 ngày)            (6 ngày)            (14 ngày)  |
+-----------------------------------------------------------------------------+
```

### Màn 4: Smart Reading & Shadowing Studio (`/reading/[id]`)
- **Tương tác cốt lõi**: Click vào bất kỳ từ nào trong văn bản sẽ mở Popover ngay cạnh từ đó; khi bật **Shadowing Studio**, câu đang đọc sáng nền vàng nhạt (`bg-amber-50`), hỗ trợ 3 chế độ (`Liên tục`, `Lặp câu`, `Echo Dừng-Nhại`), ghi âm giọng nói người học (`MediaRecorder`), hiển thị dạng sóng Waveform và phát đối chiếu A/B (`Giọng mẫu` vs `Giọng của tôi`).

```text
+-----------------------------------------------------------------------------+
| [<- Thư viện]  Bài đọc N2: リモートワークの普及 (Phổ cập làm việc từ xa)     |
| Furigana: (o) Thông minh ( ) Tất cả ( ) Ẩn | Font: [Sans/Mincho]            |
+-----------------------------------------------------------------------------+
| SHADOWING STUDIO: [▶ Phát] [00:18/01:25] Tốc độ:[0.85x v]                   |
| Chế độ: ( ) Liên tục  ( ) Lặp câu  (o) Echo (Tự dừng nhại: 1.2x)            |
| Ghi âm: [🎙 Ghi âm câu này]  [▶ Nghe mẫu] [▶ Giọng tôi]  ▂▄▆█▅▃▂▄▆▃        |
+-----------------------------------------------+-----------------------------+
| VĂN BẢN BÀI ĐỌC                               | TRA TỪ & NGỮ CẢNH           |
|                                               | +-------------------------+ |
| 近年、企業の [導入] が急速に進んでいる。       | | 導入 (どうにゅう) · N2  | |
|              ^^^^^^                           | | Loại: Danh từ / する-V  | |
|                                               | | Nghĩa: Áp dụng, đưa vào | |
| [Đang Shadowing >>] 在宅勤務によって通勤時間  | | Kanji: 導(ĐẠO) 入(NHẬP) | |
| が削減される一方、コミュニケーション不足も    | |                         | |
| 課題となっている。  [⏳ Dừng chờ nhại: 3.2s]  | | [+ Lưu từ & câu vào SRS]| |
|                                               | | [✨ AI giải thích câu]  | |
+-----------------------------------------------+-----------------------------+
```

### Màn 5: AI Tutor Hub — Roleplay (Đề xuất Trả lời) & Writing Lab (`/ai/roleplay/[sessionId]` & `/ai/writing`)
- **Roleplay**: Giao diện chia 2 cột trên Desktop: Trái là khung chat có nút bật/tắt Furigana cho từng tin nhắn AI và **Khay 3 Phương án Trả lời Đề xuất** (có thể thu gọn/mở rộng) phân theo sắc thái (`Cơ bản` / `Lịch sự - Keigo` / `Tự nhiên & Mở rộng`). Bấm vào 1 phương án sẽ điền thẳng vào ô nhập để chỉnh sửa hoặc bấm `[Gửi ngay]` / `[+ SRS]`. Phải là bảng thông tin kịch bản, danh sách mục tiêu cần đạt và nút `[Kết thúc & Chấm điểm]`.

```text
+-----------------------------------------------------------------------------+
| [<- Kịch bản AI]  Báo cáo tiến độ dự án (JLPT N2 · Keigo)    [Kết thúc]     |
+-------------------------------------------------+---------------------------+
| KHUNG HỘI THOẠI                                 | MỤC TIÊU KỊCH BẢN         |
| [AI - Trưởng nhóm]                  [Furigana]  | [x] Chào hỏi mở đầu       |
| 「お疲れ様です。今週の進捗はいかがでしょうか。」  | [ ] Báo cáo tiến độ 80%   |
|                                                 | [ ] Đề xuất lịch họp mới  |
| +--- 💡 ĐỀ XUẤT 3 PHƯƠNG ÁN TRẢ LỜI [Ẩn v] ---+ |                           |
| | [1. Cơ bản] 順調に進んでいます。            | | Quota hôm nay: 24/30 lượt |
| |   (Đang tiến triển thuận lợi ạ.)  [Điền][SRS]|                           |
| | [2. Lịch sự/Keigo] おかげさまで8割ほど完了  | |                           |
| |   いたしました。(Nhờ anh/chị đã xong ~80%.) | |                           |
| | [3. Mở rộng] 順調ですが、1点ご相談したい件  | |                           |
| |   がございます。(Thuận lợi nhưng có 1 điểm..)|                           |
| +---------------------------------------------+ |                           |
| [ Nhập câu tiếng Nhật (IME Safe)... ] [ Gửi ]   |                           |
+-------------------------------------------------+---------------------------+
```

- **Writing Lab**: Ô nhập văn bản tiếng Nhật (kèm guard IME) -> Kết quả trả về hiển thị **Inline Diff** (gạch ngang đỏ từ sai, xanh lá từ sửa), thang điểm tự nhiên `1–5 ★`, giải thích tiếng Việt từng lỗi và nút lưu câu đã sửa vào SRS.

### Màn 6: Phòng Thi Thử JLPT & Kết quả Chẩn đoán (`/exams/[id]/take` & `/exams/attempts/[attemptId]`)
- **Phòng thi**: Header cố định đếm ngược theo từng phần (`Phần 1: Từ vựng/Kanji — 25:00`). Thanh phải là bảng điều hướng số câu (`1`..`35`) đánh dấu câu đã chọn/đánh dấu xem lại (*Flag*). Với phần Nghe (*Choukai*) ở chế độ **Strict Exam**, nút Play chỉ bấm được 1 lần duy nhất (`audio_played_count === 0`).
- **Trang Kết quả**: Hiển thị huy hiệu `ĐẠT (PASSED)` hoặc `KHÔNG ĐẠT (FAILED - Điểm liệt Phần 3)` cùng 3 thanh điểm 0–60 (có vạch mốc liệt `19/60`), biểu đồ năng lực theo 5 kỹ năng và nút CTA `[+ Đưa 11 câu sai vào SRS]`.

### Màn 7: Gamification & Bảng Xếp hạng Tuần (`/leaderboard` & `/profile`)
- Hiển thị xếp hạng tuần hiện tại (Top 30 + vị trí của bản thân), bộ sưu tập Huy hiệu (đã mở khóa / chưa mở khóa kèm điều kiện), và phần cài đặt cá nhân hóa (trình độ mục tiêu, số thẻ mới/ngày, múi giờ, chế độ Furigana).

---

## 4. Trạng thái Biên & Khả năng Tiếp cận (Edge States & A11y)

| Tình huống | Cách xử lý UI/UX chuẩn |
| :--- | :--- |
| **Đang tải dữ liệu (Loading)** | Sử dụng Skeleton matching chính xác bố cục Card/Bài đọc, tránh nhảy layout (CLS). |
| **Hết thẻ ôn tập trong ngày** | Hiển thị màn hình chúc mừng hoàn thành mục tiêu ngày + gợi ý chuyển sang Đọc hiểu hoặc Luyện AI (Empty State tích cực). |
| **Rớt mạng khi đang ôn FSRS / Làm bài thi** | Hiển thị banner cảnh báo; với SRS lưu tạm hàng đợi thao tác retry trong Zustand; với Thi thử tận dụng bản auto-save gần nhất trên Server. |
| **Lỗi / Hết Quota AI** | Thông báo rõ số lượt đã dùng và thời điểm reset (`00:00` theo múi giờ người dùng), không làm crash trang. |
| **Không cấp quyền Micro (Shadowing)** | Giữ hoạt động đầy đủ 3 chế độ nghe đồng bộ (`Liên tục`, `Lặp câu`, `Echo Dừng-Nhại`), chỉ vô hiệu hóa nút ghi âm kèm tooltip hướng dẫn bật micro. |
| **Responsive Mobile (`< 768px`)** | Popover tra từ trong Bài đọc tự động chuyển thành **Bottom Sheet** trượt từ dưới lên để thao tác bằng ngón cái dễ dàng; bảng điều hướng câu hỏi Thi thử thu gọn thành Drawer; khay 3 phương án trả lời AI cuộn ngang mượt mà. |
