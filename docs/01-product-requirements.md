# 01. Đặc tả Yêu cầu Sản phẩm (PRD & SRS) — KotoFlow

> Tài liệu này đặc tả bài toán, phân tích khoảng trống thị trường, đối tượng sử dụng, luồng học tập khép kín, chi tiết yêu cầu chức năng (`FR-01` đến `FR-08`), yêu cầu phi chức năng (NFRs) và ma trận phân cấp phạm vi P0/P1/P2 cho **1 sinh viên trong 16 tuần**.
>
> Xem tổng quan bộ tài liệu tại [README.md](./README.md).

---

## 1. Đặt vấn đề & Phân tích Khoảng trống (Gap Analysis)

### 1.1. Hiện trạng người tự học tiếng Nhật JLPT (N5–N2)
Người học tiếng Nhật tại Việt Nam hướng tới kỳ thi JLPT thường gặp 3 rào cản lớn:
1. **Rời rạc công cụ**: Phải kết hợp giáo trình giấy (Minna no Nihongo, Soumatome, Shinkanzen Master) với từ điển (Mazii), phần mềm flashcard (Anki) và web đọc báo (NHK Easy) — không có dữ liệu đồng bộ về tiến độ hay lỗ hổng kiến thức.
2. **Thiếu thuật toán ôn tập tối ưu & công cụ luyện nói Shadowing gắn ngữ cảnh**: Nhiều ứng dụng dùng chu kỳ lặp cố định, không hỗ trợ *Sentence Mining* (lưu trực tiếp câu vừa đọc/vừa làm sai vào SRS) và thiếu chế độ *Shadowing* đồng bộ từng câu có ghi âm so sánh.
3. **Thiếu môi trường sản sinh ngôn ngữ (Output) có gợi ý dẫn dắt**: Người học nhớ mặt chữ nhưng khi vào hội thoại dễ bị "bí từ/bí ý", không có phương án trả lời mẫu phân cấp sắc thái (từ cơ bản N5 đến kính ngữ N3–N2) hoặc không biết câu mình viết tự nhiên đến mức nào.

### 1.2. Bảng so sánh & Khoảng trống mục tiêu

| Tiêu chí | Duolingo | Anki | Bunpro | Mazii | Satori Reader | **KotoFlow (Đề xuất)** |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| Lộ trình chuẩn JLPT N5–N2 | Hạn chế | Tự tải deck | Mạnh ngữ pháp | Cơ bản | Không | **Có (Từ vựng, KanjiVG, Ngữ pháp)** |
| Thuật toán SRS | Đơn giản | SM-2 / FSRS | SM-2 biến thể | Cơ bản | Thẻ đơn giản | **FSRS-5 chuẩn hóa + Leech + Log** |
| Đọc hiểu thông minh & Luyện nói **Shadowing** | Không | Không | Không | Tra từ rời | Đọc rất tốt (trả phí) | **SudachiPy + Popup + 1-click SRS + Shadowing Studio** |
| Thi thử JLPT chuẩn & chấm điểm liệt | Không | Không | Không | Có | Không | **Có (N5–N2) + Chẩn đoán + Đẩy câu sai sang SRS** |
| AI Roleplay (kèm **đề xuất phương án trả lời**) & Chấm viết | Hạn chế (trả phí) | Không | Không | Không | Không | **Có (3 gợi ý theo sắc thái + Giải thích Việt + JSON)** |
| Gamification duy trì thói quen | Rất mạnh | Không | Cơ bản | Cơ bản | Không | **Streak Freeze, XP, Quest, League, Heatmap** |

---

## 2. Đối tượng sử dụng & Phân quyền (Actors & Personas)

### 2.1. Bảng vai trò hệ thống

