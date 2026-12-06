import type {
  AdminExamDto,
  AdminOverviewDto,
  AdminReadingDto,
  AdminUserDto,
  AdminUsersResponseDto,
  AiExplainResponseDto,
  AiQuotaDto,
  AiScenarioDto,
  AiSendMessageResponseDto,
  AiSessionDetailDto,
  AiSessionDto,
  AiWritingGradeResponseDto,
  ApiEnvelope,
  AssistantChatRequest,
  AssistantChatResponse,
  AuthResponseDto,
  BadgesResponseDto,
  CourseSearchResponseDto,
  CourseSearchType,
  CourseSummaryDto,
  CourseTreeDto,
  CreateExamNoteDto,
  CreateExamNoteResponseDto,
  CreateShadowingLogPayload,
  CreateSrsCardPayload,
  CreateSrsDeckPayload,
  DeleteSrsDeckOptions,
  DeleteSrsDeckResponseDto,
  DictEntryDto,
  DictLookupResponseDto,
  DictSearchResponseDto,
  DictStatsDto,
  EnrichExamNotesResponseDto,
  EnrichTermResponseDto,
  ExamExportSrsResponseDto,
  ExamListItemDto,
  ExamMode,
  ExamMyAttemptDto,
  ExamNoteDto,
  ExamNotesListResponseDto,
  ExamResultResponseDto,
  ExamStartResponseDto,
  ExamSubmitResponseDto,
  ExportExamNotesSrsDto,
  ExportExamNotesSrsResponseDto,
  ExportLessonSrsPayload,
  ExportLessonSrsResponseDto,
  HeatmapResponseDto,
  JlptLevel,
  KanjiDetailDto,
  LeaderboardResponseDto,
  LessonCompletePayload,
  LessonCompleteResultDto,
  LessonDetailDto,
  MoveSrsCardsPayload,
  MoveSrsCardsResponseDto,
  ReadingAnalyzeResultDto,
  ReadingArticleDetailDto,
  ReadingArticleSummaryDto,
  ReadingCompleteResultDto,
  SaveExamAnswersPayload,
  SaveExamAnswersResponseDto,
  ShadowingLogResultDto,
  ShadowingStatsDto,
  SrsCardDto,
  SrsDeckDto,
  SrsDueResponseDto,
  SrsRating,
  SrsReviewResultDto,
  SrsStatsDto,
  UpdateExamNoteDto,
  UpdateSettingsPayload,
  UpdateSrsCardPayload,
  UpdateSrsDeckPayload,
  UserMeDto,
} from './types';

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || 'http://localhost:4000/api/v1';

export const API_ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, '');

export const MEDIA_ORIGIN =
  process.env.NEXT_PUBLIC_MEDIA_BASE_URL?.replace(/\/$/, '') || API_ORIGIN;

function tryParseOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

const EXTRA_MEDIA_ORIGINS = (process.env.NEXT_PUBLIC_EXTRA_MEDIA_ORIGINS ?? '')
  .split(',')
  .map((raw) => tryParseOrigin(raw.trim()))
  .filter((origin): origin is string => Boolean(origin));

const ALLOWED_MEDIA_ORIGINS = new Set(
  [
    tryParseOrigin(MEDIA_ORIGIN),
    tryParseOrigin(API_ORIGIN),
    ...EXTRA_MEDIA_ORIGINS,
  ].filter((origin): origin is string => Boolean(origin)),
);

const SAFE_MEDIA_DATA_URL_RE =
  /^data:(?:image\/(?:png|jpeg|webp|gif)|audio\/(?:mpeg|mp3|wav|ogg|webm|mp4));base64,[A-Za-z0-9+/=]+$/i;

