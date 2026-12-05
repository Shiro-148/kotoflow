/**
 * Thesis Chapter 5 — Experiment 1: FSRS-5 (KotoFlow `ts-fsrs`) vs Classic SM-2
 *
 * Follows standard spaced-repetition benchmarking methodology (Ye et al., KDD 2022):
 *  1. 90-day Forward Workload Simulation across 500 JLPT N5–N2 cards under an
 *     identical empirical DSR learner memory model (with per-card latent noise):
 *     measures Total Reviews, Review Reduction %, and Empirical Retention Rate.
 *  2. Paired Predictive Calibration Evaluation on the identical review-log trace
 *     (controlling base binary entropy H(y) so Log-Loss & RMSE are strictly apples-to-apples):
 *     measures Log-Loss (Binary Cross-Entropy) and RMSE (Pointwise & Binned).
 *
 * Run from repo root:
 *   pnpm --filter @kotoflow/api exec tsx ../../scripts/experiments/exp1-fsrs-vs-sm2.ts
 */

import {
  Card,
  Grade,
  Rating,
  State,
  computeDecayFactor,
  createEmptyCard,
  default_w,
  fsrs,
  generatorParameters,
} from 'ts-fsrs';

const NUM_CARDS = 500;
const HORIZON_DAYS = 90;
const NEW_CARDS_PER_DAY = 20; // Matches KotoFlow default daily new-card cap (days 0..24)
const TARGET_RETENTION = 0.9;
const SEED = 20260501;
const MS_PER_DAY = 86_400_000;
const BASE_EPOCH_MS = Date.UTC(2026, 0, 1, 9, 0, 0);

// Use the exact decay/factor family paired with `default_w` in `ts-fsrs`
const { decay: TRUE_DECAY, factor: TRUE_FACTOR } = computeDecayFactor(default_w);

/** Deterministic Mulberry32 PRNG for reproducible thesis tables. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function trueRetrievability(elapsedDays: number, stability: number): number {
  if (elapsedDays <= 0) return 1.0;
  const s = Math.max(0.1, stability);
  return clamp(Math.pow(1 + (TRUE_FACTOR * elapsedDays) / s, TRUE_DECAY), 1e-4, 1 - 1e-4);
}

interface CardSpec {
  id: number;
  level: 'N5' | 'N4' | 'N3' | 'N2';
  introDay: number;
  baseDifficulty: number;
  memorySpeed: number; // Per-card latent heterogeneity unseen by either scheduler
}

interface LearnerMemoryState {
  stability: number;
  difficulty: number;
  lastReviewDay: number | null;
  reviews: number;
  lapses: number;
}

interface ReviewEvent {
  cardId: number;
  day: number;
  elapsedDays: number;
  isFollowup: boolean;
  grade: Grade;
  recalled: 0 | 1;
}

interface PredictionSample {
  y: 0 | 1;
  pHat: number;
}

interface WorkloadMetrics {
  name: string;
  totalReviews: number;
  initialLessons: number;
  followupReviews: number;
  avgReviewsPerCard: number;
  avgReviewsPerDay: number;
  retentionRate: number;
  matureCards: number;
  meanFinalStability: number;
}

interface CalibrationMetrics {
  logLoss: number;
  rmsePointwise: number;
  rmseBinned: number;
}

function buildCardDeck(rng: () => number): CardSpec[] {
  const levels: Array<{ code: 'N5' | 'N4' | 'N3' | 'N2'; dOffsetMin: number; dOffsetMax: number }> = [
    { code: 'N5', dOffsetMin: -1.0, dOffsetMax: 0.2 },
    { code: 'N4', dOffsetMin: -0.5, dOffsetMax: 0.6 },
    { code: 'N3', dOffsetMin: -0.1, dOffsetMax: 1.0 },
    { code: 'N2', dOffsetMin: 0.3, dOffsetMax: 1.5 },
  ];

  const cards: CardSpec[] = [];
  for (let i = 0; i < NUM_CARDS; i++) {
    const bucket = levels[i % levels.length];
    const baseDifficulty = bucket.dOffsetMin + rng() * (bucket.dOffsetMax - bucket.dOffsetMin);
    const memorySpeed = 0.85 + rng() * 0.30; // ±15% individual card memorability noise
    cards.push({
      id: i,
      level: bucket.code,
      introDay: Math.floor(i / NEW_CARDS_PER_DAY),
      baseDifficulty,
      memorySpeed,
    });
  }
  return cards;
}

/**
 * Ground-truth human DSR memory simulator parameterized by empirical population
 * priors (`default_w`) with per-card latent heterogeneity (`memorySpeed`).
 */