| Actor | Mô tả | Quyền hạn chính |
| :--- | :--- | :--- |
| **Guest** (Khách) | Người dùng chưa đăng nhập | Xem trang giới thiệu, xem thử mẫu bài học công khai, tra từ điển cơ bản (giới hạn lượt), đăng ký/đăng nhập |
| **Learner** (Người học) | Sinh viên/người đi làm học N5–N2 | Toàn quyền học lộ trình, ôn FSRS, đọc/nghe & luyện Shadowing, thi thử JLPT, dùng AI Tutor (trong quota ngày), xem thống kê & bảng xếp hạng |
| **Admin** (Quản trị) | Người vận hành hệ thống (sinh viên làm ĐATN / giảng viên) | CRUD khóa học, bài học, bài đọc/Shadowing (tự động kích hoạt NLP tokenize), đề thi JLPT, kịch bản AI, theo dõi AI token usage |

### 2.2. Chân dung người dùng điển hình (Personas)
- **Persona A — Minh Anh (Sinh viên năm 2, mục tiêu N5 -> N4)**: Học 20 phút/ngày trên laptop/điện thoại, hay quên mặt chữ Kanji và trợ từ `は/が`, cần Streak, Nhiệm vụ hàng ngày và **gợi ý phương án trả lời trong AI Roleplay** khi chưa tự bật ra được câu tiếng Nhật.
- **Persona B — Tuấn Kiệt (Kỹ sư chuẩn bị thi JLPT N3 -> N2 sau 4 tháng)**: Cần ôn tập mật độ cao bằng FSRS-5, luyện đọc hiểu tốc độ cao với Sentence Mining, luyện phát âm/ngữ điệu bằng **Shadowing**, làm đề thi thử N2 tính giờ nghiêm ngặt và nhờ AI sửa câu viết (bao gồm văn phong lịch sự/kính ngữ).

---

## 3. Sơ đồ Luồng Học tập Khép kín (Closed-loop Learning Cycle)

Điểm khác biệt cốt lõi của **KotoFlow** là mọi mô-đun đều hội tụ dữ liệu về **FSRS Engine** và **Hồ sơ năng lực JLPT**:

```mermaid
flowchart LR
    A["1. Lộ trình JLPT N5-N2 (Từ vựng, Kanji, Ngữ pháp)"] --> C["3. Động cơ Ôn tập FSRS-5"]
    B["2. Đọc, Nghe & Shadowing (SudachiPy + Popup + Ghi âm)"] -->|"1-click Sentence Mining"| C
    C --> D["4. AI Tutor (Roleplay + Gợi ý trả lời, Chấm viết, Giải thích)"]
    D -->|"Câu sai / Mẫu câu hay"| C
    C --> E["5. Thi thử JLPT N5-N2 (Chấm điểm liệt 180đ)"]
    E -->|"Chẩn đoán điểm yếu & Đẩy câu sai"| C
    E -->|"Gợi ý bài cần củng cố"| A
    C & D & E --> F["6. Gamification (XP, Streak, Quest, League)"]
```

---

## 4. Yêu cầu Chức năng Chi tiết (`FR-01` – `FR-08`)

### `FR-01`: Xác thực, Hồ sơ & Onboarding
- **`UC-01` Đăng ký / Đăng nhập & Làm mới phiên**:
  - **Actor**: Guest / Learner.
  - **Tiền điều kiện**: Email hợp lệ, mật khẩu tối thiểu 8 ký tự.
  - **Luồng chính**: Đăng ký tạo `users` + `user_profiles` + bộ deck FSRS mặc định; Đăng nhập cấp JWT Access Token (ngắn hạn, 15 phút) và Refresh Token lưu trong `HttpOnly` Cookie. (P1: Đăng nhập OAuth2 Google).
  - **Ngoại lệ**: Email trùng (`AUTH_002`), sai mật khẩu quá 5 lần bị tạm khóa 15 phút (`AUTH_004`).
  - **Tiêu chí chấp nhận**: Token xoay vòng (Refresh Token Rotation) hoạt động đúng; mật khẩu băm bằng Argon2id/bcrypt.
