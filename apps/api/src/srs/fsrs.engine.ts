import { Injectable } from '@nestjs/common';
import {
  Card,
  FSRS,
  Grade,
  Rating,
  RecordLog,
  State,
  createEmptyCard,
  fsrs,
  generatorParameters,
} from 'ts-fsrs';
import type { SrsCardState, SrsRating } from '@kotoflow/shared-types';

export const DEFAULT_REQUEST_RETENTION = 0.9;
export const MIN_REQUEST_RETENTION = 0.7;
export const MAX_REQUEST_RETENTION = 0.99;
export const LEECH_LAPSE_THRESHOLD = 8;

export interface FsrsCardSnapshot {
  state: number;
  due: Date;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  lastReview: Date | null;
}

export interface IntervalPreviewOption {
  rating: SrsRating;
  scheduledDays: number;
  intervalMinutes: number;
  due: string;
  nextState: SrsCardState;
  label: string;
  labelVi: string;
}

export type IntervalPreviewMap = Record<'1' | '2' | '3' | '4', IntervalPreviewOption>;

export interface ScheduledReviewResult {
  stateBefore: SrsCardState;
  stateAfter: SrsCardState;
  stabilityBefore: number;
  stabilityAfter: number;
  difficultyBefore: number;
  difficultyAfter: number;
  elapsedDays: number;
  scheduledDays: number;
  due: Date;
  reps: number;
  lapses: number;
  lastReview: Date;
  isLeech: boolean;
}

const VALID_RATINGS: readonly SrsRating[] = [1, 2, 3, 4] as const;

export function clampRequestRetention(retention?: number | null): number {
  if (typeof retention !== 'number' || Number.isNaN(retention)) {
    return DEFAULT_REQUEST_RETENTION;
  }
  return Math.min(MAX_REQUEST_RETENTION, Math.max(MIN_REQUEST_RETENTION, retention));
}

export function toValidState(state: number): State {
  switch (state) {
    case 0:
      return State.New;
    case 1:
      return State.Learning;
    case 2:
      return State.Review;
    case 3:
      return State.Relearning;
    default:
      return State.New;
  }
}

export function toFsrsGrade(rating: SrsRating): Grade {
  switch (rating) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
    default:
      throw new Error(`Invalid FSRS rating: ${String(rating)}`);
  }
}

/**
 * Format interval between `now` and `due` into concise Vietnamese label.
 */
export function formatIntervalVi(due: Date, now: Date, scheduledDays: number): string {
  const diffMs = Math.max(0, due.getTime() - now.getTime());
  const diffMinutes = Math.round(diffMs / 60_000);

  if (scheduledDays <= 0 && diffMinutes < 1440) {
    if (diffMinutes < 1) {
      return '< 1 phút';
    }
    if (diffMinutes < 60) {
      return `${diffMinutes} phút`;
    }
    const hours = Math.max(1, Math.round(diffMinutes / 60));
    return `${hours} giờ`;
  }

  const days = scheduledDays > 0 ? scheduledDays : Math.max(1, Math.round(diffMs / 86_400_000));
  if (days < 30) {
    return `${days} ngày`;
  }
  if (days < 365) {
    const months = Math.round((days / 30) * 10) / 10;
    const formatted = Number.isInteger(months) ? String(months) : months.toFixed(1);
    return `${formatted} tháng`;
  }
  const years = Math.round((days / 365) * 10) / 10;
  const formatted = Number.isInteger(years) ? String(years) : years.toFixed(1);
  return `${formatted} năm`;
}

@Injectable()
export class FsrsEngine {
  createScheduler(
    requestRetention: number = DEFAULT_REQUEST_RETENTION,
    enableFuzz = true,
  ): FSRS {
    const params = generatorParameters({
      request_retention: clampRequestRetention(requestRetention),
      enable_fuzz: enableFuzz,
    });
    return fsrs(params);
  }

  /**
   * Convert a DB SrsCard snapshot to a ts-fsrs Card.
   *
   * Note: `srs_cards` does not persist an explicit `learning_steps` index.
   * With ts-fsrs default steps `['1m', '10m']` and `['10m']`:
   * - `New` (state=0) starts at step 0 -> Again/Hard/Good enter `Learning`, Easy graduates to `Review`.
   * - `Learning` (state=1) resumes at step 1 -> Again/Hard stay in `Learning`, Good/Easy graduate to `Review`.
   * - `Review` (state=2) / `Relearning` (state=3) use step 0 -> Relearning Good/Easy return to `Review`.
   */
  toTsFsrsCard(card: FsrsCardSnapshot, now: Date = new Date()): Card {
    const state = toValidState(card.state);

    if (state === State.New && card.reps === 0) {
      return createEmptyCard(card.due ? new Date(card.due) : now);
    }

    return {
      due: new Date(card.due),
      stability: Number(card.stability) || 0,
      difficulty: Number(card.difficulty) || 0,
      elapsed_days: Math.max(0, Math.trunc(card.elapsedDays || 0)),
      scheduled_days: Math.max(0, Math.trunc(card.scheduledDays || 0)),
      learning_steps: state === State.Learning ? 1 : 0,
      reps: Math.max(0, Math.trunc(card.reps || 0)),
      lapses: Math.max(0, Math.trunc(card.lapses || 0)),
      state,
      last_review: card.lastReview ? new Date(card.lastReview) : undefined,
    };
  }