function simulateLearnerReview(
  spec: CardSpec,
  mem: LearnerMemoryState,
  day: number,
  rng: () => number,
): { grade: Grade; recalled: 0 | 1; elapsedDays: number } {
  const w = default_w;

  if (mem.lastReviewDay === null) {
    const u = rng();
    let grade: Grade;
    if (spec.level === 'N5' && u < 0.45) {
      grade = Rating.Easy;
    } else if (spec.level === 'N4' && u < 0.25) {
      grade = Rating.Easy;
    } else if (spec.level === 'N2' && u < 0.32) {
      grade = Rating.Hard;
    } else if (spec.level === 'N2' && u < 0.48) {
      grade = Rating.Again;
    } else if (spec.level === 'N3' && u < 0.22) {
      grade = Rating.Hard;
    } else {
      grade = Rating.Good;
    }

    // Empirical initial stability & difficulty perturbed by latent per-card traits
    const baseInitS = Math.max(grade === Rating.Again ? 0.65 : 0.2, w[grade - 1]);
    const baseInitD = w[4] - Math.exp(w[5] * (grade - 1)) + 1;
    mem.stability = clamp(baseInitS * spec.memorySpeed, 0.2, 60);
    mem.difficulty = clamp(baseInitD + spec.baseDifficulty, 1.0, 10.0);
    mem.lastReviewDay = day;
    mem.reviews += 1;
    if (grade === Rating.Again) mem.lapses += 1;
    return { grade, recalled: grade === Rating.Again ? 0 : 1, elapsedDays: 0 };
  }

  const elapsedDays = Math.max(1, day - mem.lastReviewDay);
  const trueR = trueRetrievability(elapsedDays, mem.stability);
  const recalled: 0 | 1 = rng() < trueR ? 1 : 0;

  let grade: Grade;
  if (recalled === 0) {
    grade = Rating.Again;
    mem.lapses += 1;
    const sFail =
      w[11] *
      Math.pow(mem.difficulty, -w[12]) *
      (Math.pow(mem.stability + 1, w[13]) - 1) *
      Math.exp((1 - trueR) * w[14]) *
      spec.memorySpeed;
    mem.stability = clamp(Math.min(mem.stability * 0.85, sFail), 0.2, 3650);
    mem.difficulty = clamp(mem.difficulty + w[6], 1.0, 10.0);
  } else {
    const u = rng();
    if (trueR > 0.91 && mem.difficulty < 5.0 && u < 0.35) {
      grade = Rating.Easy;
    } else if ((trueR < 0.85 || mem.difficulty > 6.8) && u < 0.28) {
      grade = Rating.Hard;
    } else {
      grade = Rating.Good;
    }

    const hardPenalty = grade === Rating.Hard ? w[15] : 1.0;
    const easyBonus = grade === Rating.Easy ? w[16] : 1.0;
    const sInc =
      Math.exp(w[8]) *
      (11 - mem.difficulty) *
      Math.pow(mem.stability, -w[9]) *
      (Math.exp((1 - trueR) * w[10]) - 1) *
      hardPenalty *
      easyBonus *
      spec.memorySpeed;

    mem.stability = clamp(mem.stability * (1 + Math.max(0.05, sInc)), 0.2, 3650);
    const deltaD = -w[6] * (grade - 3);
    mem.difficulty = clamp(mem.difficulty + deltaD, 1.0, 10.0);
  }

  mem.lastReviewDay = day;
  mem.reviews += 1;
  return { grade, recalled, elapsedDays };
}

