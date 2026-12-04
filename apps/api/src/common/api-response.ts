export interface ApiMeta {
  page?: number;
  limit?: number;
  total?: number;
  timestamp: string;
  [key: string]: unknown;
}

export interface ApiEnvelopeResponse<T> {
  success: boolean;
  data: T | null;
  meta: ApiMeta;
  error: {
    code: string;
    message: string;
    details?: unknown;
  } | null;
}

export function ok<T>(
  data: T,
  meta?: Omit<ApiMeta, 'timestamp'> & { timestamp?: string },
): ApiEnvelopeResponse<T> {
  return {
    success: true,
    data,
    meta: {
      ...meta,
      timestamp: meta?.timestamp ?? new Date().toISOString(),
    },
    error: null,
  };
}
