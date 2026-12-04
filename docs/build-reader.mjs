import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DOC_MANIFEST = [
  {
    id: 'readme',
    file: 'README.md',
    shortTitle: 'Tổng quan & Mục lục',
    badge: '00',
    group: 'Khởi đầu',
    description: 'Bài toán, 4 đóng góp kỹ thuật, stack & phạm vi P0/P1/P2'
  },
  {
    id: '01-product-requirements',
    file: '01-product-requirements.md',
    shortTitle: 'Yêu cầu Sản phẩm (PRD)',
    badge: '01',
    group: 'Phân tích',
    description: 'Gap analysis, Actors, FR-01..FR-08, Shadowing & AI gợi ý trả lời'
  },
  {
    id: '02-system-architecture',
    file: '02-system-architecture.md',
    shortTitle: 'Kiến trúc Hệ thống',
    badge: '02',
    group: 'Thiết kế',
    description: 'Hybrid Monolith + FastAPI, 4 Sequence Diagrams, Open Data ETL'
  },
  {
    id: '03-database-design',
    file: '03-database-design.md',
    shortTitle: 'Cơ sở Dữ liệu & ERD',
    badge: '03',
    group: 'Thiết kế',
    description: 'PostgreSQL 16, 2 sơ đồ ERD, chi tiết 25+ bảng & Indexing'
  },
  {
    id: '04-api-and-ai-spec',
    file: '04-api-and-ai-spec.md',
    shortTitle: 'API, FSRS-5 & AI/NLP',
    badge: '04',
    group: 'Kỹ thuật lõi',
    description: 'REST API, hợp đồng FastAPI, công thức FSRS-5, SudachiPy & AI'
  },
  {
    id: '05-ui-ux-and-pages',
    file: '05-ui-ux-and-pages.md',
    shortTitle: 'Giao diện & UI/UX',
    badge: '05',
    group: 'Giao diện',
    description: 'Design System chữ Nhật, Sitemap & Wireframe 7 màn hình'
  },
  {
    id: '06-roadmap-testing-thesis',
    file: '06-roadmap-testing-thesis.md',
    shortTitle: 'Lộ trình & Báo cáo ĐATN',
    badge: '06',
    group: 'Triển khai',
    description: 'Kế hoạch 16 tuần, rủi ro, kiểm thử & 4 thực nghiệm bảo vệ'
  }
];

