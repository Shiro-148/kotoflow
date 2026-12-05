import { Prisma, PrismaClient } from '@prisma/client';
import * as fs from 'node:fs';
import * as path from 'node:path';

type SuggestionTone = 'basic' | 'polite' | 'advanced';

interface RawSuggestionItem {
  tone?: string;
  style?: string;
  toneLabelVi?: string;
  tone_label_vi?: string;
  labelVi?: string;
  jp?: string;
  textJp?: string;
  reading?: string;
  vi?: string;
  meaningVi?: string;
}

interface RawAiScenario {
  slug: string;
  titleVi: string;
  descriptionVi: string;
  jlptLevel: string;
  aiRoleName: string;
  systemPromptContext: string;
  starterMessageJp: string;
  starterMessageVi?: string | null;
  starterVi?: string | null;
  starterSuggestionsJson:
    | RawSuggestionItem[]
    | {
        replyVi?: string | null;
        translationVi?: string | null;
        starterVi?: string | null;
        suggestedReplies?: RawSuggestionItem[];
        items?: RawSuggestionItem[];
      };
  isActive?: boolean;
}

interface CanonicalSuggestion {
  tone: SuggestionTone;
  toneLabelVi: string;
  jp: string;
  reading: string;
  vi: string;
}

interface NormalizedAiScenario {
  slug: string;
  titleVi: string;
  descriptionVi: string;
  jlptLevel: 'N5' | 'N4' | 'N3' | 'N2';
  aiRoleName: string;
  systemPromptContext: string;
  starterMessageJp: string;
  starterMessageVi: string | null;
  starterSuggestions: CanonicalSuggestion[];
  isActive: boolean;
  sourceFile: string;
}

const VALID_JLPT_LEVELS = new Set(['N5', 'N4', 'N3', 'N2']);
const RESERVED_STARTER_SLUGS = new Set([
  'konbini_n5',
  'restaurant_n4',
  'office_n3',
  'keigo_report_n2',
  'it_interview_n2',
  'n5-konbini-checkout',
  'n2-project-progress-keigo',
]);

function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

const repoRoot = path.resolve(__dirname, '..', '..', '..');
loadEnvFile(path.join(repoRoot, 'apps', 'api', '.env'));
loadEnvFile(path.join(repoRoot, '.env'));

const SEEDS_SCENARIOS_DIR = path.join(repoRoot, 'data', 'seeds', 'ai-scenarios');
const prisma = new PrismaClient();

function parseCliArgs(argv: string[]): {
  files: string[];
  dryRun: boolean;
} {
  const files: string[] = [];
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) {
      files.push(argv[++i]);
    } else if (arg.startsWith('--file=')) {
      const v = arg.slice('--file='.length).trim();
      if (v) files.push(v);
    } else if (arg === '--dry-run') {
      dryRun = true;
    }
  }

  return { files, dryRun };
}

function resolveInputFile(rawPath: string): string {
  if (path.isAbsolute(rawPath) && fs.existsSync(rawPath)) {
    return rawPath;
  }
  const fromCwd = path.resolve(process.cwd(), rawPath);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromRepo = path.resolve(repoRoot, rawPath);
  if (fs.existsSync(fromRepo)) return fromRepo;
  throw new Error(`[import-ai-scenarios] File not found: "${rawPath}"`);
}

function collectScenarioJsonFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('_')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectScenarioJsonFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      results.push(fullPath);
    }
  }

  return results.sort((a, b) => a.localeCompare(b));
}

function extractRawItems(parsed: unknown, relPath: string): RawAiScenario[] {
  if (Array.isArray(parsed)) {
    return parsed as RawAiScenario[];
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.scenarios)) {
      return obj.scenarios as RawAiScenario[];
    }
    return [parsed as RawAiScenario];
  }
  throw new Error(`[${relPath}] Root must be a JSON object or array of scenarios`);
}

function normalizeTone(raw?: string): SuggestionTone | null {
  const lower = (raw ?? '').trim().toLowerCase();
  if (lower === 'basic') return 'basic';
  if (lower === 'polite') return 'polite';
  if (lower === 'advanced' || lower === 'natural_followup') return 'advanced';
  return null;
}

