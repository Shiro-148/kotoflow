import type {
  AssistantConfig,
  AssistantContextPayload,
  AssistantMascotId,
  AssistantPosition,
  AssistantSize,
  AssistantVisibility,
  JlptLevel,
} from '@kotoflow/shared-types';

export const ASSISTANT_STORAGE_KEY = 'kotoflow.assistant.config.v1';

export const DEFAULT_ASSISTANT_CONFIG: AssistantConfig = {
  enabled: true,
  mascot: 'shiba',
  customAvatarDataUrl: null,
  nickname: '',
  visibility: 'all',
  size: 'md',
  position: 'right',
};

export interface MascotPreset {
  id: Exclude<AssistantMascotId, 'custom'>;
  name: string;
  jpName: string;
  tagline: string;
  description: string;
  accentColor: string;
  accentBg: string;
}

export const MASCOT_PRESETS: readonly MascotPreset[] = [
  {
    id: 'shiba',
    name: 'Shiba Sensei',
    jpName: '柴犬先生',
    tagline: 'Gia sư tận tâm',
    description: 'Chú chó Shiba đeo kính tròn, giải thích từ vựng & ngữ pháp cực dễ hiểu.',
    accentColor: '#D97706',
    accentBg: '#FEF3C7',
  },
  {
    id: 'piyo',
    name: 'Piyo-chan',
    jpName: 'ひよこ',
    tagline: 'Vịt vàng năng động',
    description: 'Bé vịt vàng mũm mĩm luôn cổ vũ và gợi ý nhanh mọi câu hỏi hóc búa.',
    accentColor: '#CA8A04',
    accentBg: '#FEF9C3',
  },
  {
    id: 'neko',
    name: 'Koto-Neko',
    jpName: '招き猫',
    tagline: 'Mèo may mắn',
    description: 'Mèo Maneki-neko với chuông vàng, đồng hành luyện đề vững tâm.',
    accentColor: '#EA580C',
    accentBg: '#FFEDD5',
  },
  {
    id: 'daruma',
    name: 'Daruma-kun',
    jpName: 'だるま',
    tagline: 'Bùa đỗ JLPT',
    description: 'Daruma đỏ-vàng truyền cảm hứng bền bỉ, giữ phong độ mỗi ngày.',
    accentColor: '#DC2626',
    accentBg: '#FEE2E2',
  },
  {
    id: 'kitsune',
    name: 'Kitsune-bi',
    jpName: '狐',
    tagline: 'Hồ ly học giả',
    description: 'Cáo trắng tinh anh chuyên mổ xẻ bẫy đọc hiểu và từ đồng nghĩa.',
    accentColor: '#BE123C',
    accentBg: '#FFE4E6',
  },
] as const;

const VALID_MASCOTS = new Set<AssistantMascotId>([
  'shiba',
  'neko',
  'piyo',
  'daruma',
  'kitsune',
  'custom',
]);
const VALID_VISIBILITIES = new Set<AssistantVisibility>(['all', 'study_only']);
const VALID_SIZES = new Set<AssistantSize>(['sm', 'md']);
const VALID_POSITIONS = new Set<AssistantPosition>(['right', 'left']);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const CUSTOM_AVATAR_DATA_URL_RE =
  /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

const MAX_RAW_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 4096;
const MAX_IMAGE_PIXELS = 16_777_216;
const IMAGE_DECODE_TIMEOUT_MS = 10_000;
const HEADER_INSPECT_BYTES = 65_536;
const MAX_DATA_URL_LENGTH = 120_000;
const TARGET_UPLOAD_DATA_URL_LENGTH = 100_000;
const MASCOT_CANVAS_SIZE = 160;
const MAX_NICKNAME_LENGTH = 30;

export function isValidCustomAvatarDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_DATA_URL_LENGTH &&
    CUSTOM_AVATAR_DATA_URL_RE.test(value)
  );
}