export function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || /[\r\n\t\0\\]/.test(trimmed) || trimmed.startsWith('//')) {
    return null;
  }
  if (/^data:/i.test(trimmed)) {
    return SAFE_MEDIA_DATA_URL_RE.test(trimmed) ? trimmed : null;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const isAllowedOrigin =
        ALLOWED_MEDIA_ORIGINS.has(parsed.origin) ||
        (typeof window !== 'undefined' && parsed.origin === window.location.origin);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        isAllowedOrigin
      ) {
        return parsed.toString();
      }
      return null;
    } catch {
      return null;
    }
  }
  return `${MEDIA_ORIGIN}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

let accessTokenMemory: string | null = null;
let authEpoch = 0;
let refreshInFlight: Promise<string | null> | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

export function setAccessToken(token: string | null): void {
  authEpoch += 1;
  accessTokenMemory = token;
  refreshInFlight = null;
}

export function clearAccessToken(): void {
  authEpoch += 1;
  accessTokenMemory = null;
  refreshInFlight = null;
}

export function setOnUnauthorized(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function performRefreshToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  const epochAtStart = authEpoch;
  let currentRefresh: Promise<string | null> | null = null;
  currentRefresh = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (authEpoch !== epochAtStart) {
        return null;
      }
      if (!res.ok) {
        if (authEpoch === epochAtStart) {
          accessTokenMemory = null;
        }
        return null;
      }
      const json = (await res.json()) as ApiEnvelope<{ accessToken?: string }>;
      if (authEpoch !== epochAtStart) {
        return null;
      }
      const newToken = json?.data?.accessToken ?? null;
      accessTokenMemory = newToken;
      return newToken;
    } catch {
      if (authEpoch === epochAtStart) {
        accessTokenMemory = null;
      }
      return null;
    } finally {
      if (refreshInFlight === currentRefresh) {
        refreshInFlight = null;
      }
    }
  })();

  refreshInFlight = currentRefresh;
  return currentRefresh;
}

interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuthRefresh?: boolean;
  idempotencyKey?: string;
}

async function parseEnvelope<T>(res: Response): Promise<ApiEnvelope<T>> {
  const text = await res.text();
  if (!text) {
    return {
      success: res.ok,
      data: null,
      error: res.ok ? null : { code: `HTTP_${res.status}`, message: res.statusText || 'Lỗi máy chủ' },
    };
  }
  try {
    return JSON.parse(text) as ApiEnvelope<T>;
  } catch {
    return {
      success: false,
      data: null,
      error: { code: `HTTP_${res.status}`, message: text.slice(0, 200) },
    };
  }
}

export async function apiFetchEnvelope<T>(
  path: string,
  options: ApiRequestOptions = {},
  hasRetried = false,
): Promise<ApiEnvelope<T>> {
  const { body, headers, skipAuthRefresh, idempotencyKey, ...rest } = options;
  const reqHeaders = new Headers(headers);

  if (body !== undefined && !reqHeaders.has('Content-Type')) {
    reqHeaders.set('Content-Type', 'application/json');
  }
  const hasExplicitAuthHeader = reqHeaders.has('Authorization');
  const sentToken = !hasExplicitAuthHeader ? accessTokenMemory : null;
  const epochBeforeRequest = authEpoch;
  if (sentToken) {
    reqHeaders.set('Authorization', `Bearer ${sentToken}`);
  }
  if (idempotencyKey) {
    reqHeaders.set('Idempotency-Key', idempotencyKey);
  }

  const res = await fetch(`${API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
    ...rest,
    headers: reqHeaders,
    credentials: 'include',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (
    res.status === 401 &&
    !hasRetried &&
    !skipAuthRefresh &&
    !hasExplicitAuthHeader &&
    !path.startsWith('/auth/')
  ) {
    if (
      accessTokenMemory &&
      accessTokenMemory !== sentToken &&
      authEpoch === epochBeforeRequest
    ) {
      return apiFetchEnvelope<T>(path, options, true);
    }
    if (authEpoch === epochBeforeRequest) {
      const newToken = await performRefreshToken();
      if (newToken && authEpoch === epochBeforeRequest) {
        return apiFetchEnvelope<T>(path, options, true);
      }
      if (authEpoch === epochBeforeRequest) {
        onUnauthorizedCallback?.();
      }
    }
  }

  const envelope = await parseEnvelope<T>(res);
  if (!res.ok || !envelope.success) {
    const errCode = envelope.error?.code || `HTTP_${res.status}`;
    const errMsg =
      envelope.error?.message ||
      (res.status === 401
        ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
        : 'Có lỗi xảy ra khi kết nối máy chủ.');
    throw new ApiError(res.status, errCode, errMsg, envelope.error?.details);
  }

  return envelope;
}

export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const envelope = await apiFetchEnvelope<T>(path, options);
  return envelope.data as T;
}

// ======================================================
// Typed API Namespaces
// ======================================================

