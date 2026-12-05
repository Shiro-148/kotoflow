import assert from 'node:assert/strict';
import {
  gradeJlptExam,
  type ScoringAnswerInput,
  type ScoringSectionInput,
} from './exam-scoring';

function makeSection(
  id: string,
  sectionType: string,
  title: string,
  sortOrder: number,
  skillTags: string[],
  maxScore = 60,
): ScoringSectionInput {
  return {
    id,
    sectionType,
    title,
    sortOrder,
    maxScore,
    questions: skillTags.map((skillTag, idx) => ({
      id: `${id}-q${idx + 1}`,
      skillTag,
      correctOptionIndex: idx % 4,
      weight: 1.0,
    })),
  };
}

function makeStandard3Sections(): ScoringSectionInput[] {
  // 20 questions per section -> each correct answer = 3 pts (0..60)
  return [
    makeSection(
      'sec-1',
      'vocab_kanji',
      'Phần 1: Từ vựng & Chữ Hán',
      1,
      [...Array(10).fill('kanji'), ...Array(10).fill('vocab')],
    ),
    makeSection(
      'sec-2',
      'grammar_reading',
      'Phần 2: Ngữ pháp & Đọc hiểu',
      2,
      [...Array(10).fill('grammar'), ...Array(10).fill('reading')],
    ),
    makeSection(
      'sec-3',
      'listening',
      'Phần 3: Nghe hiểu',
      3,
      Array(20).fill('listening'),
    ),
  ];
}

function answerCorrectCount(
  section: ScoringSectionInput,
  correctCount: number,
): ScoringAnswerInput[] {
  return section.questions.map((q, idx) => ({
    questionId: q.id,
    selectedOptionIndex:
      idx < correctCount ? q.correctOptionIndex : (q.correctOptionIndex + 1) % 4,
  }));
}

let passedTests = 0;

function runTest(name: string, fn: () => void) {
  fn();
  passedTests += 1;
  console.log(`  PASS  ${name}`);
}

console.log('Running JLPT Exam Scoring Engine unit tests...');

// 1. N3 Pass (>= 95, all sections >= 19)
runTest('N3 pass: total >= 95 and all 3 sections >= 19', () => {
  const sections = makeStandard3Sections();
  // Sec 1: 12/20 = 36, Sec 2: 11/20 = 33, Sec 3: 10/20 = 30 => total = 99 (>= 95)
  const answers = [
    ...answerCorrectCount(sections[0], 12),
    ...answerCorrectCount(sections[1], 11),
    ...answerCorrectCount(sections[2], 10),
  ];

  const result = gradeJlptExam({
    exam: { passTotalScore: 95, passSectionMinScore: 19 },
    sections,
    answers,
  });

  assert.equal(result.scoreSection1, 36);
  assert.equal(result.scoreSection2, 33);
  assert.equal(result.scoreSection3, 30);
  assert.equal(result.totalScore, 99);
  assert.equal(result.isPassed, true);
  assert.equal(result.failedSectionMin, false);
  assert.deepEqual(result.failedSections, []);
  assert.equal(result.diagnosticJson.passed, true);
  assert.equal(result.diagnosticJson.skills.kanji.correct, 10);
  assert.equal(result.diagnosticJson.skills.kanji.accuracy, 100);
  assert.equal(result.diagnosticJson.skills.vocab.correct, 2);
  assert.equal(result.diagnosticJson.skills.vocab.accuracy, 20);
  assert.equal(result.diagnosticJson.skills.listening.correct, 10);
  assert.equal(result.diagnosticJson.skills.listening.accuracy, 50);
});

// 2. N3 Fail due to section cutoff (điểm liệt < 19/60) even when total >= 95
runTest(
  'N3 fail due to section cutoff (total 120, section 3 = 18 -> failedSectionMin: true)',
  () => {
    const sections = makeStandard3Sections();
    // Sec 1: 18/20 = 54, Sec 2: 16/20 = 48, Sec 3: 6/20 = 18 => total = 120 (>= 95)
    const answers = [
      ...answerCorrectCount(sections[0], 18),
      ...answerCorrectCount(sections[1], 16),
      ...answerCorrectCount(sections[2], 6),
    ];

    const result = gradeJlptExam({
      exam: { passTotalScore: 95, passSectionMinScore: 19 },
      sections,
      answers,
    });

    assert.equal(result.scoreSection1, 54);
    assert.equal(result.scoreSection2, 48);
    assert.equal(result.scoreSection3, 18);
    assert.equal(result.totalScore, 120);
    assert.equal(result.isPassed, false);
    assert.equal(result.failedSectionMin, true);
    assert.deepEqual(result.failedSections, [3]);
    assert.equal(result.diagnosticJson.sections[2].passedMin, false);
    assert.equal(result.diagnosticJson.sections[0].passedMin, true);
  },
);

