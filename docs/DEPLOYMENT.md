# Hướng dẫn Triển khai & Cấu hình Sau Cài đặt — KotoFlow

> Tài liệu hướng dẫn kích hoạt **AI Tutor Live (DeepSeek API hoặc Google Gemini API)**, triển khai **KotoFlow** lên môi trường thực tế (PaaS miễn phí hoặc VPS tự vận hành), nạp dữ liệu đề thi/giáo trình riêng tư an toàn bản quyền, và kiểm tra bảo mật trước khi mở truy cập công khai.
>
> Các tệp cấu hình mẫu liên quan:
> - [infra/docker-compose.prod.yml](../infra/docker-compose.prod.yml) | [infra/.env.prod.example](../infra/.env.prod.example)
> - [apps/api/.env.example](../apps/api/.env.example) | [apps/ai-nlp/.env.example](../apps/ai-nlp/.env.example) | [apps/web/.env.example](../apps/web/.env.example)

---

## 1. Kích hoạt AI Tutor Live — DeepSeek hoặc Google Gemini (Từ Chế độ Demo sang Live AI — Chỉ 1 dòng cấu hình)

Mặc định khi cả `DEEPSEEK_API_KEY` và `GEMINI_API_KEY` đều để trống, dịch vụ `apps/ai-nlp` chạy hoàn chỉnh ở **Chế độ Demo (`demo_mock`)** sử dụng **SudachiPy thật** để tách từ/gắn Furigana và trả về phản hồi mẫu theo ngữ cảnh — không cần sửa bất kỳ dòng code nào để chuyển sang AI thật.

### Cơ chế chọn nhà cung cấp (`AI_PROVIDER`)
- `AI_PROVIDER="auto"` *(mặc định)*: Ưu tiên **`DEEPSEEK_API_KEY`** nếu có, kế đến **`GEMINI_API_KEY`**. Nếu cấu hình cả 2 khóa, khi DeepSeek gặp lỗi tạm thời hệ thống sẽ tự động chuyển dự phòng sang Gemini trước khi fallback an toàn về `demo_mock`. Nếu cả hai đều trống, chạy **Chế độ Demo**.
- Có thể ép cố định nhà cung cấp bằng `AI_PROVIDER="deepseek"` hoặc `AI_PROVIDER="gemini"`.

### Bước 1: Tạo khóa API (chọn DeepSeek, Google Gemini, hoặc cả hai)
- **Phương án 1 — DeepSeek API (OpenAI-compatible)**:
  1. Truy cập **DeepSeek Platform**: `https://platform.deepseek.com/api_keys` → **Create new API key**.
  2. Cấu hình mặc định: `DEEPSEEK_MODEL="deepseek-chat"` và `DEEPSEEK_BASE_URL="https://api.deepseek.com"`.
- **Phương án 2 — Google Gemini API**:
  1. Truy cập **Google AI Studio**: `https://aistudio.google.com/apikey` → **Create API Key**.
  2. Model mặc định được tối ưu cho KotoFlow: `GEMINI_MODEL="gemini-2.5-flash"`.

### Bước 2: Gắn khóa vào môi trường chạy
- **Chạy Local Dev**: Mở `apps/ai-nlp/.env`, dán khóa vào `DEEPSEEK_API_KEY` hoặc `GEMINI_API_KEY` (giữ `AI_PROVIDER="auto"`):
  ```env
  AI_PROVIDER="auto"

  # Phương án 1: DeepSeek API (ưu tiên trước nếu điền)
  DEEPSEEK_API_KEY="sk-...khoa-deepseek-cua-ban..."
  DEEPSEEK_MODEL="deepseek-chat"
  DEEPSEEK_BASE_URL="https://api.deepseek.com"

  # Phương án 2: Google Gemini API (hoặc dùng làm dự phòng)
  GEMINI_API_KEY=""
  GEMINI_MODEL="gemini-2.5-flash"
  ```
  Sau đó khởi động lại Uvicorn (`.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000`).
- **Chạy VPS Docker Compose**: Cập nhật `AI_PROVIDER=auto` cùng `DEEPSEEK_API_KEY=...` và/hoặc `GEMINI_API_KEY=...` trong `infra/.env.prod`, rồi chạy:
  ```bash
  docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod up -d ai-nlp
  ```