- **`UC-02` Onboarding thiết lập mục tiêu JLPT**:
  - **Actor**: Learner mới.
  - **Luồng chính**: Chọn trình độ hiện tại & mục tiêu (`N5`, `N4`, `N3`, `N2`), số thẻ mới tối đa/ngày (mặc định 15), mục tiêu XP/ngày (30/50/100 XP), múi giờ người dùng (mặc định `Asia/Ho_Chi_Minh`).
  - **Tiêu chí chấp nhận**: Hệ thống điều chỉnh chế độ Furigana mặc định và lọc lộ trình khởi đầu tương ứng.

### `FR-02`: Lộ trình Học Chuẩn JLPT (N5–N2)
- **`UC-03` Duyệt Lộ trình (Khóa học -> Chương -> Bài học)**:
  - **Luồng chính**: Hiển thị cây lộ trình theo cấp độ `N5`, `N4`, `N3`, `N2` kèm phần trăm hoàn thành từng chương và từng bài.
- **`UC-04` Học Từ vựng, Kanji (KanjiVG) & Ngữ pháp**:
  - **Từ vựng**: Hiển thị Kanji, Kana, Romaji (có thể ẩn), nghĩa tiếng Việt, từ loại, audio phát âm, câu ví dụ kèm Furigana.
  - **Kanji**: Hiển thị Hán Việt, bộ thủ, số nét, âm On/Kun, **trình diễn hoạt ảnh thứ tự nét viết từ dữ liệu SVG KanjiVG** (Play/Pause/Reset/Step).
  - **Ngữ pháp**: Cấu trúc kết hợp (ví dụ `V-て + います`), giải thích sắc thái bằng tiếng Việt, lưu ý nhầm lẫn thường gặp, 2–3 câu ví dụ.
- **`UC-05` Kiểm tra nhanh cuối bài & Đưa vào FSRS**:
  - **Luồng chính**: Cuối mỗi bài học có 3–5 câu trắc nghiệm nhanh. Khi hoàn thành đạt ≥ 70%, bài học đánh dấu hoàn thành, cộng XP và tự động khởi tạo thẻ `srs_cards` (trạng thái `New`) cho các mục người dùng chọn "Học ngay".
  - **Tiêu chí chấp nhận**: Không tạo trùng thẻ nếu mục đó đã tồn tại trong deck của người dùng.

### `FR-03`: Hệ thống Lặp lại Ngắt quãng Thông minh FSRS-5
- **`UC-06` Khởi tạo phiên ôn tập & Hàng đợi thông minh**:
  - **Tiền điều kiện**: Người dùng có thẻ đến hạn (`due <= now()`) hoặc còn hạn mức thẻ mới trong ngày.
  - **Luồng chính**: Lấy danh sách thẻ theo thứ tự ưu tiên: thẻ `Learning`/`Relearning` quá hạn -> thẻ `Review` đến hạn -> thẻ `New` (tối đa `daily_new_limit`). Hiển thị số lượng thẻ từng loại trên màn hình chờ.
- **`UC-07` Chấm điểm thẻ FSRS-5 & Xem trước khoảng thời gian**:
  - **Luồng chính**: Mặt trước hiển thị Kanji/Từ/Câu ngữ cảnh + audio. Sau khi lật thẻ (Space), hiển thị mặt sau và 4 nút đánh giá kèm **thời gian dự kiến lần ôn tới** do FSRS-5 tính sẵn (`1: Again`, `2: Hard`, `3: Good`, `4: Easy`). Khi user chọn mức, API cập nhật `stability`, `difficulty`, `state`, `due`, `reps`, `lapses` và ghi 1 bản ghi bất biến vào `srs_review_logs`.
  - **Ngoại lệ**: Gửi trùng request do double-click được chặn bằng `Idempotency-Key`.
- **`UC-08` Phát hiện Thẻ khó (Leech) & Thống kê Ghi nhớ**:
  - **Luồng chính**: Nếu thẻ đạt `lapses >= 8`, hệ thống tự gắn cờ `is_leech = true` và gợi ý người dùng xem giải thích AI hoặc tạm ẩn thẻ. Cung cấp biểu đồ tỷ lệ ghi nhớ thực tế (*True Retention Rate*) và phân bố trạng thái thẻ.
