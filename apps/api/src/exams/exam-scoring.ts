export type ExamSkillKey =
  | 'kanji'
  | 'vocab'
  | 'grammar'
  | 'reading'
  | 'listening';

export interface ScoringQuestionInput {
  id: string;
  skillTag: string;
  correctOptionIndex: number;
  weight?: number | null;
}

export interface ScoringSectionInput {
  id: string;
  sectionType: string;
  title: string;
  maxScore: number;
  sortOrder: number;
  questions: ScoringQuestionInput[];
}

export interface ScoringExamConfig {
  jlptLevel?: string | null;
  passTotalScore: number;
  passSectionMinScore: number;
}

export interface ScoringAnswerInput {
  questionId: string;
  selectedOptionIndex: number | null;
}

export interface ExamDiagnosticSection {
  sectionId: string;
  sectionType: string;
  title: string;
  sortOrder: number;
  score: number;
  maxScore: number;
  minScore?: number;
  correctCount: number;
  totalCount: number;
  passedMin: boolean;
}

export interface ExamDiagnosticSkill {
  correct: number;
  total: number;
  /** Percentage 0..100 rounded to 1 decimal place */
  accuracy: number;
}

export interface ExamDiagnosticJson {
  passed: boolean;
  totalScore: number;
  maxTotalScore: number;
  passTotalScore: number;
  passSectionMinScore: number;
  failedSectionMin: boolean;
  /** 1-based section sortOrder values that scored below passSectionMinScore */
  failedSections: number[];
  correctCount: number;
  totalCount: number;
  sections: ExamDiagnosticSection[];
  skills: Record<ExamSkillKey, ExamDiagnosticSkill>;
}

export interface ExamScoringResult {
  scoreSection1: number;
  scoreSection2: number;
  scoreSection3: number;
  totalScore: number;
  isPassed: boolean;
  failedSectionMin: boolean;
  failedSections: number[];
  questionCorrectness: Map<string, boolean>;
  diagnosticJson: ExamDiagnosticJson;
}

function normalizeSkillTag(rawTag: string): ExamSkillKey | null {
  const normalized = (rawTag || '').trim().toLowerCase();
  if (normalized === 'kanji') return 'kanji';
  if (normalized === 'vocab' || normalized === 'vocabulary') return 'vocab';
  if (normalized === 'grammar') return 'grammar';
  if (normalized === 'reading' || normalized === 'dokkai') return 'reading';
  if (normalized === 'listening' || normalized === 'choukai') {
    return 'listening';
  }
  return null;
}

function roundAccuracyPercent(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correct / total) * 1000) / 10;
}