export function normalizeAssistantConfig(raw: unknown): AssistantConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ASSISTANT_CONFIG };
  }

  const input = raw as Record<string, unknown>;

  const enabled =
    typeof input.enabled === 'boolean'
      ? input.enabled
      : DEFAULT_ASSISTANT_CONFIG.enabled;

  const mascotCandidate = input.mascot as AssistantMascotId;
  const mascot: AssistantMascotId = VALID_MASCOTS.has(mascotCandidate)
    ? mascotCandidate
    : DEFAULT_ASSISTANT_CONFIG.mascot;

  const customAvatarDataUrl = isValidCustomAvatarDataUrl(input.customAvatarDataUrl)
    ? input.customAvatarDataUrl
    : null;

  const nickname =
    typeof input.nickname === 'string'
      ? input.nickname.trim().slice(0, MAX_NICKNAME_LENGTH)
      : '';

  const visibilityCandidate = input.visibility as AssistantVisibility;
  const visibility: AssistantVisibility = VALID_VISIBILITIES.has(visibilityCandidate)
    ? visibilityCandidate
    : DEFAULT_ASSISTANT_CONFIG.visibility;

  const sizeCandidate = input.size as AssistantSize;
  const size: AssistantSize = VALID_SIZES.has(sizeCandidate)
    ? sizeCandidate
    : DEFAULT_ASSISTANT_CONFIG.size;

  const positionCandidate = input.position as AssistantPosition;
  const position: AssistantPosition = VALID_POSITIONS.has(positionCandidate)
    ? positionCandidate
    : DEFAULT_ASSISTANT_CONFIG.position;

  return {
    enabled,
    mascot,
    customAvatarDataUrl,
    nickname,
    visibility,
    size,
    position,
  };
}

export function getAssistantStorageKey(userId: string): string {
  return `${ASSISTANT_STORAGE_KEY}:${userId}`;
}

export function clearLegacyAssistantConfig(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ASSISTANT_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in private browsing mode.
  }
}

export function clearStoredAssistantConfig(userId?: string | null): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.removeItem(getAssistantStorageKey(userId));
  } catch {
    // Ignore storage access errors in private browsing mode.
  }
}

export function readStoredAssistantConfig(
  userId?: string | null,
): AssistantConfig | null {
  if (typeof window === 'undefined' || !userId) {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(getAssistantStorageKey(userId));
    if (!raw) return null;
    return normalizeAssistantConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeStoredAssistantConfig(
  cfg: AssistantConfig,
  userId?: string | null,
): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    clearLegacyAssistantConfig();
    window.localStorage.setItem(
      getAssistantStorageKey(userId),
      JSON.stringify(normalizeAssistantConfig(cfg)),
    );
  } catch {
    // Ignore storage quota or private browsing errors gracefully.
  }
}

export function loadLocalAssistantConfig(
  userId?: string | null,
): AssistantConfig {
  return readStoredAssistantConfig(userId) ?? { ...DEFAULT_ASSISTANT_CONFIG };
}

export function saveLocalAssistantConfig(
  cfg: AssistantConfig,
  userId?: string | null,
): void {
  writeStoredAssistantConfig(cfg, userId);
}

export function getMascotDisplayName(
  cfg: Pick<AssistantConfig, 'mascot' | 'nickname'>,
): string {
  const customNick = cfg.nickname?.trim();
  if (customNick) return customNick;
  if (cfg.mascot === 'custom') return 'KotoBuddy';
  const preset = MASCOT_PRESETS.find((item) => item.id === cfg.mascot);
  return preset?.name ?? 'Shiba Sensei';
}

export function isStudyRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return (
    pathname.startsWith('/exams') ||
    pathname.startsWith('/lessons') ||
    pathname.startsWith('/courses') ||
    pathname.startsWith('/reading') ||
    pathname.startsWith('/srs')
  );
}

export function isAssistantHiddenRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return true;
  return (
    pathname === '/' ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/register')
  );
}

export function normalizeJlptLevel(value: unknown): JlptLevel | undefined {
  if (value === 'N5' || value === 'N4' || value === 'N3' || value === 'N2') {
    return value;
  }
  return undefined;
}

function shortenContextSectionName(raw: string): string {
  let cleaned = raw
    .trim()
    .replace(/^(?:Phần|Section)\s*\d+\s*[:.\-–—]\s*/i, '')
    .trim();

  // Prefer the specific topic after a dash separator for verbose JLPT paper headings
  if (cleaned.length > 24 || /^Kiến thức ngôn ngữ\s+[—–-]\s+/i.test(cleaned)) {
    const dashSplit = cleaned.split(/\s+[—–-]\s+/);
    if (dashSplit.length >= 2) {
      const specific = dashSplit[dashSplit.length - 1]?.trim();
      if (specific && specific.length >= 3) {
        cleaned = specific;
      }
    }
  }

  // Strip trailing parenthetical subtitle when the label is still long
  if (cleaned.length > 24) {
    const withoutParens = cleaned.replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (withoutParens.length >= 4) {
      cleaned = withoutParens;
    }
  }

  return cleaned || raw.trim();
}