  /**
   * Convert a ts-fsrs Card back to DB-compatible fields + leech flag.
   */
  fromTsFsrsCard(
    tsCard: Card,
    fallbackReviewTime: Date = new Date(),
  ): FsrsCardSnapshot & { isLeech: boolean } {
    const lapses = Math.max(0, Math.trunc(tsCard.lapses));
    return {
      state: Number(tsCard.state) as SrsCardState,
      due: new Date(tsCard.due),
      stability: Number(tsCard.stability),
      difficulty: Number(tsCard.difficulty),
      elapsedDays: Math.max(0, Math.trunc(tsCard.elapsed_days)),
      scheduledDays: Math.max(0, Math.trunc(tsCard.scheduled_days)),
      reps: Math.max(0, Math.trunc(tsCard.reps)),
      lapses,
      lastReview: tsCard.last_review ? new Date(tsCard.last_review) : fallbackReviewTime,
      isLeech: lapses >= LEECH_LAPSE_THRESHOLD,
    };
  }

  /**
   * Preview all 4 rating outcomes (1=Again, 2=Hard, 3=Good, 4=Easy) with exact
   * scheduled intervals and Vietnamese labels, guaranteeing monotonic ordering
   * Again <= Hard <= Good <= Easy even when fuzzing is active.
   */
  previewIntervals(
    card: FsrsCardSnapshot,
    requestRetention: number = DEFAULT_REQUEST_RETENTION,
    now: Date = new Date(),
  ): IntervalPreviewMap {
    const scheduler = this.createScheduler(requestRetention, true);
    const tsCard = this.toTsFsrsCard(card, now);
    const recordLog: RecordLog = scheduler.repeat(tsCard, now);

    const previews = {} as IntervalPreviewMap;
    let prevDueMs = now.getTime();
    let prevScheduledDays = 0;

    for (const rating of VALID_RATINGS) {
      const grade = toFsrsGrade(rating);
      const nextCard = recordLog[grade].card;

      let dueDate = new Date(nextCard.due);
      let scheduledDays = Math.max(0, Math.trunc(nextCard.scheduled_days));

      // Enforce monotonic ordering across Again <= Hard <= Good <= Easy
      if (dueDate.getTime() < prevDueMs) {
        dueDate = new Date(prevDueMs);
      }
      if (scheduledDays < prevScheduledDays) {
        scheduledDays = prevScheduledDays;
      }

      prevDueMs = dueDate.getTime();
      prevScheduledDays = scheduledDays;

      const intervalMinutes = Math.max(
        0,
        Math.round((dueDate.getTime() - now.getTime()) / 60_000),
      );
      const labelVi = formatIntervalVi(dueDate, now, scheduledDays);

      previews[String(rating) as keyof IntervalPreviewMap] = {
        rating,
        scheduledDays,
        intervalMinutes,
        due: dueDate.toISOString(),
        nextState: Number(nextCard.state) as SrsCardState,
        label: labelVi,
        labelVi,
      };
    }

    return previews;
  }

  /**
   * Apply a review rating to a card using FSRS-5 and return updated fields + audit metrics.
   */
  scheduleReview(
    card: FsrsCardSnapshot,
    rating: SrsRating,
    requestRetention: number = DEFAULT_REQUEST_RETENTION,
    now: Date = new Date(),
  ): ScheduledReviewResult {
    const scheduler = this.createScheduler(requestRetention, true);
    const tsCard = this.toTsFsrsCard(card, now);
    const grade = toFsrsGrade(rating);

    const stateBefore = Number(tsCard.state) as SrsCardState;
    const stabilityBefore = Number(tsCard.stability);
    const difficultyBefore = Number(tsCard.difficulty);

    const { card: nextCard, log } = scheduler.next(tsCard, now, grade);
    const mapped = this.fromTsFsrsCard(nextCard, now);

    return {
      stateBefore,
      stateAfter: mapped.state as SrsCardState,
      stabilityBefore,
      stabilityAfter: mapped.stability,
      difficultyBefore,
      difficultyAfter: mapped.difficulty,
      elapsedDays: Math.max(0, Math.trunc(log.elapsed_days)),
      scheduledDays: mapped.scheduledDays,
      due: mapped.due,
      reps: mapped.reps,
      lapses: mapped.lapses,
      lastReview: mapped.lastReview ?? now,
      isLeech: mapped.isLeech,
    };
  }
}
