# Giấy phép & Ghi công Dữ liệu Ngôn ngữ Mở (Open Data Licenses & Attributions) — KotoFlow

> Tài liệu ghi nhận đầy đủ nguồn dữ liệu, phiên bản phát hành, giấy phép mã nguồn mở và quy trình tái tạo (reproducible ETL) cho toàn bộ kho từ điển Nhật – Việt – Anh, dữ liệu Hán tự (Kanji), nét viết SVG và từ điển phân tích hình thái học được sử dụng trong **KotoFlow**.

---

## 1. Bảng tổng hợp Nguồn dữ liệu Mở

| Bộ dữ liệu | Tác giả / Tổ chức | Phiên bản / Ngày phát hành | Giấy phép | Phạm vi sử dụng trong KotoFlow |
| :--- | :--- | :--- | :--- | :--- |
| **JMdict** *(qua `jmdict-simplified`)* | Electronic Dictionary Research and Development Group (**EDRDG**) | `3.6.2+20261201004531` *(dictDate: `2026-11-30`, published: `2026-12-01`)* | **CC BY-SA 4.0** | `22.671` mục từ tiếng Nhật thông dụng (`jmdict-eng-common`) gộp không ghi đè vào bảng `dict_entries` (`23.325` mục từ tổng cộng). |
| **KANJIDIC2 & KRADFILE** *(qua `jmdict-simplified`)* | Electronic Dictionary Research and Development Group (**EDRDG**) | `3.6.2+20261201004531` *(dictDate: `2026-11-30`, published: `2026-12-01`)* | **CC BY-SA 4.0** | `3.100` chữ Kanji trong `kanji_entries` (bao phủ **100%** `2.136` Jōyō Kanji + Jinmeiyō + JLPT N5–N1 + tần suất báo chí): âm On/Kun, số nét, bộ thủ Kangxi & thành phần KRADFILE, nghĩa tiếng Anh, cấp lớp, âm Hán Việt. |
| **KanjiVG** | **Ulrich Apel** & cộng đồng KanjiVG | `r20260714` *(published: `2026-07-14`, `kanjivg-20260714-main.zip`)* | **CC BY-SA 3.0** | Dữ liệu đường nét viết SVG có thứ tự (`stroke_paths_json`, `viewBox="0 0 109 109"`) cho `3.036 / 3.100` Kanji (**97,94%**, bao gồm **100%** `2.136 / 2.136` Jōyō Kanji). |
| **Unicode Unihan Database** (`Unihan_Readings.txt`, `Unihan_Variants.txt`) | **Unicode®, Inc.** | Unicode Version `18.0.0` *(`2026-07-31`)* | **Unicode License v3** | Trường `kVietnamese` và bảng biến thể truyền thống/Shinjitai dùng để chuẩn hóa âm **Hán Việt** (`han_viet`), kết hợp cùng KANJIDIC2 đạt `3.055 / 3.100` (**98,55%**, **100%** Jōyō Kanji). |
| **SudachiDict (`core`) & SudachiPy** | **Works Applications Co., Ltd.** | `sudachidict-core 20261015`, `sudachipy 0.7.0` | **Apache License 2.0** | Phân tách hình thái học tiếng Nhật, quy về nguyên thể (`lemma`) và căn chỉnh Furigana theo từng chữ Kanji trong dịch vụ `apps/ai-nlp`. |

---

## 2. Chi tiết Ghi công theo Yêu cầu Giấy phép (Required Attributions)

### 2.1. EDRDG — JMdict, KANJIDIC2 và KRADFILE (CC BY-SA 4.0)

- **Nguồn gốc dữ liệu**: Electronic Dictionary Research and Development Group (EDRDG) — <https://www.edrdg.org/>
- **Bản phân phối JSON có cấu trúc**: `scriptin/jmdict-simplified` — <https://github.com/scriptin/jmdict-simplified/releases/tag/3.6.2%2B20261201004531>
  - `jmdict-eng-common-3.6.2+20261201004531.json.zip`
  - `kanjidic2-en-3.6.2+20261201004531.json.zip`
  - `kradfile-3.6.2+20261201004531.json.zip`
- **Giấy phép**: [Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/) theo chính sách của EDRDG (<https://www.edrdg.org/edrdg/licence.html>).

> **Official EDRDG Acknowledgement Notice:**
> This project uses the **JMdict**, **KANJIDIC2**, and **KRADFILE** dictionary files. These files are the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), and are used in conformance with the Group's [licence](https://www.edrdg.org/edrdg/licence.html). Structured JSON distributions are sourced from [`scriptin/jmdict-simplified`](https://github.com/scriptin/jmdict-simplified).

**Các thay đổi/xử lý phái sinh (ShareAlike disclosure):**
- Chọn lọc tập `jmdict-eng-common` (`22.671` mục từ thông dụng), sinh phiên âm Hepburn `romaji` xác định, hợp nhất không phá hủy (`non-destructive merge`) với mục từ tiếng Việt biên soạn sẵn trong KotoFlow (`dict_entries`) mà không ghi đè nghĩa tiếng Việt hoặc cấp độ JLPT.
- Chọn lọc `3.100` chữ Kanji từ KANJIDIC2 (`grade != null || jlptLevel != null || frequency != null`), ánh xạ cấp độ JLPT cũ (`4 → N5`, `3 → N4`, `2 → N3/N2`, `1 → N1`), kết hợp bộ thủ cổ điển Kangxi với thành phần `kradfile` và lưu vào bảng `kanji_entries`.

---

### 2.2. KanjiVG — Dữ liệu Nét viết SVG (CC BY-SA 3.0)