function defaultToneLabelVi(tone: SuggestionTone): string {
  if (tone === 'polite') return 'Lịch sự';
  if (tone === 'advanced') return 'Mở rộng';
  return 'Cơ bản';
}

function validateAndNormalizeScenario(
  raw: RawAiScenario,
  indexInFile: number,
  filePath: string,
  seenSlugs: Map<string, string>,
  errors: string[],
  warnings: string[],
): NormalizedAiScenario | null {
  const rel = path.relative(repoRoot, filePath);
  const ctx = `[${rel}] item[${indexInFile}] (${raw?.slug ?? 'no-slug'})`;
  let valid = true;

  const fail = (msg: string) => {
    valid = false;
    errors.push(`${ctx}: ${msg}`);
  };

  if (!raw || typeof raw !== 'object') {
    fail('must be a JSON object');
    return null;
  }

  const slug = typeof raw.slug === 'string' ? raw.slug.trim() : '';
  if (!slug || slug.length > 64) {
    fail(
      `slug must be 1..64 chars (required by CreateAiSessionDto & FastAPI RoleplayRequest; got length=${slug.length})`,
    );
  } else {
    const slugKey = slug.toLowerCase();
    if (RESERVED_STARTER_SLUGS.has(slugKey)) {
      fail(`slug "${slug}" collides with a reserved starter scenario slug`);
    } else if (seenSlugs.has(slugKey)) {
      fail(`duplicate slug "${slug}" (already seen in ${seenSlugs.get(slugKey)})`);
    } else {
      seenSlugs.set(slugKey, rel);
    }
  }

  const titleVi = typeof raw.titleVi === 'string' ? raw.titleVi.trim() : '';
  if (!titleVi || titleVi.length > 180) {
    fail(`titleVi must be 1..180 chars (got length=${titleVi.length})`);
  } else if (titleVi.length > 160) {
    warnings.push(
      `${ctx}: titleVi (${titleVi.length} chars) exceeds FastAPI 160-char display cap and will be trimmed in AI prompt`,
    );
  }

  const descriptionVi =
    typeof raw.descriptionVi === 'string' ? raw.descriptionVi.trim() : '';
  if (!descriptionVi) {
    fail('descriptionVi must be non-empty');
  }

  const jlptLevel =
    typeof raw.jlptLevel === 'string' ? raw.jlptLevel.trim().toUpperCase() : '';
  if (!VALID_JLPT_LEVELS.has(jlptLevel)) {
    fail(`jlptLevel must be one of N5|N4|N3|N2 (got "${String(raw.jlptLevel)}")`);
  }

  const aiRoleName =
    typeof raw.aiRoleName === 'string' ? raw.aiRoleName.trim() : '';
  if (!aiRoleName || aiRoleName.length > 100) {
    fail(`aiRoleName must be 1..100 chars (got length=${aiRoleName.length})`);
  }

  const systemPromptContext =
    typeof raw.systemPromptContext === 'string'
      ? raw.systemPromptContext.trim()
      : '';
  if (!systemPromptContext) {
    fail('systemPromptContext must be non-empty');
  }

  const starterMessageJp =
    typeof raw.starterMessageJp === 'string' ? raw.starterMessageJp.trim() : '';
  if (!starterMessageJp) {
    fail('starterMessageJp must be non-empty');
  }

  let starterMessageVi: string | null = null;
  if (typeof raw.starterMessageVi === 'string' && raw.starterMessageVi.trim()) {
    starterMessageVi = raw.starterMessageVi.trim();
  } else if (typeof raw.starterVi === 'string' && raw.starterVi.trim()) {
    starterMessageVi = raw.starterVi.trim();
  }

  let rawSuggestionList: RawSuggestionItem[] | null = null;
  if (Array.isArray(raw.starterSuggestionsJson)) {
    rawSuggestionList = raw.starterSuggestionsJson;
  } else if (
    raw.starterSuggestionsJson &&
    typeof raw.starterSuggestionsJson === 'object'
  ) {
    const wrapped = raw.starterSuggestionsJson;
    if (!starterMessageVi) {
      const candidateVi =
        wrapped.replyVi ?? wrapped.translationVi ?? wrapped.starterVi ?? null;
      if (typeof candidateVi === 'string' && candidateVi.trim()) {
        starterMessageVi = candidateVi.trim();
      }
    }
    const inner = wrapped.suggestedReplies ?? wrapped.items;
    if (Array.isArray(inner)) {
      rawSuggestionList = inner;
    }
  }

  const canonicalSuggestions: CanonicalSuggestion[] = [];
  if (!rawSuggestionList || rawSuggestionList.length !== 3) {
    fail(
      `starterSuggestionsJson must contain exactly 3 suggestions (got ${rawSuggestionList?.length ?? 0})`,
    );
  } else {
    const seenTones = new Set<SuggestionTone>();
    const fallbackTones: SuggestionTone[] = ['basic', 'polite', 'advanced'];

    for (let si = 0; si < rawSuggestionList.length; si += 1) {
      const s = rawSuggestionList[si];
      const sCtx = `starterSuggestionsJson[${si}]`;
      if (!s || typeof s !== 'object') {
        fail(`${sCtx} must be an object`);
        continue;
      }

      const explicitTone = normalizeTone(s.tone ?? s.style);
      const tone = explicitTone ?? fallbackTones[si];
      if (!explicitTone) {
        fail(
          `${sCtx}.tone must be one of basic|polite|advanced (got "${String(s.tone ?? s.style)}")`,
        );
      } else if (seenTones.has(tone)) {
        fail(`${sCtx} has duplicate tone "${tone}" (must cover basic, polite, advanced)`);
      } else {
        seenTones.add(tone);
      }

      const toneLabelVi =
        (typeof s.toneLabelVi === 'string' && s.toneLabelVi.trim()) ||
        (typeof s.tone_label_vi === 'string' && s.tone_label_vi.trim()) ||
        (typeof s.labelVi === 'string' && s.labelVi.trim()) ||
        defaultToneLabelVi(tone);

      const jp =
        (typeof s.jp === 'string' && s.jp.trim()) ||
        (typeof s.textJp === 'string' && s.textJp.trim()) ||
        '';
      if (!jp) {
        fail(`${sCtx}.jp (or textJp) must be non-empty`);
      }

      const reading = typeof s.reading === 'string' ? s.reading.trim() : '';
      if (!reading) {
        warnings.push(`${ctx} ${sCtx}: reading is empty`);
      }

      const vi =
        (typeof s.vi === 'string' && s.vi.trim()) ||
        (typeof s.meaningVi === 'string' && s.meaningVi.trim()) ||
        '';
      if (!vi) {
        fail(`${sCtx}.vi (or meaningVi) must be non-empty`);
      }

      canonicalSuggestions.push({
        tone,
        toneLabelVi,
        jp,
        reading,
        vi,
      });
    }
  }

  if (!valid) return null;

  return {
    slug,
    titleVi,
    descriptionVi,
    jlptLevel: jlptLevel as 'N5' | 'N4' | 'N3' | 'N2',
    aiRoleName,
    systemPromptContext,
    starterMessageJp,
    starterMessageVi,
    starterSuggestions: canonicalSuggestions,
    isActive: raw.isActive === undefined ? true : Boolean(raw.isActive),
    sourceFile: rel,
  };
}

