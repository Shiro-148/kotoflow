import { createHmac, timingSafeEqual } from 'node:crypto';
import { getInternalApiKey } from '../auth/auth-secrets';

const EXAM_MEDIA_PREFIX = '/media/exams/';
const DEFAULT_MEDIA_TTL_SEC = 10_800; // 3 hours
const HEX_SHA256_REGEX = /^[0-9a-f]{64}$/i;
const POSITIVE_INT_REGEX = /^\d+$/;

function getMediaSigningSecret(): string {
  return process.env.MEDIA_SIGNING_SECRET?.trim() || getInternalApiKey();
}

function computeSignature(cleanPath: string, exp: number): string {
  return createHmac('sha256', getMediaSigningSecret())
    .update(`${cleanPath}:${exp}`)
    .digest('hex');
}

/**
 * Signs `/media/exams/*` paths with a short-lived HMAC-SHA256 query signature (`?exp=...&sig=...`).
 * Non-exam paths and nullish values are returned unchanged.
 * Idempotent: existing query strings on `/media/exams/*` are stripped before signing.
 */
export function signMediaUrl(
  rawPath: string | null | undefined,
  ttlSec = DEFAULT_MEDIA_TTL_SEC,
): string | null {
  if (!rawPath) {
    return rawPath ?? null;
  }

  const trimmed = rawPath.trim();
  const cleanPath = trimmed.split(/[?#]/, 1)[0];
  if (!cleanPath.startsWith(EXAM_MEDIA_PREFIX)) {
    return rawPath;
  }

  const safeTtlSec =
    Number.isFinite(ttlSec) && ttlSec > 0
      ? Math.trunc(ttlSec)
      : DEFAULT_MEDIA_TTL_SEC;
  const exp = Math.floor(Date.now() / 1000) + safeTtlSec;
  const sig = computeSignature(cleanPath, exp);

  return `${cleanPath}?exp=${exp}&sig=${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed `/media/exams/*` request against expiry and timing-safe signature match.
 */
export function verifySignedMediaRequest(
  cleanPath: string,
  expParam: unknown,
  sigParam: unknown,
): boolean {
  if (typeof cleanPath !== 'string' || !cleanPath.startsWith(EXAM_MEDIA_PREFIX)) {
    return false;
  }

  let exp: number;
  if (typeof expParam === 'number') {
    if (!Number.isSafeInteger(expParam) || expParam <= 0) {
      return false;
    }
    exp = expParam;
  } else if (typeof expParam === 'string') {
    const trimmedExp = expParam.trim();
    if (!POSITIVE_INT_REGEX.test(trimmedExp)) {
      return false;
    }
    exp = Number(trimmedExp);
    if (!Number.isSafeInteger(exp) || exp <= 0) {
      return false;
    }
  } else {
    return false;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (exp < nowSec) {
    return false;
  }

  if (typeof sigParam !== 'string') {
    return false;
  }
  const trimmedSig = sigParam.trim();
  if (!HEX_SHA256_REGEX.test(trimmedSig)) {
    return false;
  }

  const expectedHex = computeSignature(cleanPath, exp);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = Buffer.from(trimmedSig, 'hex');

  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, actualBuf);
}