export function formatAssistantContextLabel(
  ctx: AssistantContextPayload | null,
  options?: { compact?: boolean },
): string {
  if (!ctx) return '';
  const compact = Boolean(options?.compact);
  const parts: string[] = [];

  if (ctx.level && !compact) {
    parts.push(`JLPT ${ctx.level}`);
  }
  if (typeof ctx.questionNumber === 'number' && ctx.questionNumber > 0) {
    parts.push(`Câu ${ctx.questionNumber}`);
  }
  if (ctx.sectionName?.trim()) {
    parts.push(
      compact
        ? shortenContextSectionName(ctx.sectionName)
        : ctx.sectionName.trim(),
    );
  } else if (ctx.title?.trim() && parts.length < 2) {
    parts.push(ctx.title.trim());
  }
  if (parts.length === 0) {
    switch (ctx.pageType) {
      case 'exam_taking':
        return 'Đang làm đề thi JLPT';
      case 'exam_review':
        return 'Đang xem lại bài thi';
      case 'lesson':
        return 'Đang học bài mới';
      case 'reading':
        return 'Đang luyện đọc hiểu';
      default:
        return 'Học tiếng Nhật cùng KotoFlow';
    }
  }
  return parts.join(' · ');
}

interface ParsedImageHeader {
  format: 'png' | 'jpeg' | 'webp' | 'gif';
  width: number | null;
  height: number | null;
}

function parseJpegDimensions(
  bytes: Uint8Array,
  view: DataView,
): { width: number; height: number } | null {
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) break;
    const marker = bytes[offset];
    offset += 1;

    // EOI or Start of Scan: dimensions should appear before scan data
    if (marker === 0xd9 || marker === 0xda) break;
    // Standalone markers without a length payload
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;

    if (offset + 2 > bytes.length) break;
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2) break;

    const isSofMarker =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc;
    if (isSofMarker) {
      if (offset + 7 <= bytes.length) {
        const height = view.getUint16(offset + 3, false);
        const width = view.getUint16(offset + 5, false);
        return { width, height };
      }
      break;
    }

    offset += segmentLength;
  }
  return null;
}

function inspectImageHeader(bytes: Uint8Array): ParsedImageHeader | null {
  if (bytes.length < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    const hasIhdr =
      bytes.length >= 24 &&
      bytes[12] === 0x49 &&
      bytes[13] === 0x48 &&
      bytes[14] === 0x44 &&
      bytes[15] === 0x52;
    return {
      format: 'png',
      width: hasIhdr ? view.getUint32(16, false) : null,
      height: hasIhdr ? view.getUint32(20, false) : null,
    };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const dims = parseJpegDimensions(bytes, view);
    return {
      format: 'jpeg',
      width: dims?.width ?? null,
      height: dims?.height ?? null,
    };
  }

  // GIF: GIF87a / GIF89a (47 49 46 38)
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return {
      format: 'gif',
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
    };
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    let width: number | null = null;
    let height: number | null = null;

    if (bytes.length >= 16) {
      const c0 = bytes[12];
      const c1 = bytes[13];
      const c2 = bytes[14];
      const c3 = bytes[15];

      // 'VP8 ' (lossy)
      if (
        c0 === 0x56 &&
        c1 === 0x50 &&
        c2 === 0x38 &&
        c3 === 0x20 &&
        bytes.length >= 30 &&
        bytes[23] === 0x9d &&
        bytes[24] === 0x01 &&
        bytes[25] === 0x2a
      ) {
        width = view.getUint16(26, true) & 0x3fff;
        height = view.getUint16(28, true) & 0x3fff;
      } else if (
        // 'VP8L' (lossless)
        c0 === 0x56 &&
        c1 === 0x50 &&
        c2 === 0x38 &&
        c3 === 0x4c &&
        bytes.length >= 25 &&
        bytes[20] === 0x2f
      ) {
        const bits = view.getUint32(21, true);
        width = (bits & 0x3fff) + 1;
        height = ((bits >>> 14) & 0x3fff) + 1;
      } else if (
        // 'VP8X' (extended)
        c0 === 0x56 &&
        c1 === 0x50 &&
        c2 === 0x38 &&
        c3 === 0x58 &&
        bytes.length >= 30
      ) {
        width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1;
        height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1;
      }
    }

    return {
      format: 'webp',
      width,
      height,
    };
  }

  return null;
}

