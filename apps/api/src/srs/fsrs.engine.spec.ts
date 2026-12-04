import assert from 'node:assert/strict';
import {
  DEFAULT_REQUEST_RETENTION,
  FsrsCardSnapshot,
  FsrsEngine,
  LEECH_LAPSE_THRESHOLD,
  formatIntervalVi,
} from './fsrs.engine';

const engine = new FsrsEngine();

function makeNewCard(now: Date): FsrsCardSnapshot {
  return {
    state: 0, // New
    due: now,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    lastReview: null,
  };
}

function applyScheduledToSnapshot(
  scheduled: ReturnType<FsrsEngine['scheduleReview']>,
): FsrsCardSnapshot {
  return {
    state: scheduled.stateAfter,
    due: scheduled.due,
    stability: scheduled.stabilityAfter,
    difficulty: scheduled.difficultyAfter,
    elapsedDays: scheduled.elapsedDays,
    scheduledDays: scheduled.scheduledDays,
    reps: scheduled.reps,
    lapses: scheduled.lapses,
    lastReview: scheduled.lastReview,
  };
}

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

console.log('Running FSRS-5 Engine unit tests...\n');

// Test 1: State transitions New -> Learning -> Review -> Relearning -> Review
runTest('State transitions: New -> Learning -> Review -> Relearning -> Review', () => {
  const t0 = new Date('2026-06-01T08:00:00.000Z');
  let card = makeNewCard(t0);

  // New + Good -> Learning (state 1)
  const r1 = engine.scheduleReview(card, 3, DEFAULT_REQUEST_RETENTION, t0);
  assert.equal(r1.stateBefore, 0, 'Initial state should be New (0)');
  assert.equal(r1.stateAfter, 1, 'New + Good should transition to Learning (1)');
  assert.equal(r1.reps, 1);
  assert.equal(r1.lapses, 0);
  assert.equal(r1.isLeech, false);
  card = applyScheduledToSnapshot(r1);

  // Learning + Good -> Review (state 2)
  const r2 = engine.scheduleReview(card, 3, DEFAULT_REQUEST_RETENTION, card.due);
  assert.equal(r2.stateBefore, 1, 'State before should be Learning (1)');
  assert.equal(r2.stateAfter, 2, 'Learning + Good should graduate to Review (2)');
  assert.ok(r2.scheduledDays >= 1, 'Graduated Review card should be scheduled >= 1 day');
  assert.equal(r2.reps, 2);
  card = applyScheduledToSnapshot(r2);

  // Review + Again -> Relearning (state 3), lapses increments
  const r3 = engine.scheduleReview(card, 1, DEFAULT_REQUEST_RETENTION, card.due);
  assert.equal(r3.stateBefore, 2, 'State before should be Review (2)');
  assert.equal(r3.stateAfter, 3, 'Review + Again should transition to Relearning (3)');
  assert.equal(r3.lapses, 1, 'Lapses should increment to 1');
  assert.equal(r3.isLeech, false);
  card = applyScheduledToSnapshot(r3);

  // Relearning + Good -> Review (state 2)
  const r4 = engine.scheduleReview(card, 3, DEFAULT_REQUEST_RETENTION, card.due);
  assert.equal(r4.stateBefore, 3, 'State before should be Relearning (3)');
  assert.equal(r4.stateAfter, 2, 'Relearning + Good should return to Review (2)');
  assert.ok(r4.scheduledDays >= 1, 'Re-graduated card should be scheduled >= 1 day');

  // Verify New + Easy graduates immediately to Review
  const easyDirect = engine.scheduleReview(makeNewCard(t0), 4, DEFAULT_REQUEST_RETENTION, t0);
  assert.equal(easyDirect.stateAfter, 2, 'New + Easy should graduate directly to Review (2)');
});