- **Chạy PaaS (Railway / Render)**: Thêm biến môi trường `AI_PROVIDER=auto` kèm `DEEPSEEK_API_KEY` (`DEEPSEEK_MODEL=deepseek-chat`, `DEEPSEEK_BASE_URL=https://api.deepseek.com`) và/hoặc `GEMINI_API_KEY` (`GEMINI_MODEL=gemini-2.5-flash`) trong bảng **Variables / Environment** của service `ai-nlp` rồi redeploy.

### Bước 3: Xác nhận kích hoạt thành công
Kiểm tra `GET /health` của `ai-nlp` (hoặc `GET /api/v1/ai/quota` trên Web):
- Khi chạy **DeepSeek**: `"ai_mode": "live"`, `"ai_provider": "deepseek"`, `"deepseek_configured": true` (biểu ngữ Demo trên `/ai` và `/reading?tab=roleplay` tự động ẩn, hiển thị huy hiệu **AI Live**).
- Khi chạy **Google Gemini**: `"ai_mode": "live"`, `"ai_provider": "gemini"`, `"gemini_configured": true`.
- Nếu khóa hết quota hoặc mạng gặp sự cố tạm thời, AI Tutor sẽ tự động dự phòng sang nhà cung cấp còn lại (nếu cấu hình cả 2 khóa ở chế độ `auto`) hoặc fallback an toàn sang `demo_mock` mà không làm sập trang hay lộ khóa API trong log.

---

## 2. Phương án A — Triển khai PaaS Miễn phí / Chi phí thấp (Khuyên dùng cho Demo ĐATN)

Kiến trúc tách tầng giúp vận hành KotoFlow với chi phí **$0 – $5/tháng**, có HTTPS tự động và không phải quản trị hệ điều hành máy chủ:

| Thành phần | Nền tảng đề xuất | Cấu hình chính |
| :--- | :--- | :--- |
| **PostgreSQL 16** | **Supabase** hoặc **Neon** (Free tier) | Bật extension `pg_trgm` và `pgcrypto` (xem lệnh bên dưới); lấy `DATABASE_URL` có `?sslmode=require`. |
| **Redis 7** | **Upstash Redis** (Free tier) | Lấy TLS connection string `rediss://default:<pass>@<host>:<port>`. |
| **Media CDN (MP3 & Ảnh đề thi)** | **Cloudflare R2** (10 GB free, 0 phí egress) hoặc **Supabase Storage** (1 GB free) | Tạo bucket public, upload thư mục `data/media/` giữ nguyên cấu trúc `/media/exams/...`, `/media/reading/...`. |
| **AI & NLP Service (`apps/ai-nlp`)** | **Railway** hoặc **Render** (Docker) | Root directory: `apps/ai-nlp` (tự dùng `apps/ai-nlp/Dockerfile`). Env: `APP_ENV=production`, `INTERNAL_API_KEY`, `AI_PROVIDER=auto`, cùng `DEEPSEEK_API_KEY` (`DEEPSEEK_MODEL=deepseek-chat`, `DEEPSEEK_BASE_URL=https://api.deepseek.com`) và/hoặc `GEMINI_API_KEY` (`GEMINI_MODEL=gemini-2.5-flash`). |
| **Core Backend API (`apps/api`)** | **Railway** hoặc **Render** (Docker) | Build từ root repo với Dockerfile `apps/api/Dockerfile`. Env: `NODE_ENV=production`, `DATABASE_URL`, `REDIS_URL`, `AI_NLP_URL`, `INTERNAL_API_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CORS_ORIGIN`. |
| **Web Frontend (`apps/web`)** | **Vercel** (Free Hobby tier) | Root directory: `apps/web` (Next.js tự nhận diện monorepo pnpm). Env: `NEXT_PUBLIC_API_URL=https://<api-domain>/api/v1`, `NEXT_PUBLIC_MEDIA_BASE_URL=https://<media-cdn-domain>`. |

### Các bước triển khai nhanh theo Phương án A
1. **Khởi tạo DB (Supabase / Neon)**: Chạy SQL khởi tạo extension (từ [infra/postgres/init.sql](../infra/postgres/init.sql)):
   ```sql
   CREATE EXTENSION IF NOT EXISTS pg_trgm;
   CREATE EXTENSION IF NOT EXISTS pgcrypto;
   ```