- **`UC-09` Tạo thẻ tùy chỉnh / Quản lý bộ thẻ (Deck)**:
  - **Luồng chính**: Người dùng xem danh sách thẻ, lọc theo trạng thái (`New`, `Learning`, `Review`, `Leech`), tạm dừng (`suspend`) hoặc tạo thẻ cá nhân.

### `FR-04`: Hệ thống Thi thử JLPT Chuẩn Cấu trúc (N5–N2)
- **`UC-10` Chọn đề thi thử & Cấu hình chế độ thi**:
  - **Luồng chính**: Chọn đề theo cấp `N5`, `N4`, `N3`, `N2`. Hỗ trợ 2 chế độ: **Strict Exam** (tính giờ nghiêm ngặt từng phần, audio phần Nghe chỉ được phát 1 lần) và **Practice Mode** (cho phép tua audio).
- **`UC-11` Làm bài thi 3 phần & Tự động lưu nháp**:
  - **Luồng chính**: Mô phỏng 3 phần thi chuẩn JLPT:
    1. *Kiến thức ngôn ngữ (Từ vựng / Chữ Hán / Ngữ pháp)*
    2. *Đọc hiểu (Dokkai)* *(đối với N5/N4 gộp chung khung thời gian với Ngữ pháp như thực tế, đối với N3/N2 tách rõ trọng số 60đ)*
    3. *Nghe hiểu (Choukai)*
  - Tự động lưu đáp án mỗi 15 giây hoặc khi chuyển câu để không mất bài nếu rớt mạng/F5. Khi hết đồng hồ từng phần, tự động khóa phần đó và chuyển sang phần kế tiếp hoặc nộp bài.
- **`UC-12` Chấm điểm chuẩn JLPT (Thang 180 + Điểm liệt) & Chẩn đoán**:
  - **Luồng chính**: Chấm điểm theo thang 180 (mỗi phần 0–60 điểm). Áp dụng quy tắc **Đạt (Pass)** chuẩn JLPT:
    - Điểm từng phần đều phải $\ge 19/60$ (không bị điểm liệt).
    - Tổng điểm đạt theo từng cấp: **N5 $\ge 80/180$**, **N4 $\ge 90/180$**, **N3 $\ge 95/180$**, **N2 $\ge 90/180$**.
  - Hiển thị phân tích tỷ lệ đúng theo kỹ năng con (Kanji, Từ vựng, Ngữ pháp, Đọc hiểu ngắn/trung bình/dài, Nghe hiểu) và nút **"Thêm toàn bộ câu sai vào SRS"** hoặc **"Nhờ AI giải thích câu này"**.

### `FR-05`: Không gian Luyện Đọc hiểu, Nghe & Shadowing Thông minh
- **`UC-13` Đọc bài phân cấp (N5–N2) & Điều chỉnh Furigana 3 chế độ**:
  - **Luồng chính**: Hiển thị bài đọc & bài hội thoại theo cấp độ N5–N2. Người dùng chuyển đổi tức thì 3 chế độ Furigana mà không cần tải lại trang:
    1. *Hiện tất cả* (`all`)
    2. *Thông minh* (`above_level`: chỉ hiện Furigana cho từ có cấp JLPT cao hơn trình độ người dùng hoặc từ chưa học trong SRS)
    3. *Ẩn hoàn toàn* (`off`)
- **`UC-14` Popup Tra từ điển tại chỗ & 1-click Sentence Mining**:
  - **Luồng chính**: Click vào bất kỳ token tiếng Nhật nào trong bài đọc -> mở Popover hiển thị dạng nguyên thể (*lemma*), cách đọc Kana, từ loại, cấp JLPT, nghĩa tiếng Việt/Anh từ `dict_entries`, tách Kanji thành phần. Có nút **"Lưu vào SRS"** (lưu cả từ + câu ngữ cảnh hiện tại + liên kết bài đọc) và nút **"Hỏi AI giải thích câu"**.
  - **Tiêu chí chấp nhận**: Thời gian mở popup < 150ms (dữ liệu token đã pre-compute sẵn hoặc cache).
