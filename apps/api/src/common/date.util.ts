/**
 * Compute YYYY-MM-DD string in the given IANA timezone and return a UTC midnight Date
 * suitable for PostgreSQL DATE columns via Prisma.
 */
export function getDateStringInTimezone(timezone: string, now: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(now); // YYYY-MM-DD
  } catch {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(now);
  }
}

export function getLocalDateForDb(timezone: string, now: Date = new Date()): Date {
  const dateStr = getDateStringInTimezone(timezone, now);
  return new Date(`${dateStr}T00:00:00.000Z`);
}

export function diffCalendarDays(earlier: Date, later: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000;
  const utcA = Date.UTC(earlier.getUTCFullYear(), earlier.getUTCMonth(), earlier.getUTCDate());
  const utcB = Date.UTC(later.getUTCFullYear(), later.getUTCMonth(), later.getUTCDate());
  return Math.round((utcB - utcA) / msPerDay);
}

export interface StreakUpdateResult {
  currentStreak: number;
  longestStreak: number;
  streakFreezeCount: number;
  lastStudyDate: Date;
  streakUpdated: boolean;
}

export function computeNextStreak(params: {
  lastStudyDate: Date | null;
  currentStreak: number;
  longestStreak: number;
  streakFreezeCount: number;
  todayDate: Date;
}): StreakUpdateResult {
  const { lastStudyDate, currentStreak, longestStreak, streakFreezeCount, todayDate } = params;

  if (!lastStudyDate) {
    const nextStreak = Math.max(1, currentStreak === 0 ? 1 : currentStreak);
    return {
      currentStreak: nextStreak,
      longestStreak: Math.max(longestStreak, nextStreak),
      streakFreezeCount,
      lastStudyDate: todayDate,
      streakUpdated: true,
    };
  }

  const gap = diffCalendarDays(lastStudyDate, todayDate);
  if (gap <= 0) {
    // Already studied today
    return {
      currentStreak,
      longestStreak,
      streakFreezeCount,
      lastStudyDate,
      streakUpdated: false,
    };
  }

  if (gap === 1) {
    const nextStreak = currentStreak + 1;
    return {
      currentStreak: nextStreak,
      longestStreak: Math.max(longestStreak, nextStreak),
      streakFreezeCount,
      lastStudyDate: todayDate,
      streakUpdated: true,
    };
  }

  if (gap === 2 && streakFreezeCount > 0) {
    // Consume 1 streak freeze to protect streak
    const nextStreak = currentStreak + 1;
    return {
      currentStreak: nextStreak,
      longestStreak: Math.max(longestStreak, nextStreak),
      streakFreezeCount: streakFreezeCount - 1,
      lastStudyDate: todayDate,
      streakUpdated: true,
    };
  }

  // Missed more than 1 day (or no freeze) -> reset to 1
  return {
    currentStreak: 1,
    longestStreak: Math.max(longestStreak, 1),
    streakFreezeCount,
    lastStudyDate: todayDate,
    streakUpdated: true,
  };
}
