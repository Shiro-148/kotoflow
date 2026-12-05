import { Prisma, PrismaClient } from '@prisma/client';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { kanaToRomaji } from './import-curriculum';

// ============================================================================
// Environment Setup (same pattern as import-exams.ts / import-curriculum.ts)
// ============================================================================

function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

const repoRoot = path.resolve(__dirname, '..', '..', '..');
loadEnvFile(path.join(repoRoot, 'apps', 'api', '.env'));
loadEnvFile(path.join(repoRoot, '.env'));

const RAW_DICT_DIR = path.join(repoRoot, 'data', 'raw', 'dict');
const USER_AGENT = 'KotoFlow-OpenDict-ETL/1.0 (+https://github.com/kotoflow)';
const UNIHAN_URL = 'https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip';
const JMDICT_RELEASE_API =
  'https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest';
const KANJIVG_RELEASE_API =
  'https://api.github.com/repos/KanjiVG/kanjivg/releases/latest';

const prisma = new PrismaClient();

// ============================================================================
// CLI Arguments
// ============================================================================

type ImportScope = 'all' | 'jmdict' | 'kanji';

interface CliOptions {
  skipDownload: boolean;
  dryRun: boolean;
  only: ImportScope;
}

function parseCliArgs(argv: string[]): CliOptions {
  let skipDownload = false;
  let dryRun = false;
  let only: ImportScope = 'all';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--skip-download') {
      skipDownload = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--only' && argv[i + 1]) {
      const val = argv[++i].trim().toLowerCase();
      if (val === 'jmdict' || val === 'kanji') {
        only = val;
      } else {
        throw new Error(`Invalid --only value "${val}" (expected jmdict|kanji)`);
      }
    } else if (arg.startsWith('--only=')) {
      const val = arg.slice('--only='.length).trim().toLowerCase();
      if (val === 'jmdict' || val === 'kanji') {
        only = val;
      } else {
        throw new Error(`Invalid --only value "${val}" (expected jmdict|kanji)`);
      }
    }
  }

  return { skipDownload, dryRun, only };
}

// ============================================================================
// Pure-Node Zero-Dependency ZIP Reader (handles STORE=0 & DEFLATE=8)
// ============================================================================

interface ZipEntryMeta {
  method: number;
  compSize: number;
  uncompSize: number;
  localHeaderOff: number;
}

class ZipReader {
  private readonly buf: Buffer;
  private readonly entries = new Map<string, ZipEntryMeta>();