2. **Sinh 3 khóa bí mật 64-byte hex** (mỗi biến một khóa khác nhau):
   ```bash
   # Linux / macOS / Git Bash
   openssl rand -hex 64

   # Hoặc Node.js (mọi hệ điều hành)
   node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
   ```
   Dùng cho `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, và `INTERNAL_API_KEY` (khớp nhau giữa `api` và `ai-nlp`).
3. **Deploy theo thứ tự**: `ai-nlp` → lấy URL nội bộ (VD: Railway private domain `http://ai-nlp.railway.internal:8000`) → Deploy `api` → Deploy `web` trên Vercel → Cập nhật `CORS_ORIGIN` trên `api` đúng bằng domain Vercel (`https://kotoflow.vercel.app`, **không** có `/` cuối).
4. **Nạp dữ liệu & Media**: Thực hiện theo **Mục 4** bên dưới.

---

## 3. Phương án B — Tự Triển khai trên VPS (Docker Compose + Reverse Proxy TLS)

Phù hợp khi bạn có VPS riêng (khuyến nghị tối thiểu **2 vCPU / 4 GB RAM / 30 GB SSD**, Ubuntu 22.04/24.04 với Docker Engine & Docker Compose plugin).

### Bước 1: Chuẩn bị file biến môi trường sản phẩm
```bash
git clone <repo-url> kotoflow && cd kotoflow
cp infra/.env.prod.example infra/.env.prod
chmod 600 infra/.env.prod
```
Mở `infra/.env.prod` và điền:
- `POSTGRES_PASSWORD`, `REDIS_PASSWORD`: sinh bằng `openssl rand -hex 24` (chỉ gồm ký tự hex an toàn URL).
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_API_KEY`: sinh 3 chuỗi khác nhau bằng `openssl rand -hex 64`.
- `CORS_ORIGIN=https://kotoflow.example.com`
- `NEXT_PUBLIC_API_URL=https://api.kotoflow.example.com/api/v1`
- `NEXT_PUBLIC_MEDIA_BASE_URL=https://media.kotoflow.example.com` (hoặc `https://api.kotoflow.example.com` nếu phục vụ media trực tiếp qua volume `media_data`).
- `DEEPSEEK_API_KEY` và/hoặc `GEMINI_API_KEY` (kèm `AI_PROVIDER=auto`): có thể để trống lúc mới dựng để chạy Chế độ Demo, bổ sung sau bất kỳ lúc nào.

### Bước 2: Build và khởi chạy toàn bộ stack
```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod up -d --build
```
Kiểm tra trạng thái khỏe mạnh của cả 5 container:
```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod ps
```
> **Cách ly mạng nội bộ**: `postgres`, `redis`, và `ai-nlp` chỉ giao tiếp trong bridge network `kotoflow_internal` và **không mở cổng ra host**. `api` (`127.0.0.1:4000`) và `web` (`127.0.0.1:3000`) chỉ lắng nghe loopback để đứng sau Reverse Proxy TLS.

### Bước 3: Cấu hình Reverse Proxy TLS (Caddy hoặc Nginx)

