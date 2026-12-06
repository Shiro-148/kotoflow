export const DEV_JWT_ACCESS_SECRET =
  'dev-access-secret-kotoflow-32chars-minimum';
export const DEV_INTERNAL_API_KEY = 'dev-internal-shared-secret';

const MIN_PRODUCTION_SECRET_LENGTH = 32;

const KNOWN_INSECURE_SECRETS = new Set([
  DEV_JWT_ACCESS_SECRET,
  DEV_INTERNAL_API_KEY,
  'change-me-access-secret-32chars-min',
  'change-me-refresh-secret-32chars-min',
  'dev-refresh-secret-kotoflow-32chars-minimum',
  'dev-secret',
  'secret',
  'kotoflow-secret',
]);

function isWeakOrDefaultSecret(secret: string | undefined): string | null {
  const value = (secret ?? '').trim();
  if (!value) {
    return 'is missing or empty';
  }
  if (value.length < MIN_PRODUCTION_SECRET_LENGTH) {
    return `must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters`;
  }
  const lower = value.toLowerCase();
  if (
    KNOWN_INSECURE_SECRETS.has(value) ||
    KNOWN_INSECURE_SECRETS.has(lower) ||
    lower.startsWith('change-me') ||
    lower.startsWith('dev-') ||
    lower.startsWith('replace_with_') ||
    lower.startsWith('replace-with-')
  ) {
    return 'matches an insecure development default';
  }
  return null;
}

/**
 * Fail-fast startup guard for production environments.
 * Prevents the API from booting with missing, short, or default JWT/internal secrets.
 */
export function validateAuthSecretsOrThrow(): void {
  if (process.env.NODE_ENV !== 'production') {
    return;
  }

  const accessSecret = process.env.JWT_ACCESS_SECRET;
  const refreshSecret = process.env.JWT_REFRESH_SECRET;
  const internalApiKey = process.env.INTERNAL_API_KEY;

  const accessIssue = isWeakOrDefaultSecret(accessSecret);
  if (accessIssue) {
    throw new Error(
      `[Security] Startup aborted: JWT_ACCESS_SECRET ${accessIssue} in production.`,
    );
  }

  const refreshIssue = isWeakOrDefaultSecret(refreshSecret);
  if (refreshIssue) {
    throw new Error(
      `[Security] Startup aborted: JWT_REFRESH_SECRET ${refreshIssue} in production.`,
    );
  }

  if (accessSecret!.trim() === refreshSecret!.trim()) {
    throw new Error(
      '[Security] Startup aborted: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct in production.',
    );
  }

  const internalKeyIssue = isWeakOrDefaultSecret(internalApiKey);
  if (internalKeyIssue) {
    throw new Error(
      `[Security] Startup aborted: INTERNAL_API_KEY ${internalKeyIssue} in production.`,
    );
  }
}

export function getJwtAccessSecret(): string {
  const secret = process.env.JWT_ACCESS_SECRET?.trim();
  if (process.env.NODE_ENV === 'production') {
    const issue = isWeakOrDefaultSecret(secret);
    if (issue) {
      throw new Error(
        `[Security] Invalid JWT_ACCESS_SECRET in production: ${issue}.`,
      );
    }
    return secret!;
  }
  return secret || DEV_JWT_ACCESS_SECRET;
}

export function getInternalApiKey(): string {
  const key = process.env.INTERNAL_API_KEY?.trim();
  if (process.env.NODE_ENV === 'production') {
    const issue = isWeakOrDefaultSecret(key);
    if (issue) {
      throw new Error(
        `[Security] Invalid INTERNAL_API_KEY in production: ${issue}.`,
      );
    }
    return key!;
  }
  return key || DEV_INTERNAL_API_KEY;
}