- **`UC-15` Chế độ Luyện nói Shadowing (Shadowing Studio — P0)**:
  - **Actor**: Learner.
  - **Tiền điều kiện**: Bài đọc/bài nghe có audio kèm timestamp từng câu (`sentences_json` với `start_ms`, `end_ms`); trình duyệt cấp quyền micro khi dùng tính năng ghi âm.
  - **Luồng chính**:
    1. **Nghe đồng bộ & Highlight từng câu**: Tự động làm nổi bật câu đang đọc, hỗ trợ chọn tốc độ linh hoạt (`0.75x`, `0.85x`, `1.0x`, `1.25x`).
    2. **3 Chế độ luyện Shadowing**:
       - *Continuous Shadowing*: Phát liên tục toàn bài, người học nói đuổi theo giọng mẫu với độ trễ 0.5–1 giây.
       - *Loop Sentence*: Lặp vô hạn câu đang chọn để luyện trôi chảy các câu khó/dài (đặc biệt hiệu quả với N3–N2).
       - *Pause-and-Repeat (Echo Mode)*: Sau khi phát xong mỗi câu, hệ thống tự động tạm dừng đúng bằng `1.2 × thời lượng câu` kèm thanh đếm ngược để người học lặp lại trước khi sang câu kế tiếp.
    3. **Ghi âm & So sánh đối chiếu A/B**: Người học bấm `Record` ghi âm trực tiếp trên trình duyệt (`MediaRecorder` + Web Audio API), hiển thị dạng sóng âm (*Waveform*), phát lại lần lượt `[Giọng mẫu]` và `[Giọng của tôi]` để tự đánh giá nhịp điệu và phát âm.
    4. *(P1) Chấm khớp Transcript tự động*: Dùng Web Speech API (`ja-JP`) chuyển giọng người học thành văn bản, tính độ tương đồng (*Levenshtein / Token Match %*) so với câu gốc và tô màu các từ phát âm sai/bỏ sót.
    5. Lưu số lượt luyện Shadowing & thời gian luyện để cộng XP và cập nhật Daily Quest.
  - **Ngoại lệ**: Trình duyệt không cấp quyền micro -> vẫn cho dùng đầy đủ chế độ nghe đồng bộ, *Loop Sentence* và *Pause-and-Repeat*, chỉ vô hiệu hóa nút ghi âm kèm hướng dẫn bật quyền.
- **`UC-16` Phân tích văn bản tiếng Nhật người dùng tự dán (P1)**:
  - **Luồng chính**: Người dùng dán đoạn văn tiếng Nhật bất kỳ (tối đa 2.000 ký tự) -> hệ thống gọi FastAPI SudachiPy trả về văn bản có Furigana và khả năng click tra từ ngay lập tức.