// Test 2: Increasing stability on consecutive Good / Easy reviews
runTest('Stability increases monotonically on Good and Easy reviews', () => {
  const t0 = new Date('2026-06-01T08:00:00.000Z');
  let card = makeNewCard(t0);

  // New -> Learning -> Review
  card = applyScheduledToSnapshot(engine.scheduleReview(card, 3, 0.9, t0));
  card = applyScheduledToSnapshot(engine.scheduleReview(card, 3, 0.9, card.due));
  assert.equal(card.state, 2);

  const stabilities: number[] = [card.stability];

  // 3 consecutive Good reviews at due date
  for (let i = 0; i < 3; i += 1) {
    const res = engine.scheduleReview(card, 3, 0.9, card.due);
    assert.equal(res.stateAfter, 2);
    assert.ok(
      res.stabilityAfter > card.stability,
      `Good review #${i + 1}: expected stability ${res.stabilityAfter} > ${card.stability}`,
    );
    card = applyScheduledToSnapshot(res);
    stabilities.push(card.stability);
  }

  // Easy review should increase stability even further
  const easyRes = engine.scheduleReview(card, 4, 0.9, card.due);
  assert.equal(easyRes.stateAfter, 2);
  assert.ok(
    easyRes.stabilityAfter > card.stability,
    `Easy review: expected stability ${easyRes.stabilityAfter} > ${card.stability}`,
  );

  // Also compare Good vs Easy from identical Review snapshot
  const goodBranch = engine.scheduleReview(card, 3, 0.9, card.due);
  assert.ok(
    easyRes.stabilityAfter > goodBranch.stabilityAfter,
    `Easy stability (${easyRes.stabilityAfter}) should exceed Good stability (${goodBranch.stabilityAfter})`,
  );
  assert.ok(stabilities[stabilities.length - 1] > stabilities[0]);
});

// Test 3: isLeech triggered exactly at lapses >= 8
runTest('isLeech triggers strictly at lapses >= 8', () => {
  const t0 = new Date('2026-06-01T08:00:00.000Z');
  let card = makeNewCard(t0);

  // Graduate card to Review via Easy
  card = applyScheduledToSnapshot(engine.scheduleReview(card, 4, 0.9, t0));
  assert.equal(card.state, 2);
  assert.equal(card.lapses, 0);

  for (let expectedLapse = 1; expectedLapse <= LEECH_LAPSE_THRESHOLD + 1; expectedLapse += 1) {
    // Lapse from Review -> Relearning
    const lapseRes = engine.scheduleReview(card, 1, 0.9, card.due);
    assert.equal(lapseRes.stateAfter, 3);
    assert.equal(lapseRes.lapses, expectedLapse);

    if (expectedLapse < LEECH_LAPSE_THRESHOLD) {
      assert.equal(
        lapseRes.isLeech,
        false,
        `Card with ${expectedLapse} lapses must NOT be leech yet`,
      );
    } else {
      assert.equal(
        lapseRes.isLeech,
        true,
        `Card with ${expectedLapse} lapses MUST be flagged as leech`,
      );
    }

    card = applyScheduledToSnapshot(lapseRes);

    // Recover from Relearning -> Review
    const recoverRes = engine.scheduleReview(card, 3, 0.9, card.due);
    assert.equal(recoverRes.stateAfter, 2);
    assert.equal(recoverRes.lapses, expectedLapse);
    assert.equal(recoverRes.isLeech, expectedLapse >= LEECH_LAPSE_THRESHOLD);
    card = applyScheduledToSnapshot(recoverRes);
  }
});