export const authApi = {
  async login(email: string, password: string): Promise<AuthResponseDto> {
    const data = await apiFetch<AuthResponseDto>('/auth/login', {
      method: 'POST',
      body: { email, password },
      skipAuthRefresh: true,
    });
    if (data?.accessToken) {
      setAccessToken(data.accessToken);
    }
    return data;
  },

  async register(payload: {
    email: string;
    password: string;
    displayName: string;
  }): Promise<AuthResponseDto> {
    const data = await apiFetch<AuthResponseDto>('/auth/register', {
      method: 'POST',
      body: payload,
      skipAuthRefresh: true,
    });
    if (data?.accessToken) {
      setAccessToken(data.accessToken);
    }
    return data;
  },

  async refresh(): Promise<string | null> {
    return performRefreshToken();
  },

  async logout(): Promise<void> {
    authEpoch += 1;
    refreshInFlight = null;
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        skipAuthRefresh: true,
      });
    } finally {
      clearAccessToken();
    }
  },
};

export const usersApi = {
  getMe(): Promise<UserMeDto> {
    return apiFetch<UserMeDto>('/users/me');
  },

  updateSettings(payload: UpdateSettingsPayload): Promise<UserMeDto> {
    return apiFetch<UserMeDto>('/users/me/settings', {
      method: 'PATCH',
      body: payload,
    });
  },
};

