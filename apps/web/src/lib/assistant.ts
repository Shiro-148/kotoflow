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

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('Không thể đọc tệp ảnh này. Vui lòng chọn ảnh khác.'));
    img.src = src;
  });
}

export async function resizeImageToMascotDataUrl(file: File): Promise<string> {
  if (!file || !ALLOWED_IMAGE_MIMES.has(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng PNG, JPG, WebP hoặc GIF.');
  }

  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Ảnh quá lớn (tối đa 4MB). Vui lòng chọn ảnh nhẹ hơn.');
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh trên thiết bị này.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('Kích thước ảnh không hợp lệ. Vui lòng thử ảnh khác.');
    }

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