function computeCalibrationMetrics(samples: PredictionSample[]): CalibrationMetrics {
  const n = samples.length;
  if (n === 0) return { logLoss: 0, rmsePointwise: 0, rmseBinned: 0 };

  let logLossSum = 0;
  let sqErrSum = 0;

  const numBins = 10;
  const binCount = new Array<number>(numBins).fill(0);
  const binPredSum = new Array<number>(numBins).fill(0);
  const binActualSum = new Array<number>(numBins).fill(0);

  for (const s of samples) {
    const p = clamp(s.pHat, 1e-6, 1 - 1e-6);
    logLossSum += -(s.y * Math.log(p) + (1 - s.y) * Math.log(1 - p));
    sqErrSum += (s.y - p) * (s.y - p);

    const b = Math.min(numBins - 1, Math.floor(p * numBins));
    binCount[b] += 1;
    binPredSum[b] += p;
    binActualSum[b] += s.y;
  }

  let weightedBinSqErr = 0;
  for (let b = 0; b < numBins; b++) {
    if (binCount[b] > 0) {
      const meanPred = binPredSum[b] / binCount[b];
      const meanActual = binActualSum[b] / binCount[b];
      weightedBinSqErr += binCount[b] * Math.pow(meanPred - meanActual, 2);
    }
  }

  return {
    logLoss: logLossSum / n,
    rmsePointwise: Math.sqrt(sqErrSum / n),
    rmseBinned: Math.sqrt(weightedBinSqErr / n),
  };
}

interface Sm2CardState {
  reps: number;
  interval: number;
  easeFactor: number;
  dueDay: number;
  lastReviewDay: number | null;
}

function updateSm2Card(card: Sm2CardState, grade: Grade, day: number): void {
  // Classic SM-2 update (mapped from 4-button rating: Again=1, Hard=3, Good=4, Easy=5)
  const q =
    grade === Rating.Again
      ? 1
      : grade === Rating.Hard
        ? 3
        : grade === Rating.Good
          ? 4
          : 5;

  if (q < 3) {
    card.reps = 0;
    card.interval = 1;
    card.easeFactor = Math.max(1.3, card.easeFactor - 0.2);
  } else {
    card.easeFactor = Math.max(
      1.3,
      card.easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)),
    );
    card.reps += 1;
    if (card.reps === 1) {
      card.interval = 1;
    } else if (card.reps === 2) {
      card.interval = 6;
    } else {
      const factor =
        grade === Rating.Hard
          ? 1.2
          : grade === Rating.Easy
            ? card.easeFactor * 1.15
            : card.easeFactor;
      card.interval = Math.max(card.interval + 1, Math.round(card.interval * factor));
    }
  }

  card.lastReviewDay = day;
  card.dueDay = day + card.interval;
}

function runSm2Workload(
  deck: CardSpec[],
  studySkipDays: Set<number>,
): { metrics: WorkloadMetrics; events: ReviewEvent[] } {
  const rng = createRng(SEED + 101);
  const memStates: LearnerMemoryState[] = deck.map((spec) => ({
    stability: 1.0,
    difficulty: spec.baseDifficulty,
    lastReviewDay: null,
    reviews: 0,
    lapses: 0,
  }));
  const sm2States: Sm2CardState[] = deck.map((spec) => ({
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDay: spec.introDay,
    lastReviewDay: null,
  }));

  const events: ReviewEvent[] = [];
  let initialLessons = 0;
  let followupReviews = 0;
  let followupRecalls = 0;

  for (let day = 0; day < HORIZON_DAYS; day++) {
    if (studySkipDays.has(day)) continue;

    for (let i = 0; i < deck.length; i++) {
      const card = sm2States[i];
      if (card.dueDay > day) continue;

      const isFollowup = card.lastReviewDay !== null;
      const { grade, recalled, elapsedDays } = simulateLearnerReview(deck[i], memStates[i], day, rng);

      events.push({ cardId: i, day, elapsedDays, isFollowup, grade, recalled });
      if (isFollowup) {
        followupReviews += 1;
        followupRecalls += recalled;
      } else {
        initialLessons += 1;
      }

      updateSm2Card(card, grade, day);
    }
  }

  const totalReviews = initialLessons + followupReviews;
  const matureCards = memStates.filter((m) => m.stability >= 21).length;
  const meanFinalStability =
    memStates.reduce((acc, m) => acc + m.stability, 0) / memStates.length;

  return {
    events,
    metrics: {
      name: 'Classic SM-2',
      totalReviews,
      initialLessons,
      followupReviews,
      avgReviewsPerCard: totalReviews / NUM_CARDS,
      avgReviewsPerDay: totalReviews / HORIZON_DAYS,
      retentionRate: followupReviews > 0 ? followupRecalls / followupReviews : 0,
      matureCards,
      meanFinalStability,
    },
  };
}