**Lựa chọn 1 — Caddy (khuyên dùng, tự cấp HTTPS Let's Encrypt + hỗ trợ SSE streaming tự nhiên)**:
```caddyfile
kotoflow.example.com {
    reverse_proxy 127.0.0.1:3000
}

api.kotoflow.example.com {
    reverse_proxy 127.0.0.1:4000 {
        flush_interval -1
    }
}
```

**Lựa chọn 2 — Nginx** *(lưu ý bắt buộc tắt `proxy_buffering` cho endpoint AI Roleplay SSE)*:
```nginx
server {
    listen 443 ssl http2;
    server_name api.kotoflow.example.com;
    # ssl_certificate / ssl_certificate_key ...

    location /api/v1/ai/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 120s;
    }

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 4. Nạp Dữ liệu Đề thi JLPT & Giáo trình Riêng tư lên Production (An toàn Bản quyền)

Các tệp JSON đề thi (`data/seeds/exams/**/*.json`), giáo trình N2 (`data/seeds/courses/**/*.json`) và audio/ảnh bản quyền (`data/media/exams/**`) đã được loại trừ khỏi cả `.gitignore` lẫn `.dockerignore` để **không bao giờ đẩy lên GitHub hay đóng gói vào Docker image**.

### Bước 1: Đẩy Schema và Seed dữ liệu nền tảng
Từ máy local (Windows PowerShell), đặt tạm `DATABASE_URL` trỏ vào Production Postgres *(với VPS Docker Compose, mở SSH tunnel an toàn trước: `ssh -L 15432:127.0.0.1:5432 user@vps` hoặc chạy qua mạng nội bộ VPS)*:

```powershell
# Thay chuỗi kết nối bằng Production DATABASE_URL thật (chỉ tồn tại trong phiên terminal hiện tại)
$env:DATABASE_URL = "postgresql://kotoflow:<PROD_PASSWORD>@<PROD_HOST>:5432/kotoflow?schema=public&sslmode=require"

# 1. Đẩy bảng & quan hệ Prisma
pnpm --filter @kotoflow/api prisma:push

# 2. Seed dữ liệu chuẩn (tài khoản mẫu, từ điển JMdict nền, kịch bản AI, huy hiệu)
pnpm db:seed
```

### Bước 2: Import Đề thi JLPT & Giáo trình N2 từ máy Local (100% Idempotent)
```powershell
# 3. Nạp toàn bộ bộ đề JLPT (38 đề: 31 N2 + 7 N3) — chạy lại nhiều lần không trùng lặp
pnpm db:import-exams

# 4. Nạp toàn bộ giáo trình N2 (239 bài học, 5 giáo trình, 4,050 mục từ điển) — 100% idempotent
pnpm db:import-curriculum

# 5. Xóa biến tạm khỏi phiên PowerShell ngay sau khi hoàn tất
Remove-Item Env:DATABASE_URL
```

### Bước 3: Upload Audio MP3 & Ảnh đề thi lên Cloud Storage (Cloudflare R2 / Supabase Storage)
- Đường dẫn trong PostgreSQL được lưu ở dạng tương đối (`/media/exams/...`, `/media/reading/...`), do đó chỉ cần upload nguyên thư mục `data/media/` lên bucket (giữ tiền tố `media/`) và trỏ `NEXT_PUBLIC_MEDIA_BASE_URL` sang domain CDN:
  - Ví dụ với **Cloudflare R2** (`rclone`):
    ```bash
    rclone copy data/media r2:kotoflow-media/media --progress
    ```
  - Hoặc với **VPS tự lưu trữ**: copy `data/media/` vào Docker volume `media_data` (`/app/data/media` của container `api`) và đặt `NEXT_PUBLIC_MEDIA_BASE_URL=https://api.kotoflow.example.com`.

---

## 5. Checklist Bảo mật Trước khi Mở Công khai (Pre-Deploy Security Checklist)

- [ ] **Đổi mật khẩu tài khoản mặc định**: Đổi ngay mật khẩu của `admin@kotoflow.local` (`Admin123!`) và khóa/đổi mật khẩu `learner@kotoflow.local` (`Learner123!`) sau khi seed trên môi trường production.
- [ ] **Khóa bí mật đủ mạnh**: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_API_KEY` đều là chuỗi hex ngẫu nhiên 64-byte (≥ 32 ký tự, khác hoàn toàn giá trị dev).
- [ ] **Chế độ Production kích hoạt**: `NODE_ENV=production` ở `api` & `web`, `APP_ENV=production` ở `ai-nlp` (bật fail-fast kiểm tra secret, cookie `Secure`, HSTS, ẩn stack trace lỗi 500).
- [ ] **CORS chặt chẽ**: `CORS_ORIGIN` chỉ liệt kê đúng tên miền Frontend HTTPS, tuyệt đối không dùng `*`.
- [ ] **Cách ly cổng nội bộ**: Tường lửa VPS (`ufw` / Security Group) chỉ mở `80/tcp`, `443/tcp`, và SSH; **tuyệt đối không mở** `5432` (Postgres), `6379` (Redis), `8000` (AI-NLP) ra Internet.
- [ ] **Kiểm tra HTTP Security Headers**: Xác minh response từ `api` & `web` có `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, và **không** lộ header `X-Powered-By`.
- [ ] **An toàn Git & Bản quyền**: Chạy `git status --short` xác nhận **0 tệp** `.env*`, `data/seeds/exams/**/*.json`, `data/seeds/courses/**/*.json`, hay `data/media/exams/**` bị theo dõi.
- [ ] **Sao lưu CSDL định kỳ**: Thiết lập cron chạy `pg_dump` nén định kỳ hàng ngày cho PostgreSQL.
