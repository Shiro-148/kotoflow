'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  Brain,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileText,
  Headphones,
  LayoutGrid,
  Loader2,
  Lock,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { RequireAuth, useAuth } from '@/components/auth-provider';
import { JlptBadge } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { adminApi, ApiError } from '@/lib/api';
import type { AdminReadingDto } from '@/lib/types';

type AdminTab = 'overview' | 'users' | 'exams' | 'readings';

function formatDateVi(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function AdminForbiddenView() {
  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-12 sm:py-16">
        <div className="kf-card kf-shadow w-full p-5 text-center sm:p-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FEE2E2] text-[#DC2626] shadow-[3px_3px_0_#1E293B] dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-400 dark:shadow-[3px_3px_0_#070605]">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <span className="mt-4 inline-flex items-center rounded-full border border-[#DC2626] bg-[#FEE2E2] px-3 py-0.5 text-xs font-extrabold text-[#991B1B] dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-300">
            HTTP 403 · Không đủ quyền
          </span>
          <h1 className="mt-3 text-xl font-extrabold tracking-tight text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">
            403 — Chỉ dành cho Quản trị viên
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
            Tài khoản hiện tại không có quyền quản trị hệ thống KotoFlow. Vui lòng quay lại trang học tập của bạn.
          </p>
          <div className="mt-6 flex justify-center">
            <Link
              href="/dashboard"
              className="kf-btn-ink inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-sm font-extrabold"
            >
              <ArrowLeft className="h-4 w-4" />
              Quay về Dashboard
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

function AdminCmsDashboard() {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const { isComposing, imeProps, isEventComposing } = useImeGuard();

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Users tab state
  const [userSearchInput, setUserSearchInput] = useState('');
  const [debouncedUserSearch, setDebouncedUserSearch] = useState('');
  const [userPage, setUserPage] = useState(1);
  const USER_LIMIT = 20;

  // Exams tab state
  const [examSearch, setExamSearch] = useState('');
  const [examLevelFilter, setExamLevelFilter] = useState<'ALL' | 'N5' | 'N4' | 'N3' | 'N2'>('ALL');

  // Readings tab safe delete modal state
  const [deletingReading, setDeletingReading] = useState<AdminReadingDto | null>(null);
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (isComposing) return;
    const timer = setTimeout(() => {
      setDebouncedUserSearch(userSearchInput.trim());
      setUserPage(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [userSearchInput, isComposing]);

  // Queries (mounted ONLY for verified admin user!)
  const overviewQuery = useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: () => adminApi.getOverview(),
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', userPage, debouncedUserSearch],
    queryFn: () =>
      adminApi.getUsers({
        page: userPage,
        limit: USER_LIMIT,
        q: debouncedUserSearch || undefined,
      }),
    enabled: activeTab === 'users',
  });

  const examsQuery = useQuery({
    queryKey: ['admin', 'exams'],
    queryFn: () => adminApi.getExams(),
    enabled: activeTab === 'exams',
  });

  const readingsQuery = useQuery({
    queryKey: ['admin', 'readings'],
    queryFn: () => adminApi.getReadings(),
    enabled: activeTab === 'readings',
  });

  // Mutations
  const toggleUserStatusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      adminApi.updateUserStatus(id, isActive),
    onSuccess: (updated) => {
      setNotice({
        type: 'success',
        text: updated.isActive
          ? `Đã kích hoạt lại tài khoản "${updated.displayName}".`
          : `Đã tạm khóa tài khoản "${updated.displayName}".`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
    onError: (err) => {
      setNotice({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Không thể cập nhật trạng thái tài khoản.',
      });
    },
  });

  const toggleExamPublishMutation = useMutation({
    mutationFn: ({ id, isPublished }: { id: string; isPublished: boolean }) =>
      adminApi.updateExamPublish(id, isPublished),
    onSuccess: (updated) => {
      setNotice({
        type: 'success',
        text: updated.isPublished
          ? `Đã xuất bản đề thi "${updated.title}".`
          : `Đã ẩn đề thi "${updated.title}".`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'exams'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
    onError: (err) => {
      setNotice({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Không thể thay đổi trạng thái xuất bản.',
      });
    },
  });

  const deleteReadingMutation = useMutation({
    mutationFn: (id: string) => adminApi.deleteReading(id),
    onSuccess: () => {
      const deletedTitle = deletingReading?.title || 'bài đọc';
      setDeletingReading(null);
      deleteDialogRef.current?.close();
      setNotice({
        type: 'success',
        text: `Đã xóa bài đọc "${deletedTitle}" khỏi hệ thống.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'readings'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
    onError: (err) => {
      setNotice({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Không thể xóa bài đọc lúc này.',
      });
    },
  });

  function openDeleteConfirm(article: AdminReadingDto) {
    setDeletingReading(article);
    deleteDialogRef.current?.showModal();
  }

  const filteredExams = useMemo(() => {
    const raw = examsQuery.data ?? [];
    const q = examSearch.trim().toLowerCase();
    return raw.filter((ex) => {
      if (examLevelFilter !== 'ALL' && ex.jlptLevel !== examLevelFilter) return false;
      if (!q) return true;
      return (
        ex.title.toLowerCase().includes(q) ||
        (ex.slug || '').toLowerCase().includes(q)
      );
    });
  }, [examsQuery.data, examSearch, examLevelFilter]);

  const overview = overviewQuery.data;
  const usersData = usersQuery.data;
  const totalUserPages = Math.max(
    1,
    Math.ceil((usersData?.total ?? 0) / (usersData?.limit ?? USER_LIMIT)),
  );

  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {/* Header */}
        <section className="kf-card kf-shadow mb-6 bg-[#FBF2D5] p-4 sm:p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349]">
                <Shield className="h-3.5 w-3.5" />
                KotoFlow Admin CMS
              </span>
              <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                Quản trị Hệ thống &amp; Học liệu JLPT
              </h1>
              <p className="mt-1 text-sm text-[#57534E] dark:text-[#B5AEA4]">
                Theo dõi số liệu tổng quan, quản lý tài khoản người dùng, xuất bản đề thi JLPT và kiểm duyệt bài đọc.
              </p>
            </div>
            <div className="max-w-full self-start break-words rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-xs font-extrabold text-[#92400E] shadow-[2px_2px_0_#1E293B] sm:shrink-0 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#FACC15] dark:shadow-[2px_2px_0_#070605]">
              Quản trị viên: <span className="text-[#1E293B] dark:text-[#F3EFE6]">{currentUser?.displayName}</span>
            </div>
          </div>
        </section>

        {/* Notice banner */}
        {notice && (
          <div
            role={notice.type === 'error' ? 'alert' : 'status'}
            className={`mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] px-4 py-2.5 text-sm font-bold ${
              notice.type === 'success'
                ? 'border-[#059669] bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B] dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-200'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2 break-words">
              {notice.type === 'success' ? (
                <Check className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{notice.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="min-h-[36px] shrink-0 px-2 text-xs underline"
            >
              Đóng
            </button>
          </div>
        )}

        {/* 4 Tabs */}
        <div className="mb-6 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:gap-2.5 lg:grid-cols-4">
          {(
            [
              { id: 'overview', label: 'Tổng quan', icon: LayoutGrid, count: null },
              { id: 'users', label: 'Người dùng', icon: Users, count: overview?.users },
              { id: 'exams', label: 'Đề thi JLPT', icon: ClipboardCheck, count: overview?.exams },
              {
                id: 'readings',
                label: 'Bài đọc',
                icon: Headphones,
                count: overview?.readingArticles,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-2xl border-[1.5px] border-[#1E293B] px-3.5 py-2.5 text-left transition-[background-color,color,border-color,box-shadow] duration-150 sm:px-4 sm:py-3 dark:border-[#5C5349] ${
                  active
                    ? 'bg-[#1E293B] text-white shadow-[3px_3px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210] dark:shadow-[3px_3px_0_#FACC15]'
                    : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2 text-sm font-extrabold">
                  <Icon className="h-4 w-4 shrink-0 sm:h-4.5 sm:w-4.5" />
                  <span className="truncate">{tab.label}</span>
                </span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold ${
                      active
                        ? 'bg-[#FACC15] text-[#1E293B]'
                        : 'bg-[#FBF2D5] text-[#92400E] dark:bg-[#2D2516] dark:text-[#FACC15]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ======================================================
            TAB 1: TỔNG QUAN (KPI GRID)
           ====================================================== */}
        {activeTab === 'overview' && (
          <section className="space-y-5">
            {overviewQuery.isLoading ? (
              <div className="grid grid-cols-1 gap-3.5 min-[380px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                  <div key={i} className="h-28 animate-pulse rounded-2xl bg-white dark:bg-[#2F2A24]" />
                ))}
              </div>
            ) : overviewQuery.isError ? (
              <div className="kf-card kf-shadow p-6 text-center text-sm font-bold text-[#991B1B] dark:text-red-300">
                Không thể tải dữ liệu tổng quan. Vui lòng thử tải lại trang.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 min-[380px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
                {[
                  {
                    label: 'Người dùng hoạt động',
                    value: `${overview?.activeUsers ?? 0} / ${overview?.users ?? 0}`,
                    sub: 'Tài khoản đang mở',
                    icon: Users,
                    bg: 'bg-[#FEF3C7]',
                  },
                  {
                    label: 'Lộ trình & Bài học',
                    value: `${overview?.lessons ?? 0}`,
                    sub: `${overview?.courses ?? 0} khóa · ${overview?.units ?? 0} chương`,
                    icon: BookOpen,
                    bg: 'bg-[#E0F2FE]',
                  },
                  {
                    label: 'Từ vựng & Ngữ pháp',
                    value: `${(overview?.vocabItems ?? 0).toLocaleString('vi-VN')}`,
                    sub: `${overview?.grammarPoints ?? 0} mẫu ngữ pháp`,
                    icon: FileText,
                    bg: 'bg-[#D1FAE5]',
                  },
                  {
                    label: 'Từ điển JMdict',
                    value: `${(overview?.dictEntries ?? 0).toLocaleString('vi-VN')}`,
                    sub: 'Mục từ đã lập chỉ mục',
                    icon: Search,
                    bg: 'bg-white',
                  },
                  {
                    label: 'Đề thi JLPT xuất bản',
                    value: `${overview?.publishedExams ?? 0} / ${overview?.exams ?? 0}`,
                    sub: `${overview?.examAttempts ?? 0} lượt thi thử`,
                    icon: ClipboardCheck,
                    bg: 'bg-[#FFE4E6]',
                  },
                  {
                    label: 'Bài đọc & Shadowing',
                    value: `${overview?.readingArticles ?? 0}`,
                    sub: 'Bài đọc đồng bộ Furigana',
                    icon: Headphones,
                    bg: 'bg-white',
                  },
                  {
                    label: 'Tổng thẻ FSRS-5',
                    value: `${(overview?.srsCards ?? 0).toLocaleString('vi-VN')}`,
                    sub: 'Thẻ học viên đã tạo',
                    icon: Brain,
                    bg: 'bg-white',
                  },
                  {
                    label: 'Phiên AI Roleplay',
                    value: `${overview?.aiSessions ?? 0}`,
                    sub: 'Lượt hội thoại AI Tutor',
                    icon: Bot,
                    bg: 'bg-[#FBF2D5]',
                  },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <div key={kpi.label} className={`kf-card kf-shadow min-w-0 p-4 sm:p-5 ${kpi.bg}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-xs font-extrabold text-[#57534E] dark:text-[#B5AEA4]">
                          {kpi.label}
                        </span>
                        <Icon className="h-4.5 w-4.5 shrink-0 text-[#1E293B] dark:text-[#FACC15]" />
                      </div>
                      <div className="mt-2 break-words text-2xl font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                        {kpi.value}
                      </div>
                      <div className="mt-1 break-words text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                        {kpi.sub}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ======================================================
            TAB 2: NGƯỜI DÙNG
           ====================================================== */}
        {activeTab === 'users' && (
          <section className="kf-card kf-shadow min-w-0 overflow-hidden">
            <div className="flex flex-col justify-between gap-3 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4 sm:flex-row sm:items-center sm:p-5 dark:border-[#36302A] dark:bg-[#26221E]">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  Danh sách Người dùng ({usersData?.total ?? 0})
                </h2>
                <p className="text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
                  Tìm theo tên hoặc email. Tài khoản đang đăng nhập không thể tự khóa.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E] dark:text-[#B5AEA4]" />
                <input
                  type="search"
                  value={userSearchInput}
                  onChange={(e) => setUserSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && isEventComposing(e)) e.preventDefault();
                  }}
                  {...imeProps}
                  placeholder="Tìm tên hiển thị hoặc email..."
                  className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-2 pl-9 pr-3 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-xs dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
                />
              </div>
            </div>

            <div className="kf-table-wrap min-w-0 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-[#EFE8D5] bg-[#FCF9F0] text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:border-[#36302A] dark:bg-[#231F1B] dark:text-[#B5AEA4]">
                  <tr>
                    <th className="px-5 py-3">Học viên</th>
                    <th className="px-4 py-3">Vai trò &amp; Mục tiêu</th>
                    <th className="px-4 py-3">Tiến độ</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8D5] dark:divide-[#36302A]">
                  {usersQuery.isLoading ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#57534E] dark:text-[#B5AEA4]">
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Đang tải danh sách người dùng...
                        </span>
                      </td>
                    </tr>
                  ) : (usersData?.items?.length ?? 0) === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#57534E] dark:text-[#B5AEA4]">
                        Không tìm thấy tài khoản nào khớp từ khóa.
                      </td>
                    </tr>
                  ) : (
                    usersData!.items.map((u) => {
                      const isSelf = u.id === currentUser?.id;
                      const jlpt = u.jlptTarget || u.targetLevel || 'N4';
                      const streak = u.streakDays ?? u.currentStreak ?? 0;
                      return (
                        <tr key={u.id} className="hover:bg-[#FCF9F0]/70 dark:hover:bg-[#26221E]">
                          <td className="px-5 py-3.5 align-top">
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{u.displayName}</span>
                              {isSelf && (
                                <span className="rounded-md bg-[#1E293B] px-1.5 py-0.2 text-[10px] font-extrabold text-[#FACC15] dark:bg-[#FACC15] dark:text-[#141210]">
                                  Bạn
                                </span>
                              )}
                            </div>
                            <div className="text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">{u.email}</div>
                            <div className="mt-0.5 text-[11px] text-[#A8A29E] dark:text-[#8E867B]">
                              Tham gia: {formatDateVi(u.createdAt)}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${
                                  u.role === 'admin'
                                    ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#5C5349]'
                                    : 'border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]'
                                }`}
                              >
                                {u.role === 'admin' ? 'Admin' : 'Học viên'}
                              </span>
                              <JlptBadge level={jlpt} />
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top text-xs font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                            <div>{u.totalXp.toLocaleString('vi-VN')} XP</div>
                            <div className="text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                              Chuỗi {streak} ngày
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${
                                u.isActive
                                  ? 'border-[#059669] bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B] dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-300'
                              }`}
                            >
                              {u.isActive ? 'Hoạt động' : 'Tạm khóa'}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 align-top text-right">
                            <button
                              type="button"
                              disabled={isSelf || toggleUserStatusMutation.isPending}
                              onClick={() =>
                                toggleUserStatusMutation.mutate({
                                  id: u.id,
                                  isActive: !u.isActive,
                                })
                              }
                              title={
                                isSelf
                                  ? 'Không thể khóa tài khoản của chính bạn'
                                  : u.isActive
                                    ? 'Tạm khóa tài khoản này'
                                    : 'Mở khóa tài khoản này'
                              }
                              className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,border-color,opacity] duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${
                                u.isActive
                                  ? 'border-[#DC2626]/50 bg-white text-[#DC2626] hover:bg-[#FEE2E2] dark:border-red-700/70 dark:bg-[#1D1A17] dark:text-red-400 dark:hover:bg-red-950/60'
                                  : 'border-[#059669] bg-[#D1FAE5] text-[#065F46] hover:bg-[#A7F3D0] dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/70'
                              }`}
                            >
                              {u.isActive ? (
                                <>
                                  <Lock className="h-3.5 w-3.5" />
                                  Tạm khóa
                                </>
                              ) : (
                                <>
                                  <Unlock className="h-3.5 w-3.5" />
                                  Mở khóa
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalUserPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE8D5] bg-[#FCF9F0] px-4 py-3 text-xs font-bold text-[#57534E] sm:px-5 dark:border-[#36302A] dark:bg-[#231F1B] dark:text-[#B5AEA4]">
                <span>
                  Trang {userPage} / {totalUserPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={userPage <= 1}
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#1E293B] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] disabled:opacity-40 sm:min-h-0 sm:px-2.5 sm:py-1 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Trước
                  </button>
                  <button
                    type="button"
                    disabled={userPage >= totalUserPages}
                    onClick={() => setUserPage((p) => Math.min(totalUserPages, p + 1))}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#1E293B] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] disabled:opacity-40 sm:min-h-0 sm:px-2.5 sm:py-1 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
                  >
                    Sau
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ======================================================
            TAB 3: ĐỀ THI JLPT
           ====================================================== */}
        {activeTab === 'exams' && (
          <section className="kf-card kf-shadow min-w-0 overflow-hidden">
            <div className="flex flex-col justify-between gap-3 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4 sm:p-5 md:flex-row md:items-center dark:border-[#36302A] dark:bg-[#26221E]">
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <h2 className="mr-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  Đề thi JLPT ({filteredExams.length})
                </h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['ALL', 'N5', 'N4', 'N3', 'N2'] as const).map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setExamLevelFilter(lv)}
                      className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-xs font-extrabold transition-[background-color,color,border-color] duration-150 sm:min-h-0 ${
                        examLevelFilter === lv
                          ? 'border-[#1E293B] bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                          : 'border-[#1E293B]/35 bg-white text-[#1E293B] hover:bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                      }`}
                    >
                      {lv === 'ALL' ? 'Tất cả' : lv}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative w-full md:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E] dark:text-[#B5AEA4]" />
                <input
                  type="search"
                  value={examSearch}
                  onChange={(e) => setExamSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && isEventComposing(e)) e.preventDefault();
                  }}
                  {...imeProps}
                  placeholder="Tìm tên hoặc mã đề thi..."
                  className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-2 pl-9 pr-3 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-xs dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
                />
              </div>
            </div>

            <div className="kf-table-wrap min-w-0 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-[#EFE8D5] bg-[#FCF9F0] text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:border-[#36302A] dark:bg-[#231F1B] dark:text-[#B5AEA4]">
                  <tr>
                    <th className="px-5 py-3">Đề thi</th>
                    <th className="px-4 py-3">Cấp độ</th>
                    <th className="px-4 py-3">Cấu trúc</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Xuất bản</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8D5] dark:divide-[#36302A]">
                  {examsQuery.isLoading ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#57534E] dark:text-[#B5AEA4]">
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Đang tải danh sách đề thi JLPT...
                        </span>
                      </td>
                    </tr>
                  ) : filteredExams.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#57534E] dark:text-[#B5AEA4]">
                        Không có đề thi nào khớp bộ lọc.
                      </td>
                    </tr>
                  ) : (
                    filteredExams.map((exam) => (
                      <tr key={exam.id} className="hover:bg-[#FCF9F0]/70 dark:hover:bg-[#26221E]">
                        <td className="px-5 py-3.5 align-top">
                          <div className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{exam.title}</div>
                          {exam.slug && (
                            <div className="mt-0.5 font-mono text-[11px] text-[#57534E] dark:text-[#B5AEA4]">
                              {exam.slug}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <JlptBadge level={exam.jlptLevel} />
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                          <div>
                            {exam.sectionCount} phần · {exam.questionCount} câu hỏi
                          </div>
                          <div className="mt-0.5 text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                            {exam.attemptCount} lượt làm bài
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${
                              exam.isPublished
                                ? 'border-[#059669] bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'border-[#A8A29E] bg-[#F5F5F4] text-[#57534E] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#B5AEA4]'
                            }`}
                          >
                            {exam.isPublished ? 'Đã xuất bản' : 'Đang ẩn'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 align-top text-right">
                          <button
                            type="button"
                            disabled={toggleExamPublishMutation.isPending}
                            onClick={() =>
                              toggleExamPublishMutation.mutate({
                                id: exam.id,
                                isPublished: !exam.isPublished,
                              })
                            }
                            className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,border-color,opacity] duration-150 disabled:opacity-50 ${
                              exam.isPublished
                                ? 'border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                                : 'border-[#059669] bg-[#D1FAE5] text-[#065F46] hover:bg-[#A7F3D0] dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/70'
                            }`}
                          >
                            {exam.isPublished ? (
                              <>
                                <EyeOff className="h-3.5 w-3.5" />
                                Ẩn đề
                              </>
                            ) : (
                              <>
                                <Eye className="h-3.5 w-3.5" />
                                Xuất bản
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ======================================================
            TAB 4: BÀI ĐỌC
           ====================================================== */}
        {activeTab === 'readings' && (
          <section className="kf-card kf-shadow min-w-0 overflow-hidden">
            <div className="border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4 sm:p-5 dark:border-[#36302A] dark:bg-[#26221E]">
              <h2 className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                Kho Bài đọc &amp; Shadowing ({readingsQuery.data?.length ?? 0})
              </h2>
              <p className="text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
                Quản lý danh sách bài đọc tiếng Nhật đã phân tích Furigana. Hành động xóa yêu cầu xác nhận an toàn.
              </p>
            </div>

            <div className="kf-table-wrap min-w-0 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-[#EFE8D5] bg-[#FCF9F0] text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:border-[#36302A] dark:bg-[#231F1B] dark:text-[#B5AEA4]">
                  <tr>
                    <th className="px-5 py-3">Tiêu đề bài đọc</th>
                    <th className="px-4 py-3">Cấp độ &amp; Định dạng</th>
                    <th className="px-4 py-3">Số câu</th>
                    <th className="px-4 py-3">Ngày tạo</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8D5] dark:divide-[#36302A]">
                  {readingsQuery.isLoading ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#57534E] dark:text-[#B5AEA4]">
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Đang tải danh sách bài đọc...
                        </span>
                      </td>
                    </tr>
                  ) : (readingsQuery.data?.length ?? 0) === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#57534E] dark:text-[#B5AEA4]">
                        Chưa có bài đọc nào trong hệ thống.
                      </td>
                    </tr>
                  ) : (
                    readingsQuery.data!.map((article) => (
                      <tr key={article.id} className="hover:bg-[#FCF9F0]/70 dark:hover:bg-[#26221E]">
                        <td className="px-5 py-3.5 align-top">
                          <div className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{article.title}</div>
                          {article.titleVi && (
                            <div className="mt-0.5 text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
                              {article.titleVi}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <JlptBadge level={article.jlptLevel} />
                            <span className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                              {article.sourceType || article.contentFormat || 'article'}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                          {article.sentenceCount} câu
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                          {formatDateVi(article.createdAt)}
                        </td>
                        <td className="px-4 py-3.5 align-top text-right">
                          <button
                            type="button"
                            onClick={() => openDeleteConfirm(article)}
                            className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-lg border border-[#DC2626]/50 bg-white px-3 py-1.5 text-xs font-extrabold text-[#DC2626] transition-[background-color,color,border-color] duration-150 hover:bg-[#FEE2E2] dark:border-red-700/70 dark:bg-[#1D1A17] dark:text-red-400 dark:hover:bg-red-950/60"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Xóa
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {/* Safe Confirm Delete Dialog for Reading Article */}
      <dialog
        ref={deleteDialogRef}
        onClose={() => setDeletingReading(null)}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto max-h-[90dvh] w-full max-w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[6px_6px_0_#070605] dark:backdrop:bg-black/70"
      >
        <div className="sticky top-0 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FEE2E2] px-4 py-3.5 sm:px-5 sm:py-4 dark:border-[#5C5349] dark:bg-red-950/65">
          <div className="flex min-w-0 items-center gap-2 text-[#991B1B] dark:text-red-300">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <h2 className="truncate text-base font-extrabold">Xác nhận xóa bài đọc</h2>
          </div>
          <button
            type="button"
            onClick={() => deleteDialogRef.current?.close()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5">
          <p className="break-words text-sm leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
            Bạn có chắc chắn muốn xóa vĩnh viễn bài đọc{' '}
            <strong className="text-[#1E293B] dark:text-[#F3EFE6]">&ldquo;{deletingReading?.title}&rdquo;</strong>? Hành động này không thể hoàn tác.
          </p>

          <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={() => deleteDialogRef.current?.close()}
              className="kf-btn-outline inline-flex min-h-[44px] w-full items-center justify-center px-4 py-2 text-xs font-bold sm:min-h-0 sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!deletingReading || deleteReadingMutation.isPending}
              onClick={() => {
                if (deletingReading) {
                  deleteReadingMutation.mutate(deletingReading.id);
                }
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#DC2626] px-4 py-2 text-xs font-extrabold text-white shadow-[2px_2px_0_#1E293B] hover:bg-[#B91C1C] disabled:opacity-60 sm:min-h-0 sm:w-auto dark:border-red-700/80 dark:shadow-[2px_2px_0_#070605]"
            >
              {deleteReadingMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Xác nhận xóa
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

function AdminGate() {
  const { user } = useAuth();
  if (user?.role !== 'admin') {
    return <AdminForbiddenView />;
  }
  return <AdminCmsDashboard />;
}

export default function AdminPage() {
  return (
    <RequireAuth>
      <AdminGate />
    </RequireAuth>
  );
}