export function gradeJlptExam(params: {
  exam: ScoringExamConfig;
  sections: ScoringSectionInput[];
  answers: ScoringAnswerInput[] | Map<string, number | null>;
}): ExamScoringResult {
  const { exam } = params;
  const answerMap = new Map<string, number | null>();

  if (params.answers instanceof Map) {
    for (const [qId, opt] of params.answers.entries()) {
      answerMap.set(qId, opt ?? null);
    }
  } else {
    for (const ans of params.answers) {
      answerMap.set(ans.questionId, ans.selectedOptionIndex ?? null);
    }
  }

  const sortedSections = [...params.sections].sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );

  const skillTotals: Record<ExamSkillKey, { correct: number; total: number }> = {
    kanji: { correct: 0, total: 0 },
    vocab: { correct: 0, total: 0 },
    grammar: { correct: 0, total: 0 },
    reading: { correct: 0, total: 0 },
    listening: { correct: 0, total: 0 },
  };

  const questionCorrectness = new Map<string, boolean>();
  const diagnosticSections: ExamDiagnosticSection[] = [];
  const failedSections: number[] = [];

  let overallCorrect = 0;
  let overallTotal = 0;
  let maxTotalScore = 0;

  for (let idx = 0; idx < sortedSections.length; idx += 1) {
    const section = sortedSections[idx];
    const maxScore = section.maxScore > 0 ? section.maxScore : 60;
    const sectionNumber = section.sortOrder > 0 ? section.sortOrder : idx + 1;
    maxTotalScore += maxScore;

    let totalWeight = 0;
    let earnedWeight = 0;
    let correctCount = 0;
    const totalCount = section.questions.length;

    for (const q of section.questions) {
      const weight =
        typeof q.weight === 'number' && Number.isFinite(q.weight) && q.weight > 0
          ? q.weight
          : 1.0;
      const selected = answerMap.get(q.id);
      const isCorrect =
        selected !== null &&
        selected !== undefined &&
        selected === q.correctOptionIndex;

      questionCorrectness.set(q.id, isCorrect);
      totalWeight += weight;
      overallTotal += 1;

      if (isCorrect) {
        earnedWeight += weight;
        correctCount += 1;
        overallCorrect += 1;
      }

      const skillKey = normalizeSkillTag(q.skillTag);
      if (skillKey) {
        skillTotals[skillKey].total += 1;
        if (isCorrect) {
          skillTotals[skillKey].correct += 1;
        }
      }
    }

    const rawScaledScore =
      totalCount > 0 && totalWeight > 0
        ? Math.round((earnedWeight / totalWeight) * maxScore)
        : 0;
    const score = Math.max(0, Math.min(maxScore, rawScaledScore));

    // Scale section cutoff proportionally for 120-pt combined N4/N5 sections (19/60 -> 38/120)
    const sectionMinScore =
      maxScore !== 60
        ? Math.round(exam.passSectionMinScore * (maxScore / 60))
        : exam.passSectionMinScore;

    // Only non-empty sections are subject to the JLPT section cutoff (điểm liệt)
    const passedMin = totalCount === 0 ? true : score >= sectionMinScore;

    diagnosticSections.push({
      sectionId: section.id,
      sectionType: section.sectionType,
      title: section.title,
      sortOrder: sectionNumber,
      score,
      maxScore,
      minScore: sectionMinScore,
      correctCount,
      totalCount,
      passedMin,
    });
  }

  // Official JLPT N4/N5 rule: Language Knowledge (Vocab/Kanji) + Grammar/Reading are evaluated
  // as a combined 120-pt group with cutoff 38/120 (= 2 * passSectionMinScore), while Listening is 19/60.
  const normalizedLevel = (exam.jlptLevel || '').trim().toUpperCase();
  const isN4OrN5 = normalizedLevel === 'N4' || normalizedLevel === 'N5';
  const nonListeningSections = diagnosticSections.filter(
    (s) => s.sectionType.toLowerCase() !== 'listening' && s.totalCount > 0,
  );
  const useCombinedLanguageCutoff =
    isN4OrN5 &&
    nonListeningSections.length >= 2 &&
    nonListeningSections.every((s) => s.maxScore <= 60);

  if (useCombinedLanguageCutoff) {
    const combinedMax = nonListeningSections.reduce(
      (sum, s) => sum + s.maxScore,
      0,
    );
    const combinedScore = nonListeningSections.reduce(
      (sum, s) => sum + s.score,
      0,
    );
    const combinedMin = Math.round(
      exam.passSectionMinScore * (combinedMax / 60),
    );
    const combinedPassed = combinedScore >= combinedMin;
    for (const sec of nonListeningSections) {
      sec.passedMin = combinedPassed;
    }
  }

  for (const sec of diagnosticSections) {
    if (sec.totalCount > 0 && !sec.passedMin) {
      failedSections.push(sec.sortOrder);
    }
  }

  const scoreSection1 = diagnosticSections[0]?.score ?? 0;
  const scoreSection2 = diagnosticSections[1]?.score ?? 0;
  const scoreSection3 = diagnosticSections[2]?.score ?? 0;
  const totalScore = diagnosticSections.reduce((sum, s) => sum + s.score, 0);

  const failedSectionMin = failedSections.length > 0;
  const isPassed = totalScore >= exam.passTotalScore && !failedSectionMin;

  const skills: Record<ExamSkillKey, ExamDiagnosticSkill> = {
    kanji: {
      correct: skillTotals.kanji.correct,
      total: skillTotals.kanji.total,
      accuracy: roundAccuracyPercent(
        skillTotals.kanji.correct,
        skillTotals.kanji.total,
      ),
    },
    vocab: {
      correct: skillTotals.vocab.correct,
      total: skillTotals.vocab.total,
      accuracy: roundAccuracyPercent(
        skillTotals.vocab.correct,
        skillTotals.vocab.total,
      ),
    },
    grammar: {
      correct: skillTotals.grammar.correct,
      total: skillTotals.grammar.total,
      accuracy: roundAccuracyPercent(
        skillTotals.grammar.correct,
        skillTotals.grammar.total,
      ),
    },
    reading: {
      correct: skillTotals.reading.correct,
      total: skillTotals.reading.total,
      accuracy: roundAccuracyPercent(
        skillTotals.reading.correct,
        skillTotals.reading.total,
      ),
    },
    listening: {
      correct: skillTotals.listening.correct,
      total: skillTotals.listening.total,
      accuracy: roundAccuracyPercent(
        skillTotals.listening.correct,
        skillTotals.listening.total,
      ),
    },
  };

  const diagnosticJson: ExamDiagnosticJson = {
    passed: isPassed,
    totalScore,
    maxTotalScore,
    passTotalScore: exam.passTotalScore,
    passSectionMinScore: exam.passSectionMinScore,
    failedSectionMin,
    failedSections,
    correctCount: overallCorrect,
    totalCount: overallTotal,
    sections: diagnosticSections,
    skills,
  };

  return {
    scoreSection1,
    scoreSection2,
    scoreSection3,
    totalScore,
    isPassed,
    failedSectionMin,
    failedSections,
    questionCorrectness,
    diagnosticJson,
  };
}
