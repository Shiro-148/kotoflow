'use client';

import type { JlptLevel } from '@/lib/types';

export function jlptBadgeStyle(level?: string | null): string {
  switch (level) {
    case 'N5':
      return 'bg-[#D1FAE5] text-[#065F46] border-[#1E293B]';
    case 'N4':
      return 'bg-[#E0F2FE] text-[#075985] border-[#1E293B]';
    case 'N3':
      return 'bg-[#FEF3C7] text-[#92400E] border-[#1E293B]';
    case 'N2':
      return 'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B]';
    default:
      return 'bg-[#FBF2D5] text-[#57534E] border-[#1E293B]';
  }
}

export function JlptBadge({
  level,
  prefix = '',
  className = '',
}: {
  level?: JlptLevel | string | null;
  prefix?: string;
  className?: string;
}) {
  if (!level) return null;
  return (
    <span
      className={`inline-flex items-center rounded-full border-[1.25px] px-2.5 py-0.5 text-xs font-extrabold tracking-tight ${jlptBadgeStyle(level)} ${className}`}
    >
      {prefix}
      {level}
    </span>
  );
}

export function extractKanjiChars(text: string): string[] {
  const matches = text.match(/[\u4E00-\u9FAF\u3400-\u4DBF]/g);
  if (!matches) return [];
  return Array.from(new Set(matches));
}

export function getDueCountFromUser(
  user?: { srsDueCount?: number; dueSrsCount?: number; dueCount?: number } | null,
): number {
  if (!user) return 0;
  return user.srsDueCount ?? user.dueSrsCount ?? user.dueCount ?? 0;
}

export function formatSrsStateLabel(state: number): { label: string; style: string } {
  switch (state) {
    case 0:
      return { label: 'Thẻ mới', style: 'bg-[#E0F2FE] text-[#075985] border-[#1E293B]' };
    case 1:
      return { label: 'Đang học', style: 'bg-[#FEF3C7] text-[#92400E] border-[#1E293B]' };
    case 2:
      return { label: 'Ôn tập', style: 'bg-[#D1FAE5] text-[#065F46] border-[#1E293B]' };
    case 3:
      return { label: 'Học lại', style: 'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B]' };
    default:
      return { label: 'Khác', style: 'bg-slate-100 text-slate-700 border-[#1E293B]' };
  }
}

export function formatRelativeDue(dueIso: string): string {
  const due = new Date(dueIso).getTime();
  const now = Date.now();
  const diffMs = due - now;
  if (Number.isNaN(due)) return '—';
  if (diffMs <= 0) return 'Đến hạn ngay';
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `Sau ${mins} phút`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `Sau ${hours} giờ`;
  const days = Math.round(hours / 24);
  return `Sau ${days} ngày`;
}