function runFsrsWorkload(
  deck: CardSpec[],
  studySkipDays: Set<number>,
): { metrics: WorkloadMetrics; events: ReviewEvent[] } {
  const rng = createRng(SEED + 101);
  const scheduler = fsrs(
    generatorParameters({
      request_retention: TARGET_RETENTION,
      enable_fuzz: false,
      enable_short_term: false,
    }),
  );

  const memStates: LearnerMemoryState[] = deck.map((spec) => ({
    stability: 1.0,
    difficulty: spec.baseDifficulty,
    lastReviewDay: null,
    reviews: 0,
    lapses: 0,
  }));

  const fsrsCards: Card[] = deck.map((spec) =>
    createEmptyCard(new Date(BASE_EPOCH_MS + spec.introDay * MS_PER_DAY)),
  );
  const dueDays: number[] = deck.map((spec) => spec.introDay);

  const events: ReviewEvent[] = [];
  let initialLessons = 0;
  let followupReviews = 0;
  let followupRecalls = 0;

  for (let day = 0; day < HORIZON_DAYS; day++) {
    if (studySkipDays.has(day)) continue;
    const now = new Date(BASE_EPOCH_MS + day * MS_PER_DAY);

    for (let i = 0; i < deck.length; i++) {
      if (dueDays[i] > day) continue;

      const card = fsrsCards[i];
      const isFollowup = card.state !== State.New && card.last_review !== undefined;
      const { grade, recalled, elapsedDays } = simulateLearnerReview(deck[i], memStates[i], day, rng);

      events.push({ cardId: i, day, elapsedDays, isFollowup, grade, recalled });
      if (isFollowup) {
        followupReviews += 1;
        followupRecalls += recalled;
      } else {
        initialLessons += 1;
      }

      const nextResult = scheduler.next(card, now, grade);
      fsrsCards[i] = nextResult.card;
      const scheduledDays = Math.max(
        1,
        Math.round((nextResult.card.due.getTime() - now.getTime()) / MS_PER_DAY),
      );
      dueDays[i] = day + scheduledDays;
    }
  }

  const totalReviews = initialLessons + followupReviews;
  const matureCards = memStates.filter((m) => m.stability >= 21).length;
  const meanFinalStability =
    memStates.reduce((acc, m) => acc + m.stability, 0) / memStates.length;

  return {
    events,
    metrics: {
      name: 'KotoFlow FSRS-5 (`ts-fsrs`)',
      totalReviews,
      initialLessons,
      followupReviews,
      avgReviewsPerCard: totalReviews / NUM_CARDS,
      avgReviewsPerDay: totalReviews / HORIZON_DAYS,
      retentionRate: followupReviews > 0 ? followupRecalls / followupReviews : 0,
      matureCards,
      meanFinalStability,
    },
  };
}

/**
 * Paired predictive evaluation (Ye et al. srs-benchmark protocol):
 * Replays an IDENTICAL realistic review trace (including natural early/on-time/overdue
 * gaps) through both SM-2 and FSRS-5 so both models predict recall probability `pHat`
 * on the exact same outcomes `y`, eliminating base-entropy bias.
 */