export const curriculumApi = {
  getCourses(): Promise<CourseSummaryDto[]> {
    return apiFetch<CourseSummaryDto[]>('/courses');
  },

  getCourseTree(code: string): Promise<CourseTreeDto> {
    return apiFetch<CourseTreeDto>(`/courses/${encodeURIComponent(code)}/tree`);
  },

  searchCourse(
    code: string,
    params: {
      q: string;
      type?: CourseSearchType;
      unitId?: string;
      page?: number;
      limit?: number;
    },
  ): Promise<CourseSearchResponseDto> {
    const sp = new URLSearchParams();
    if (params.q?.trim()) sp.set('q', params.q.trim());
    if (params.type && params.type !== 'all') sp.set('type', params.type);
    else if (params.type === 'all') sp.set('type', 'all');
    if (params.unitId) sp.set('unitId', params.unitId);
    if (params.page) sp.set('page', String(params.page));
    if (params.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return apiFetch<CourseSearchResponseDto>(
      `/courses/${encodeURIComponent(code)}/search${qs ? `?${qs}` : ''}`,
    );
  },

  getLesson(id: string): Promise<LessonDetailDto> {
    return apiFetch<LessonDetailDto>(`/lessons/${encodeURIComponent(id)}`);
  },

  completeLesson(id: string, payload: LessonCompletePayload): Promise<LessonCompleteResultDto> {
    return apiFetch<LessonCompleteResultDto>(`/lessons/${encodeURIComponent(id)}/complete`, {
      method: 'POST',
      body: payload,
    });
  },

  exportLessonToSrs(
    id: string,
    payload?: ExportLessonSrsPayload,
  ): Promise<ExportLessonSrsResponseDto> {
    return apiFetch<ExportLessonSrsResponseDto>(
      `/lessons/${encodeURIComponent(id)}/export-srs`,
      {
        method: 'POST',
        body: payload ?? {},
      },
    );
  },
};

export const dictionaryApi = {
  async search(params: {
    q?: string;
    level?: string;
    limit?: number;
  }): Promise<DictSearchResponseDto> {
    const sp = new URLSearchParams();
    if (params.q?.trim()) sp.set('q', params.q.trim());
    if (params.level && params.level !== 'ALL') sp.set('level', params.level);
    if (params.limit) sp.set('limit', String(params.limit));
    const query = sp.toString();
    const res = await apiFetch<DictEntryDto[] | DictSearchResponseDto>(
      `/dictionary/search${query ? `?${query}` : ''}`,
    );
    if (Array.isArray(res)) {
      return { items: res, kanji: [], total: res.length };
    }
    return {
      items: res?.items ?? [],
      kanji: res?.kanji ?? [],
      total: res?.total ?? res?.items?.length ?? 0,
      limit: res?.limit,
    };
  },

  getStats(): Promise<DictStatsDto> {
    return apiFetch<DictStatsDto>('/dictionary/stats');
  },

  lookup(lemma: string): Promise<DictLookupResponseDto> {
    return apiFetch<DictLookupResponseDto>(
      `/dictionary/lookup?lemma=${encodeURIComponent(lemma)}`,
    );
  },

  enrich(text: string): Promise<EnrichTermResponseDto> {
    return apiFetch<EnrichTermResponseDto>('/dictionary/enrich', {
      method: 'POST',
      body: { text },
    });
  },

  getKanji(character: string): Promise<KanjiDetailDto> {
    return apiFetch<KanjiDetailDto>(`/dictionary/kanji/${encodeURIComponent(character)}`);
  },
};

export const srsApi = {
  getDecks(): Promise<SrsDeckDto[]> {
    return apiFetch<SrsDeckDto[]>('/srs/decks');
  },

  createDeck(payload: CreateSrsDeckPayload): Promise<SrsDeckDto> {
    return apiFetch<SrsDeckDto>('/srs/decks', {
      method: 'POST',
      body: payload,
    });
  },

  updateDeck(deckId: string, payload: UpdateSrsDeckPayload): Promise<SrsDeckDto> {
    return apiFetch<SrsDeckDto>(`/srs/decks/${encodeURIComponent(deckId)}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  deleteDeck(
    deckId: string,
    opts?: DeleteSrsDeckOptions,
  ): Promise<DeleteSrsDeckResponseDto> {
    const sp = new URLSearchParams();
    if (opts?.mode) sp.set('mode', opts.mode);
    if (opts?.targetDeckId) sp.set('targetDeckId', opts.targetDeckId);
    const qs = sp.toString();
    return apiFetch<DeleteSrsDeckResponseDto>(
      `/srs/decks/${encodeURIComponent(deckId)}${qs ? `?${qs}` : ''}`,
      {
        method: 'DELETE',
      },
    );
  },

  moveCards(payload: MoveSrsCardsPayload): Promise<MoveSrsCardsResponseDto> {
    return apiFetch<MoveSrsCardsResponseDto>('/srs/cards/move', {
      method: 'POST',
      body: payload,
    });
  },

  getDue(params?: {
    deckId?: string;
    limit?: number;
    tag?: string;
    sourceType?: string;
    ignoreNewLimit?: boolean;
  }): Promise<SrsDueResponseDto> {
    const sp = new URLSearchParams();
    if (params?.deckId) sp.set('deckId', params.deckId);
    if (params?.limit) sp.set('limit', String(params.limit));
    if (params?.tag?.trim()) sp.set('tag', params.tag.trim());
    if (params?.sourceType && params.sourceType !== 'ALL') sp.set('sourceType', params.sourceType);
    if (params?.ignoreNewLimit) sp.set('ignoreNewLimit', 'true');
    const qs = sp.toString();
    return apiFetch<SrsDueResponseDto>(`/srs/due${qs ? `?${qs}` : ''}`);
  },

  async getCards(params?: {
    deckId?: string;
    state?: number | string;
    leech?: boolean;
    leechOnly?: boolean;
    suspended?: boolean;
    dueOnly?: boolean;
    q?: string;
    tag?: string;
    sourceType?: string;
    page?: number;
    limit?: number;
  }): Promise<{ cards: SrsCardDto[]; total: number }> {
    const sp = new URLSearchParams();
    if (params?.deckId) sp.set('deckId', params.deckId);
    if (params?.state !== undefined && params?.state !== '') sp.set('state', String(params.state));
    if (params?.leechOnly || params?.leech) {
      sp.set('leechOnly', 'true');
    }
    if (params?.suspended !== undefined) sp.set('suspended', String(params.suspended));
    if (params?.dueOnly) sp.set('dueOnly', 'true');
    if (params?.q?.trim()) sp.set('q', params.q.trim());
    if (params?.tag?.trim()) sp.set('tag', params.tag.trim());
    if (params?.sourceType && params.sourceType !== 'ALL') sp.set('sourceType', params.sourceType);
    if (params?.page) sp.set('page', String(params.page));
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    const env = await apiFetchEnvelope<SrsCardDto[] | { items: SrsCardDto[]; total?: number }>(
      `/srs/cards${qs ? `?${qs}` : ''}`,
    );
    const cards = Array.isArray(env.data) ? env.data : env.data?.items ?? [];
    const total =
      env.meta?.total ??
      (!Array.isArray(env.data) && env.data?.total !== undefined ? env.data.total : cards.length);
    return { cards, total };
  },

  resetLeech(id: string): Promise<SrsCardDto> {
    return apiFetch<SrsCardDto>(`/srs/cards/${encodeURIComponent(id)}/reset-leech`, {
      method: 'POST',
    });
  },

  createCard(payload: CreateSrsCardPayload): Promise<SrsCardDto> {
    return apiFetch<SrsCardDto>('/srs/cards', {
      method: 'POST',
      body: payload,
    });
  },

  updateCard(id: string, payload: UpdateSrsCardPayload): Promise<SrsCardDto> {
    return apiFetch<SrsCardDto>(`/srs/cards/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  deleteCard(id: string): Promise<{ deleted?: boolean } | null> {
    return apiFetch<{ deleted?: boolean } | null>(`/srs/cards/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  reviewCard(
    id: string,
    payload: { rating: SrsRating; durationMs?: number },
    idempotencyKey?: string,
  ): Promise<SrsReviewResultDto> {
    return apiFetch<SrsReviewResultDto>(`/srs/cards/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: payload,
      idempotencyKey: idempotencyKey || generateUuid(),
    });
  },

  getStats(): Promise<SrsStatsDto> {
    return apiFetch<SrsStatsDto>('/srs/stats');
  },
};

export const readingApi = {
  async getArticles(params?: {
    level?: string;
    topic?: string;
    format?: string;
  }): Promise<ReadingArticleSummaryDto[]> {
    const sp = new URLSearchParams();
    if (params?.level && params.level !== 'ALL') sp.set('level', params.level);
    if (params?.topic && params.topic !== 'ALL') sp.set('topic', params.topic);
    if (params?.format && params.format !== 'ALL') sp.set('format', params.format);
    const qs = sp.toString();
    const res = await apiFetch<
      ReadingArticleSummaryDto[] | { items?: ReadingArticleSummaryDto[]; articles?: ReadingArticleSummaryDto[] }
    >(`/reading/articles${qs ? `?${qs}` : ''}`);
    if (Array.isArray(res)) return res;
    return res?.items ?? res?.articles ?? [];
  },

  getArticle(id: string): Promise<ReadingArticleDetailDto> {
    return apiFetch<ReadingArticleDetailDto>(`/reading/articles/${encodeURIComponent(id)}`);
  },

  analyzeText(payload: { text: string; targetLevel?: JlptLevel }): Promise<ReadingAnalyzeResultDto> {
    return apiFetch<ReadingAnalyzeResultDto>('/reading/analyze', {
      method: 'POST',
      body: payload,
    });
  },

  completeArticle(id: string): Promise<ReadingCompleteResultDto> {
    return apiFetch<ReadingCompleteResultDto>(
      `/reading/articles/${encodeURIComponent(id)}/complete`,
      {
        method: 'POST',
      },
    );
  },

  logShadowing(id: string, payload: CreateShadowingLogPayload): Promise<ShadowingLogResultDto> {
    return apiFetch<ShadowingLogResultDto>(
      `/reading/articles/${encodeURIComponent(id)}/shadowing-log`,
      {
        method: 'POST',
        body: payload,
      },
    );
  },

  getShadowingStats(): Promise<ShadowingStatsDto> {
    return apiFetch<ShadowingStatsDto>('/reading/shadowing/stats');
  },
};

export const examsApi = {
  async getExams(params?: { level?: string }): Promise<ExamListItemDto[]> {
    const sp = new URLSearchParams();
    if (params?.level && params.level !== 'ALL') sp.set('level', params.level);
    const qs = sp.toString();
    const res = await apiFetch<ExamListItemDto[] | { items?: ExamListItemDto[]; exams?: ExamListItemDto[] }>(
      `/exams${qs ? `?${qs}` : ''}`,
    );
    if (Array.isArray(res)) return res;
    return res?.items ?? res?.exams ?? [];
  },

  async getMyAttempts(): Promise<ExamMyAttemptDto[]> {
    const res = await apiFetch<ExamMyAttemptDto[] | { items?: ExamMyAttemptDto[]; attempts?: ExamMyAttemptDto[] }>(
      '/exams/my-attempts',
    );
    if (Array.isArray(res)) return res;
    return res?.items ?? res?.attempts ?? [];
  },

  startExam(
    examId: string,
    payload?: { mode?: ExamMode; restart?: boolean },
  ): Promise<ExamStartResponseDto> {
    return apiFetch<ExamStartResponseDto>(`/exams/${encodeURIComponent(examId)}/start`, {
      method: 'POST',
      body: payload ?? { mode: 'strict' },
    });
  },

  saveAnswers(
    attemptId: string,
    payload: SaveExamAnswersPayload,
  ): Promise<SaveExamAnswersResponseDto> {
    return apiFetch<SaveExamAnswersResponseDto>(
      `/exams/attempts/${encodeURIComponent(attemptId)}/answers`,
      {
        method: 'PUT',
        body: payload,
      },
    );
  },

  submitAttempt(
    attemptId: string,
    idempotencyKey?: string,
  ): Promise<ExamSubmitResponseDto> {
    return apiFetch<ExamSubmitResponseDto>(
      `/exams/attempts/${encodeURIComponent(attemptId)}/submit`,
      {
        method: 'POST',
        idempotencyKey: idempotencyKey || generateUuid(),
      },
    );
  },

  getAttemptResult(attemptId: string): Promise<ExamResultResponseDto> {
    return apiFetch<ExamResultResponseDto>(
      `/exams/attempts/${encodeURIComponent(attemptId)}/result`,
    );
  },

  exportMissedToSrs(
    attemptId: string,
    payload?: { questionIds?: string[] },
  ): Promise<ExamExportSrsResponseDto> {
    return apiFetch<ExamExportSrsResponseDto>(
      `/exams/attempts/${encodeURIComponent(attemptId)}/export-srs`,
      {
        method: 'POST',
        body: payload ?? {},
      },
    );
  },

  getNotes(
    examId: string,
    params?: { attemptId?: string; questionId?: string },
  ): Promise<ExamNotesListResponseDto> {
    const sp = new URLSearchParams();
    if (params?.attemptId) sp.set('attemptId', params.attemptId);
    if (params?.questionId) sp.set('questionId', params.questionId);
    const qs = sp.toString();
    return apiFetch<ExamNotesListResponseDto>(
      `/exams/${encodeURIComponent(examId)}/notes${qs ? `?${qs}` : ''}`,
    );
  },

  createNote(examId: string, payload: CreateExamNoteDto): Promise<CreateExamNoteResponseDto> {
    return apiFetch<CreateExamNoteResponseDto>(`/exams/${encodeURIComponent(examId)}/notes`, {
      method: 'POST',
      body: payload,
    });
  },

  enrichNotes(examId: string): Promise<EnrichExamNotesResponseDto> {
    return apiFetch<EnrichExamNotesResponseDto>(
      `/exams/${encodeURIComponent(examId)}/notes/enrich`,
      {
        method: 'POST',
      },
    );
  },

  updateNote(
    examId: string,
    noteId: string,
    payload: UpdateExamNoteDto,
  ): Promise<ExamNoteDto> {
    return apiFetch<ExamNoteDto>(
      `/exams/${encodeURIComponent(examId)}/notes/${encodeURIComponent(noteId)}`,
      {
        method: 'PATCH',
        body: payload,
      },
    );
  },

  deleteNote(examId: string, noteId: string): Promise<{ deleted: boolean; id: string }> {
    return apiFetch<{ deleted: boolean; id: string }>(
      `/exams/${encodeURIComponent(examId)}/notes/${encodeURIComponent(noteId)}`,
      {
        method: 'DELETE',
      },
    );
  },

  exportNotesToSrs(
    examId: string,
    payload?: ExportExamNotesSrsDto,
  ): Promise<ExportExamNotesSrsResponseDto> {
    return apiFetch<ExportExamNotesSrsResponseDto>(
      `/exams/${encodeURIComponent(examId)}/notes/export-srs`,
      {
        method: 'POST',
        body: payload ?? {},
      },
    );
  },
};

export interface SendRoleplayStreamOptions {
  onToken?: (delta: string) => void;
  onDone?: (payload: AiSendMessageResponseDto) => void;
  signal?: AbortSignal;
}

async function fetchSseWithAuthRetry(
  path: string,
  body: unknown,
  signal?: AbortSignal,
  hasRetried = false,
): Promise<Response> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  });
  const sentToken = accessTokenMemory;
  const epochBeforeRequest = authEpoch;
  if (sentToken) {
    headers.set('Authorization', `Bearer ${sentToken}`);
  }

  const res = await fetch(`${API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(body),
    signal,
  });

  if (res.status === 401 && !hasRetried && !signal?.aborted) {
    if (
      accessTokenMemory &&
      accessTokenMemory !== sentToken &&
      authEpoch === epochBeforeRequest
    ) {
      return fetchSseWithAuthRetry(path, body, signal, true);
    }
    if (authEpoch === epochBeforeRequest) {
      const newToken = await performRefreshToken();
      if (newToken && authEpoch === epochBeforeRequest && !signal?.aborted) {
        return fetchSseWithAuthRetry(path, body, signal, true);
      }
      if (authEpoch === epochBeforeRequest && !signal?.aborted) {
        onUnauthorizedCallback?.();
      }
    }
  }

  return res;
}

export const aiApi = {
  async getScenarios(): Promise<AiScenarioDto[]> {
    const res = await apiFetch<AiScenarioDto[] | { items?: AiScenarioDto[] }>('/ai/scenarios');
    return Array.isArray(res) ? res : res?.items ?? [];
  },

  getQuota(): Promise<AiQuotaDto> {
    return apiFetch<AiQuotaDto>('/ai/quota');
  },

  async getSessions(): Promise<AiSessionDto[]> {
    const res = await apiFetch<AiSessionDto[] | { items?: AiSessionDto[] }>('/ai/sessions');
    return Array.isArray(res) ? res : res?.items ?? [];
  },

  createSession(payload: {
    scenarioCode: string;
    jlptLevel?: JlptLevel;
  }): Promise<AiSessionDetailDto> {
    return apiFetch<AiSessionDetailDto>('/ai/sessions', {
      method: 'POST',
      body: payload,
    });
  },

  getSession(id: string): Promise<AiSessionDetailDto> {
    return apiFetch<AiSessionDetailDto>(`/ai/sessions/${encodeURIComponent(id)}`);
  },

  deleteSession(id: string): Promise<{ deleted: boolean }> {
    return apiFetch<{ deleted: boolean }>(`/ai/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  sendRoleplayMessage(
    sessionId: string,
    content: string,
  ): Promise<AiSendMessageResponseDto> {
    return apiFetch<AiSendMessageResponseDto>(
      `/ai/sessions/${encodeURIComponent(sessionId)}/messages`,
      {
        method: 'POST',
        body: { content },
      },
    );
  },

  async sendRoleplayMessageStream(
    sessionId: string,
    content: string,
    options: SendRoleplayStreamOptions = {},
  ): Promise<AiSendMessageResponseDto> {
    const res = await fetchSseWithAuthRetry(
      `/ai/sessions/${encodeURIComponent(sessionId)}/messages`,
      { content },
      options.signal,
    );

    if (!res.ok) {
      const envelope = await parseEnvelope<AiSendMessageResponseDto>(res);
      const errCode = envelope.error?.code || `HTTP_${res.status}`;
      const errMsg =
        envelope.error?.message ||
        (res.status === 429
          ? 'Bạn đã hết lượt sử dụng AI hôm nay. Vui lòng quay lại vào ngày mai.'
          : res.status === 401
            ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
            : 'Không thể gửi tin nhắn tới AI Tutor lúc này.');
      throw new ApiError(res.status, errCode, errMsg, envelope.error?.details);
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      const envelope = await parseEnvelope<AiSendMessageResponseDto>(res);
      if (!envelope.success || !envelope.data) {
        throw new ApiError(
          res.status,
          envelope.error?.code || 'AI_STREAM_ERROR',
          envelope.error?.message || 'Phản hồi AI không hợp lệ.',
        );
      }
      options.onDone?.(envelope.data);
      return envelope.data;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let donePayload: AiSendMessageResponseDto | null = null;

    const processFrame = (rawFrame: string) => {
      const lines = rawFrame.split(/\r?\n/);
      let eventName = 'message';
      const dataLines: string[] = [];

      for (const line of lines) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }

      if (dataLines.length === 0) return;
      const dataRaw = dataLines.join('\n');

      if (eventName === 'token') {
        try {
          const parsed = JSON.parse(dataRaw) as { delta?: string };
          if (typeof parsed.delta === 'string' && parsed.delta.length > 0) {
            options.onToken?.(parsed.delta);
          }
        } catch {
          if (dataRaw) options.onToken?.(dataRaw);
        }
      } else if (eventName === 'done') {
        const parsed = JSON.parse(dataRaw) as
          | AiSendMessageResponseDto
          | ApiEnvelope<AiSendMessageResponseDto>;
        const payload =
          'data' in parsed && parsed.data && 'assistantMessage' in parsed.data
            ? parsed.data
            : (parsed as AiSendMessageResponseDto);
        donePayload = payload;
        options.onDone?.(payload);
      } else if (eventName === 'error') {
        let errCode = 'AI_STREAM_ERROR';
        let errMsg = 'Luồng phản hồi AI bị gián đoạn.';
        try {
          const parsed = JSON.parse(dataRaw) as { code?: string; message?: string };
          if (parsed.code) errCode = parsed.code;
          if (parsed.message) errMsg = parsed.message;
        } catch {
          if (dataRaw) errMsg = dataRaw;
        }
        throw new ApiError(500, errCode, errMsg);
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (value) {
          buffer += decoder.decode(value, { stream: !done });
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            if (frame.trim()) processFrame(frame);
          }
        }
        if (done) {
          const tail = buffer + decoder.decode();
          if (tail.trim()) {
            for (const frame of tail.split(/\r?\n\r?\n/)) {
              if (frame.trim()) processFrame(frame);
            }
          }
          break;
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (!donePayload) {
      throw new ApiError(
        502,
        'AI_STREAM_INCOMPLETE',
        'Kết nối AI bị ngắt trước khi hoàn tất phản hồi. Vui lòng thử lại.',
      );
    }

    return donePayload;
  },

  gradeWriting(payload: {
    text: string;
    jlptLevel: JlptLevel;
    topic?: string;
  }): Promise<AiWritingGradeResponseDto> {
    return apiFetch<AiWritingGradeResponseDto>('/ai/writing/grade', {
      method: 'POST',
      body: payload,
    });
  },

  explainSentence(payload: {
    sentence: string;
    jlptLevel: JlptLevel;
    context?: string;
  }): Promise<AiExplainResponseDto> {
    return apiFetch<AiExplainResponseDto>('/ai/explain', {
      method: 'POST',
      body: payload,
    });
  },

  assistantChat(
    payload: AssistantChatRequest,
    options?: { signal?: AbortSignal },
  ): Promise<AssistantChatResponse> {
    return apiFetch<AssistantChatResponse>('/ai/assistant/chat', {
      method: 'POST',
      body: payload,
      signal: options?.signal,
    });
  },
};

export const gamificationApi = {
  getLeaderboard(limit = 10): Promise<LeaderboardResponseDto> {
    return apiFetch<LeaderboardResponseDto>(
      `/gamification/leaderboard?limit=${encodeURIComponent(String(limit))}`,
    );
  },

  getBadges(): Promise<BadgesResponseDto> {
    return apiFetch<BadgesResponseDto>('/gamification/badges');
  },

  getHeatmap(days = 180): Promise<HeatmapResponseDto> {
    return apiFetch<HeatmapResponseDto>(
      `/gamification/heatmap?days=${encodeURIComponent(String(days))}`,
    );
  },
};

export const adminApi = {
  getOverview(): Promise<AdminOverviewDto> {
    return apiFetch<AdminOverviewDto>('/admin/overview');
  },

  async getUsers(params?: {
    page?: number;
    limit?: number;
    q?: string;
  }): Promise<AdminUsersResponseDto> {
    const sp = new URLSearchParams();
    if (params?.page) sp.set('page', String(params.page));
    if (params?.limit) sp.set('limit', String(params.limit));
    if (params?.q?.trim()) sp.set('q', params.q.trim());
    const qs = sp.toString();
    const env = await apiFetchEnvelope<
      AdminUsersResponseDto | AdminUserDto[] | { users?: AdminUserDto[]; items?: AdminUserDto[]; total?: number; page?: number; limit?: number }
    >(`/admin/users${qs ? `?${qs}` : ''}`);
    const data = env.data;
    if (Array.isArray(data)) {
      return {
        items: data,
        total: env.meta?.total ?? data.length,
        page: env.meta?.page ?? params?.page ?? 1,
        limit: env.meta?.limit ?? params?.limit ?? 20,
      };
    }
    const items = data?.items ?? ('users' in (data ?? {}) ? (data as { users?: AdminUserDto[] }).users ?? [] : []);
    return {
      items,
      total: data?.total ?? env.meta?.total ?? items.length,
      page: data?.page ?? env.meta?.page ?? params?.page ?? 1,
      limit: data?.limit ?? env.meta?.limit ?? params?.limit ?? 20,
    };
  },

  updateUserStatus(id: string, isActive: boolean): Promise<AdminUserDto> {
    return apiFetch<AdminUserDto>(`/admin/users/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: { isActive },
    });
  },

  async getExams(): Promise<AdminExamDto[]> {
    const res = await apiFetch<AdminExamDto[] | { items?: AdminExamDto[]; exams?: AdminExamDto[] }>(
      '/admin/exams',
    );
    if (Array.isArray(res)) return res;
    return res?.items ?? res?.exams ?? [];
  },

  updateExamPublish(id: string, isPublished: boolean): Promise<AdminExamDto> {
    return apiFetch<AdminExamDto>(`/admin/exams/${encodeURIComponent(id)}/publish`, {
      method: 'PATCH',
      body: { isPublished },
    });
  },

  async getReadings(): Promise<AdminReadingDto[]> {
    const res = await apiFetch<
      AdminReadingDto[] | { items?: AdminReadingDto[]; readings?: AdminReadingDto[] }
    >('/admin/readings');
    if (Array.isArray(res)) return res;
    return res?.items ?? res?.readings ?? [];
  },

  deleteReading(id: string): Promise<{ deleted: boolean; id?: string }> {
    return apiFetch<{ deleted: boolean; id?: string }>(
      `/admin/readings/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      },
    );
  },
};