- **Nguồn gốc dữ liệu**: KanjiVG Project by Ulrich Apel — <https://kanjivg.tagaini.net/>
- **Bản phát hành sử dụng**: `r20260714` (`kanjivg-20260714-main.zip`) — <https://github.com/KanjiVG/kanjivg/releases/tag/r20260714>
- **Giấy phép**: [Creative Commons Attribution-ShareAlike 3.0 Unported (CC BY-SA 3.0)](https://creativecommons.org/licenses/by-sa/3.0/)

> **Official KanjiVG Attribution Notice:**
> Kanji stroke order diagrams and SVG stroke path data are based on **KanjiVG**, copyright © 2009–2026 **Ulrich Apel**, and released under the [Creative Commons Attribution-ShareAlike 3.0](https://creativecommons.org/licenses/by-sa/3.0/) licence.

**Các thay đổi/xử lý phái sinh:**
- Trích xuất danh sách chuỗi thuộc tính `d` của các thẻ `<path id="kvg:*-sN">` theo đúng thứ tự nét viết `s1..sN` từ từng tệp `kanji/<hex5>.svg` và lưu dạng mảng JSON (`string[]`) trong cột `kanji_entries.stroke_paths_json` để hiển thị trình phát thứ tự nét viết (`KanjiStrokeAnimator`).

---

### 2.3. Unicode® Character Database — Unihan (Unicode License v3)

- **Nguồn gốc dữ liệu**: Unicode® Consortium — Unihan Database (`Unihan.zip`, gồm `Unihan_Readings.txt` và `Unihan_Variants.txt`)
- **URL tải chính thức**: <https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip>
- **Phiên bản sử dụng**: Unicode Version `18.0.0` (`2026-07-31`)
- **Giấy phép**: [Unicode License v3](https://www.unicode.org/license.txt) & [Terms of Use](https://www.unicode.org/terms_of_use.html)

> **Official Unicode Notice:**
> Copyright © 1991–2026 Unicode, Inc. All rights reserved. Distributed under the Terms of Use in <https://www.unicode.org/copyright.html> and the [Unicode License v3](https://www.unicode.org/license.txt). Unicode and the Unicode Logo are registered trademarks of Unicode, Inc. in the U.S. and other countries.

**Mục đích sử dụng:**
- Trích xuất trường `kVietnamese` và bảng biến thể `kTraditionalVariant` / `kSemanticVariant` / `kZVariant` để ánh xạ âm đọc Hán Việt cho chữ Hán (kể cả dạng Nhật tự Shinjitai như `学 ← 學`, `国 ← 國`, `鉄 ← 鐵`), chuẩn hóa Unicode NFC viết hoa gọn gàng.

---

### 2.4. SudachiPy & SudachiDict (Apache License 2.0)

- **Nguồn gốc**: Works Applications Co., Ltd.
  - SudachiDict: <https://github.com/WorksApplications/SudachiDict> (`sudachidict-core 20261015`)
  - SudachiPy / sudachi.rs: <https://github.com/WorksApplications/sudachi.rs> (`sudachipy 0.7.0`)
- **Giấy phép**: [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)

**Mục đích sử dụng:**
- Bộ tách từ tiếng Nhật chế độ `SplitMode.C` kết hợp phân tích nguyên thể (`dictionary_form`), từ loại (`part_of_speech`) và gắn Furigana chính xác cho Reading Studio, AI Tutor và tính năng Tra nhanh từ vựng trên đề thi JLPT.

---

## 3. Phân tách Dữ liệu Mở và Dữ liệu Giáo trình / Đề thi Riêng tư

1. **Kho lưu trữ tải về (`data/raw/dict/`)**: Toàn bộ thư mục `data/raw/` được loại trừ khỏi Git trong [`.gitignore`](../.gitignore) để giữ kho mã nguồn gọn nhẹ và tuân thủ nguyên tắc không commit tệp nhị phân lớn. Người dùng/máy chủ triển khai có thể tái tạo toàn bộ dữ liệu mở bất kỳ lúc nào qua pipeline ETL tự động.
2. **Dữ liệu tiếng Việt biên soạn riêng & Bộ đề JLPT**: Các bộ từ vựng tiếng Việt biên soạn cho chương trình học (`4.050` mục từ gốc đã được giữ nguyên 100%) và các tệp đề thi/giáo trình JSON riêng tư dưới `data/seeds/exams/` & `data/seeds/courses/` được tách riêng biệt, không bị script ETL từ điển mở ghi đè và không đẩy lên Git công khai.

---

## 4. Tái tạo Pipeline ETL Từ điển Mở (Idempotent)

Script ETL nằm tại [`apps/api/scripts/import-open-dict.ts`](../apps/api/scripts/import-open-dict.ts) và được khai báo trong [`package.json`](../package.json):

```bash
# Tải bản phát hành mới nhất từ GitHub/Unicode.org (lưu cache vào data/raw/dict/) và nạp vào PostgreSQL
pnpm db:import-open-dict

# Chạy lại hoàn toàn offline từ tệp cache đã tải (nhanh ~2 giây, 100% idempotent)
pnpm db:import-open-dict --skip-download

# Kiểm thử kế hoạch nạp mà không ghi vào cơ sở dữ liệu
pnpm db:import-open-dict --skip-download --dry-run

# Chỉ nạp riêng từ điển JMdict hoặc riêng kho Kanji (KANJIDIC2 + Unihan + KanjiVG)
pnpm db:import-open-dict --skip-download --only=jmdict
pnpm db:import-open-dict --skip-download --only=kanji
```