### `FR-06`: Trợ lý Học tập AI (3 Chế độ chuyên biệt)
- **`UC-17` AI Roleplay Hội thoại theo kịch bản JLPT (N5–N2) & Đề xuất Phương án Trả lời**:
  - **Luồng chính**:
    1. Chọn kịch bản theo cấp độ (Ví dụ: *Mua đồ ở Konbini [N5]*, *Đặt món nhà hàng [N5]*, *Hỏi đường tại ga tàu [N4]*, *Khám bệnh [N4]*, *Phỏng vấn xin việc bán thời gian [N3]*, *Thảo luận dự án / Báo cáo công việc bằng Keigo [N2]*, *Đàm phán hợp đồng / Khiếu nại dịch vụ [N2]*).
    2. AI đóng vai đối tác Nhật Bản, giao tiếp phù hợp cấp JLPT của người học, stream từng token qua SSE kèm Furigana (click tra từ được trực tiếp trong khung chat).
    3. **Đề xuất Phương án Trả lời thông minh (AI Suggested Replies — P0)**: Sau mỗi lượt nói của AI, hệ thống tự động sinh **3 phương án trả lời gợi ý** phân theo 3 sắc thái/chiến lược giao tiếp:
       - *Phương án 1 (`basic`)*: Ngắn gọn, trực tiếp, dùng mẫu câu cơ bản đúng cấp JLPT.
       - *Phương án 2 (`polite` / `keigo`)*: Lịch sự chuẩn mực (dùng *Teineigo* cho N5–N4, *Keigo/Sonkeigo/Kenjougo* cho N3–N2).
       - *Phương án 3 (`natural_followup`)*: Tự nhiên như người bản xứ, có câu hỏi ngược/mở rộng để duy trì hội thoại.
       - Mỗi phương án gồm: câu tiếng Nhật có Furigana, bản dịch nghĩa tiếng Việt, nhãn sắc thái. Mặc định có thể gập gọn ("Hiện 3 gợi ý trả lời") để khuyến khích tự suy nghĩ; khi bấm vào 1 phương án sẽ **điền vào ô nhập liệu** (cho phép chỉnh sửa lại) hoặc bấm biểu tượng gửi nhanh, và có nút lưu mẫu câu hay vào SRS.
    4. Kết thúc phiên (tối thiểu 4 lượt trao đổi): AI xuất **Phiếu đánh giá phiên** (điểm hoàn thành mục tiêu, độ phù hợp văn phong/kính ngữ, các lỗi ngữ pháp lặp lại, mẫu câu tự nhiên nên học).
- **`UC-18` AI Chấm viết & Sửa câu (Writing Lab)**:
  - **Luồng chính**: Người dùng chọn điểm ngữ pháp hoặc đề bài gợi ý và nhập 1–5 câu tiếng Nhật -> AI trả về JSON có cấu trúc gồm: câu gốc, câu đã chỉnh sửa tự nhiên hơn, bản diff đánh dấu chỗ sửa, điểm tự nhiên (1–5), giải thích lỗi sai chi tiết bằng tiếng Việt và 1–2 cách diễn đạt thay thế (lịch sự/thân mật). Cho phép bấm lưu câu sửa vào SRS.
- **`UC-19` AI Giải thích Ngữ pháp / Câu theo ngữ cảnh**:
  - **Luồng chính**: Từ bài đọc hoặc câu làm sai trong bài thi thử, người dùng bấm "Giải thích câu này" -> AI phân tách cấu trúc câu (chủ ngữ, trợ từ, thể chia động từ, mẫu ngữ pháp), giải nghĩa sát ngữ cảnh bằng tiếng Việt. Kết quả được cache theo hash `(câu + cấp độ)` để tiết kiệm chi phí LLM.
- **Ràng buộc kiểm soát Quota AI**: Mỗi tài khoản Learner có định mức miễn phí hằng ngày (ví dụ: 30 lượt chat Roleplay, 10 bài chấm viết, 20 lượt giải thích câu/ngày) để kiểm soát ngân sách API trong đồ án.

### `FR-07`: Gamification & Duy trì Thói quen
- **`UC-20` Theo dõi Streak & Vật phẩm Streak Freeze**:
  - **Luồng chính**: Khi người dùng hoàn thành ít nhất 1 hoạt động học tập hợp lệ (ôn ≥ 5 thẻ SRS hoặc hoàn thành 1 bài học/bài đọc/phiên AI) trong ngày theo múi giờ người dùng, Streak tăng +1. Nếu quên 1 ngày và có `streak_freeze_count > 0`, hệ thống tự động tiêu thụ 1 Freeze để bảo vệ chuỗi.