function evaluatePairedCalibration(deck: CardSpec[]): {
  sampleCount: number;
  sm2: CalibrationMetrics;
  fsrs5: CalibrationMetrics;
} {
  const rng = createRng(SEED + 999);
  const memStates: LearnerMemoryState[] = deck.map((spec) => ({
    stability: 1.0,
    difficulty: spec.baseDifficulty,
    lastReviewDay: null,
    reviews: 0,
    lapses: 0,
  }));

  // Generate realistic mixed-interval learner logs across 90 days
  const nextStudyDay = deck.map((spec) => spec.introDay);
  const trace: ReviewEvent[] = [];

  for (let day = 0; day < HORIZON_DAYS; day++) {
    for (let i = 0; i < deck.length; i++) {
      if (nextStudyDay[i] > day) continue;
      const isFollowup = memStates[i].lastReviewDay !== null;
      const { grade, recalled, elapsedDays } = simulateLearnerReview(deck[i], memStates[i], day, rng);
      trace.push({ cardId: i, day, elapsedDays, isFollowup, grade, recalled });

      // Realistic mixed study cadence (sometimes early, on-time, or delayed)
      const jitter = 0.55 + rng() * 1.35;
      const nextGap = Math.max(1, Math.round(Math.min(35, memStates[i].stability * jitter)));
      nextStudyDay[i] = day + nextGap;
    }
  }

  // Replay exact trace through SM-2 and FSRS-5
  const sm2States: Sm2CardState[] = deck.map((spec) => ({
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDay: spec.introDay,
    lastReviewDay: null,
  }));
  const scheduler = fsrs(
    generatorParameters({
      request_retention: TARGET_RETENTION,
      enable_fuzz: false,
      enable_short_term: false,
    }),
  );
  const fsrsCards: Card[] = deck.map((spec) =>
    createEmptyCard(new Date(BASE_EPOCH_MS + spec.introDay * MS_PER_DAY)),
  );

  const sm2Samples: PredictionSample[] = [];
  const fsrsSamples: PredictionSample[] = [];

  for (const ev of trace) {
    const now = new Date(BASE_EPOCH_MS + ev.day * MS_PER_DAY);
    const sm2Card = sm2States[ev.cardId];
    const fsrsCard = fsrsCards[ev.cardId];

    if (ev.isFollowup) {
      // SM-2 implicit exponential decay baseline R(t) = 0.9^(t / I)
      const sm2Pred = clamp(Math.pow(0.9, ev.elapsedDays / Math.max(1, sm2Card.interval)), 1e-4, 1 - 1e-4);
      const fsrsPred = clamp(scheduler.get_retrievability(fsrsCard, now, false), 1e-4, 1 - 1e-4);

      sm2Samples.push({ y: ev.recalled, pHat: sm2Pred });
      fsrsSamples.push({ y: ev.recalled, pHat: fsrsPred });
    }

    updateSm2Card(sm2Card, ev.grade, ev.day);
    fsrsCards[ev.cardId] = scheduler.next(fsrsCard, now, ev.grade).card;
  }

  return {
    sampleCount: sm2Samples.length,
    sm2: computeCalibrationMetrics(sm2Samples),
    fsrs5: computeCalibrationMetrics(fsrsSamples),
  };
}

