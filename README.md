# KotoFlow — Web Học Tiếng Nhật Chuẩn JLPT N5–N2

> Đồ án Tốt nghiệp: Nền tảng học tiếng Nhật khép kín tích hợp **FSRS-5**, **Japanese NLP (SudachiPy)**, **Shadowing Studio**, **Thi thử JLPT N5–N2** và **AI Tutor (Roleplay + 3 phương án trả lời đề xuất)**.

## Tài liệu Đặc tả
- Mở trực tiếp trình đọc web tại: [docs/index.html](./docs/index.html)
- Hoặc đọc Markdown tại: [docs/README.md](./docs/README.md)

## Cấu trúc Monorepo
```text
d:\DATN\kotoflow\
├── apps/
│   ├── web/            # Next.js 15 (App Router, Tailwind CSS v4, Noto Sans JP)
│   ├── api/            # NestJS 11 + Prisma ORM + Swagger + ts-fsrs + Redis
│   └── ai-nlp/         # Python FastAPI + SudachiPy (Furigana Aligner) + Gemini AI
├── packages/
│   └── shared-types/   # TypeScript DTOs & Types dùng chung
├── infra/
│   └── docker-compose.yml  # PostgreSQL 16 (pg_trgm) + Redis 7
└── docs/               # Bộ tài liệu đặc tả & HTML viewer
```

## Hướng dẫn Khởi chạy Local (Dev)

### 1. Bật PostgreSQL 16 & Redis 7
```powershell
pnpm infra:up
```

### 2. Chạy Migration & Seed dữ liệu mẫu N5–N2
```powershell
pnpm build:shared
pnpm --filter @kotoflow/api prisma:push
pnpm db:seed
```
*(Xem dữ liệu DB trực quan trên trình duyệt: `pnpm db:studio` -> `http://localhost:5555`)*

### 3. Khởi chạy 3 dịch vụ (3 terminal)
- **FastAPI AI/NLP (`:8000`)**:
  ```powershell
  cd apps\ai-nlp
  .\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
  ```
- **NestJS Core API (`:4000`)**:
  ```powershell
  pnpm dev:api
  # Swagger UI: http://localhost:4000/api/docs
  ```
- **Next.js Frontend (`:3000`)**:
  ```powershell
  pnpm dev:web
  # Web App: http://localhost:3000
  ```

### Tài khoản Demo (đã Seed)
- **Learner**: `learner@kotoflow.local` / `Learner123!`
- **Admin**: `admin@kotoflow.local` / `Admin123!`