async function main() {
  const { files, dryRun } = parseCliArgs(process.argv.slice(2));

  const targetFiles =
    files.length > 0
      ? files.map(resolveInputFile)
      : collectScenarioJsonFiles(SEEDS_SCENARIOS_DIR);

  if (targetFiles.length === 0) {
    console.log(
      `⚠️  [import-ai-scenarios] No JSON files found in ${path.relative(repoRoot, SEEDS_SCENARIOS_DIR)} (files prefixed with "_" are skipped).`,
    );
    return;
  }

  console.log(
    `🎭 [import-ai-scenarios] Loading ${targetFiles.length} file(s)${dryRun ? ' [DRY-RUN]' : ''}...`,
  );

  const errors: string[] = [];
  const warnings: string[] = [];
  const seenSlugs = new Map<string, string>();
  const scenarios: NormalizedAiScenario[] = [];

  for (const filePath of targetFiles) {
    const rel = path.relative(repoRoot, filePath);
    let parsed: unknown;
    try {
      const rawText = fs.readFileSync(filePath, 'utf8');
      parsed = JSON.parse(rawText);
    } catch (err) {
      errors.push(
        `[${rel}] Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
      );
      continue;
    }

    let rawItems: RawAiScenario[];
    try {
      rawItems = extractRawItems(parsed, rel);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      continue;
    }

    if (rawItems.length === 0) {
      errors.push(`[${rel}] Contains 0 scenarios`);
      continue;
    }

    for (let idx = 0; idx < rawItems.length; idx += 1) {
      const normalized = validateAndNormalizeScenario(
        rawItems[idx],
        idx,
        filePath,
        seenSlugs,
        errors,
        warnings,
      );
      if (normalized) {
        scenarios.push(normalized);
      }
    }
  }

  for (const w of warnings.slice(0, 10)) {
    console.warn(`  ⚠️  ${w}`);
  }
  if (warnings.length > 10) {
    console.warn(`  ⚠️  ... and ${warnings.length - 10} more warning(s)`);
  }

  if (errors.length > 0) {
    const preview = errors.slice(0, 30).join('\n  - ');
    const more =
      errors.length > 30 ? `\n  ... and ${errors.length - 30} more error(s)` : '';
    throw new Error(
      `Validation failed (${errors.length} error(s)):\n  - ${preview}${more}`,
    );
  }

  const byLevel: Record<string, number> = { N5: 0, N4: 0, N3: 0, N2: 0 };
  for (const sc of scenarios) {
    byLevel[sc.jlptLevel] = (byLevel[sc.jlptLevel] ?? 0) + 1;
  }

  const existingRows = await prisma.aiScenario.findMany({
    where: {
      slug: { in: scenarios.map((s) => s.slug) },
    },
    select: { id: true, slug: true },
  });
  const existingSlugs = new Set(existingRows.map((r) => r.slug));

  const toCreateCount = scenarios.filter((s) => !existingSlugs.has(s.slug)).length;
  const toUpdateCount = scenarios.length - toCreateCount;

  if (dryRun) {
    console.log(
      `✅ [DRY-RUN] Validation passed! ${scenarios.length} AI scenario(s) across ${targetFiles.length} file(s).`,
    );
    console.log(
      `   Levels: N5=${byLevel.N5}, N4=${byLevel.N4}, N3=${byLevel.N3}, N2=${byLevel.N2}`,
    );
    console.log(
      `   Plan: create=${toCreateCount}, update=${toUpdateCount} (starter scenarios & existing ai_sessions preserved).`,
    );
    return;
  }

  let created = 0;
  let updated = 0;

  for (const sc of scenarios) {
    const storedSuggestionsJson = sc.starterMessageVi
      ? {
          replyVi: sc.starterMessageVi,
          suggestedReplies: sc.starterSuggestions,
        }
      : sc.starterSuggestions;

    const alreadyExists = existingSlugs.has(sc.slug);

    await prisma.aiScenario.upsert({
      where: { slug: sc.slug },
      update: {
        titleVi: sc.titleVi,
        descriptionVi: sc.descriptionVi,
        jlptLevel: sc.jlptLevel,
        aiRoleName: sc.aiRoleName,
        systemPromptContext: sc.systemPromptContext,
        starterMessageJp: sc.starterMessageJp,
        starterSuggestionsJson:
          storedSuggestionsJson as unknown as Prisma.InputJsonValue,
        isActive: sc.isActive,
      },
      create: {
        slug: sc.slug,
        titleVi: sc.titleVi,
        descriptionVi: sc.descriptionVi,
        jlptLevel: sc.jlptLevel,
        aiRoleName: sc.aiRoleName,
        systemPromptContext: sc.systemPromptContext,
        starterMessageJp: sc.starterMessageJp,
        starterSuggestionsJson:
          storedSuggestionsJson as unknown as Prisma.InputJsonValue,
        isActive: sc.isActive,
      },
    });

    if (alreadyExists) {
      updated += 1;
    } else {
      created += 1;
    }
  }

  const totalActiveDb = await prisma.aiScenario.count({
    where: { isActive: true },
  });

  console.log(
    `🎉 [import-ai-scenarios] Done! created=${created}, updated=${updated} | Levels: N5=${byLevel.N5}, N4=${byLevel.N4}, N3=${byLevel.N3}, N2=${byLevel.N2} | Total active ai_scenarios in DB: ${totalActiveDb}`,
  );
}

main()
  .catch((err) => {
    console.error(
      `❌ [import-ai-scenarios] Failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