function assertSafeImageDimensions(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Kích thước ảnh không hợp lệ. Vui lòng thử ảnh khác.');
  }
  if (
    width > MAX_IMAGE_DIMENSION ||
    height > MAX_IMAGE_DIMENSION ||
    width * height > MAX_IMAGE_PIXELS
  ) {
    throw new Error(
      'Kích thước ảnh quá lớn (tối đa 4096×4096 px). Vui lòng chọn ảnh nhỏ hơn.',
    );
  }
}

function loadImageElement(
  src: string,
  timeoutMs = IMAGE_DECODE_TIMEOUT_MS,
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;

    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      img.src = '';
      reject(
        new Error('Quá thời gian giải mã ảnh. Vui lòng chọn ảnh nhẹ hơn hoặc định dạng khác.'),
      );
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(img);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('Không thể đọc tệp ảnh này. Vui lòng chọn ảnh khác.'));
    };
    img.src = src;
  });
}

export async function resizeImageToMascotDataUrl(file: File): Promise<string> {
  if (!file || !ALLOWED_IMAGE_MIMES.has(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng PNG, JPG, WebP hoặc GIF.');
  }

  if (file.size <= 0 || file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Ảnh quá lớn (tối đa 4MB). Vui lòng chọn ảnh nhẹ hơn.');
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh trên thiết bị này.');
  }

  const headerBuffer = await file.slice(0, HEADER_INSPECT_BYTES).arrayBuffer();
  const headerInfo = inspectImageHeader(new Uint8Array(headerBuffer));
  if (!headerInfo) {
    throw new Error(
      'Tệp không khớp chữ ký ảnh hợp lệ (PNG, JPG, WebP hoặc GIF). Vui lòng chọn ảnh khác.',
    );
  }
  if (headerInfo.width !== null && headerInfo.height !== null) {
    assertSafeImageDimensions(headerInfo.width, headerInfo.height);
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl, IMAGE_DECODE_TIMEOUT_MS);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    assertSafeImageDimensions(width, height);

    const canvas = document.createElement('canvas');
    canvas.width = MASCOT_CANVAS_SIZE;
    canvas.height = MASCOT_CANVAS_SIZE;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Không thể khởi tạo bộ xử lý ảnh trên trình duyệt.');
    }

    const cropSize = Math.min(width, height);
    const sx = Math.floor((width - cropSize) / 2);
    const sy = Math.floor((height - cropSize) / 2);

    ctx.clearRect(0, 0, MASCOT_CANVAS_SIZE, MASCOT_CANVAS_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      img,
      sx,
      sy,
      cropSize,
      cropSize,
      0,
      0,
      MASCOT_CANVAS_SIZE,
      MASCOT_CANVAS_SIZE,
    );

    // Prefer WebP for crisp transparency + compact size, stepping down quality if needed.
    const webpQualities = [0.86, 0.76, 0.66, 0.54];
    for (const quality of webpQualities) {
      const candidate = canvas.toDataURL('image/webp', quality);
      if (
        candidate.startsWith('data:image/webp;base64,') &&
        candidate.length <= TARGET_UPLOAD_DATA_URL_LENGTH
      ) {
        return candidate;
      }
    }

    // Fallback to PNG (supports transparency in browsers without WebP canvas encoding).
    const pngCandidate = canvas.toDataURL('image/png');
    if (
      pngCandidate.startsWith('data:image/png;base64,') &&
      pngCandidate.length <= TARGET_UPLOAD_DATA_URL_LENGTH
    ) {
      return pngCandidate;
    }

    // Last-resort JPEG fallback on warm cream background if PNG exceeds 100KB.
    const jpegCanvas = document.createElement('canvas');
    jpegCanvas.width = MASCOT_CANVAS_SIZE;
    jpegCanvas.height = MASCOT_CANVAS_SIZE;
    const jpegCtx = jpegCanvas.getContext('2d');
    if (jpegCtx) {
      jpegCtx.fillStyle = '#FCF9F0';
      jpegCtx.fillRect(0, 0, MASCOT_CANVAS_SIZE, MASCOT_CANVAS_SIZE);
      jpegCtx.drawImage(canvas, 0, 0);
      for (const quality of [0.82, 0.7, 0.56]) {
        const jpegCandidate = jpegCanvas.toDataURL('image/jpeg', quality);
        if (
          jpegCandidate.startsWith('data:image/jpeg;base64,') &&
          jpegCandidate.length <= TARGET_UPLOAD_DATA_URL_LENGTH
        ) {
          return jpegCandidate;
        }
      }
    }

    throw new Error(
      'Ảnh sau khi nén vẫn vượt quá 100KB. Vui lòng chọn ảnh đơn giản hơn.',
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
