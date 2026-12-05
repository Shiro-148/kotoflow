'use client';

import { Fragment, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';

export interface ListeningScriptTurn {
  speaker?: string;
  text: string;
}

/**
 * Renders inline JLPT text with 【...】 highlighted as underlined target words
 * and converts literal <br> tags to line breaks safely without innerHTML.
 */
export function renderHighlightedJpText(text: string): ReactNode {
  if (!text) return null;
  const brLines = text.split(/<br\s*\/?>/gi);

  return brLines.map((line, lineIdx) => {
    const parts = line.split(/(【[^】]+】)/g);
    return (
      <Fragment key={lineIdx}>
        {lineIdx > 0 && <br />}
        {parts.map((part, partIdx) => {
          if (part.startsWith('【') && part.endsWith('】') && part.length > 2) {
            const inner = part.slice(1, -1);
            return (
              <span
                key={partIdx}
                className="rounded bg-[#FEF3C7] px-1 font-bold text-[#1E293B] underline decoration-2 underline-offset-4"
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

export function ExamPromptText({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  return (
    <div
      className={`whitespace-pre-line text-base font-semibold leading-[1.85] text-[#1E293B] sm:text-[17px] ${className}`}
    >
      {renderHighlightedJpText(text)}
    </div>
  );
}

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
  return cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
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

export function ExamPassageBox({
  passageText,
  compact = false,
}: {
  passageText?: string | null;
  compact?: boolean;
}) {
  if (!passageText || !passageText.trim()) return null;
  const blocks = parsePassageBlocks(passageText);

  return (
    <div
      className={`rounded-2xl border border-[#D6CEB8] bg-[#FFFDF7] text-[#1E293B] ${
        compact ? 'p-4 text-sm' : 'p-5 text-[15px]'
      }`}
    >
      <div className="mb-2.5 flex select-none items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-[#92400E] uppercase">
        <FileText className="h-3.5 w-3.5" />
        <span>Bài đọc / Tài liệu tham khảo</span>
      </div>

      <div className="space-y-3 leading-[1.95]">
        {blocks.map((block, idx) => {
          if (block.type === 'table') {
            return (
              <div
                key={idx}
                className="my-2 overflow-x-auto rounded-xl border border-[#D6CEB8] bg-white"
              >
                <table className="w-full min-w-[360px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="bg-[#FBF2D5]">
                      {block.headers.map((header, hIdx) => (
                        <th
                          key={hIdx}
                          className="border-b border-r border-[#D6CEB8] px-3 py-2 font-extrabold text-[#1E293B] last:border-r-0"
                        >
                          {renderHighlightedJpText(header)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="odd:bg-white even:bg-[#FCF9F0]/60">
                        {block.headers.map((_, cIdx) => (
                          <td
                            key={cIdx}
                            className={`border-b border-r border-[#E7E0CC] px-3 py-2 align-top leading-relaxed last:border-r-0 ${
                              cIdx === 0 ? 'w-[28%] font-bold text-[#1E293B]' : 'text-[#334155]'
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
            <div key={idx} className="space-y-1.5">
              {block.lines.map((line, lIdx) => (
                <p key={lIdx} className="whitespace-pre-wrap">
                  {renderHighlightedJpText(line)}
                </p>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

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
    return { label: 'M:', style: 'border-[#0284C7] bg-[#E0F2FE] text-[#075985]' };
  }
  if (key === 'f' || key === 'female' || key === '女') {
    return { label: 'F:', style: 'border-[#E11D48] bg-[#FFE4E6] text-[#9F1239]' };
  }
  if (key === 'narrator' || key === 'n') {
    return { label: 'Dẫn chuyện', style: 'border-[#D6CEB8] bg-[#FBF2D5] text-[#92400E]' };
  }
  if (speaker) {
    return { label: `${speaker}:`, style: 'border-[#CBD5E1] bg-slate-100 text-[#1E293B]' };
  }
  return { label: 'Lời thoại', style: 'border-[#D6CEB8] bg-[#FCF9F0] text-[#57534E]' };
}

export function ExamListeningScriptCollapsible({
  script,
  defaultOpen = false,
}: {
  script?: unknown;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const turns = normalizeScriptTurns(script);

  if (turns.length === 0) return null;

  return (
    <div className="mt-3 rounded-xl border border-[#D6CEB8] bg-[#FCF9F0]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full select-none items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-extrabold text-[#1E293B] hover:bg-[#FBF2D5]/70"
      >
        <span>Script Nghe (M:/F:) · {turns.length} lượt thoại</span>
        {open ? <ChevronUp className="h-4 w-4 text-[#57534E]" /> : <ChevronDown className="h-4 w-4 text-[#57534E]" />}
      </button>

      {open && (
        <div
          data-exam-selectable="true"
          className="space-y-2 border-t border-[#E7E0CC] px-3.5 py-3 text-sm leading-relaxed text-[#1E293B]"
        >
          {turns.map((turn, idx) => {
            const meta = speakerBadgeMeta(turn.speaker);
            return (
              <div key={idx} className="flex items-start gap-2.5">
                <span
                  className={`mt-0.5 shrink-0 select-none rounded-md border px-1.5 py-0.5 text-[11px] font-extrabold ${meta.style}`}
                >
                  {meta.label}
                </span>
                <p className="whitespace-pre-line leading-relaxed">{turn.text}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
