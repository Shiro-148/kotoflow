'use client';

import { memo, useCallback, useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { HeatmapEntryDto } from '@/lib/types';

const HEATMAP_LEVEL_CLASSES: Record<number, string> = {
  0: 'bg-[#F3EDE0] border-[#E5DEC9] dark:bg-[#26221E] dark:border-[#36302A]',
  1: 'bg-[#FEF08A] border-[#D97706]/40 dark:bg-[#4A3A16] dark:border-[#6B531E]',
  2: 'bg-[#FACC15] border-[#B45309]/60 dark:bg-[#8A6112] dark:border-[#B58218]',
  3: 'bg-[#34D399] border-[#047857]/60 dark:bg-[#D49B0E] dark:border-[#EAB308]',
  4: 'bg-[#059669] border-[#064E3B] dark:bg-[#FACC15] dark:border-[#FEF08A]',
};

const WEEKDAY_ROW_LABELS: (string | null)[] = ['T2', null, 'T4', null, 'T6', null, 'CN'];
const LEGEND_LEVELS = [0, 1, 2, 3, 4] as const;

const VI_DATE_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export interface HeatmapCell {
  date: string;
  count: number;
  xpEarned: number;
  srsReviews: number;
  minutesStudied: number;
  level: 0 | 1 | 2 | 3 | 4;
  isPadding?: boolean;
}

export interface HeatmapCellData extends HeatmapCell {
  formattedDate: string;
  tooltip: string;
}

const EMPTY_WEEKS: HeatmapCell[][] = [];
const EMPTY_MONTH_LABELS: { weekIndex: number; label: string }[] = [];
const EMPTY_CELL_MAP = new Map<string, HeatmapCellData>();

function formatDateYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateVi(ymd: string): string {
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || !month || !day) return ymd;
  return VI_DATE_FORMATTER.format(new Date(year, month - 1, day));
}