// Test 4: Preview intervals monotonically ordered (Again <= Hard <= Good <= Easy) across all states
runTest('Preview intervals are monotonically ordered (Again <= Hard <= Good <= Easy) with Vietnamese labels', () => {
  const baseNow = new Date('2026-06-01T08:00:00.000Z');

  // Build representative cards across all 4 states
  const newCard = makeNewCard(baseNow);
  const learningCard = applyScheduledToSnapshot(engine.scheduleReview(newCard, 3, 0.9, baseNow));
  const reviewCard = applyScheduledToSnapshot(
    engine.scheduleReview(learningCard, 3, 0.9, learningCard.due),
  );
  const relearningCard = applyScheduledToSnapshot(
    engine.scheduleReview(reviewCard, 1, 0.9, reviewCard.due),
  );

  const statesToCheck: Array<{ label: string; card: FsrsCardSnapshot; now: Date }> = [
    { label: 'New', card: newCard, now: baseNow },
    { label: 'Learning', card: learningCard, now: learningCard.due },
    { label: 'Review', card: reviewCard, now: reviewCard.due },
    { label: 'Relearning', card: relearningCard, now: relearningCard.due },
  ];

  for (const { label, card, now } of statesToCheck) {
    // Also test multiple timestamps to exercise fuzzing
    for (let hourOffset = 0; hourOffset < 10; hourOffset += 1) {
      const testNow = new Date(now.getTime() + hourOffset * 3_600_000);
      const previews = engine.previewIntervals(card, 0.9, testNow);

      const p1 = previews['1'];
      const p2 = previews['2'];
      const p3 = previews['3'];
      const p4 = previews['4'];

      assert.ok(p1 && p2 && p3 && p4, `${label}: all 4 previews must be present`);

      const d1 = new Date(p1.due).getTime();
      const d2 = new Date(p2.due).getTime();
      const d3 = new Date(p3.due).getTime();
      const d4 = new Date(p4.due).getTime();

      assert.ok(
        d1 <= d2 && d2 <= d3 && d3 <= d4,
        `${label} (+${hourOffset}h): due timestamps not monotonic: ${[d1, d2, d3, d4].join(', ')}`,
      );
      assert.ok(
        p1.scheduledDays <= p2.scheduledDays &&
          p2.scheduledDays <= p3.scheduledDays &&
          p3.scheduledDays <= p4.scheduledDays,
        `${label}: scheduledDays not monotonic`,
      );

      for (const p of [p1, p2, p3, p4]) {
        assert.ok(p.labelVi.length > 0, `${label}: labelVi must not be empty`);
        assert.equal(p.label, p.labelVi, `${label}: label alias must match labelVi`);
      }
    }
  }
});

// Test 5: Vietnamese interval label formatting & retention sensitivity
runTest('Vietnamese interval formatting & request_retention effect', () => {
  const now = new Date('2026-06-01T00:00:00.000Z');
  assert.equal(formatIntervalVi(new Date(now.getTime() + 20_000), now, 0), '< 1 phút');
  assert.equal(formatIntervalVi(new Date(now.getTime() + 10 * 60_000), now, 0), '10 phút');
  assert.equal(formatIntervalVi(new Date(now.getTime() + 2 * 3_600_000), now, 0), '2 giờ');
  assert.equal(formatIntervalVi(new Date(now.getTime() + 6 * 86_400_000), now, 6), '6 ngày');
  assert.equal(formatIntervalVi(new Date(now.getTime() + 60 * 86_400_000), now, 60), '2 tháng');
  assert.equal(formatIntervalVi(new Date(now.getTime() + 365 * 86_400_000), now, 365), '1 năm');

  // Higher target retention -> shorter or equal next scheduled interval for mature review card
  const matureCard: FsrsCardSnapshot = {
    state: 2,
    due: now,
    stability: 30,
    difficulty: 5,
    elapsedDays: 30,
    scheduledDays: 30,
    reps: 5,
    lapses: 0,
    lastReview: new Date(now.getTime() - 30 * 86_400_000),
  };

  const highRetention = engine.scheduleReview(matureCard, 3, 0.95, now);
  const lowRetention = engine.scheduleReview(matureCard, 3, 0.8, now);
  assert.ok(
    highRetention.scheduledDays < lowRetention.scheduledDays,
    `Higher retention (0.95 -> ${highRetention.scheduledDays}d) should schedule sooner than lower retention (0.80 -> ${lowRetention.scheduledDays}d)`,
  );
});

console.log('\nAll FSRS-5 Engine unit tests PASSED!');