// 3. N2 Pass (>= 90, all sections >= 19)
runTest('N2 pass: total = 90 and all 3 sections >= 19', () => {
  const sections = makeStandard3Sections();
  // Sec 1: 10/20 = 30, Sec 2: 10/20 = 30, Sec 3: 10/20 = 30 => total = 90
  const answers = [
    ...answerCorrectCount(sections[0], 10),
    ...answerCorrectCount(sections[1], 10),
    ...answerCorrectCount(sections[2], 10),
  ];

  const result = gradeJlptExam({
    exam: { passTotalScore: 90, passSectionMinScore: 19 },
    sections,
    answers,
  });

  assert.equal(result.totalScore, 90);
  assert.equal(result.isPassed, true);
  assert.equal(result.failedSectionMin, false);
});

// 4. N5 Pass (>= 80, all sections >= 19)
runTest('N5 pass: total >= 80 and all 3 sections >= 19', () => {
  const sections = makeStandard3Sections();
  // Sec 1: 9/20 = 27, Sec 2: 9/20 = 27, Sec 3: 9/20 = 27 => total = 81 (>= 80)
  const answers = [
    ...answerCorrectCount(sections[0], 9),
    ...answerCorrectCount(sections[1], 9),
    ...answerCorrectCount(sections[2], 9),
  ];

  const result = gradeJlptExam({
    exam: { passTotalScore: 80, passSectionMinScore: 19 },
    sections,
    answers,
  });

  assert.equal(result.totalScore, 81);
  assert.equal(result.isPassed, true);
  assert.equal(result.failedSectionMin, false);
});

// 5. Empty answers -> 0 score, failed
runTest('Empty answers -> 0 score across all sections and skills', () => {
  const sections = makeStandard3Sections();
  const result = gradeJlptExam({
    exam: { passTotalScore: 95, passSectionMinScore: 19 },
    sections,
    answers: [],
  });

  assert.equal(result.scoreSection1, 0);
  assert.equal(result.scoreSection2, 0);
  assert.equal(result.scoreSection3, 0);
  assert.equal(result.totalScore, 0);
  assert.equal(result.isPassed, false);
  assert.equal(result.failedSectionMin, true);
  assert.deepEqual(result.failedSections, [1, 2, 3]);
  assert.equal(result.diagnosticJson.correctCount, 0);
  assert.equal(result.diagnosticJson.totalCount, 60);
  assert.equal(result.diagnosticJson.skills.kanji.accuracy, 0);
});

// 6. Weighted scoring + unsorted section inputs + empty sections don't trigger cutoff
runTest('Weighted scoring & empty sections handled properly', () => {
  const sections: ScoringSectionInput[] = [
    {
      id: 'sec-2',
      sectionType: 'grammar_reading',
      title: 'Empty Section 2',
      sortOrder: 2,
      maxScore: 60,
      questions: [],
    },
    {
      id: 'sec-1',
      sectionType: 'vocab_kanji',
      title: 'Weighted Section 1',
      sortOrder: 1,
      maxScore: 60,
      questions: [
        { id: 'q1', skillTag: 'kanji', correctOptionIndex: 0, weight: 2.0 },
        { id: 'q2', skillTag: 'vocab', correctOptionIndex: 1, weight: 1.0 },
      ],
    },
  ];

  // q1 correct (weight 2), q2 wrong (weight 1) -> earned 2/3 * 60 = 40
  const result = gradeJlptExam({
    exam: { passTotalScore: 30, passSectionMinScore: 19 },
    sections,
    answers: [
      { questionId: 'q1', selectedOptionIndex: 0 },
      { questionId: 'q2', selectedOptionIndex: 0 },
    ],
  });

  assert.equal(result.scoreSection1, 40);
  assert.equal(result.scoreSection2, 0);
  assert.equal(result.totalScore, 40);
  assert.equal(result.failedSectionMin, false);
  assert.deepEqual(result.failedSections, []);
  assert.equal(result.isPassed, true);
});

