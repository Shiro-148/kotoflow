# Hướng dẫn Quản lý Dữ liệu (Data & Media) — KotoFlow

Thư mục `data/` tách biệt rõ **3 tầng dữ liệu** để bạn dễ bổ sung nội dung JLPT N5–N2 và chuyển đổi mượt từ máy local lên Cloud khi deploy.

---

## 1. Cấu trúc Thư mục

```text
data/
├── raw/                      # [GITIGNORED] File gốc sưu tầm (.docx, .pdf, .zip) — không đẩy lên GitHub
│   ├── exams/                # Đặt bộ đề gốc Word/PDF (VD: N3 7-2010/)
│   ├── readings/             # Tài liệu bài đọc thô
│   └── open-datasets/        # File nén JMdict, KANJIDIC2, KanjiVG, Tatoeba
│
├── seeds/                    # File JSON chuẩn để script nạp (import/seed) vào PostgreSQL
│   ├── exams/                # 1 đề JLPT = 1 file JSON (VD: jlpt-n3-2010-07.json)
│   │   └── _template.exam.json
│   ├── readings/             # Bài đọc & hội thoại Shadowing JSON
│   │   └── _template.reading.json
│   ├── courses/              # Lộ trình Từ vựng / Kanji / Ngữ pháp chia theo cấp
│   │   ├── n5/
│   │   ├── n4/
│   │   ├── n3/
│   │   └── n2/
│   └── ai-scenarios/         # Kịch bản AI Roleplay + 3 gợi ý trả lời
│
└── media/                    # Tài nguyên tĩnh (MP3, PNG/WebP, SVG) — khớp 1-1 với URL `/media/...`
    ├── reading/              # Audio MP3 bài đọc & Shadowing
    ├── exams/                # Ảnh & MP3 phần Nghe chia theo slug đề (VD: exams/jlpt-n3-2010-07/q01.mp3)
    ├── vocab/                # Audio phát âm từ vựng (nếu sinh sẵn)
    └── kanjivg/              # File SVG nét viết KanjiVG
```

---

## 2. Quy ước Đặt tên File (Rất quan trọng)

- **Đề thi (`seeds/exams/`)**: Đặt theo quy tắc `jlpt-<level>-<yyyy>-<mm>.json` (chỉ chữ thường, số, dấu `-`, không dấu tiếng Việt, không khoảng trắng).
  - Ví dụ: `jlpt-n3-2010-07.json`, `jlpt-n4-2023-12.json`.
  - Ảnh và audio của đề đó đặt trong `data/media/exams/<slug>/`, ví dụ:
    - `/media/exams/jlpt-n3-2010-07/image1.png`
    - `/media/exams/jlpt-n3-2010-07/q01.mp3`
- **Các file bắt đầu bằng `_`** (như `_template.exam.json`) là file mẫu tham khảo — script import sẽ tự động bỏ qua.
- **Đường dẫn lưu trong PostgreSQL**: Luôn lưu **đường dẫn tương đối bắt đầu bằng `/media/...`** (KHÔNG gắn cứng `http://localhost:4000`).

---

## 3. Lưu trữ Âm thanh & Hình ảnh khi Deploy

- **Local Dev**: NestJS phục vụ trực tiếp thư mục `data/media/` tại `http://localhost:4000/media/*`.
- **Production Deploy** *(không lưu file MP3/ảnh lớn vào PostgreSQL hay ổ đĩa tạm của container)*:
  1. **Supabase Storage (Free \$0 — 1 GB storage, 5 GB egress/tháng, không cần thẻ)**: Tạo 1 bucket public tên `media`, upload nguyên nội dung thư mục `data/media/` lên đó.
  2. **Cloudflare R2 (Free \$0 — 10 GB storage, 0 phí băng thông)**: Tối ưu nếu tổng dung lượng MP3 đề thi nghe vượt quá 1 GB.
  3. Chỉ cần cấu hình biến môi trường `NEXT_PUBLIC_MEDIA_BASE_URL` sang domain của Supabase Storage / Cloudflare R2 — toàn bộ đường dẫn `/media/...` trong DB sẽ tự động trỏ đúng Cloud CDN mà không cần sửa code.