const docsPayload = DOC_MANIFEST.map((item) => {
  const fullPath = path.join(__dirname, item.file);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing markdown file: ${fullPath}`);
  }
  const content = fs.readFileSync(fullPath, 'utf8');
  return { ...item, content };
});

// Safely escape closing tags for inline <script type="application/json">
const serializedData = JSON.stringify(docsPayload).replace(/</g, '\\u003c');
const buildDate = new Date().toLocaleString('vi-VN', { hour12: false });

const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <script>
    try {
      const saved = localStorage.getItem('color-scheme');
      if (saved === 'light' || saved === 'dark') {
        document.querySelector('meta[name="color-scheme"]').content = saved;
      }
    } catch (_) {}
  </script>
  <title>KotoFlow — Bộ Đặc tả Đồ án Tốt nghiệp (JLPT N5–N2)</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&family=Noto+Sans+JP:wght@400;500;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" />
  <style>
    :root {
      color-scheme: light dark;
      --font-sans: 'Inter', 'Noto Sans JP', system-ui, -apple-system, sans-serif;
      --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;

      --bg-page: light-dark(#f8fafc, #0b1120);
      --bg-surface: light-dark(#ffffff, #111827);
      --bg-subtle: light-dark(#f1f5f9, #1e293b);
      --bg-hover: light-dark(#e2e8f0, #273449);
      --bg-code: light-dark(#0f172a, #020617);
      --bg-inline-code: light-dark(#eef2ff, #1e1b4b);
      --bg-quote: light-dark(#eef2ff, #172038);

      --text-primary: light-dark(#0f172a, #f1f5f9);
      --text-secondary: light-dark(#475569, #94a3b8);
      --text-muted: light-dark(#64748b, #64748b);
      --text-inline-code: light-dark(#4338ca, #a5b4fc);

      --border: light-dark(#e2e8f0, #1f2937);
      --border-strong: light-dark(#cbd5e1, #334155);

      --accent: light-dark(#4f46e5, #818cf8);
      --accent-soft: light-dark(#eef2ff, rgba(99, 102, 241, 0.16));
      --sakura: light-dark(#f43f5e, #fb7185);
      --success: light-dark(#059669, #34d399);

      --header-h: 60px;
      --sidebar-w: 288px;
      --toc-w: 248px;
      --reader-size: 15.5px;
      --radius: 12px;
      --shadow-sm: light-dark(0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 2px rgba(0, 0, 0, 0.35));
      --shadow-lg: light-dark(0 18px 40px rgba(15, 23, 42, 0.14), 0 18px 40px rgba(0, 0, 0, 0.65));
    }

    :root:has(> head > meta[name="color-scheme"][content="dark"]) {
      color-scheme: dark;
    }
    :root:has(> head > meta[name="color-scheme"][content="light"]) {
      color-scheme: light;
    }

    *, *::before, *::after { box-sizing: border-box; }

    html {
      scroll-behavior: smooth;
      scroll-padding-top: calc(var(--header-h) + 20px);
    }

    body {
      margin: 0;
      font-family: var(--font-sans);
      font-size: var(--reader-size);
      line-height: 1.75;
      color: var(--text-primary);
      background: var(--bg-page);
      -webkit-font-smoothing: antialiased;
    }

    /* Reading progress bar */
    #progress-bar {
      position: fixed;
      top: 0;
      left: 0;
      height: 3px;
      width: 0%;
      background: linear-gradient(90deg, var(--accent), var(--sakura));
      z-index: 120;
      transition: width 0.08s linear;
    }

    /* Top Header */
    .topbar {
      position: sticky;
      top: 0;
      z-index: 60;
      height: var(--header-h);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 20px;
      background: color-mix(in srgb, var(--bg-surface) 88%, transparent);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
    }

    .topbar-left {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: var(--text-primary);
      font-weight: 800;
      font-size: 16px;
      letter-spacing: -0.02em;
      white-space: nowrap;
    }

    .brand-logo {
      width: 32px;
      height: 32px;
      border-radius: 9px;
      background: linear-gradient(135deg, #4f46e5, #f43f5e);
      color: #fff;
      display: grid;
      place-items: center;
      font-size: 15px;
      font-weight: 800;
      box-shadow: var(--shadow-sm);
    }

    .brand-pill {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--accent-soft);
      color: var(--accent);
      border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent);
    }

    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      height: 36px;
      padding: 0 12px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s, color 0.15s;
    }

    .btn:hover {
      background: var(--bg-subtle);
      border-color: var(--border-strong);
    }

    .btn-icon {
      width: 36px;
      padding: 0;
    }

    .search-trigger {
      min-width: 210px;
      justify-content: space-between;
      color: var(--text-secondary);
      background: var(--bg-subtle);
    }

    .kbd {
      font-family: var(--font-mono);
      font-size: 11px;
      padding: 1px 6px;
      border-radius: 5px;
      background: var(--bg-surface);
      border: 1px solid var(--border-strong);
      color: var(--text-secondary);
    }

    .mobile-menu-btn { display: none; }

    /* Theme toggle icon visibility */
    .icon-sun { display: none; }
    .icon-moon { display: inline; }
    @media (prefers-color-scheme: dark) {
      :root:not(:has(> head > meta[name="color-scheme"][content="light"])) .icon-sun { display: inline; }
      :root:not(:has(> head > meta[name="color-scheme"][content="light"])) .icon-moon { display: none; }
    }
    :root:has(> head > meta[name="color-scheme"][content="dark"]) .icon-sun { display: inline; }
    :root:has(> head > meta[name="color-scheme"][content="dark"]) .icon-moon { display: none; }

    /* Layout Shell */
    .layout {
      display: grid;
      grid-template-columns: var(--sidebar-w) minmax(0, 1fr) var(--toc-w);
      max-width: 1520px;
      margin: 0 auto;
      min-height: calc(100vh - var(--header-h));
    }

    /* Left Sidebar */
    .sidebar {
      position: sticky;
      top: var(--header-h);
      height: calc(100vh - var(--header-h));
      overflow-y: auto;
      padding: 20px 14px 32px;
      border-right: 1px solid var(--border);
      background: var(--bg-surface);
    }

    .nav-group-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--text-muted);
      padding: 14px 10px 6px;
    }

    .nav-item {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      width: 100%;
      text-align: left;
      padding: 10px;
      margin-bottom: 4px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-primary);
      cursor: pointer;
      font-family: inherit;
      transition: background 0.15s, border-color 0.15s;
    }

    .nav-item:hover {
      background: var(--bg-subtle);
    }

    .nav-item.active {
      background: var(--accent-soft);
      border-color: color-mix(in srgb, var(--accent) 30%, transparent);
    }

    .nav-badge {
      flex-shrink: 0;
      width: 26px;
      height: 26px;
      border-radius: 7px;
      display: grid;
      place-items: center;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
      background: var(--bg-subtle);
      color: var(--text-secondary);
      margin-top: 1px;
    }

    .nav-item.active .nav-badge {
      background: var(--accent);
      color: #fff;
    }

    .nav-title {
      display: block;
      font-size: 13.5px;
      font-weight: 600;
      line-height: 1.35;
    }

    .nav-item.active .nav-title {
      color: var(--accent);
    }

    .nav-desc {
      display: block;
      font-size: 11.5px;
      color: var(--text-secondary);
      line-height: 1.4;
      margin-top: 2px;
    }

    .sidebar-footer {
      margin-top: 20px;
      padding: 12px;
      border-radius: 10px;
      background: var(--bg-subtle);
      font-size: 12px;
      color: var(--text-secondary);
      line-height: 1.5;
    }

    /* Main Content */
    .main-wrap {
      padding: 32px 44px 80px;
      min-width: 0;
    }

    .doc-meta-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-bottom: 18px;
      font-size: 12.5px;
      color: var(--text-secondary);
    }

    .meta-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 10px;
      border-radius: 999px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      font-weight: 500;
    }

    .article-card {
      background: var(--bg-surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 36px 42px;
      box-shadow: var(--shadow-sm);
    }

    /* Prose Typography */
    .prose > :first-child { margin-top: 0; }
    .prose h1 {
      font-size: 1.95em;
      font-weight: 800;
      letter-spacing: -0.025em;
      line-height: 1.25;
      margin: 0 0 18px;
      padding-bottom: 14px;
      border-bottom: 2px solid var(--border);
    }
    .prose h2 {
      font-size: 1.4em;
      font-weight: 700;
      letter-spacing: -0.015em;
      margin: 34px 0 14px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--border);
      color: var(--text-primary);
    }
    .prose h3 {
      font-size: 1.15em;
      font-weight: 700;
      margin: 26px 0 10px;
      color: var(--accent);
    }
    .prose h4 {
      font-size: 1.02em;
      font-weight: 700;
      margin: 20px 0 8px;
    }
    .prose p { margin: 0 0 14px; }
    .prose ul, .prose ol {
      margin: 0 0 16px;
      padding-left: 24px;
    }
    .prose li { margin-bottom: 6px; }
    .prose li > ul, .prose li > ol { margin-top: 6px; margin-bottom: 6px; }

    .prose a {
      color: var(--accent);
      text-decoration: none;
      font-weight: 500;
      border-bottom: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
    }
    .prose a:hover {
      border-bottom-color: var(--accent);
    }

    .prose hr {
      border: none;
      border-top: 1px solid var(--border);
      margin: 28px 0;
    }

    .prose blockquote {
      margin: 18px 0;
      padding: 14px 18px;
      border-left: 4px solid var(--accent);
      background: var(--bg-quote);
      border-radius: 0 10px 10px 0;
      color: var(--text-primary);
    }
    .prose blockquote p:last-child { margin-bottom: 0; }

    .prose code {
      font-family: var(--font-mono);
      font-size: 0.87em;
      padding: 2px 6px;
      border-radius: 6px;
      background: var(--bg-inline-code);
      color: var(--text-inline-code);
    }

    /* Code blocks & Wireframes */
    .code-shell {
      position: relative;
      margin: 18px 0;
      border-radius: 12px;
      overflow: hidden;
      border: 1px solid var(--border-strong);
      background: var(--bg-code);
    }

    .code-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 14px;
      background: rgba(255, 255, 255, 0.05);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      font-family: var(--font-mono);
      font-size: 11.5px;
      color: #94a3b8;
    }

    .copy-btn {
      background: rgba(255, 255, 255, 0.08);
      color: #e2e8f0;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 6px;
      padding: 3px 9px;
      font-size: 11px;
      font-family: var(--font-sans);
      cursor: pointer;
    }
    .copy-btn:hover { background: rgba(255, 255, 255, 0.16); }

    .code-shell pre {
      margin: 0;
      padding: 16px 18px;
      overflow-x: auto;
      font-size: 13px;
      line-height: 1.55;
      color: #e2e8f0;
    }
    .code-shell pre code {
      background: transparent;
      color: inherit;
      padding: 0;
      font-size: inherit;
    }

    /* Responsive Tables (Modern Web Guidance) */
    .table-wrapper {
      overflow: auto;
      max-inline-size: 100%;
      max-block-size: min(620px, 78vh);
      margin: 18px 0;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--bg-surface);
      container-type: inline-size;
    }

    .table-wrapper:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .prose table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      font-size: 13.8px;
      line-height: 1.55;
    }

    .prose thead {
      position: sticky;
      inset-block-start: 0;
      z-index: 2;
    }

    .prose th {
      background: var(--bg-subtle);
      color: var(--text-primary);
      font-weight: 700;
      text-align: left;
      padding: 11px 14px;
      border-bottom: 1px solid var(--border-strong);
      white-space: nowrap;
    }

    .prose td {
      padding: 10px 14px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }

    .prose tbody tr:last-child td { border-bottom: none; }
    .prose tbody tr:hover td {
      background: color-mix(in srgb, var(--accent-soft) 45%, transparent);
    }

    /* Mermaid Container */
    .mermaid-box {
      position: relative;
      margin: 22px 0;
      padding: 20px 16px 16px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--bg-page);
      overflow-x: auto;
      text-align: center;
    }

    .mermaid-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 12px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .mermaid-box svg {
      max-width: 100%;
      height: auto;
    }

    /* KaTeX display math */
    .katex-display {
      overflow-x: auto;
      overflow-y: hidden;
      padding: 10px 4px;
      margin: 14px 0;
    }

    /* Prev / Next Navigation */
    .pager {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-top: 28px;
    }

    .pager-card {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 16px 18px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-primary);
      text-align: left;
      cursor: pointer;
      font-family: inherit;
      transition: border-color 0.15s, transform 0.15s;
    }
    .pager-card:hover {
      border-color: var(--accent);
      transform: translateY(-1px);
    }
    .pager-card.next { text-align: right; }
    .pager-label {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--text-secondary);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .pager-title {
      font-size: 14.5px;
      font-weight: 700;
      color: var(--accent);
    }

    /* Right Table of Contents */
    .toc-rail {
      position: sticky;
      top: var(--header-h);
      height: calc(100vh - var(--header-h));
      overflow-y: auto;
      padding: 26px 18px 32px 10px;
    }

    .toc-title {
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--text-muted);
      margin-bottom: 10px;
      padding-left: 10px;
    }

    .toc-list {
      list-style: none;
      margin: 0;
      padding: 0;
      border-left: 1px solid var(--border);
    }

    .toc-link {
      display: block;
      padding: 5px 10px;
      font-size: 12.5px;
      line-height: 1.4;
      color: var(--text-secondary);
      text-decoration: none;
      border-left: 2px solid transparent;
      margin-left: -1px;
      transition: color 0.15s, border-color 0.15s;
    }
    .toc-link:hover { color: var(--text-primary); }
    .toc-link.active {
      color: var(--accent);
      border-left-color: var(--accent);
      font-weight: 600;
    }
    .toc-link.lvl-3 { padding-left: 22px; font-size: 12px; }

    /* Native Modal Dialogs (Light Dismiss) */
    dialog {
      padding: 0;
      border: 1px solid var(--border-strong);
      border-radius: 16px;
      background: var(--bg-surface);
      color: var(--text-primary);
      box-shadow: var(--shadow-lg);
      max-width: min(720px, 94vw);
      width: 100%;
      max-height: 84vh;
      overflow: hidden;
    }
    dialog::backdrop {
      background: rgba(2, 6, 23, 0.58);
      backdrop-filter: blur(4px);
    }

    #diagram-dialog {
      max-width: min(1240px, 96vw);
      max-height: 92vh;
    }

    .dialog-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 14px 18px;
      border-bottom: 1px solid var(--border);
    }

    .search-input {
      width: 100%;
      border: none;
      outline: none;
      background: transparent;
      color: var(--text-primary);
      font-family: inherit;
      font-size: 15px;
    }

    .search-results {
      overflow-y: auto;
      max-height: calc(84vh - 68px);
      padding: 10px;
    }

    .search-hit {
      display: block;
      width: 100%;
      text-align: left;
      padding: 11px 14px;
      margin-bottom: 6px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-primary);
      cursor: pointer;
      font-family: inherit;
    }
    .search-hit:hover {
      background: var(--bg-subtle);
      border-color: var(--border);
    }
    .search-hit-doc {
      font-size: 11.5px;
      font-weight: 700;
      color: var(--accent);
    }
    .search-hit-snippet {
      font-size: 13px;
      color: var(--text-secondary);
      margin-top: 3px;
      line-height: 1.45;
    }
    .search-hit mark {
      background: color-mix(in srgb, var(--sakura) 25%, transparent);
      color: var(--text-primary);
      border-radius: 3px;
      padding: 0 2px;
    }

    .diagram-stage {
      padding: 24px;
      overflow: auto;
      max-height: calc(92vh - 64px);
      display: flex;
      justify-content: center;
      align-items: flex-start;
      background: var(--bg-page);
    }
    .diagram-stage svg {
      min-width: 70%;
      max-width: none;
      height: auto;
    }

    /* Responsive Breakpoints */
    @media (max-width: 1200px) {
      .layout { grid-template-columns: var(--sidebar-w) minmax(0, 1fr); }
      .toc-rail { display: none; }
      .main-wrap { padding: 26px 28px 64px; }
    }

    @media (max-width: 860px) {
      .layout { grid-template-columns: 1fr; }
      .mobile-menu-btn { display: inline-flex; }
      .search-trigger { min-width: auto; }
      .search-trigger span:first-child { display: none; }
      .brand-pill { display: none; }
      .sidebar {
        position: fixed;
        top: var(--header-h);
        left: 0;
        bottom: 0;
        width: min(310px, 86vw);
        z-index: 80;
        transform: translateX(-105%);
        transition: transform 0.2s ease;
        box-shadow: var(--shadow-lg);
      }
      .sidebar.open { transform: translateX(0); }
      .sidebar-backdrop {
        display: none;
        position: fixed;
        inset: var(--header-h) 0 0 0;
        background: rgba(2, 6, 23, 0.45);
        z-index: 70;
      }
      .sidebar-backdrop.open { display: block; }
      .main-wrap { padding: 18px 14px 56px; }
      .article-card { padding: 22px 18px; border-radius: 12px; }
      .pager { grid-template-columns: 1fr; }
    }

    @media print {
      .topbar, .sidebar, .toc-rail, .pager, .mermaid-toolbar, .copy-btn, #progress-bar {
        display: none !important;
      }
      .layout { display: block; }
      .main-wrap { padding: 0; }
      .article-card { border: none; box-shadow: none; padding: 0; }
      body { background: #fff; color: #000; }
    }
  </style>
</head>
<body>
  <div id="progress-bar" aria-hidden="true"></div>

  <header class="topbar">
    <div class="topbar-left">
      <button class="btn btn-icon mobile-menu-btn" id="menu-toggle" aria-label="Mở danh mục tài liệu">☰</button>
      <a class="brand" href="#readme">
        <span class="brand-logo">日</span>
        <span>KotoFlow</span>
        <span class="brand-pill">ĐATN Spec · JLPT N5–N2</span>
      </a>
    </div>
    <div class="topbar-actions">
      <button class="btn search-trigger" id="open-search" type="button" aria-label="Tìm kiếm toàn bộ tài liệu">
        <span>🔍 Tìm kiếm nội dung...</span>
        <span class="kbd">Ctrl K</span>
      </button>
      <button class="btn btn-icon" id="font-dec" type="button" title="Giảm cỡ chữ" aria-label="Giảm cỡ chữ">A-</button>
      <button class="btn btn-icon" id="font-inc" type="button" title="Tăng cỡ chữ" aria-label="Tăng cỡ chữ">A+</button>
      <button class="btn" id="print-btn" type="button" title="In hoặc lưu PDF">🖨️ In / PDF</button>
      <button class="btn btn-icon" id="theme-toggle" type="button" title="Đổi giao diện Sáng/Tối" aria-label="Đổi giao diện Sáng Tối">
        <span class="icon-sun" aria-hidden="true">☀️</span>
        <span class="icon-moon" aria-hidden="true">🌙</span>
      </button>
    </div>
  </header>

  <div class="sidebar-backdrop" id="sidebar-backdrop"></div>

  <div class="layout">
    <aside class="sidebar" id="sidebar" aria-label="Danh mục tài liệu đặc tả">
      <nav id="sidebar-nav"></nav>
      <div class="sidebar-footer">
        <strong>Mẹo đọc nhanh:</strong><br />
        • Bấm <code>Ctrl + K</code> để tìm xuyên suốt 7 tài liệu.<br />
        • Bấm <strong>Phóng to</strong> trên sơ đồ Mermaid để xem rõ ERD & Sequence.<br />
        • Sau khi sửa file <code>.md</code>, chạy <code>node docs/build-reader.mjs</code> để cập nhật trang này.<br />
        <span style="opacity:.75;display:block;margin-top:6px;">Cập nhật: ${buildDate}</span>
      </div>
    </aside>

    <main class="main-wrap">
      <div class="doc-meta-bar" id="doc-meta"></div>
      <article class="article-card prose" id="doc-content"></article>
      <nav class="pager" id="doc-pager" aria-label="Chuyển chương"></nav>
    </main>

    <aside class="toc-rail" aria-label="Mục lục trang hiện tại">
      <div class="toc-title">Trên trang này</div>
      <ul class="toc-list" id="toc-list"></ul>
    </aside>
  </div>

  <!-- Search Modal (Native Dialog with Light Dismiss) -->
  <dialog id="search-dialog" closedby="any" aria-labelledby="search-dialog-label">
    <div class="dialog-head">
      <span id="search-dialog-label" aria-hidden="true">🔍</span>
      <input class="search-input" id="search-input" type="search" placeholder="Tìm từ khóa (VD: FSRS, Shadowing, N2, SudachiPy, suggestedReplies, ERD)..." autocomplete="off" />
      <form method="dialog"><button class="btn" type="submit">Đóng</button></form>
    </div>
    <div class="search-results" id="search-results"></div>
  </dialog>

  <!-- Mermaid Zoom Modal -->
  <dialog id="diagram-dialog" closedby="any" aria-labelledby="diagram-dialog-title">
    <div class="dialog-head">
      <strong id="diagram-dialog-title">Sơ đồ hệ thống</strong>
      <form method="dialog"><button class="btn" type="submit">Đóng (Esc)</button></form>
    </div>
    <div class="diagram-stage" id="diagram-stage"></div>
  </dialog>

  <script id="spec-data" type="application/json">${serializedData}</script>
  <script src="https://cdn.jsdelivr.net/npm/marked@14.1.2/marked.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/dompurify@3.1.7/dist/purify.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/mermaid@11.4.0/dist/mermaid.min.js"></script>
  <script>
    (() => {
      const DOCS = JSON.parse(document.getElementById('spec-data').textContent);
      const DOC_BY_ID = new Map(DOCS.map((d) => [d.id, d]));
      const DOC_BY_FILE = new Map(DOCS.map((d) => [d.file.toLowerCase(), d]));

      const sidebarNav = document.getElementById('sidebar-nav');
      const sidebar = document.getElementById('sidebar');
      const sidebarBackdrop = document.getElementById('sidebar-backdrop');
      const docMeta = document.getElementById('doc-meta');
      const docContent = document.getElementById('doc-content');
      const docPager = document.getElementById('doc-pager');
      const tocList = document.getElementById('toc-list');
      const searchDialog = document.getElementById('search-dialog');
      const searchInput = document.getElementById('search-input');
      const searchResults = document.getElementById('search-results');
      const diagramDialog = document.getElementById('diagram-dialog');
      const diagramStage = document.getElementById('diagram-stage');
      const progressBar = document.getElementById('progress-bar');

      let currentDocId = 'readme';
      let readerFontSize = 15.5;
      let tocObserver = null;

      /* Light-dismiss fallback for browsers without native closedby */
      function attachDialogFallback(dialog) {
        if (!('closedBy' in HTMLDialogElement.prototype)) {
          dialog.addEventListener('click', (event) => {
            if (event.target !== dialog) return;
            const rect = dialog.getBoundingClientRect();
            const inside =
              rect.top <= event.clientY &&
              event.clientY <= rect.top + rect.height &&
              rect.left <= event.clientX &&
              event.clientX <= rect.left + rect.width;
            if (!inside) dialog.close();
          });
        }
      }
      attachDialogFallback(searchDialog);
      attachDialogFallback(diagramDialog);

      /* Theme toggle following Modern Web Guidance two-state override pattern */
      function getSystemTheme() {
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }
      function getRenderedTheme() {
        const meta = document.querySelector('meta[name="color-scheme"]').content;
        if (meta === 'light' || meta === 'dark') return meta;
        return getSystemTheme();
      }
      function syncThemeFromStorage() {
        let saved = null;
        try { saved = localStorage.getItem('color-scheme'); } catch (_) {}
        document.querySelector('meta[name="color-scheme"]').content =
          saved === 'light' || saved === 'dark' ? saved : 'light dark';
        renderCurrentDoc(false);
      }

      document.getElementById('theme-toggle').addEventListener('click', () => {
        const target = getRenderedTheme() === 'dark' ? 'light' : 'dark';
        const sys = getSystemTheme();
        try {
          if (target === sys) {
            localStorage.removeItem('color-scheme');
            document.querySelector('meta[name="color-scheme"]').content = 'light dark';
          } else {
            localStorage.setItem('color-scheme', target);
            document.querySelector('meta[name="color-scheme"]').content = target;
          }
        } catch (_) {
          document.querySelector('meta[name="color-scheme"]').content = target;
        }
        renderCurrentDoc(false);
      });

      window.addEventListener('storage', (e) => {
        if (e.key === 'color-scheme') syncThemeFromStorage();
      });

      /* Font sizing */
      document.getElementById('font-inc').addEventListener('click', () => {
        readerFontSize = Math.min(19.5, readerFontSize + 1);
        document.documentElement.style.setProperty('--reader-size', readerFontSize + 'px');
      });
      document.getElementById('font-dec').addEventListener('click', () => {
        readerFontSize = Math.max(13.5, readerFontSize - 1);
        document.documentElement.style.setProperty('--reader-size', readerFontSize + 'px');
      });
      document.getElementById('print-btn').addEventListener('click', () => window.print());

      /* Mobile drawer */
      function closeDrawer() {
        sidebar.classList.remove('open');
        sidebarBackdrop.classList.remove('open');
      }
      document.getElementById('menu-toggle').addEventListener('click', () => {
        sidebar.classList.toggle('open');
        sidebarBackdrop.classList.toggle('open');
      });
      sidebarBackdrop.addEventListener('click', closeDrawer);

      /* Sidebar rendering */
      function renderSidebar() {
        let lastGroup = '';
        sidebarNav.innerHTML = '';
        for (const doc of DOCS) {
          if (doc.group !== lastGroup) {
            lastGroup = doc.group;
            const grp = document.createElement('div');
            grp.className = 'nav-group-label';
            grp.textContent = doc.group;
            sidebarNav.appendChild(grp);
          }
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'nav-item' + (doc.id === currentDocId ? ' active' : '');
          btn.dataset.docId = doc.id;
          btn.innerHTML =
            '<span class="nav-badge">' + doc.badge + '</span>' +
            '<span><span class="nav-title">' + escapeHtml(doc.shortTitle) + '</span>' +
            '<span class="nav-desc">' + escapeHtml(doc.description) + '</span></span>';
          btn.addEventListener('click', () => {
            navigateTo(doc.id);
            closeDrawer();
          });
          sidebarNav.appendChild(btn);
        }
      }

      function escapeHtml(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function slugify(text) {
        return text
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\\u0300-\\u036f]/g, '')
          .replace(/[^a-z0-9\\s-]/g, '')
          .trim()
          .replace(/\\s+/g, '-');
      }

      /* Protect LaTeX math from Marked italic/escape mangling */
      function renderMarkdownWithMath(md) {
        const mathStore = [];
        const codeStore = [];

        // Temporarily stash fenced code blocks so $ inside code is untouched
        let safe = md.replace(/\`\`\`[\\s\\S]*?\`\`\`/g, (m) => {
          codeStore.push(m);
          return '@@CODEBLOCK_' + (codeStore.length - 1) + '@@';
        });

        // Stash display math $$...$$
        safe = safe.replace(/\\$\\$([\\s\\S]+?)\\$\\$/g, (_, tex) => {
          mathStore.push({ tex: tex.trim(), display: true });
          return '@@MATH_' + (mathStore.length - 1) + '@@';
        });

        // Stash inline math $...$ (avoid escaped \$ and multiline)
        safe = safe.replace(/(^|[^\\\\$])\\$([^\\n$]+?)\\$/g, (full, prefix, tex) => {
          if (/^\\d/.test(tex.trim()) && tex.trim().length < 5) return full;
          mathStore.push({ tex: tex.trim(), display: false });
          return prefix + '@@MATH_' + (mathStore.length - 1) + '@@';
        });

        // Restore fenced code blocks
        safe = safe.replace(/@@CODEBLOCK_(\\d+)@@/g, (_, idx) => codeStore[Number(idx)]);

        let htmlOut = '';
        if (window.marked) {
          marked.setOptions({ gfm: true, breaks: false });
          htmlOut = marked.parse(safe);
        } else {
          htmlOut = '<pre>' + escapeHtml(md) + '</pre>';
        }

        if (window.DOMPurify) {
          htmlOut = DOMPurify.sanitize(htmlOut, {
            ADD_ATTR: ['class', 'id', 'target']
          });
        }

        // Restore KaTeX rendered HTML
        htmlOut = htmlOut.replace(/@@MATH_(\\d+)@@/g, (_, idx) => {
          const item = mathStore[Number(idx)];
          if (window.katex) {
            try {
              return katex.renderToString(item.tex, {
                displayMode: item.display,
                throwOnError: false
              });
            } catch (_) {}
          }
          return '<code>' + escapeHtml(item.tex) + '</code>';
        });

        return htmlOut;
      }

      async function renderCurrentDoc(scrollTop = true) {
        const doc = DOC_BY_ID.get(currentDocId) || DOCS[0];
        currentDocId = doc.id;

        renderSidebar();

        const wordCount = doc.content.trim().split(/\\s+/).length;
        const readMins = Math.max(2, Math.round(wordCount / 220));
        docMeta.innerHTML =
          '<span class="meta-chip">📄 ' + escapeHtml(doc.file) + '</span>' +
          '<span class="meta-chip">🏷️ ' + escapeHtml(doc.group) + '</span>' +
          '<span class="meta-chip">⏱️ ~' + readMins + ' phút đọc</span>' +
          '<span class="meta-chip">🎯 Phạm vi: JLPT N5 – N2</span>';

        docContent.innerHTML = renderMarkdownWithMath(doc.content);

        // Enhance tables with accessible scrollable wrapper
        docContent.querySelectorAll('table').forEach((table, i) => {
          const wrapper = document.createElement('div');
          wrapper.className = 'table-wrapper';
          wrapper.tabIndex = 0;
          wrapper.setAttribute('role', 'region');
          wrapper.setAttribute('aria-label', 'Bảng dữ liệu ' + (i + 1));
          table.parentNode.insertBefore(wrapper, table);
          wrapper.appendChild(table);
        });

        // Enhance code blocks & extract Mermaid blocks
        const mermaidNodes = [];
        docContent.querySelectorAll('pre > code').forEach((codeEl, idx) => {
          const pre = codeEl.parentElement;
          const langMatch = (codeEl.className || '').match(/language-([a-zA-Z0-9_-]+)/);
          const lang = langMatch ? langMatch[1].toLowerCase() : 'text';

          if (lang === 'mermaid') {
            const box = document.createElement('div');
            box.className = 'mermaid-box';
            const toolbar = document.createElement('div');
            toolbar.className = 'mermaid-toolbar';
            toolbar.innerHTML = '<span>📊 Sơ đồ trực quan (Mermaid)</span>';
            const zoomBtn = document.createElement('button');
            zoomBtn.type = 'button';
            zoomBtn.className = 'btn';
            zoomBtn.style.height = '28px';
            zoomBtn.style.fontSize = '12px';
            zoomBtn.textContent = '🔎 Phóng to';
            toolbar.appendChild(zoomBtn);

            const target = document.createElement('div');
            target.className = 'mermaid-render';
            target.dataset.source = codeEl.textContent;
            target.id = 'mermaid-svg-' + idx;

            box.appendChild(toolbar);
            box.appendChild(target);
            pre.replaceWith(box);
            mermaidNodes.push({ target, zoomBtn });
            return;
          }

          const shell = document.createElement('div');
          shell.className = 'code-shell';
          const header = document.createElement('div');
          header.className = 'code-header';
          header.innerHTML = '<span>' + (lang === 'text' ? 'WIREFRAME / TEXT' : lang.toUpperCase()) + '</span>';
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'copy-btn';
          copyBtn.textContent = 'Sao chép';
          copyBtn.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(codeEl.textContent);
              copyBtn.textContent = '✓ Đã chép';
              setTimeout(() => { copyBtn.textContent = 'Sao chép'; }, 1500);
            } catch (_) {}
          });
          header.appendChild(copyBtn);
          pre.parentNode.insertBefore(shell, pre);
          shell.appendChild(header);
          shell.appendChild(pre);
        });

        // Intercept internal relative .md links
        docContent.querySelectorAll('a[href]').forEach((link) => {
          const href = link.getAttribute('href');
          if (!href) return;
          const clean = href.replace(/^\\.\\//, '').split('#')[0].toLowerCase();
          if (DOC_BY_FILE.has(clean)) {
            const targetDoc = DOC_BY_FILE.get(clean);
            link.setAttribute('href', '#' + targetDoc.id);
            link.addEventListener('click', (e) => {
              e.preventDefault();
              navigateTo(targetDoc.id);
            });
          }
        });

        // Build Right Table of Contents
        buildTOC();

        // Build Prev/Next pager
        renderPager(doc.id);

        // Render Mermaid Diagrams
        if (window.mermaid && mermaidNodes.length > 0) {
          const isDark = getRenderedTheme() === 'dark';
          mermaid.initialize({
            startOnLoad: false,
            theme: isDark ? 'dark' : 'default',
            securityLevel: 'loose',
            fontFamily: 'Inter, Noto Sans JP, sans-serif'
          });
          for (let i = 0; i < mermaidNodes.length; i++) {
            const { target, zoomBtn } = mermaidNodes[i];
            try {
              const { svg } = await mermaid.render('mmd_' + Date.now() + '_' + i, target.dataset.source);
              target.innerHTML = svg;
              zoomBtn.addEventListener('click', () => {
                diagramStage.innerHTML = target.innerHTML;
                diagramDialog.showModal();
              });
            } catch (err) {
              target.innerHTML = '<pre style="text-align:left;color:#ef4444;">Lỗi render Mermaid: ' + escapeHtml(err.message) + '</pre>';
            }
          }
        }

        if (scrollTop) window.scrollTo({ top: 0, behavior: 'instant' });
        updateProgress();
      }

      function buildTOC() {
        tocList.innerHTML = '';
        if (tocObserver) tocObserver.disconnect();

        const headings = Array.from(docContent.querySelectorAll('h2, h3'));
        const usedIds = new Set();
        const linkMap = new Map();

        headings.forEach((h, i) => {
          let id = slugify(h.textContent) || 'sec-' + i;
          while (usedIds.has(id)) id += '-' + i;
          usedIds.add(id);
          h.id = id;

          const li = document.createElement('li');
          const a = document.createElement('a');
          a.href = '#' + id;
          a.className = 'toc-link lvl-' + (h.tagName === 'H3' ? '3' : '2');
          a.textContent = h.textContent;
          a.addEventListener('click', (e) => {
            e.preventDefault();
            h.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
          li.appendChild(a);
          tocList.appendChild(li);
          linkMap.set(id, a);
        });

        if (headings.length === 0) return;

        tocObserver = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting) {
                linkMap.forEach((el) => el.classList.remove('active'));
                const activeLink = linkMap.get(entry.target.id);
                if (activeLink) activeLink.classList.add('active');
              }
            }
          },
          { rootMargin: '-80px 0px -70% 0px', threshold: 0.05 }
        );
        headings.forEach((h) => tocObserver.observe(h));
      }

      function renderPager(docId) {
        const idx = DOCS.findIndex((d) => d.id === docId);
        const prev = idx > 0 ? DOCS[idx - 1] : null;
        const next = idx < DOCS.length - 1 ? DOCS[idx + 1] : null;
        docPager.innerHTML = '';

        if (prev) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'pager-card prev';
          btn.innerHTML = '<span class="pager-label">← Chương trước</span><span class="pager-title">' + escapeHtml(prev.badge + '. ' + prev.shortTitle) + '</span>';
          btn.addEventListener('click', () => navigateTo(prev.id));
          docPager.appendChild(btn);
        } else {
          docPager.appendChild(document.createElement('div'));
        }

        if (next) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'pager-card next';
          btn.innerHTML = '<span class="pager-label">Chương tiếp theo →</span><span class="pager-title">' + escapeHtml(next.badge + '. ' + next.shortTitle) + '</span>';
          btn.addEventListener('click', () => navigateTo(next.id));
          docPager.appendChild(btn);
        }
      }

      function navigateTo(docId) {
        if (!DOC_BY_ID.has(docId)) docId = 'readme';
        currentDocId = docId;
        if (location.hash !== '#' + docId) {
          history.pushState(null, '', '#' + docId);
        }
        renderCurrentDoc(true);
      }

      /* Full-text Instant Search */
      function openSearch() {
        searchDialog.showModal();
        searchInput.focus();
        searchInput.select();
        runSearch(searchInput.value);
      }

      function runSearch(rawQuery) {
        const q = rawQuery.trim().toLowerCase();
        searchResults.innerHTML = '';

        if (!q) {
          DOCS.forEach((doc) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'search-hit';
            btn.innerHTML =
              '<div class="search-hit-doc">' + doc.badge + ' · ' + escapeHtml(doc.shortTitle) + '</div>' +
              '<div class="search-hit-snippet">' + escapeHtml(doc.description) + '</div>';
            btn.addEventListener('click', () => {
              searchDialog.close();
              navigateTo(doc.id);
            });
            searchResults.appendChild(btn);
          });
          return;
        }

        const hits = [];
        for (const doc of DOCS) {
          const lines = doc.content.split(/\\r?\\n/);
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const pos = line.toLowerCase().indexOf(q);
            if (pos !== -1) {
              const start = Math.max(0, pos - 45);
              const end = Math.min(line.length, pos + q.length + 90);
              const snippet = (start > 0 ? '…' : '') + line.slice(start, end) + (end < line.length ? '…' : '');
              hits.push({ doc, snippet, lineNum: i + 1 });
              if (hits.length >= 30) break;
            }
          }
          if (hits.length >= 30) break;
        }

        if (hits.length === 0) {
          searchResults.innerHTML = '<p style="padding:18px;color:var(--text-secondary);text-align:center;">Không tìm thấy kết quả cho "<strong>' + escapeHtml(rawQuery) + '</strong>".</p>';
          return;
        }

        const escapedQ = q.replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&');
        const re = new RegExp('(' + escapedQ + ')', 'gi');

        for (const hit of hits) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'search-hit';
          const highlighted = escapeHtml(hit.snippet).replace(re, '<mark>$1</mark>');
          btn.innerHTML =
            '<div class="search-hit-doc">' + hit.doc.badge + ' · ' + escapeHtml(hit.doc.shortTitle) + ' (dòng ' + hit.lineNum + ')</div>' +
            '<div class="search-hit-snippet">' + highlighted + '</div>';
          btn.addEventListener('click', () => {
            searchDialog.close();
            navigateTo(hit.doc.id);
          });
          searchResults.appendChild(btn);
        }
      }

      document.getElementById('open-search').addEventListener('click', openSearch);
      searchInput.addEventListener('input', () => runSearch(searchInput.value));
      window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          openSearch();
        }
      });

      /* Reading Progress */
      function updateProgress() {
        const scrollTop = window.scrollY;
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        progressBar.style.width = Math.min(100, (scrollTop / maxScroll) * 100) + '%';
      }
      window.addEventListener('scroll', updateProgress, { passive: true });

      /* Hash routing */
      window.addEventListener('hashchange', () => {
        const id = location.hash.replace(/^#/, '');
        if (DOC_BY_ID.has(id) && id !== currentDocId) {
          currentDocId = id;
          renderCurrentDoc(true);
        }
      });

      const initialHash = location.hash.replace(/^#/, '');
      currentDocId = DOC_BY_ID.has(initialHash) ? initialHash : 'readme';
      renderCurrentDoc(false);
    })();
  </script>
</body>
</html>
`;

const outPath = path.join(__dirname, 'index.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Generated ${outPath} (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB) with ${docsPayload.length} documents.`);