// 7. JLPT N4 combined Language Knowledge + Reading cutoff (38/120) + Listening (19/60), passTotal >= 90
runTest('N4 pass: combined Sec1+Sec2 >= 38/120 (15+36=51) and Listening >= 19/60, total >= 90', () => {
  const sections = makeStandard3Sections();
  // Sec 1: 5/20 = 15, Sec 2: 12/20 = 36 (combined 51 >= 38), Sec 3: 13/20 = 39 => total = 90
  const answers = [
    ...answerCorrectCount(sections[0], 5),
    ...answerCorrectCount(sections[1], 12),
    ...answerCorrectCount(sections[2], 13),
  ];

  const result = gradeJlptExam({
    exam: { jlptLevel: 'N4', passTotalScore: 90, passSectionMinScore: 19 },
    sections,
    answers,
  });

  assert.equal(result.totalScore, 90);
  assert.equal(result.isPassed, true);
  assert.equal(result.failedSectionMin, false);
  assert.deepEqual(result.failedSections, []);
  assert.equal(result.diagnosticJson.sections[0].passedMin, true);
  assert.equal(result.diagnosticJson.sections[1].passedMin, true);
  assert.equal(result.diagnosticJson.sections[2].passedMin, true);
});

// 8. JLPT N4 fail when combined Language Knowledge + Reading < 38/120 even if total >= 90
runTest('N4 fail: combined Sec1+Sec2 < 38/120 (18+18=36) despite total = 96', () => {
  const sections = makeStandard3Sections();
  // Sec 1: 6/20 = 18, Sec 2: 6/20 = 18 (combined 36 < 38), Sec 3: 20/20 = 60 => total = 96
  const answers = [
    ...answerCorrectCount(sections[0], 6),
    ...answerCorrectCount(sections[1], 6),
    ...answerCorrectCount(sections[2], 20),
  ];

  const result = gradeJlptExam({
    exam: { jlptLevel: 'N4', passTotalScore: 90, passSectionMinScore: 19 },
    sections,
    answers,
  });

  assert.equal(result.totalScore, 96);
  assert.equal(result.isPassed, false);
  assert.equal(result.failedSectionMin, true);
  assert.deepEqual(result.failedSections, [1, 2]);
  assert.equal(result.diagnosticJson.sections[2].passedMin, true);
});

// 9. JLPT N5 2-section format (120 + 60) with proportional cutoff 38/120 & 19/60 and 3-option listening
runTest('N5 2-section format (120+60) & 3-option listening questions', () => {
  const sections: ScoringSectionInput[] = [
    makeSection(
      'sec-1',
      'grammar_reading',
      'Kiến thức ngôn ngữ & Đọc hiểu',
      1,
      [...Array(10).fill('vocab'), ...Array(10).fill('grammar')],
      120,
    ),
    {
      id: 'sec-2',
      sectionType: 'listening',
      title: 'Nghe hiểu',
      sortOrder: 2,
      maxScore: 60,
      questions: [
        { id: 'l1', skillTag: 'listening', correctOptionIndex: 0, weight: 1.0 },
        { id: 'l2', skillTag: 'listening', correctOptionIndex: 1, weight: 1.0 },
        { id: 'l3', skillTag: 'listening', correctOptionIndex: 2, weight: 1.0 },
      ],
    },
  ];

  // Sec 1: 10/20 -> 60/120 (>= 38), Sec 2: 1/3 -> 20/60 (>= 19) => total 80 >= 80
  const result = gradeJlptExam({
    exam: { jlptLevel: 'N5', passTotalScore: 80, passSectionMinScore: 19 },
    sections,
    answers: [
      ...answerCorrectCount(sections[0], 10),
      { questionId: 'l1', selectedOptionIndex: 0 },
      { questionId: 'l2', selectedOptionIndex: 0 },
      { questionId: 'l3', selectedOptionIndex: 0 },
    ],
  });

  assert.equal(result.scoreSection1, 60);
  assert.equal(result.scoreSection2, 20);
  assert.equal(result.totalScore, 80);
  assert.equal(result.isPassed, true);
  assert.equal(result.failedSectionMin, false);
  assert.equal(result.diagnosticJson.sections[0].minScore, 38);
  assert.equal(result.diagnosticJson.sections[1].minScore, 19);
});

console.log(`\nAll ${passedTests} JLPT scoring unit tests passed!`);