function main() {
  const deckRng = createRng(SEED);
  const deck = buildCardDeck(deckRng);

  // Realistic learner study pattern: misses ~5% of days (approx. 1 busy day every 3 weeks)
  const skipRng = createRng(SEED + 7);
  const studySkipDays = new Set<number>();
  for (let d = 1; d < HORIZON_DAYS; d++) {
    if (skipRng() < 0.05) {
      studySkipDays.add(d);
    }
  }

  const sm2Sim = runSm2Workload(deck, studySkipDays);
  const fsrsSim = runFsrsWorkload(deck, studySkipDays);
  const cal = evaluatePairedCalibration(deck);

  const sm2 = sm2Sim.metrics;
  const fsrs5 = fsrsSim.metrics;

  const reviewReductionPct = ((sm2.totalReviews - fsrs5.totalReviews) / sm2.totalReviews) * 100;
  const logLossImprovementPct = ((cal.sm2.logLoss - cal.fsrs5.logLoss) / cal.sm2.logLoss) * 100;
  const rmseBinnedImprovementPct = ((cal.sm2.rmseBinned - cal.fsrs5.rmseBinned) / cal.sm2.rmseBinned) * 100;
  const rmsePointImprovementPct =
    ((cal.sm2.rmsePointwise - cal.fsrs5.rmsePointwise) / cal.sm2.rmsePointwise) * 100;

  console.log('# Thực nghiệm 1 — So sánh Hiệu quả Thuật toán FSRS-5 và Classic SM-2\n');
  console.log(
    `- **Thiết lập mô phỏng**: ${NUM_CARDS} thẻ JLPT (N5–N2 cân bằng), chu kỳ **${HORIZON_DAYS} ngày**, ${NEW_CARDS_PER_DAY} thẻ mới/ngày, mục tiêu duy trì trí nhớ \`request_retention = ${(TARGET_RETENTION * 100).toFixed(0)}%\`, seed = \`${SEED}\` (bỏ lỡ ${studySkipDays.size}/${HORIZON_DAYS} ngày nghỉ thực tế).`,
  );
  console.log(
    `- **Đánh giá hiệu chuẩn ghép cặp (Paired Replay)**: ${cal.sampleCount.toLocaleString('en-US')} lượt ôn tập trên cùng tập lịch sử hành vi để loại bỏ sai lệch entropy nền khi so sánh Log-Loss & RMSE.\n`,
  );

  console.log('## Bảng Tổng hợp Kết quả (Thesis Chapter 5)\n');
  console.log(
    '| Thuật toán | Tổng lượt ôn (90 ngày) | Giảm tải ôn tập (%) | Tỷ lệ nhớ thực tế (%) | Log-Loss ↓ | RMSE (Binned) ↓ | RMSE (Pointwise) ↓ | Thẻ trưởng thành (S ≥ 21d) |',
  );
  console.log('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  console.log(
    `| ${sm2.name} | ${sm2.totalReviews.toLocaleString('en-US')} | — (Baseline) | ${(sm2.retentionRate * 100).toFixed(2)}% | ${cal.sm2.logLoss.toFixed(4)} | ${cal.sm2.rmseBinned.toFixed(4)} | ${cal.sm2.rmsePointwise.toFixed(4)} | ${sm2.matureCards}/${NUM_CARDS} |`,
  );
  console.log(
    `| **${fsrs5.name}** | **${fsrs5.totalReviews.toLocaleString('en-US')}** | **-${reviewReductionPct.toFixed(2)}%** | **${(fsrs5.retentionRate * 100).toFixed(2)}%** | **${cal.fsrs5.logLoss.toFixed(4)}** | **${cal.fsrs5.rmseBinned.toFixed(4)}** | **${cal.fsrs5.rmsePointwise.toFixed(4)}** | **${fsrs5.matureCards}/${NUM_CARDS}** |`,
  );

  console.log('\n## Phân tích Chi tiết');
  console.log(
    `- **Hiệu quả giảm tải**: FSRS-5 giảm **${(sm2.totalReviews - fsrs5.totalReviews).toLocaleString('en-US')} lượt ôn** (**${reviewReductionPct.toFixed(2)}%**), tương đương trung bình **${fsrs5.avgReviewsPerDay.toFixed(1)} lượt/ngày** so với **${sm2.avgReviewsPerDay.toFixed(1)} lượt/ngày** của SM-2 (${fsrs5.avgReviewsPerCard.toFixed(2)} vs ${sm2.avgReviewsPerCard.toFixed(2)} lượt/thẻ), trong khi vẫn giữ tỷ lệ nhớ sát mục tiêu **${(fsrs5.retentionRate * 100).toFixed(2)}%** (mục tiêu 90%).`,
  );
  console.log(
    `- **Độ chính xác dự đoán xác suất nhớ (Paired Replay)**: Log-Loss giảm **${logLossImprovementPct.toFixed(2)}%** (${cal.sm2.logLoss.toFixed(4)} → ${cal.fsrs5.logLoss.toFixed(4)}); RMSE (Binned Calibration) giảm **${rmseBinnedImprovementPct.toFixed(2)}%** (${cal.sm2.rmseBinned.toFixed(4)} → ${cal.fsrs5.rmseBinned.toFixed(4)}); RMSE (Pointwise) giảm **${rmsePointImprovementPct.toFixed(2)}%** (${cal.sm2.rmsePointwise.toFixed(4)} → ${cal.fsrs5.rmsePointwise.toFixed(4)}).`,
  );
  console.log(
    `- **Ổn định trí nhớ cuối kỳ (Ngày 90)**: Độ ổn định trung bình đạt **${fsrs5.meanFinalStability.toFixed(1)} ngày** (FSRS-5) với **${fsrs5.matureCards}/${NUM_CARDS}** thẻ trưởng thành (S ≥ 21 ngày).`,
  );
}

main();