- **`UC-21` Nhiệm vụ hàng ngày (Daily Quests) & Điểm XP**:
  - **Luồng chính**: Mỗi ngày sinh 3 nhiệm vụ (ví dụ: *Ôn 15 thẻ SRS*, *Hoàn thành 1 bài đọc*, *Thực hành 1 lượt AI*). Hệ thống cộng XP kèm giới hạn trần XP/ngày trên mỗi loại hành động để chống gian lận (*anti-farming*).
- **`UC-22` Bảng xếp hạng tuần (Weekly League — P1), Huy hiệu & Heatmap 365 ngày**:
  - **Luồng chính**: Tổng hợp XP theo tuần (`ISO Week`) bằng Redis Sorted Set; trao huy hiệu cột mốc (ví dụ: *7-Day Streak*, *100 Kanji Master*, *N5 Exam Passer*); hiển thị Heatmap tần suất học tập 365 ngày tương tự GitHub Contributions.

### `FR-08`: Quản trị Nội dung nhẹ & Data Pipeline (Admin)
- **`UC-23` Quản lý Khóa học, Bài đọc & Đề thi**:
  - **Actor**: Admin.
  - **Luồng chính**: Tạo/sửa/ẩn khóa học, bài học, đề thi JLPT, kịch bản AI. Riêng khi lưu **Bài đọc**, hệ thống tự động gọi FastAPI phân tích SudachiPy để sinh `tokens_json` và căn chỉnh Furigana lưu sẵn vào DB.
- **`UC-24` Giám sát sử dụng AI & Chạy Script Seed**:
  - **Luồng chính**: Dashboard Admin xem số lượt gọi AI, tổng token tiêu thụ theo ngày, tỷ lệ lỗi LLM; chạy CLI seed dữ liệu từ điển mở (`JMdict`, `KANJIDIC2`, `KanjiVG`).

---

## 5. Yêu cầu Phi chức năng (Non-Functional Requirements)

| Nhóm NFR | Mã | Yêu cầu cụ thể |
| :--- | :--- | :--- |
| **Hiệu năng** | `NFR-01` | Core REST API (tra từ, lấy thẻ SRS, chấm đáp án) có độ trễ `p95 < 200ms`. |
| | `NFR-02` | Pipeline NLP SudachiPy phân tích 1 bài đọc 500 chữ Nhật hoàn tất `< 300ms`. |
| | `NFR-03` | AI Roleplay sử dụng SSE Streaming với *Time-to-First-Token (TTFT)* `< 1.5 giây`. |
| **Bảo mật** | `NFR-04` | Mật khẩu băm bằng `Argon2id` hoặc `bcrypt` (cost ≥ 10); Access Token JWT 15m + Refresh Token `HttpOnly; SameSite=Lax; Secure` có cơ chế thu hồi khi phát hiện tái sử dụng (*Token Reuse Detection*). |
| | `NFR-05` | RBAC phân quyền chặt chẽ giữa `Learner` và `Admin`; nội bộ NestJS ↔ FastAPI xác thực bằng `X-Internal-API-Key` và không mở public port FastAPI ra ngoài Internet. |
| | `NFR-06` | Chống Prompt Injection: Input người dùng được bọc trong thẻ phân tách XML/delimiter rõ ràng, giới hạn độ dài ký tự, ép buộc đầu ra JSON Schema phía server. |
| **Khả năng sử dụng & Tiếng Nhật** | `NFR-07` | Font chữ tối ưu hiển thị tiếng Nhật (`Noto Sans JP`), căn chỉnh `<ruby>`/`<rt>` không chồng lấn dòng (`line-height >= 2.2`). |
| | `NFR-08` | Xử lý đúng sự kiện `compositionstart` / `compositionend` của bộ gõ tiếng Nhật (IME) khi nhấn `Enter` trong ô chat AI hoặc tìm kiếm để không gửi nhầm câu đang gõ dở. |
| | `NFR-09` | Giao diện Responsive hoạt động tốt trên Desktop (`>= 1280px`) và Mobile (`375px`), hỗ trợ phím tắt đầy đủ cho phiên ôn tập FSRS (`Space`, `1`–`4`). |
| **Độ tin cậy & Bảo trì** | `NFR-10` | Toàn bộ thao tác cập nhật FSRS + cộng XP + log lịch sử thực hiện trong **Database Transaction**; các endpoint submit quan trọng hỗ trợ `Idempotency-Key`. |
| | `NFR-11` | Graceful degradation: Khi LLM bên ngoài lỗi hoặc quá tải, các phân hệ học lộ trình, FSRS, Smart Reading (đã pre-tokenize) và Thi thử vẫn hoạt động 100% bình thường. |