  constructor(filePath: string) {
    this.buf = fs.readFileSync(filePath);
    const len = this.buf.length;
    let eocdOffset = -1;
    const minSearch = Math.max(0, len - 65558);
    for (let i = len - 22; i >= minSearch; i -= 1) {
      if (this.buf.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error(`[zip] End-of-Central-Directory not found in ${filePath}`);
    }

    const cdCount = this.buf.readUInt16LE(eocdOffset + 10);
    const cdOffset = this.buf.readUInt32LE(eocdOffset + 16);
    let off = cdOffset;

    for (let i = 0; i < cdCount; i += 1) {
      if (this.buf.readUInt32LE(off) !== 0x02014b50) {
        throw new Error(`[zip] Invalid Central Directory header in ${filePath}`);
      }
      const method = this.buf.readUInt16LE(off + 10);
      const compSize = this.buf.readUInt32LE(off + 20);
      const uncompSize = this.buf.readUInt32LE(off + 24);
      const nameLen = this.buf.readUInt16LE(off + 28);
      const extraLen = this.buf.readUInt16LE(off + 30);
      const commentLen = this.buf.readUInt16LE(off + 32);
      const localHeaderOff = this.buf.readUInt32LE(off + 42);
      const name = this.buf.toString('utf8', off + 46, off + 46 + nameLen);

      this.entries.set(name, { method, compSize, uncompSize, localHeaderOff });
      off += 46 + nameLen + extraLen + commentLen;
    }
  }

  names(): string[] {
    return Array.from(this.entries.keys());
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  readBuffer(name: string): Buffer | null {
    const meta = this.entries.get(name);
    if (!meta) return null;
    const l = meta.localHeaderOff;
    if (this.buf.readUInt32LE(l) !== 0x04034b50) {
      throw new Error(`[zip] Invalid local file header for "${name}"`);
    }
    const lNameLen = this.buf.readUInt16LE(l + 26);
    const lExtraLen = this.buf.readUInt16LE(l + 28);
    const dataStart = l + 30 + lNameLen + lExtraLen;
    const slice = this.buf.subarray(dataStart, dataStart + meta.compSize);

    if (meta.method === 0) return slice;
    if (meta.method === 8) return zlib.inflateRawSync(slice);
    throw new Error(`[zip] Unsupported compression method ${meta.method} for "${name}"`);
  }

  readText(name: string): string | null {
    const b = this.readBuffer(name);
    return b ? b.toString('utf8') : null;
  }
}

// ============================================================================
// Download & Local Cache Management
// ============================================================================

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GitHubRelease {
  tag_name: string;
  published_at: string;
  html_url: string;
  assets: GitHubReleaseAsset[];
}

interface ResolvedDatasetFiles {
  jmdictZip: string | null;
  kanjidicZip: string | null;
  kradfileZip: string | null;
  unihanZip: string | null;
  kanjivgZip: string | null;
}

function findLatestCachedFile(prefix: string, suffix: string): string | null {
  if (!fs.existsSync(RAW_DICT_DIR)) return null;
  const matches = fs
    .readdirSync(RAW_DICT_DIR)
    .filter((f) => f.startsWith(prefix) && f.endsWith(suffix))
    .sort((a, b) => b.localeCompare(a));
  if (matches.length === 0) return null;
  const full = path.join(RAW_DICT_DIR, matches[0]);
  return fs.statSync(full).size > 0 ? full : null;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/vnd.github+json',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return (await res.json()) as T;
}

async function downloadFileIfMissing(url: string, destPath: string): Promise<string> {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) {
    console.log(
      `[import-open-dict] Using cached ${path.basename(destPath)} (${(
        fs.statSync(destPath).size /
        1024 /
        1024
      ).toFixed(2)} MB)`,
    );
    return destPath;
  }

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  console.log(`[import-open-dict] Downloading ${path.basename(destPath)} from ${url}...`);
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const ab = await res.arrayBuffer();
  const tmpPath = `${destPath}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(ab));
  fs.renameSync(tmpPath, destPath);
  console.log(
    `[import-open-dict] Saved ${path.basename(destPath)} (${(
      ab.byteLength /
      1024 /
      1024
    ).toFixed(2)} MB)`,
  );
  return destPath;
}

async function resolveDatasetFiles(options: CliOptions): Promise<ResolvedDatasetFiles> {
  fs.mkdirSync(RAW_DICT_DIR, { recursive: true });

  const needJmdict = options.only === 'all' || options.only === 'jmdict';
  const needKanji = options.only === 'all' || options.only === 'kanji';

  if (options.skipDownload) {
    const jmdictZip = needJmdict
      ? findLatestCachedFile('jmdict-eng-common-', '.json.zip')
      : null;
    const kanjidicZip = needKanji
      ? findLatestCachedFile('kanjidic2-en-', '.json.zip')
      : null;
    const kradfileZip = needKanji
      ? findLatestCachedFile('kradfile-', '.json.zip')
      : null;
    const unihanZip = needKanji
      ? findLatestCachedFile('Unihan', '.zip')
      : null;
    const kanjivgZip = needKanji
      ? findLatestCachedFile('kanjivg-', '-main.zip') ??
        findLatestCachedFile('kanjivg-', '-all.zip')
      : null;

    if (needJmdict && !jmdictZip) {
      throw new Error(
        `Missing cached jmdict-eng-common-*.json.zip in ${RAW_DICT_DIR}. Run without --skip-download first.`,
      );
    }
    if (needKanji && (!kanjidicZip || !unihanZip || !kanjivgZip)) {
      throw new Error(
        `Missing cached Kanji archives (kanjidic2/Unihan/kanjivg) in ${RAW_DICT_DIR}. Run without --skip-download first.`,
      );
    }

    return { jmdictZip, kanjidicZip, kradfileZip, unihanZip, kanjivgZip };
  }

  let jmdictZip: string | null = null;
  let kanjidicZip: string | null = null;
  let kradfileZip: string | null = null;
  let unihanZip: string | null = null;
  let kanjivgZip: string | null = null;

  const manifest: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };

  if (needJmdict || needKanji) {
    const jmRelease = await fetchJson<GitHubRelease>(JMDICT_RELEASE_API);
    manifest.jmdictSimplified = {
      tag: jmRelease.tag_name,
      publishedAt: jmRelease.published_at,
      url: jmRelease.html_url,
    };

    if (needJmdict) {
      const asset = jmRelease.assets.find(
        (a) => a.name.startsWith('jmdict-eng-common-') && a.name.endsWith('.json.zip'),
      );
      if (!asset) {
        throw new Error('Could not find jmdict-eng-common-*.json.zip asset in latest release');
      }
      jmdictZip = await downloadFileIfMissing(
        asset.browser_download_url,
        path.join(RAW_DICT_DIR, asset.name),
      );
    }

    if (needKanji) {
      const kdAsset = jmRelease.assets.find(
        (a) => a.name.startsWith('kanjidic2-en-') && a.name.endsWith('.json.zip'),
      );
      if (!kdAsset) {
        throw new Error('Could not find kanjidic2-en-*.json.zip asset in latest release');
      }
      kanjidicZip = await downloadFileIfMissing(
        kdAsset.browser_download_url,
        path.join(RAW_DICT_DIR, kdAsset.name),
      );

      const krAsset = jmRelease.assets.find(
        (a) => a.name.startsWith('kradfile-') && a.name.endsWith('.json.zip'),
      );
      if (krAsset) {
        kradfileZip = await downloadFileIfMissing(
          krAsset.browser_download_url,
          path.join(RAW_DICT_DIR, krAsset.name),
        );
      }
    }
  }

  if (needKanji) {
    unihanZip = await downloadFileIfMissing(
      UNIHAN_URL,
      path.join(RAW_DICT_DIR, 'Unihan.zip'),
    );
    manifest.unihan = { url: UNIHAN_URL };

    const kvgRelease = await fetchJson<GitHubRelease>(KANJIVG_RELEASE_API);
    const kvgAsset =
      kvgRelease.assets.find(
        (a) => a.name.startsWith('kanjivg-') && a.name.endsWith('-main.zip'),
      ) ??
      kvgRelease.assets.find(
        (a) => a.name.startsWith('kanjivg-') && a.name.endsWith('-all.zip'),
      );
    if (!kvgAsset) {
      throw new Error('Could not find kanjivg-*-main.zip asset in latest release');
    }
    kanjivgZip = await downloadFileIfMissing(
      kvgAsset.browser_download_url,
      path.join(RAW_DICT_DIR, kvgAsset.name),
    );
    manifest.kanjivg = {
      tag: kvgRelease.tag_name,
      publishedAt: kvgRelease.published_at,
      url: kvgRelease.html_url,
      asset: kvgAsset.name,
    };
  }

  fs.writeFileSync(
    path.join(RAW_DICT_DIR, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );

  return { jmdictZip, kanjidicZip, kradfileZip, unihanZip, kanjivgZip };
}

// ============================================================================
// Text & Normalization Helpers
// ============================================================================

function katakanaToHiragana(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCodePoint(code - 0x60);
    } else {
      out += ch;
    }
  }
  return out;
}

function toStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((v) => String(v ?? '').trim()).filter((v) => v.length > 0);
}

function uniqueStrings(items: string[], maxCount?: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const cleaned = raw.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (maxCount && out.length >= maxCount) break;
  }
  return out;
}

function unionStringArray(
  existing: string[],
  incoming: string[],
): { merged: string[]; changed: boolean } {
  const seen = new Set(existing.map((s) => s.trim()));
  const merged = [...existing];
  let changed = false;

  for (const raw of incoming) {
    const cleaned = raw.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    merged.push(cleaned);
    changed = true;
  }

  return { merged, changed };
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// Normalize Vietnamese old/new tone placement solely for deduplication comparison
// (e.g., "THOẢ" vs "THỎA", "THUỶ" vs "THỦY", "HOẢ" vs "HỎA")
function vietnameseToneFoldKey(word: string): string {
  return word
    .normalize('NFD')
    .replace(/[\u0300-\u0303\u0309\u0323]/g, '')
    .normalize('NFC')
    .toUpperCase();
}

function kangxiRadicalGlyph(classicalIndex: number): string | null {
  if (!Number.isInteger(classicalIndex) || classicalIndex < 1 || classicalIndex > 214) {
    return null;
  }
  return String.fromCodePoint(0x2eff + classicalIndex).normalize('NFKC');
}

function extractStrokePathsFromSvg(svgContent: string): string[] {
  // KanjiVG stroke paths always carry id="kvg:XXXXX-sN" inside <g id="kvg:StrokePaths_...">
  const numbered: Array<{ order: number; d: string }> = [];
  const pathTagRe = /<path\b[^>]*>/g;
  let match: RegExpExecArray | null;
  let seqIdx = 0;

  while ((match = pathTagRe.exec(svgContent)) !== null) {
    const tag = match[0];
    const dMatch = /\bd="([^"]+)"/.exec(tag);
    if (!dMatch) continue;
    const d = dMatch[1].trim();
    if (!d) continue;

    seqIdx += 1;
    const strokeMatch = /\bid="kvg:[^"]*-s(\d+)"/.exec(tag);
    const order = strokeMatch ? Number(strokeMatch[1]) : seqIdx;
    numbered.push({ order, d });
  }

  numbered.sort((a, b) => a.order - b.order);
  return numbered.map((item) => item.d);
}

// ============================================================================
// Part 1: JMdict Common Import -> dict_entries (Non-Destructive & Idempotent)
// ============================================================================

interface JmdictKanjiForm {
  common: boolean;
  text: string;
  tags?: string[];
}

interface JmdictKanaForm {
  common: boolean;
  text: string;
  tags?: string[];
  appliesToKanji?: string[];
}

interface JmdictSense {
  partOfSpeech?: string[];
  gloss?: Array<{ lang?: string; text: string }>;
}

interface JmdictWord {
  id: string;
  kanji?: JmdictKanjiForm[];
  kana?: JmdictKanaForm[];
  sense?: JmdictSense[];
}

interface JmdictFile {
  version: string;
  dictDate: string;
  commonOnly?: boolean;
  words: JmdictWord[];
}

interface ParsedJmdictEntry {
  seq: number;
  lemma: string;
  reading: string;
  romaji: string;
  kanjiForms: string[];
  kanaForms: string[];
  partOfSpeech: string[];
  meaningsEn: string[];
  frequencyRank: number;
}

interface ExistingDictRow {
  id: string;
  jmdictSeq: number | null;
  lemma: string;
  reading: string;
  romaji: string;
  kanjiForms: string[];
  kanaForms: string[];
  partOfSpeech: string[];
  meaningsVi: string[];
  meaningsEn: string[];
  jlptLevel: string | null;
  frequencyRank: number | null;
}

function parseJmdictWord(w: JmdictWord): ParsedJmdictEntry | null {
  const seq = Number(w.id);
  if (!Number.isInteger(seq) || seq <= 0) return null;

  const kanjiList = (w.kanji ?? []).filter((k) => k.text && k.text.trim().length > 0);
  const kanaList = (w.kana ?? []).filter((r) => r.text && r.text.trim().length > 0);

  // Prefer common kanji form without search-only/irregular/outdated tags
  const nonIrregularKanji = kanjiList.filter(
    (k) => !(k.tags ?? []).some((t) => t === 'sK' || t === 'iK' || t === 'oK'),
  );
  const primaryKanji =
    nonIrregularKanji.find((k) => k.common) ??
    kanjiList.find((k) => k.common) ??
    nonIrregularKanji[0] ??
    kanjiList[0] ??
    null;

  // Prefer common kana form applying to the chosen primary kanji
  const appliesToPrimary = (r: JmdictKanaForm): boolean => {
    if (!primaryKanji) return true;
    const applies = r.appliesToKanji ?? ['*'];
    return applies.includes('*') || applies.includes(primaryKanji.text);
  };
  const primaryKana =
    kanaList.find((r) => r.common && appliesToPrimary(r)) ??
    kanaList.find((r) => r.common) ??
    kanaList.find((r) => appliesToPrimary(r)) ??
    kanaList[0] ??
    null;

  const rawLemma = (primaryKanji?.text ?? primaryKana?.text ?? '').trim();
  const rawReading = (primaryKana?.text ?? rawLemma).trim();
  if (!rawLemma || !rawReading) return null;

  const lemma = rawLemma.slice(0, 120);
  const reading = rawReading.slice(0, 120);
  const romaji = kanaToRomaji(reading).slice(0, 180);

  const kanjiForms = uniqueStrings(
    kanjiList.map((k) => k.text.trim().slice(0, 120)),
    12,
  );
  const kanaForms = uniqueStrings(
    kanaList.map((r) => r.text.trim().slice(0, 120)),
    12,
  );

  const posRaw: string[] = [];
  const enRaw: string[] = [];
  for (const s of w.sense ?? []) {
    for (const p of s.partOfSpeech ?? []) {
      if (p && p.trim()) posRaw.push(p.trim());
    }
    for (const g of s.gloss ?? []) {
      if ((!g.lang || g.lang === 'eng') && g.text && g.text.trim()) {
        enRaw.push(g.text.trim());
      }
    }
  }

  const partOfSpeech = uniqueStrings(posRaw, 8);
  const meaningsEn = uniqueStrings(enRaw, 8);

  // Common tier rank: curated core seed words occupy 30..2500; JMdict common words sit cleanly at 4000-5000
  const bothCommon =
    primaryKanji !== null
      ? Boolean(primaryKanji.common && primaryKana?.common)
      : Boolean(primaryKana?.common);
  const frequencyRank = bothCommon ? 4000 : 5000;

  return {
    seq,
    lemma,
    reading,
    romaji,
    kanjiForms,
    kanaForms,
    partOfSpeech,
    meaningsEn,
    frequencyRank,
  };
}

async function importJmdict(jmdictZipPath: string, dryRun: boolean) {
  const t0 = Date.now();
  const zip = new ZipReader(jmdictZipPath);
  const jsonName = zip.names().find((n) => n.endsWith('.json'));
  if (!jsonName) {
    throw new Error(`No .json file found inside ${jmdictZipPath}`);
  }
  const rawJson = zip.readText(jsonName);
  if (!rawJson) throw new Error(`Failed reading ${jsonName} from ${jmdictZipPath}`);
  const parsed = JSON.parse(rawJson) as JmdictFile;
  console.log(
    `[jmdict] Loaded ${jsonName} (version=${parsed.version}, dictDate=${parsed.dictDate}, rawWords=${parsed.words.length})`,
  );

  const entries: ParsedJmdictEntry[] = [];
  for (const w of parsed.words) {
    const item = parseJmdictWord(w);
    if (item) entries.push(item);
  }

  // Load all existing dict_entries once into memory for exact non-destructive matching
  const existingRowsRaw = await prisma.dictEntry.findMany();
  const existingRows: ExistingDictRow[] = existingRowsRaw.map((r) => ({
    id: r.id,
    jmdictSeq: r.jmdictSeq,
    lemma: r.lemma,
    reading: r.reading,
    romaji: r.romaji,
    kanjiForms: [...r.kanjiForms],
    kanaForms: [...r.kanaForms],
    partOfSpeech: [...r.partOfSpeech],
    meaningsVi: toStringArray(r.meaningsVi),
    meaningsEn: toStringArray(r.meaningsEn),
    jlptLevel: r.jlptLevel,
    frequencyRank: r.frequencyRank,
  }));

  const usedSeqs = new Set<number>();
  const bySeq = new Map<number, ExistingDictRow>();
  const byPair = new Map<string, ExistingDictRow[]>();

  const pairKey = (lemma: string, reading: string) =>
    `${lemma}\0${katakanaToHiragana(reading)}`;

  for (const row of existingRows) {
    if (row.jmdictSeq !== null) {
      usedSeqs.add(row.jmdictSeq);
      bySeq.set(row.jmdictSeq, row);
    }
    const key = pairKey(row.lemma, row.reading);
    const list = byPair.get(key) ?? [];
    list.push(row);
    byPair.set(key, list);
  }

  // Pre-compute which incoming seqs legitimately match an existing DB row by seq+form
  // (protects against synthetic seed jmdictSeq numbers colliding with unrelated JMdict entries)
  const validSeqMatchRowIds = new Set<string>();
  const incomingBySeq = new Map<number, ParsedJmdictEntry>();
  for (const item of entries) {
    incomingBySeq.set(item.seq, item);
  }
  for (const row of existingRows) {
    if (row.jmdictSeq === null) continue;
    const inc = incomingBySeq.get(row.jmdictSeq);
    if (!inc) continue;
    const allForms = new Set([...inc.kanjiForms, ...inc.kanaForms, inc.lemma]);
    const allNormKana = new Set(inc.kanaForms.map(katakanaToHiragana));
    allNormKana.add(katakanaToHiragana(inc.reading));
    const readingMatches =
      allNormKana.has(katakanaToHiragana(row.reading)) ||
      row.kanaForms.some((k) => allNormKana.has(katakanaToHiragana(k)));
    if (allForms.has(row.lemma) && readingMatches) {
      validSeqMatchRowIds.add(row.id);
    }
  }

  const claimedRowIds = new Set<string>();
  const updates: Array<{ id: string; data: Prisma.DictEntryUpdateInput }> = [];
  const creates: Prisma.DictEntryCreateManyInput[] = [];
  let unchanged = 0;
  let seqCollisionsAvoided = 0;

  for (const item of entries) {
    let matched: ExistingDictRow | null = null;

    // Step 1: Match by verified jmdictSeq (ensures 100% idempotency on Run 2+ and homograph fidelity)
    const seqCand = bySeq.get(item.seq);
    if (
      seqCand &&
      !claimedRowIds.has(seqCand.id) &&
      validSeqMatchRowIds.has(seqCand.id)
    ) {
      matched = seqCand;
    }

    // Step 2: Match by exact (lemma, normalized reading) for curated seed/N2 rows & seq-collision rows
    if (!matched) {
      const cands = (byPair.get(pairKey(item.lemma, item.reading)) ?? []).filter(
        (c) => !claimedRowIds.has(c.id),
      );
      if (cands.length > 0) {
        // Never hijack a row already bound to a different VALID official JMdict seq
        const eligible = cands.filter(
          (c) => c.jmdictSeq === null || !validSeqMatchRowIds.has(c.id),
        );
        // Prefer curated rows with meaningsVi first, then null-seq rows
        eligible.sort((a, b) => {
          const aHasVi = a.meaningsVi.length > 0 ? 0 : 1;
          const bHasVi = b.meaningsVi.length > 0 ? 0 : 1;
          if (aHasVi !== bHasVi) return aHasVi - bHasVi;
          const aNull = a.jmdictSeq === null ? 0 : 1;
          const bNull = b.jmdictSeq === null ? 0 : 1;
          return aNull - bNull;
        });
        if (eligible.length > 0) {
          matched = eligible[0];
        }
      }
    }

    if (matched) {
      claimedRowIds.add(matched.id);

      // Non-destructive enrichment ONLY: NEVER overwrite meaningsVi, jlptLevel, or existing seed jmdictSeq
      const nextSeq =
        matched.jmdictSeq === null && !usedSeqs.has(item.seq)
          ? item.seq
          : matched.jmdictSeq;
      const seqChanged = nextSeq !== matched.jmdictSeq;
      if (seqChanged && nextSeq !== null) {
        usedSeqs.add(nextSeq);
      }

      const nextMeaningsEn =
        matched.meaningsEn.length === 0 && item.meaningsEn.length > 0
          ? item.meaningsEn
          : matched.meaningsEn;
      const enChanged = !arraysEqual(matched.meaningsEn, nextMeaningsEn);

      const mergedKanji = unionStringArray(matched.kanjiForms, item.kanjiForms);
      const mergedKana = unionStringArray(matched.kanaForms, item.kanaForms);
      const mergedPos = unionStringArray(matched.partOfSpeech, item.partOfSpeech);

      const nextFreq = matched.frequencyRank ?? item.frequencyRank;
      const freqChanged = nextFreq !== matched.frequencyRank;

      if (
        seqChanged ||
        enChanged ||
        mergedKanji.changed ||
        mergedKana.changed ||
        mergedPos.changed ||
        freqChanged
      ) {
        const updateData: Prisma.DictEntryUpdateInput = {};
        if (seqChanged) updateData.jmdictSeq = nextSeq;
        if (enChanged) {
          updateData.meaningsEn =
            nextMeaningsEn as unknown as Prisma.InputJsonValue;
        }
        if (mergedKanji.changed) updateData.kanjiForms = mergedKanji.merged;
        if (mergedKana.changed) updateData.kanaForms = mergedKana.merged;
        if (mergedPos.changed) updateData.partOfSpeech = mergedPos.merged;
        if (freqChanged) updateData.frequencyRank = nextFreq;

        updates.push({ id: matched.id, data: updateData });
      } else {
        unchanged += 1;
      }
    } else {
      let assignSeq: number | null = item.seq;
      if (usedSeqs.has(item.seq)) {
        assignSeq = null;
        seqCollisionsAvoided += 1;
      } else {
        usedSeqs.add(item.seq);
      }

      creates.push({
        jmdictSeq: assignSeq,
        lemma: item.lemma,
        reading: item.reading,
        romaji: item.romaji,
        kanjiForms: item.kanjiForms,
        kanaForms: item.kanaForms,
        partOfSpeech: item.partOfSpeech,
        meaningsVi: [] as unknown as Prisma.InputJsonValue,
        meaningsEn: item.meaningsEn as unknown as Prisma.InputJsonValue,
        jlptLevel: null,
        frequencyRank: item.frequencyRank,
      });
    }
  }

  console.log(
    `[jmdict] Plan: parsed=${entries.length}, existingDb=${existingRows.length}, toInsert=${creates.length}, toEnrich=${updates.length}, unchanged=${unchanged}, seedSeqCollisionsAvoided=${seqCollisionsAvoided}`,
  );

  if (!dryRun) {
    // 1. Batch-insert new entries in chunks of 500
    const INSERT_CHUNK = 500;
    for (let i = 0; i < creates.length; i += INSERT_CHUNK) {
      const chunk = creates.slice(i, i + INSERT_CHUNK);
      await prisma.dictEntry.createMany({ data: chunk });
    }

    // 2. Apply non-destructive enrichments in transactional chunks of 100
    const UPDATE_CHUNK = 100;
    for (let i = 0; i < updates.length; i += UPDATE_CHUNK) {
      const chunk = updates.slice(i, i + UPDATE_CHUNK);
      await prisma.$transaction(
        chunk.map((u) =>
          prisma.dictEntry.update({
            where: { id: u.id },
            data: u.data,
          }),
        ),
      );
    }
  }

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `[jmdict] ${dryRun ? '[DRY-RUN] ' : ''}Done in ${elapsedSec}s (+${creates.length} inserted, ${updates.length} enriched, ${unchanged} unchanged).`,
  );

  return {
    parsed: entries.length,
    inserted: creates.length,
    enriched: updates.length,
    unchanged,
  };
}

// ============================================================================
// Part 2: KANJIDIC2 + KRADFILE + Unihan + KanjiVG -> kanji_entries
// ============================================================================

interface Kanjidic2Character {
  literal: string;
  radicals?: Array<{ type: string; value: number }>;
  misc?: {
    grade?: number | null;
    strokeCounts?: number[];
    frequency?: number | null;
    jlptLevel?: number | null;
  };
  readingMeaning?: {
    groups?: Array<{
      readings?: Array<{ type: string; value: string }>;
      meanings?: Array<{ lang: string; value: string }>;
    }>;
  } | null;
}

interface Kanjidic2File {
  version: string;
  dictDate: string;
  characters: Kanjidic2Character[];
}

interface KradfileJson {
  version?: string;
  kanji?: Record<string, string[]>;
}

interface ExistingKanjiRow {
  character: string;
  hanViet: string | null;
  meaningVi: string;
  meaningEn: string | null;
  onyomi: string[];
  kunyomi: string[];
  strokeCount: number;
  radicals: string[];
  jlptLevel: string | null;
  grade: number | null;
  svgPathKey: string;
  strokePathsJson: unknown;
}

function parseUnihanZip(unihanZipPath: string): {
  kVietnamese: Map<number, string[]>;
  variantMap: Map<number, number[]>;
  unicodeVersion: string;
} {
  const zip = new ZipReader(unihanZipPath);
  const readingsText = zip.readText('Unihan_Readings.txt');
  if (!readingsText) {
    throw new Error(`Unihan_Readings.txt not found inside ${unihanZipPath}`);
  }

  let unicodeVersion = 'latest';
  const verMatch = /# Unicode Version ([\d.]+)/.exec(readingsText.slice(0, 600));
  if (verMatch) unicodeVersion = verMatch[1];

  const kVietnamese = new Map<number, string[]>();
  for (const line of readingsText.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('\t');
    if (parts[1] !== 'kVietnamese' || !parts[2]) continue;
    const cp = parseInt(parts[0].slice(2), 16);
    if (Number.isNaN(cp)) continue;
    const vals = parts[2]
      .trim()
      .split(/\s+/)
      .map((s) => s.normalize('NFC').trim().toUpperCase())
      .filter(Boolean);
    if (vals.length > 0) {
      kVietnamese.set(cp, uniqueStrings(vals));
    }
  }

  const variantMap = new Map<number, number[]>();
  const variantsText = zip.readText('Unihan_Variants.txt');
  if (variantsText) {
    for (const line of variantsText.split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue;
      const parts = line.split('\t');
      if (
        (parts[1] !== 'kTraditionalVariant' &&
          parts[1] !== 'kSemanticVariant' &&
          parts[1] !== 'kZVariant') ||
        !parts[2]
      ) {
        continue;
      }
      const cp = parseInt(parts[0].slice(2), 16);
      if (Number.isNaN(cp)) continue;
      const list = variantMap.get(cp) ?? [];
      for (const tok of parts[2].trim().split(/\s+/)) {
        const cleanHex = tok.replace(/<.*$/, '').slice(2);
        const vcp = parseInt(cleanHex, 16);
        if (!Number.isNaN(vcp) && !list.includes(vcp)) {
          list.push(vcp);
        }
      }
      variantMap.set(cp, list);
    }
  }

  return { kVietnamese, variantMap, unicodeVersion };
}

function buildHanViet(
  codePoint: number,
  kdVietnamReadings: string[],
  unihanViet: Map<number, string[]>,
  unihanVariants: Map<number, number[]>,
): string | null {
  const normalizedKd = uniqueStrings(
    kdVietnamReadings.map((r) => r.normalize('NFC').trim().toUpperCase()),
  );

  // Lookup Unihan kVietnamese directly, then via traditional/semantic/Z variants (handles Shinjitai like 学->學, 国->國)
  let unihanReadings = unihanViet.get(codePoint) ?? [];
  if (unihanReadings.length === 0) {
    for (const vcp of unihanVariants.get(codePoint) ?? []) {
      const found = unihanViet.get(vcp);
      if (found && found.length > 0) {
        unihanReadings = found;
        break;
      }
    }
  }

  let ordered: string[];
  if (normalizedKd.length > 0) {
    // KANJIDIC2 carries standard Sino-Vietnamese (Hán-Việt) readings; when Unihan confirms one
    // of those readings (e.g. 本: BẢN over BỔN, 生: SINH over SANH), promote it to the front.
    const unihanFolded = new Set(unihanReadings.map(vietnameseToneFoldKey));
    const promoted = normalizedKd.filter((r) =>
      unihanFolded.has(vietnameseToneFoldKey(r)),
    );
    const rest = normalizedKd.filter(
      (r) => !unihanFolded.has(vietnameseToneFoldKey(r)),
    );
    ordered = [...promoted, ...rest];
  } else if (unihanReadings.length > 0) {
    ordered = unihanReadings;
  } else {
    return null;
  }

  // Deduplicate tone-placement variants and keep concise (<= 4 readings, <= 80 chars for VarChar(80))
  const finalList: string[] = [];
  const seenExact = new Set<string>();
  for (const r of ordered) {
    if (seenExact.has(r)) continue;
    seenExact.add(r);
    finalList.push(r);
    if (finalList.length >= 4) break;
  }

  let joined = finalList.join(', ');
  while (joined.length > 80 && finalList.length > 1) {
    finalList.pop();
    joined = finalList.join(', ');
  }
  return joined.slice(0, 80) || null;
}

function mapOldJlptLevel(
  oldJlpt: number | null | undefined,
  grade: number | null,
  frequency: number | null,
): string | null {
  if (oldJlpt === 4) return 'N5';
  if (oldJlpt === 3) return 'N4';
  if (oldJlpt === 2) {
    // Split pre-2010 JLPT 2 (~739 Kanji) deterministically into N3 (~370) & N2 (~370)
    // using Kyōiku elementary grade (1-4) and Mainichi newspaper frequency (<= 700)
    if ((grade !== null && grade <= 4) || (frequency !== null && frequency <= 700)) {
      return 'N3';
    }
    return 'N2';
  }
  if (oldJlpt === 1) return 'N1';
  return null;
}

async function importKanji(
  kanjidicZipPath: string,
  kradfileZipPath: string | null,
  unihanZipPath: string,
  kanjivgZipPath: string,
  dryRun: boolean,
) {
  const t0 = Date.now();

  // 1. Parse KANJIDIC2
  const kdZip = new ZipReader(kanjidicZipPath);
  const kdJsonName = kdZip.names().find((n) => n.endsWith('.json'));
  if (!kdJsonName) throw new Error(`No .json inside ${kanjidicZipPath}`);
  const kd = JSON.parse(kdZip.readText(kdJsonName)!) as Kanjidic2File;

  // 2. Parse optional KRADFILE for component radicals
  let kradMap: Record<string, string[]> = {};
  if (kradfileZipPath && fs.existsSync(kradfileZipPath)) {
    const krZip = new ZipReader(kradfileZipPath);
    const krJsonName = krZip.names().find((n) => n.endsWith('.json'));
    if (krJsonName) {
      const kr = JSON.parse(krZip.readText(krJsonName)!) as KradfileJson;
      kradMap = kr.kanji ?? {};
    }
  }

  // 3. Parse Unicode Unihan kVietnamese + variant mappings
  const unihan = parseUnihanZip(unihanZipPath);
  console.log(
    `[kanji] Loaded KANJIDIC2 (${kd.version}/${kd.dictDate}, ${kd.characters.length} chars) + Unihan (${unihan.unicodeVersion}, ${unihan.kVietnamese.size} kVietnamese)`,
  );

  // 4. Open KanjiVG ZIP in memory
  const kvgZip = new ZipReader(kanjivgZipPath);
  console.log(
    `[kanji] Opened KanjiVG archive ${path.basename(kanjivgZipPath)} (${kvgZip.names().length} SVG entries)`,
  );

  // 5. Load existing kanji_entries from DB
  const existingRaw = await prisma.kanjiEntry.findMany();
  const existingMap = new Map<string, ExistingKanjiRow>();
  for (const row of existingRaw) {
    existingMap.set(row.character, row);
  }

  // Filter: ALL Jōyō + Jinmeiyō + JLPT + frequent Kanji + any already-seeded characters
  const selectedChars = kd.characters.filter((c) => {
    if (!c.literal || Array.from(c.literal).length !== 1) return false;
    if (existingMap.has(c.literal)) return true;
    const m = c.misc;
    return Boolean(m && (m.grade != null || m.jlptLevel != null || m.frequency != null));
  });

  const updates: Array<{ character: string; data: Prisma.KanjiEntryUpdateInput }> = [];
  const creates: Prisma.KanjiEntryCreateManyInput[] = [];
  let unchanged = 0;
  let withStrokePaths = 0;
  let withHanViet = 0;

  for (const c of selectedChars) {
    const ch = c.literal;
    const cp = ch.codePointAt(0)!;
    const hex5 = cp.toString(16).padStart(5, '0');
    const svgPathKey = `kanjivg/${hex5}.svg`;

    // Extract KanjiVG SVG stroke paths
    const svgText = kvgZip.readText(`kanji/${hex5}.svg`);
    const strokePaths = svgText ? extractStrokePathsFromSvg(svgText) : [];
    const hasStrokes = strokePaths.length > 0;
    if (hasStrokes) withStrokePaths += 1;

    // Extract readings & meanings
    const onRaw: string[] = [];
    const kunRaw: string[] = [];
    const kdViRaw: string[] = [];
    const enRaw: string[] = [];

    for (const group of c.readingMeaning?.groups ?? []) {
      for (const r of group.readings ?? []) {
        if (r.type === 'ja_on') onRaw.push(r.value);
        else if (r.type === 'ja_kun') kunRaw.push(r.value);
        else if (r.type === 'vietnam') kdViRaw.push(r.value);
      }
      for (const m of group.meanings ?? []) {
        if (m.lang === 'en' && m.value) enRaw.push(m.value);
      }
    }

    const onyomi = uniqueStrings(onRaw);
    const kunyomi = uniqueStrings(kunRaw);
    const meaningEn = uniqueStrings(enRaw, 12).join(', ') || null;
    const hanViet = buildHanViet(
      cp,
      kdViRaw,
      unihan.kVietnamese,
      unihan.variantMap,
    );
    if (hanViet) withHanViet += 1;

    const grade = c.misc?.grade ?? null;
    const frequency = c.misc?.frequency ?? null;
    const jlptLevel = mapOldJlptLevel(c.misc?.jlptLevel, grade, frequency);
    const strokeCount =
      c.misc?.strokeCounts?.[0] ?? (hasStrokes ? strokePaths.length : 1);

    // Classical Kangxi radical first, followed by kradfile visual components
    const classicalRadNum = (c.radicals ?? []).find(
      (r) => r.type === 'classical',
    )?.value;
    const classicalRad = classicalRadNum ? kangxiRadicalGlyph(classicalRadNum) : null;
    const kradComponents = kradMap[ch] ?? [];
    const radicals = uniqueStrings(
      [...(classicalRad ? [classicalRad] : []), ...kradComponents],
      10,
    );

    const existing = existingMap.get(ch);
    if (existing) {
      // Preserve curated meaningVi, hanViet, jlptLevel, radicals on existing seeded entries!
      const nextHanViet = existing.hanViet || hanViet;
      const nextMeaningEn = existing.meaningEn || meaningEn;
      const nextJlpt = existing.jlptLevel ?? jlptLevel;
      const nextGrade = existing.grade ?? grade;
      const mergedOn = unionStringArray(existing.onyomi, onyomi);
      const mergedKun = unionStringArray(existing.kunyomi, kunyomi);
      const nextRadicals =
        existing.radicals.length > 0 ? existing.radicals : radicals;
      const nextStrokeCount = existing.strokeCount || strokeCount;
      const nextSvgPathKey = existing.svgPathKey || svgPathKey;

      const existingPaths = toStringArray(existing.strokePathsJson);
      const nextPaths = hasStrokes ? strokePaths : existingPaths;
      const pathsChanged =
        hasStrokes && !arraysEqual(existingPaths, nextPaths);

      const changed =
        nextHanViet !== existing.hanViet ||
        nextMeaningEn !== existing.meaningEn ||
        nextJlpt !== existing.jlptLevel ||
        nextGrade !== existing.grade ||
        mergedOn.changed ||
        mergedKun.changed ||
        !arraysEqual(existing.radicals, nextRadicals) ||
        nextStrokeCount !== existing.strokeCount ||
        nextSvgPathKey !== existing.svgPathKey ||
        pathsChanged;

      if (changed) {
        const data: Prisma.KanjiEntryUpdateInput = {};
        if (nextHanViet !== existing.hanViet) data.hanViet = nextHanViet;
        if (nextMeaningEn !== existing.meaningEn) data.meaningEn = nextMeaningEn;
        if (nextJlpt !== existing.jlptLevel) data.jlptLevel = nextJlpt;
        if (nextGrade !== existing.grade) data.grade = nextGrade;
        if (mergedOn.changed) data.onyomi = mergedOn.merged;
        if (mergedKun.changed) data.kunyomi = mergedKun.merged;
        if (!arraysEqual(existing.radicals, nextRadicals)) {
          data.radicals = nextRadicals;
        }
        if (nextStrokeCount !== existing.strokeCount) {
          data.strokeCount = nextStrokeCount;
        }
        if (nextSvgPathKey !== existing.svgPathKey) {
          data.svgPathKey = nextSvgPathKey;
        }
        if (pathsChanged) {
          data.strokePathsJson =
            nextPaths as unknown as Prisma.InputJsonValue;
        }
        updates.push({ character: ch, data });
      } else {
        unchanged += 1;
      }
    } else {
      creates.push({
        character: ch,
        hanViet,
        meaningVi: '',
        meaningEn,
        onyomi,
        kunyomi,
        strokeCount,
        radicals,
        jlptLevel,
        grade,
        svgPathKey,
        strokePathsJson: hasStrokes
          ? (strokePaths as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull,
      });
    }
  }

  console.log(
    `[kanji] Plan: selected=${selectedChars.length}, existingDb=${existingMap.size}, toInsert=${creates.length}, toUpdate=${updates.length}, unchanged=${unchanged}, withStrokePaths=${withStrokePaths}, withHanViet=${withHanViet}`,
  );

  if (!dryRun) {
    const INSERT_CHUNK = 500;
    for (let i = 0; i < creates.length; i += INSERT_CHUNK) {
      const chunk = creates.slice(i, i + INSERT_CHUNK);
      await prisma.kanjiEntry.createMany({ data: chunk });
    }

    const UPDATE_CHUNK = 100;
    for (let i = 0; i < updates.length; i += UPDATE_CHUNK) {
      const chunk = updates.slice(i, i + UPDATE_CHUNK);
      await prisma.$transaction(
        chunk.map((u) =>
          prisma.kanjiEntry.update({
            where: { character: u.character },
            data: u.data,
          }),
        ),
      );
    }
  }

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `[kanji] ${dryRun ? '[DRY-RUN] ' : ''}Done in ${elapsedSec}s (+${creates.length} inserted, ${updates.length} updated, ${unchanged} unchanged).`,
  );

  return {
    selected: selectedChars.length,
    inserted: creates.length,
    updated: updates.length,
    unchanged,
    withStrokePaths,
    withHanViet,
  };
}

// ============================================================================
// Main Orchestrator
// ============================================================================

async function main() {
  const totalStart = Date.now();
  const options = parseCliArgs(process.argv.slice(2));
  console.log(
    `[import-open-dict] Starting (only=${options.only}, skipDownload=${options.skipDownload}, dryRun=${options.dryRun})`,
  );

  const files = await resolveDatasetFiles(options);

  if ((options.only === 'all' || options.only === 'jmdict') && files.jmdictZip) {
    await importJmdict(files.jmdictZip, options.dryRun);
  }

  if (
    (options.only === 'all' || options.only === 'kanji') &&
    files.kanjidicZip &&
    files.unihanZip &&
    files.kanjivgZip
  ) {
    await importKanji(
      files.kanjidicZip,
      files.kradfileZip,
      files.unihanZip,
      files.kanjivgZip,
      options.dryRun,
    );
  }

  if (!options.dryRun) {
    console.log('[import-open-dict] Running PostgreSQL ANALYZE on dict_entries & kanji_entries...');
    if (options.only === 'all' || options.only === 'jmdict') {
      await prisma.$executeRawUnsafe('ANALYZE dict_entries;');
    }
    if (options.only === 'all' || options.only === 'kanji') {
      await prisma.$executeRawUnsafe('ANALYZE kanji_entries;');
    }
  }

  const [dictCount, kanjiCount] = await Promise.all([
    prisma.dictEntry.count(),
    prisma.kanjiEntry.count(),
  ]);
  const totalSec = ((Date.now() - totalStart) / 1000).toFixed(2);
  console.log(
    `[import-open-dict] Completed in ${totalSec}s. DB totals: dict_entries=${dictCount}, kanji_entries=${kanjiCount}.`,
  );
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error('[import-open-dict] Failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