export function buildHeatmapWeeks(
  entries: HeatmapEntryDto[],
  days = 180,
): {
  weeks: HeatmapCell[][];
  monthLabels: { weekIndex: number; label: string }[];
} {
  const byDate = new Map<string, HeatmapEntryDto>();
  for (const e of entries) {
    if (e?.date) {
      byDate.set(e.date.slice(0, 10), e);
    }
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const totalDays = Math.max(28, Math.min(365, days));
  const start = new Date(today);
  start.setDate(today.getDate() - (totalDays - 1));

  // Align start back to Monday (0=Mon .. 6=Sun)
  const jsDay = start.getDay(); // 0=Sun..6=Sat
  const mondayOffset = (jsDay + 6) % 7;
  const gridStart = new Date(start);
  gridStart.setDate(start.getDate() - mondayOffset);

  const weeks: HeatmapCell[][] = [];
  const monthLabels: { weekIndex: number; label: string }[] = [];
  let lastMonth = -1;

  const cursor = new Date(gridStart);
  let weekIdx = 0;

  while (cursor <= today || weeks.length === 0) {
    const col: HeatmapCell[] = [];
    for (let row = 0; row < 7; row += 1) {
      const ymd = formatDateYmd(cursor);
      const isBeforeRange = cursor < start;
      const isAfterToday = cursor > today;
      const hit = byDate.get(ymd);

      if (row === 0 && !isAfterToday) {
        const m = cursor.getMonth();
        if (m !== lastMonth) {
          monthLabels.push({ weekIndex: weekIdx, label: `Th${m + 1}` });
          lastMonth = m;
        }
      }

      col.push({
        date: ymd,
        count: hit?.count ?? 0,
        xpEarned: hit?.xpEarned ?? 0,
        srsReviews: hit?.srsReviews ?? 0,
        minutesStudied: hit?.minutesStudied ?? 0,
        level: (hit?.level ?? 0) as 0 | 1 | 2 | 3 | 4,
        isPadding: isBeforeRange || isAfterToday,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(col);
    weekIdx += 1;
    if (weekIdx > 60) break;
  }

  return { weeks, monthLabels };
}

interface HeatmapGridProps {
  weeks: HeatmapCell[][];
  monthByWeekIdx: Map<number, string>;
  cellByDate: Map<string, HeatmapCellData>;
  onSelectCell: (cell: HeatmapCellData) => void;
}

const HeatmapGrid = memo(function HeatmapGrid({
  weeks,
  monthByWeekIdx,
  cellByDate,
  onSelectCell,
}: HeatmapGridProps) {
  const handleGridEvent = useCallback(
    (e: React.SyntheticEvent<HTMLDivElement>) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const date = target.dataset.date;
      if (!date) return;
      const cell = cellByDate.get(date);
      if (cell) {
        onSelectCell(cell);
      }
    },
    [cellByDate, onSelectCell],
  );

  return (
    <div className="kf-scroll-x mt-4 max-w-full overflow-x-auto pb-1">
      <div className="w-full min-w-[430px]">
        {/* Month Labels aligned to responsive CSS Grid */}
        <div className="mb-1.5 flex items-end gap-1.5">
          <div className="w-5 shrink-0" aria-hidden="true" />
          <div
            className="grid flex-1 gap-[3px] text-[10px] font-bold text-[#57534E] dark:text-[#B5AEA4]"
            style={{
              gridTemplateColumns: `repeat(${weeks.length}, minmax(11px, 1fr))`,
            }}
          >
            {weeks.map((_, wIdx) => (
              <div key={wIdx} className="overflow-visible whitespace-nowrap text-left">
                {monthByWeekIdx.get(wIdx) || ''}
              </div>
            ))}
          </div>
        </div>

        {/* Weekday Labels + Heatmap Matrix */}
        <div className="flex gap-1.5">
          <div className="grid w-5 shrink-0 grid-rows-7 gap-[3px] text-[10px] font-bold text-[#57534E] dark:text-[#B5AEA4]">
            {WEEKDAY_ROW_LABELS.map((lbl, rowIdx) => (
              <span key={rowIdx} className="flex items-center leading-none">
                {lbl || ''}
              </span>
            ))}
          </div>

          <div
            className="grid flex-1 gap-[3px]"
            style={{
              gridTemplateColumns: `repeat(${weeks.length}, minmax(11px, 1fr))`,
            }}
            onMouseOver={handleGridEvent}
            onFocus={handleGridEvent}
            onClick={handleGridEvent}
          >
            {weeks.map((week, wIdx) => (
              <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                {week.map((cell) => {
                  if (cell.isPadding) {
                    return (
                      <div
                        key={cell.date}
                        className="aspect-square w-full rounded-[3px] bg-transparent"
                      />
                    );
                  }
                  const colorCls =
                    HEATMAP_LEVEL_CLASSES[cell.level] || HEATMAP_LEVEL_CLASSES[0];
                  const tooltipText = cellByDate.get(cell.date)?.tooltip;
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      data-date={cell.date}
                      title={tooltipText}
                      aria-label={tooltipText}
                      className={`aspect-square w-full rounded-[3px] border transition-transform duration-150 ease-out hover:scale-125 focus:outline-none focus:ring-2 focus:ring-[#1E293B] dark:focus:ring-[#FACC15] ${colorCls}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
});

export interface ActivityHeatmapProps {
  entries: HeatmapEntryDto[];
  days?: number;
  totalActiveDays: number;
  currentStreak: number;
  isLoading: boolean;
}

function ActivityHeatmapInner({
  entries,
  days = 180,
  totalActiveDays,
  currentStreak,
  isLoading,
}: ActivityHeatmapProps) {
  const [hoveredCell, setHoveredCell] = useState<HeatmapCellData | null>(null);

  const handleSelectCell = useCallback((cell: HeatmapCellData) => {
    setHoveredCell((prev) => (prev?.date === cell.date ? prev : cell));
  }, []);

  const {
    weeks: heatmapWeeks,
    monthLabels: heatmapMonths,
    cellByDate,
  } = useMemo(() => {
    if (isLoading) {
      return {
        weeks: EMPTY_WEEKS,
        monthLabels: EMPTY_MONTH_LABELS,
        cellByDate: EMPTY_CELL_MAP,
      };
    }
    const built = buildHeatmapWeeks(entries, days);
    const map = new Map<string, HeatmapCellData>();
    for (const week of built.weeks) {
      for (const cell of week) {
        if (cell.isPadding) continue;
        const formattedDate = formatDateVi(cell.date);
        const tooltip = `${formattedDate} · ${cell.xpEarned} XP · ${cell.srsReviews} lượt thẻ · ${cell.minutesStudied} phút`;
        map.set(cell.date, {
          ...cell,
          formattedDate,
          tooltip,
        });
      }
    }
    return {
      weeks: built.weeks,
      monthLabels: built.monthLabels,
      cellByDate: map,
    };
  }, [isLoading, entries, days]);

  const monthByWeekIdx = useMemo(() => {
    const map = new Map<number, string>();
    for (const m of heatmapMonths) {
      map.set(m.weekIndex, m.label);
    }
    return map;
  }, [heatmapMonths]);

  return (
    <section className="kf-card kf-shadow flex min-w-0 flex-col justify-between p-4 sm:p-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              <CalendarDays className="h-4.5 w-4.5 shrink-0 text-[#059669] dark:text-emerald-400" />
              Lịch hoạt động (6 tháng gần nhất)
            </h2>
            <p className="mt-0.5 text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
              Rê chuột hoặc bấm từng ô để xem XP và số lượt ôn thẻ trong ngày.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
            <span className="rounded-full border border-[#1E293B] bg-[#D1FAE5] px-2.5 py-0.5 text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              {totalActiveDays} ngày học
            </span>
            <span className="rounded-full border border-[#1E293B] bg-[#FEF3C7] px-2.5 py-0.5 text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
              Chuỗi {currentStreak}d
            </span>
          </div>
        </div>

        {isLoading ? (
          <div className="mt-4 h-[168px] animate-pulse rounded-2xl bg-[#FCF9F0] dark:bg-[#26221E]" />
        ) : (
          <HeatmapGrid
            weeks={heatmapWeeks}
            monthByWeekIdx={monthByWeekIdx}
            cellByDate={cellByDate}
            onSelectCell={handleSelectCell}
          />
        )}
      </div>

      {/* Footer: Hover Detail + Intensity Legend */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE8D5] pt-3 text-xs dark:border-[#36302A]">
        <div className="font-semibold text-[#57534E] dark:text-[#B5AEA4]">
          {!isLoading && hoveredCell ? (
            <span>
              <strong className="text-[#1E293B] dark:text-[#F3EFE6]">{hoveredCell.formattedDate}</strong>:{' '}
              <strong className="text-[#065F46] dark:text-emerald-300">{hoveredCell.xpEarned} XP</strong> ·{' '}
              {hoveredCell.srsReviews} thẻ · {hoveredCell.minutesStudied} phút
            </span>
          ) : (
            <span>Rê chuột vào một ô để xem thống kê chi tiết ngày học.</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#57534E] dark:text-[#B5AEA4]">
          <span>Ít</span>
          {LEGEND_LEVELS.map((lvl) => (
            <span
              key={lvl}
              className={`inline-block h-3 w-3 rounded-[3px] border ${HEATMAP_LEVEL_CLASSES[lvl]}`}
            />
          ))}
          <span>Nhiều</span>
        </div>
      </div>
    </section>
  );
}

export const ActivityHeatmap = memo(ActivityHeatmapInner);
ActivityHeatmap.displayName = 'ActivityHeatmap';