---

## 6. Ma trận Phân cấp Phạm vi (Scope Matrix: P0 / P1 / P2)

Thiết kế phù hợp cho **1 sinh viên thực hiện trong 16 tuần**:

| Module | **P0 — MVP Cốt lõi (Tuần 1–12)** | **P1 — Điểm nhấn Hoàn thiện (Tuần 13–14)** | **P2 — Hướng phát triển (Future Work)** |
| :--- | :--- | :--- | :--- |
| **Auth & Profile** | Email/Password JWT + Refresh Cookie, Onboarding mục tiêu N5–N2 | OAuth2 Google Login | SSO doanh nghiệp / trường học |
| **Curriculum & Dict** | Seed JMdict/KANJIDIC2/KanjiVG; Khóa mẫu N5–N2 (tối thiểu 8–12 bài hoàn chỉnh/cấp + tra từ điển đầy đủ) | Lọc theo bộ thủ Kanji, luyện viết nét Canvas | Cộng đồng đóng góp câu ví dụ |
| **FSRS-5 Engine** | `ts-fsrs` đầy đủ trạng thái, 4 mức đánh giá, hàng đợi ngày, review logs, deck cá nhân | Phát hiện thẻ Leech, biểu đồ True Retention & đường cong quên | Tối ưu hóa bộ tham số FSRS cá nhân (FSRS Optimizer) từ log người dùng |
| **JLPT Mock Exam** | Cấu trúc 3 phần chuẩn N5–N2, đếm giờ, Strict audio 1 lần, chấm điểm liệt 180đ (N2 ≥ 90), đẩy câu sai sang SRS (1–2 đề hoàn chỉnh/cấp) | Chế độ luyện từng kỹ năng lẻ (chỉ Kanji / chỉ Nghe) | Ngân hàng câu hỏi sinh động bằng IRT & Chế độ thi N1 |
| **Smart Reading & Shadowing** | Bài đọc N5–N2 pre-tokenized SudachiPy, 3 chế độ Furigana, popup tra từ + 1-click SRS, **Shadowing Studio** (đồng bộ câu, tốc độ `0.75x–1.25x`, Loop câu, Pause-and-Repeat, ghi âm & so sánh A/B) | Người học tự dán văn bản tiếng Nhật; Chấm độ khớp Shadowing qua Web Speech API (`ja-JP`) | Tải lên PDF/ảnh OCR truyện tranh/sách tiếng Nhật; chấm ngữ điệu Pitch Accent |
| **AI Tutor** | Roleplay SSE (6–8 kịch bản trải đều N5–N2) kèm **3 phương án trả lời đề xuất có Furigana & nghĩa Việt**, Chấm viết JSON có cấu trúc, Giải thích câu (có cache + quota) | Chọn giọng đọc TTS cho từng tin nhắn AI & phương án gợi ý; xuất Flashcard hàng loạt từ bài viết | Voice-to-Voice thời gian thực với Whisper STT |
| **Gamification** | Streak + Streak Freeze, XP, 3 Daily Quests | Bảng xếp hạng tuần (Redis ZSET), Huy hiệu, Heatmap 365 ngày | Hệ thống bạn bè, thách đấu 1v1 |
| **Admin** | CRUD bài học, bài đọc (auto-tokenize), đề thi, xem AI usage | Import hàng loạt JSON/CSV qua giao diện Web | CMS đa giảng viên có quy trình duyệt bài |
