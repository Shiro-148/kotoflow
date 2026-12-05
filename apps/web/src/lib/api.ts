import type {
  ApiEnvelope,
  AuthResponseDto,
  CourseSearchResponseDto,
  CourseSearchType,
  CourseSummaryDto,
  CourseTreeDto,
  CreateExamNoteDto,
  CreateExamNoteResponseDto,
  CreateShadowingLogPayload,
  CreateSrsCardPayload,
  DictEntryDto,
  DictLookupResponseDto,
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
  JlptLevel,
  KanjiDetailDto,
  LessonCompletePayload,
  LessonCompleteResultDto,
  LessonDetailDto,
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
  UserMeDto,
} from './types';

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || 'http://localhost:4000/api/v1';

export const API_ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, '');

export const MEDIA_ORIGIN =
  process.env.NEXT_PUBLIC_MEDIA_BASE_URL?.replace(/\/$/, '') || API_ORIGIN;

export function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^(https?:\/\/|blob:|data:)/i.test(trimmed)) {
    return trimmed;
  }
  return `${MEDIA_ORIGIN}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

let accessTokenMemory: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

export function setAccessToken(token: string | null): void {
  accessTokenMemory = token;
}

export function clearAccessToken(): void {
  accessTokenMemory = null;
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

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (!res.ok) {
        clearAccessToken();
        return null;
      }
      const json = (await res.json()) as ApiEnvelope<{ accessToken?: string }>;
      const newToken = json?.data?.accessToken ?? null;
      setAccessToken(newToken);
      return newToken;
    } catch {
      clearAccessToken();
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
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
  if (accessTokenMemory && !reqHeaders.has('Authorization')) {
    reqHeaders.set('Authorization', `Bearer ${accessTokenMemory}`);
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

  if (res.status === 401 && !hasRetried && !skipAuthRefresh && !path.startsWith('/auth/')) {
    const newToken = await performRefreshToken();
    if (newToken) {
      return apiFetchEnvelope<T>(path, options, true);
    }
    onUnauthorizedCallback?.();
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
  async search(params: { q?: string; level?: string; limit?: number }): Promise<DictEntryDto[]> {
    const sp = new URLSearchParams();
    if (params.q?.trim()) sp.set('q', params.q.trim());
    if (params.level && params.level !== 'ALL') sp.set('level', params.level);
    if (params.limit) sp.set('limit', String(params.limit));
    const query = sp.toString();
    const res = await apiFetch<DictEntryDto[] | { items: DictEntryDto[] }>(
      `/dictionary/search${query ? `?${query}` : ''}`,
    );
    return Array.isArray(res) ? res : res?.items ?? [];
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
    return apiFetch<KanjiDetailDto>(`/kanji/${encodeURIComponent(character)}`);
  },
};

export const srsApi = {
  getDecks(): Promise<SrsDeckDto[]> {
    return apiFetch<SrsDeckDto[]>('/srs/decks');
  },

  createDeck(payload: { name: string; requestRetention?: number }): Promise<SrsDeckDto> {
    return apiFetch<SrsDeckDto>('/srs/decks', {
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
    if (params?.leech) sp.set('leech', 'true');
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
