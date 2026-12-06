'use client';

import { Fragment, memo, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';

export interface ListeningScriptTurn {
  speaker?: string;
  text: string;
}

const BR_SPLIT_RE = /<br\s*\/?>/i;
const HIGHLIGHT_PART_RE = /(【[^】]+】|<u>[^<]+<\/u>)/i;
const UNDERLINE_TAG_RE = /^<u>[\s\S]+<\/u>$/i;
const TABLE_SEP_CELL_RE = /^:?-{2,}:?$/;

/**
 * Renders inline JLPT text with 【...】 or <u>...</u> highlighted as underlined target words
 * and converts literal <br> tags to line breaks safely without innerHTML.
 */
export function renderHighlightedJpText(text: string): ReactNode {
  if (!text) return null;
  const brLines = text.split(BR_SPLIT_RE);

  return brLines.map((line, lineIdx) => {
    const parts = line.split(HIGHLIGHT_PART_RE);
    return (
      <Fragment key={lineIdx}>
        {lineIdx > 0 && <br />}
        {parts.map((part, partIdx) => {
          let inner: string | null = null;
          if (part.startsWith('【') && part.endsWith('】') && part.length > 2) {
            inner = part.slice(1, -1);
          } else if (UNDERLINE_TAG_RE.test(part)) {
            inner = part.slice(3, -4);
          }
          if (inner !== null) {
            return (
              <span
                key={partIdx}
                className="rounded bg-[#FEF3C7] px-1 font-bold text-[#1E293B] underline decoration-2 underline-offset-4 dark:bg-amber-500/30 dark:text-[#F3EFE6] dark:decoration-[#FACC15]"
              >
                {inner}
              </span>
            );
          }
          return <Fragment key={partIdx}>{part}</Fragment>;
        })}
      </Fragment>
    );
  });
}

export const ExamPromptText = memo(function ExamPromptText({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  const rendered = useMemo(() => renderHighlightedJpText(text), [text]);

  return (
    <div
      className={`min-w-0 max-w-full break-words whitespace-pre-line text-base font-semibold leading-[1.85] text-[#1E293B] [overflow-wrap:anywhere] [&_img]:h-auto [&_img]:max-w-full sm:text-[17px] dark:text-[#F3EFE6] ${className}`}
    >
      {rendered}
    </div>
  );
});

interface ParsedParagraphBlock {
  type: 'paragraph';
  lines: string[];
}

interface ParsedTableBlock {
  type: 'table';
  headers: string[];
  rows: string[][];
}

type PassageBlock = ParsedParagraphBlock | ParsedTableBlock;

function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return false;
  return cells.every((c) => TABLE_SEP_CELL_RE.test(c.trim()));
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function parsePassageBlocks(passageText: string): PassageBlock[] {
  const rawLines = passageText.replace(/\r\n/g, '\n').split('\n');
  const blocks: PassageBlock[] = [];
  let paraBuffer: string[] = [];

  const flushParagraph = () => {
    if (paraBuffer.length > 0) {
      blocks.push({ type: 'paragraph', lines: paraBuffer });
      paraBuffer = [];
    }
  };

  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i];
    const nextLine = rawLines[i + 1];

    if (
      line.trim().includes('|') &&
      nextLine !== undefined &&
      isMarkdownTableSeparator(nextLine)
    ) {
      flushParagraph();
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < rawLines.length && rawLines[i].trim().includes('|') && rawLines[i].trim() !== '') {
        rows.push(splitTableRow(rawLines[i]));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    if (line.trim() === '') {
      flushParagraph();
    } else {
      paraBuffer.push(line);
    }
    i += 1;
  }

  flushParagraph();
  return blocks;
}

export const ExamPassageBox = memo(function ExamPassageBox({
  passageText,
  compact = false,
}: {
  passageText?: string | null;
  compact?: boolean;
}) {
  const blocks = useMemo(
    () => (passageText && passageText.trim() ? parsePassageBlocks(passageText) : []),
    [passageText],
  );

  if (blocks.length === 0) return null;

  return (
    <div
      className={`min-w-0 max-w-full rounded-2xl border border-[#D6CEB8] bg-[#FFFDF7] text-[#1E293B] [&_img]:h-auto [&_img]:max-w-full dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#F3EFE6] ${
        compact ? 'p-3.5 text-sm sm:p-4' : 'p-4 text-[15px] sm:p-5'
      }`}
    >
      <div className="mb-2.5 flex select-none items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-[#92400E] uppercase dark:text-amber-300">
        <FileText className="h-3.5 w-3.5 shrink-0" />
        <span>Bài đọc / Tài liệu tham khảo</span>
      </div>

      <div className="min-w-0 space-y-3 leading-[1.9] sm:leading-[1.95]">
        {blocks.map((block, idx) => {
          if (block.type === 'table') {
            return (
              <div
                key={idx}
                className="my-2 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-[#D6CEB8] bg-white [-webkit-overflow-scrolling:touch] dark:border-[#36302A] dark:bg-[#1D1A17]"
              >
                <table className="w-full min-w-[340px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-[#FBF2D5] dark:bg-[#2D2516]">
                      {block.headers.map((header, hIdx) => (
                        <th
                          key={hIdx}
                          className="border-b border-r border-[#D6CEB8] px-2.5 py-2 break-words font-extrabold text-[#1E293B] last:border-r-0 sm:px-3 dark:border-[#36302A] dark:text-[#F3EFE6]"
                        >
                          {renderHighlightedJpText(header)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="odd:bg-white even:bg-[#FCF9F0]/60 dark:odd:bg-[#1D1A17] dark:even:bg-[#26221E]/70"
                      >
                        {block.headers.map((_, cIdx) => (
                          <td
                            key={cIdx}
                            className={`border-b border-r border-[#E7E0CC] px-2.5 py-2 align-top break-words leading-relaxed last:border-r-0 sm:px-3 dark:border-[#36302A] ${
                              cIdx === 0
                                ? 'w-[28%] font-bold text-[#1E293B] dark:text-[#F3EFE6]'
                                : 'text-[#334155] dark:text-[#D6CFC5]'
                            }`}
                          >
                            {renderHighlightedJpText(row[cIdx] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }

          return (
            <div key={idx} className="min-w-0 space-y-1.5">
              {block.lines.map((line, lIdx) => (
                <p key={lIdx} className="break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {renderHighlightedJpText(line)}
                </p>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
});

function normalizeScriptTurns(raw: unknown): ListeningScriptTurn[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    const out: ListeningScriptTurn[] = [];
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        out.push({ speaker: undefined, text: item });
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const text = typeof obj.text === 'string' ? obj.text : String(obj.content ?? '');
        const speaker = typeof obj.speaker === 'string' ? obj.speaker : undefined;
        if (text) {
          out.push({ speaker, text });
        }
      }
    }
    return out;
  }
  if (typeof raw === 'string' && raw.trim()) {
    return [{ speaker: undefined, text: raw }];
  }
  return [];
}

function speakerBadgeMeta(speaker?: string): { label: string; style: string } {
  const key = (speaker || '').trim().toLowerCase();
  if (key === 'm' || key === 'male' || key === '男') {
    return {
      label: 'M:',
      style:
        'border-[#0284C7] bg-[#E0F2FE] text-[#075985] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300',
    };
  }
  if (key === 'f' || key === 'female' || key === '女') {
    return {
      label: 'F:',
      style:
        'border-[#E11D48] bg-[#FFE4E6] text-[#9F1239] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300',
    };
  }
  if (key === 'narrator' || key === 'n') {
    return {
      label: 'Dẫn chuyện',
      style:
        'border-[#D6CEB8] bg-[#FBF2D5] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300',
    };
  }
  if (speaker) {
    return {
      label: `${speaker}:`,
      style:
        'border-[#CBD5E1] bg-slate-100 text-[#1E293B] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]',
    };
  }
  return {
    label: 'Lời thoại',
    style:
      'border-[#D6CEB8] bg-[#FCF9F0] text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]',
  };
}

export const ExamListeningScriptCollapsible = memo(function ExamListeningScriptCollapsible({
  script,
  defaultOpen = false,
}: {
  script?: unknown;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [hasOpened, setHasOpened] = useState(defaultOpen);
  const turns = useMemo(() => normalizeScriptTurns(script), [script]);

  if (turns.length === 0) return null;

  return (
    <div className="mt-3 min-w-0 max-w-full overflow-hidden rounded-xl border border-[#D6CEB8] bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#26221E]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setHasOpened(true);
          setOpen((v) => !v);
        }}
        className="flex min-h-[44px] w-full select-none items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-extrabold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FBF2D5]/70 dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
      >
        <span className="min-w-0 break-words">Script Nghe (M:/F:) · {turns.length} lượt thoại</span>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-[#57534E] dark:text-[#B5AEA4]" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-[#57534E] dark:text-[#B5AEA4]" />
        )}
      </button>

      {hasOpened && (
        <div className="kf-accordion" data-open={open ? 'true' : 'false'}>
          <div className="kf-accordion-inner">
            <div
              data-exam-selectable="true"
              className="min-w-0 space-y-2 border-t border-[#E7E0CC] px-3.5 py-3 text-sm leading-relaxed text-[#1E293B] dark:border-[#36302A] dark:text-[#F3EFE6]"
            >
              {turns.map((turn, idx) => {
                const meta = speakerBadgeMeta(turn.speaker);
                return (
                  <div key={idx} className="flex min-w-0 items-start gap-2.5">
                    <span
                      className={`mt-0.5 shrink-0 select-none rounded-md border px-1.5 py-0.5 text-[11px] font-extrabold ${meta.style}`}
                    >
                      {meta.label}
                    </span>
                    <p className="min-w-0 flex-1 break-words whitespace-pre-line leading-relaxed [overflow-wrap:anywhere]">
                      {turn.text}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
