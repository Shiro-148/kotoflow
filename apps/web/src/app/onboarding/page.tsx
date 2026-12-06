'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  Compass,
  Flame,
  Loader2,
  MessageCircle,
  Monitor,
  Moon,
  Palette,
  Save,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAssistant } from '@/components/assistant/assistant-provider';
import { MascotAvatar } from '@/components/assistant/mascot-art';
import { RequireAuth, useAuth } from '@/components/auth-provider';
import { useTheme, type ThemePreference } from '@/components/theme-provider';
import { jlptBadgeStyle } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError } from '@/lib/api';
import {
  getMascotDisplayName,
  MASCOT_PRESETS,
  normalizeAssistantConfig,
  resizeImageToMascotDataUrl,
} from '@/lib/assistant';
import type {
  AssistantConfig,
  AssistantPosition,
  AssistantSize,
  AssistantVisibility,
  FuriganaMode,
  JlptLevel,
} from '@/lib/types';

const JLPT_LEVELS: { level: JlptLevel; title: string; desc: string }[] = [
  { level: 'N5', title: 'Sơ cấp N5', desc: 'Kana, 800 từ cốt lõi, giao tiếp cơ bản' },
  { level: 'N4', title: 'Sơ trung cấp N4', desc: 'Thể khả năng, bị động, hội thoại đời sống' },
  { level: 'N3', title: 'Trung cấp N3', desc: '650 Kanji, đọc hiểu báo ngắn & phản xạ' },
  { level: 'N2', title: 'Trung cao cấp N2', desc: '1000 Kanji, công sở & kính ngữ Keigo' },
];

const FURIGANA_OPTIONS: { value: FuriganaMode; title: string; desc: string }[] = [
  {
    value: 'all',
    title: 'Luôn hiển thị (All)',
    desc: 'Hiện phiên âm Hiragana trên toàn bộ chữ Kanji — phù hợp khi mới bắt đầu.',
  },
  {
    value: 'above_level',
    title: 'Thông minh theo cấp độ (Khuyên dùng)',
    desc: 'Chỉ hiện Furigana cho các từ khó hơn trình độ hiện tại của bạn.',
  },
  {
    value: 'off',
    title: 'Ẩn hoàn toàn (Off)',
    desc: 'Luyện đọc mặt chữ Kanji trực tiếp như đề thi JLPT thực tế.',
  },
];

const XP_PRESETS = [30, 50, 80, 120];

const VISIBILITY_OPTIONS: { value: AssistantVisibility; title: string; desc: string }[] = [
  {
    value: 'all',
    title: 'Tất cả các trang học',
    desc: 'Luôn sẵn sàng trên Dashboard, Lộ trình, Từ điển, Đọc và Phòng thi thử.',
  },
  {
    value: 'study_only',
    title: 'Chỉ khi luyện đề & bài học',
    desc: 'Chỉ hiện trong Bài học, Đọc & Shadowing và Phòng thi thử để giữ Dashboard gọn gàng.',
  },
];

const SIZE_OPTIONS: { value: AssistantSize; label: string; hint: string }[] = [
  { value: 'sm', label: 'Nhỏ', hint: '56px · Gọn gàng' },
  { value: 'md', label: 'Vừa', hint: '68px · Nổi bật' },
];

const POSITION_OPTIONS: { value: AssistantPosition; label: string }[] = [
  { value: 'right', label: 'Góc phải' },
  { value: 'left', label: 'Góc trái' },
];

function OnboardingContent() {
  const { user, updateSettings, refreshUser } = useAuth();
  const { config: assistantConfig, updateConfig, openChat } = useAssistant();
  const {
    preference: themePreference,
    systemTheme,
    mounted: themeMounted,
    setPreference: setThemePreference,
  } = useTheme();
  const router = useRouter();
  const { isComposing, imeProps, isEventComposing } = useImeGuard();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [currentLevel, setCurrentLevel] = useState<JlptLevel>(
    user?.currentLevel || 'N5',
  );
  const [targetLevel, setTargetLevel] = useState<JlptLevel>(user?.targetLevel || 'N4');
  const [dailyNewCards, setDailyNewCards] = useState<number>(user?.dailyNewCards ?? 15);
  const [dailyXpGoal, setDailyXpGoal] = useState<number>(user?.dailyXpGoal ?? 50);
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>(
    user?.furiganaMode || 'above_level',
  );
  const [nicknameDraft, setNicknameDraft] = useState<string>(assistantConfig.nickname || '');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [savingAssistant, setSavingAssistant] = useState(false);
  const [assistantSavedMsg, setAssistantSavedMsg] = useState<string | null>(null);
  const [buddyExpanded, setBuddyExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const hydratedUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (user && hydratedUserIdRef.current !== user.id) {
      hydratedUserIdRef.current = user.id;
      setDisplayName(user.displayName || '');
      setCurrentLevel(user.currentLevel || 'N5');
      setTargetLevel(user.targetLevel || 'N4');
      setDailyNewCards(user.dailyNewCards ?? 15);
      setDailyXpGoal(user.dailyXpGoal ?? 50);
      setFuriganaMode(user.furiganaMode || 'above_level');
    }
  }, [user]);

  useEffect(() => {
    setNicknameDraft(assistantConfig.nickname || '');
  }, [assistantConfig.nickname]);

  // Ensure direct links to /onboarding#ai-buddy scroll smoothly after RequireAuth mounts
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.hash !== '#ai-buddy') return;
    const raf = window.requestAnimationFrame(() => {
      const target = document.getElementById('ai-buddy');
      if (!target) return;
      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  function buildFinalAssistantConfig(): AssistantConfig {
    return normalizeAssistantConfig({
      ...assistantConfig,
      nickname: nicknameDraft.trim().slice(0, 30),
    });
  }

  function applyAssistantPatch(patch: Partial<AssistantConfig>) {
    setAssistantSavedMsg(null);
    setAvatarError(null);
    void updateConfig(patch, { syncServer: false });
  }

  async function handleAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarError(null);
    setAssistantSavedMsg(null);
    setUploadingAvatar(true);
    try {
      const dataUrl = await resizeImageToMascotDataUrl(file);
      void updateConfig(
        { mascot: 'custom', customAvatarDataUrl: dataUrl },
        { syncServer: false },
      );
    } catch (err) {
      setAvatarError(
        err instanceof Error
          ? err.message
          : 'Không thể xử lý ảnh. Hãy chọn ảnh PNG, JPG, WEBP hoặc GIF dưới 4MB.',
      );
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  }

  function handleClearCustomAvatar() {
    setAvatarError(null);
    setAssistantSavedMsg(null);
    void updateConfig(
      {
        customAvatarDataUrl: null,
        mascot: assistantConfig.mascot === 'custom' ? 'shiba' : assistantConfig.mascot,
      },
      { syncServer: false },
    );
  }

  async function handleSaveAssistantOnly() {
    if (isComposing || savingAssistant) return;
    setError(null);
    setAssistantSavedMsg(null);
    setSavingAssistant(true);
    try {
      const finalAssistant = buildFinalAssistantConfig();
      void updateConfig(finalAssistant, { syncServer: false });
      await updateSettings({ assistantConfig: finalAssistant });
      setAssistantSavedMsg('Đã lưu cấu hình Trợ lý AI vào tài khoản!');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Không thể lưu cấu hình trợ lý lúc này. Vui lòng thử lại.',
      );
    } finally {
      setSavingAssistant(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (isComposing) return;
    setError(null);
    setSavedMsg(null);
    setAssistantSavedMsg(null);
    setSaving(true);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone ||
        user?.timezone ||
        'Asia/Ho_Chi_Minh';
      const finalAssistant = buildFinalAssistantConfig();
      void updateConfig(finalAssistant, { syncServer: false });
      await updateSettings({
        displayName: displayName.trim() || undefined,
        currentLevel,
        targetLevel,
        dailyNewCards,
        dailyXpGoal,
        furiganaMode,
        timezone: tz,
        assistantConfig: finalAssistant,
      });
      await refreshUser();
      setSavedMsg('Đã lưu lộ trình & cài đặt trợ lý AI! Đang chuyển tới Dashboard...');
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
      redirectTimerRef.current = setTimeout(() => {
        router.push('/dashboard');
      }, 600);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể lưu cài đặt. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  }

  const previewConfig: AssistantConfig = {
    ...assistantConfig,
    nickname: nicknameDraft.trim(),
  };
  const previewDisplayName = getMascotDisplayName(previewConfig);

  const themeOptions: {
    value: ThemePreference;
    title: string;
    desc: string;
    icon: typeof Monitor;
  }[] = [
    {
      value: 'system',
      title: themeMounted
        ? `Theo hệ thống (${systemTheme === 'dark' ? 'Đang tối' : 'Đang sáng'})`
        : 'Theo hệ thống',
      desc: 'Tự động đồng bộ theo giao diện thiết bị của bạn.',
      icon: Monitor,
    },
    {
      value: 'light',
      title: 'Chế độ sáng',
      desc: 'Nền giấy Washi ấm mắt, tương phản rõ cho ban ngày.',
      icon: Sun,
    },
    {
      value: 'dark',
      title: 'Chế độ tối',
      desc: 'Nền mực Sumi & Gold dịu mắt khi ôn tập ban đêm.',
      icon: Moon,
    },
  ];

  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto max-w-4xl px-4 pt-6 pb-24 sm:px-6 sm:pt-8 lg:pb-16">
        <div className="mb-6">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FBF2D5] px-3 py-1 text-xs font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]">
            <Compass className="h-3.5 w-3.5" />
            Cá nhân hóa lộ trình KotoFlow
          </span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
            Thiết lập mục tiêu JLPT &amp; nhịp học mỗi ngày
          </h1>
          <p className="mt-1.5 text-sm text-[#57534E] dark:text-[#B5AEA4]">
            Thuật toán FSRS-5 và chế độ Furigana thông minh sẽ tự điều chỉnh theo cấu hình này.
          </p>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-3 text-sm font-semibold text-[#991B1B] dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-200">
            {error}
          </div>
        )}
        {savedMsg && (
          <div className="mb-5 rounded-xl border-[1.5px] border-[#059669] bg-[#D1FAE5] px-4 py-3 text-sm font-bold text-[#065F46] dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300">
            {savedMsg}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-5 sm:space-y-6">
          {/* Display Name */}
          <section className="kf-card kf-shadow p-4 sm:p-6">
            <h2 className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">1. Thông tin hiển thị</h2>
            <div className="mt-3 max-w-md">
              <label htmlFor="displayName" className="mb-1.5 block text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                Tên gọi trên Dashboard
              </label>
              <input
                id="displayName"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && isEventComposing(e)) e.preventDefault();
                }}
                {...imeProps}
                placeholder="VD: Minh Anh"
                className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-2.5 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#141210]"
              />
            </div>
          </section>

          {/* Current & Target JLPT */}
          <section className="kf-card kf-shadow p-4 sm:p-6">
            <h2 className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              2. Trình độ hiện tại &amp; Mục tiêu JLPT
            </h2>

            <div className="mt-4">
              <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                Trình độ hiện tại của bạn
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {JLPT_LEVELS.map((item) => {
                  const selected = currentLevel === item.level;
                  return (
                    <button
                      key={`cur-${item.level}`}
                      type="button"
                      onClick={() => setCurrentLevel(item.level)}
                      className={`min-h-[44px] min-w-0 rounded-2xl border-[1.5px] p-4 text-left transition-[background-color,border-color,box-shadow] duration-150 ${
                        selected
                          ? 'border-[#1E293B] bg-[#FBF2D5] shadow-[3px_3px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[3px_3px_0_#070605]'
                          : 'border-[#E7E0CC] bg-white hover:border-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-[#5C5349]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${jlptBadgeStyle(item.level)}`}
                        >
                          {item.level}
                        </span>
                        {selected && <Check className="h-4 w-4 shrink-0 stroke-[2.5] text-[#1E293B] dark:text-[#FACC15]" />}
                      </div>
                      <div className="mt-2.5 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                        {item.title}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">{item.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 border-t border-[#EFE8D5] pt-5 dark:border-[#36302A]">
              <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                Mục tiêu muốn chinh phục
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {JLPT_LEVELS.map((item) => {
                  const selected = targetLevel === item.level;
                  return (
                    <button
                      key={`tgt-${item.level}`}
                      type="button"
                      onClick={() => setTargetLevel(item.level)}
                      className={`min-h-[44px] min-w-0 rounded-2xl border-[1.5px] p-4 text-left transition-[background-color,border-color,box-shadow] duration-150 ${
                        selected
                          ? 'border-[#1E293B] bg-[#FACC15]/40 shadow-[3px_3px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#FACC15]/20 dark:shadow-[3px_3px_0_#070605]'
                          : 'border-[#E7E0CC] bg-white hover:border-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-[#5C5349]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${jlptBadgeStyle(item.level)}`}
                        >
                          Mục tiêu {item.level}
                        </span>
                        {selected && <Check className="h-4 w-4 shrink-0 stroke-[2.5] text-[#1E293B] dark:text-[#FACC15]" />}
                      </div>
                      <div className="mt-2.5 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                        {item.title}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Daily New Cards & XP Goal */}
          <section className="kf-card kf-shadow p-4 sm:p-6">
            <h2 className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              3. Nhịp học &amp; Khối lượng FSRS mỗi ngày
            </h2>
            <div className="mt-4 grid gap-4 sm:gap-6 md:grid-cols-2">
              <div className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-4 dark:border-[#5C5349] dark:bg-[#26221E]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="dailyNewCards" className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    Số thẻ FSRS mới / ngày
                  </label>
                  <span className="shrink-0 rounded-lg border-[1.5px] border-[#1E293B] bg-[#FACC15] px-2.5 py-0.5 text-sm font-extrabold text-[#1E293B] dark:border-[#5C5349]">
                    {dailyNewCards} thẻ
                  </span>
                </div>
                <input
                  id="dailyNewCards"
                  type="range"
                  min={5}
                  max={50}
                  step={5}
                  value={dailyNewCards}
                  onChange={(e) => setDailyNewCards(Number(e.target.value))}
                  className="mt-4 w-full accent-[#1E293B] dark:accent-[#FACC15]"
                />
                <div className="mt-1 flex justify-between gap-1 text-[10px] font-semibold text-[#57534E] sm:text-[11px] dark:text-[#B5AEA4]">
                  <span>5 thẻ (Nhẹ)</span>
                  <span>15–20 (Chuẩn)</span>
                  <span>50 thẻ (Cấp tốc)</span>
                </div>
              </div>

              <div className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-4 dark:border-[#5C5349] dark:bg-[#26221E]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    <Flame className="h-4 w-4 shrink-0 text-[#DC2626] dark:text-red-400" />
                    Mục tiêu XP mỗi ngày
                  </span>
                  <span className="shrink-0 rounded-lg border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-2.5 py-0.5 text-sm font-extrabold text-[#065F46] dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {dailyXpGoal} XP
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 min-[380px]:grid-cols-4">
                  {XP_PRESETS.map((xp) => (
                    <button
                      key={xp}
                      type="button"
                      onClick={() => setDailyXpGoal(xp)}
                      className={`min-h-[44px] rounded-xl border-[1.5px] py-2 text-xs font-extrabold transition-[background-color,color,border-color] duration-150 ${
                        dailyXpGoal === xp
                          ? 'border-[#1E293B] bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                          : 'border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                      }`}
                    >
                      {xp} XP
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Furigana Mode */}
          <section className="kf-card kf-shadow p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                4. Chế độ hiển thị Furigana (&lt;ruby&gt;)
              </h2>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#92400E] dark:text-[#FACC15]">
                <Sparkles className="h-3.5 w-3.5" />
                Xem trước trực tiếp
              </span>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-3">
              {FURIGANA_OPTIONS.map((opt) => {
                const selected = furiganaMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFuriganaMode(opt.value)}
                    className={`min-h-[44px] min-w-0 rounded-2xl border-[1.5px] p-4 text-left transition-[background-color,border-color,box-shadow] duration-150 ${
                      selected
                        ? 'border-[#1E293B] bg-[#FBF2D5] shadow-[3px_3px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[3px_3px_0_#070605]'
                        : 'border-[#E7E0CC] bg-white hover:border-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-[#5C5349]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{opt.title}</span>
                      {selected && <Check className="h-4 w-4 shrink-0 text-[#1E293B] dark:text-[#FACC15]" />}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Live Furigana Preview */}
            <div className="jp-furigana mt-4 break-words rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-3 text-sm sm:px-4 sm:text-base dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]">
              <span className="mr-2 text-xs font-bold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                Mẫu hiển thị:
              </span>
              {furiganaMode === 'all' && (
                <span>
                  <ruby>毎日<rt>まいにち</rt></ruby>
                  <ruby>図書館<rt>としょかん</rt></ruby>で
                  <ruby>日本語<rt>にほんご</rt></ruby>を
                  <ruby>勉強<rt>べんきょう</rt></ruby>します。
                </span>
              )}
              {furiganaMode === 'above_level' && (
                <span>
                  毎日<ruby>図書館<rt>としょかん</rt></ruby>で日本語を
                  <ruby>勉強<rt>べんきょう</rt></ruby>します。
                </span>
              )}
              {furiganaMode === 'off' && <span>毎日図書館で日本語を勉強します。</span>}
            </div>
          </section>

          {/* 5. Floating AI Study Buddy Customization */}
          <section
            id="ai-buddy"
            className="kf-card kf-shadow scroll-mt-24 p-4 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    <Bot className="h-4.5 w-4.5 shrink-0 text-[#92400E] dark:text-[#FACC15]" />
                    <span>5. Trợ lý học tập nổi (AI Buddy)</span>
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#1E293B] bg-[#FBF2D5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]">
                    <Sparkles className="h-3 w-3 shrink-0" />
                    Xem trước trực tiếp ở góc màn hình
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                  Nhân vật đồng hành luôn sẵn sàng giải đáp ngữ pháp, từ vựng và gợi ý thông minh
                  (chống lộ đáp án) khi bạn học hoặc luyện đề JLPT.
                </p>
              </div>

              {/* Master ON / OFF Switch */}
              <div className="flex items-center gap-2.5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3 py-2 dark:border-[#5C5349] dark:bg-[#26221E]">
                <span className="text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  {assistantConfig.enabled ? 'Đang bật' : 'Đang tắt'}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={assistantConfig.enabled}
                  aria-label="Bật hoặc tắt Trợ lý học tập nổi"
                  onClick={() => applyAssistantPatch({ enabled: !assistantConfig.enabled })}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-[1.5px] border-[#1E293B] transition-colors duration-150 dark:border-[#5C5349] ${
                    assistantConfig.enabled ? 'bg-[#FACC15]' : 'bg-[#E7E0CC] dark:bg-[#36302A]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-block h-4 w-4 rounded-full border border-[#1E293B] bg-white shadow-[1px_1px_0_#1E293B] transition-transform duration-150 dark:border-[#141210] dark:bg-[#F3EFE6] dark:shadow-[1px_1px_0_#070605] ${
                      assistantConfig.enabled ? 'translate-x-[21px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>
            </div>

            {assistantSavedMsg && (
              <div
                role="status"
                className="mt-4 rounded-xl border-[1.5px] border-[#059669] bg-[#D1FAE5] px-3.5 py-2.5 text-xs font-extrabold text-[#065F46] dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                {assistantSavedMsg}
              </div>
            )}

            {avatarError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B] dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-200"
              >
                {avatarError}
              </div>
            )}

            {/* Live Active Mascot Preview Bar */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5]/75 px-4 py-3 dark:border-[#5C5349] dark:bg-[#2D2516]">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-white shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:shadow-[2px_2px_0_#070605]">
                  <MascotAvatar
                    mascot={assistantConfig.mascot}
                    customAvatarDataUrl={assistantConfig.customAvatarDataUrl}
                    mood="happy"
                    size="sm"
                  />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    {previewDisplayName}
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                    {assistantConfig.enabled
                      ? assistantConfig.visibility === 'study_only'
                        ? `Chỉ hiện ở trang học & luyện đề · ${assistantConfig.position === 'left' ? 'Góc trái' : 'Góc phải'} · Cỡ ${assistantConfig.size === 'sm' ? 'Nhỏ' : 'Vừa'}`
                        : `Đang hiện ở ${assistantConfig.position === 'left' ? 'góc trái' : 'góc phải'} · Cỡ ${assistantConfig.size === 'sm' ? 'Nhỏ' : 'Vừa'}`
                      : 'Trợ lý đang tắt — gạt công tắc để hiển thị ở góc màn hình'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {assistantConfig.enabled && (
                  <button
                    type="button"
                    data-assistant-trigger="true"
                    onClick={() => openChat()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[background-color,transform] duration-150 hover:bg-[#FEF9E7] active:translate-y-0.5 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605] dark:hover:bg-[#2F2A24]"
                  >
                    <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>Thử chat</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingAssistant}
                  onClick={() => void handleSaveAssistantOnly()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-3.5 py-1.5 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[background-color,transform,opacity] duration-150 hover:bg-[#FDE047] active:translate-y-0.5 disabled:opacity-60 dark:border-[#5C5349] dark:shadow-[2px_2px_0_#070605]"
                >
                  {savingAssistant ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{savingAssistant ? 'Đang lưu...' : 'Lưu ngay'}</span>
                </button>
                <button
                  type="button"
                  aria-expanded={buddyExpanded}
                  aria-controls="ai-buddy-details"
                  onClick={() => setBuddyExpanded((prev) => !prev)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#1E293B] px-3.5 py-1.5 text-xs font-extrabold text-white shadow-[2px_2px_0_#FACC15] transition-[background-color,transform] duration-150 hover:bg-[#334155] active:translate-y-0.5 dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210] dark:hover:bg-white"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span>{buddyExpanded ? 'Thu gọn' : 'Tùy chỉnh đầy đủ'}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                      buddyExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>
            </div>

            {buddyExpanded && (
              <div id="ai-buddy-details" className="kf-fade-rise mt-5 space-y-5">
                {/* Mascot Selection Grid (5 Presets + 6th Custom Upload Card) */}
                <div>
                  <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                    Chọn nhân vật Mascot hoặc tải ảnh riêng
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {MASCOT_PRESETS.map((preset) => {
                      const selected = assistantConfig.mascot === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyAssistantPatch({ mascot: preset.id })}
                          aria-pressed={selected}
                          className={`group flex min-w-0 flex-col items-start rounded-2xl border-[1.5px] p-3 text-left transition-[background-color,border-color,box-shadow] duration-150 ${
                            selected
                              ? 'border-[#1E293B] bg-[#FBF2D5] shadow-[3px_3px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[3px_3px_0_#070605]'
                              : 'border-[#E7E0CC] bg-white hover:border-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-[#5C5349]'
                          }`}
                        >
                          <div className="flex w-full items-start justify-between gap-2">
                            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-[#E7E0CC] bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#1D1A17]">
                              <MascotAvatar
                                mascot={preset.id}
                                mood={selected ? 'happy' : 'idle'}
                                size="sm"
                              />
                            </div>
                            {selected && (
                              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#141210]">
                                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                              </span>
                            )}
                          </div>
                          <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
                            <span className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{preset.name}</span>
                            {preset.jpName && (
                              <span className="text-[11px] font-bold text-[#92400E] dark:text-[#FACC15]">
                                {preset.jpName}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                            {preset.description}
                          </p>
                        </button>
                      );
                    })}

                    {/* 6th Card: Custom User Image Upload */}
                    <div
                      className={`flex min-w-0 flex-col justify-between rounded-2xl border-[1.5px] p-3 transition-[background-color,border-color,box-shadow] duration-150 ${
                        assistantConfig.mascot === 'custom'
                          ? 'border-[#1E293B] bg-[#FBF2D5] shadow-[3px_3px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[3px_3px_0_#070605]'
                          : 'border-dashed border-[#1E293B]/45 bg-[#FCF9F0] hover:border-[#1E293B] dark:border-[#5C5349]/75 dark:bg-[#26221E] dark:hover:border-[#FACC15]'
                      }`}
                    >
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={(e) => void handleAvatarFileChange(e)}
                        className="hidden"
                      />

                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (assistantConfig.customAvatarDataUrl) {
                                applyAssistantPatch({ mascot: 'custom' });
                              } else {
                                avatarInputRef.current?.click();
                              }
                            }}
                            className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#1E293B]/30 bg-white text-[#57534E] transition-colors duration-150 hover:border-[#1E293B] hover:text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#B5AEA4] dark:hover:border-[#FACC15] dark:hover:text-[#F3EFE6]"
                            aria-label="Chọn hoặc tải ảnh riêng cho trợ lý"
                          >
                            {uploadingAvatar ? (
                              <Loader2 className="h-5 w-5 animate-spin text-[#1E293B] dark:text-[#FACC15]" />
                            ) : assistantConfig.customAvatarDataUrl ? (
                              <MascotAvatar
                                mascot="custom"
                                customAvatarDataUrl={assistantConfig.customAvatarDataUrl}
                                size="sm"
                              />
                            ) : (
                              <Upload className="h-5 w-5" />
                            )}
                          </button>

                          {assistantConfig.mascot === 'custom' && (
                            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#141210]">
                              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                            </span>
                          )}
                        </div>

                        <div className="mt-2 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                          Ảnh riêng của bạn
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                          Tải ảnh PNG/JPG/WEBP/GIF (tối đa 4MB) để làm nhân vật trợ lý nổi.
                        </p>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={uploadingAvatar}
                          onClick={() => avatarInputRef.current?.click()}
                          className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg border-[1.25px] border-[#1E293B] bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] transition-colors duration-150 hover:bg-[#FEF9E7] disabled:opacity-60 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
                        >
                          <Upload className="h-3 w-3 shrink-0" />
                          <span>
                            {uploadingAvatar
                              ? 'Đang xử lý...'
                              : assistantConfig.customAvatarDataUrl
                                ? 'Đổi ảnh'
                                : 'Tải ảnh lên'}
                          </span>
                        </button>

                        {assistantConfig.customAvatarDataUrl && (
                          <button
                            type="button"
                            onClick={handleClearCustomAvatar}
                            className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border-[1.25px] border-[#DC2626] bg-[#FEE2E2] px-2.5 py-1 text-[11px] font-extrabold text-[#991B1B] transition-colors duration-150 hover:bg-[#FECACA] dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-300 dark:hover:bg-red-900/70"
                          >
                            <Trash2 className="h-3 w-3 shrink-0" />
                            <span>Xóa ảnh</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Nickname, Visibility, Size & Position Controls */}
                <div className="grid gap-4 border-t border-[#EFE8D5] pt-5 md:grid-cols-2 dark:border-[#36302A]">
                  {/* Custom Nickname (IME-safe) */}
                  <div className="min-w-0 rounded-2xl border-[1.5px] border-[#E7E0CC] bg-[#FCF9F0] p-4 dark:border-[#36302A] dark:bg-[#26221E]">
                    <label
                      htmlFor="assistantNickname"
                      className="block text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]"
                    >
                      Tên gọi tùy chỉnh (không bắt buộc)
                    </label>
                    <input
                      id="assistantNickname"
                      type="text"
                      maxLength={30}
                      value={nicknameDraft}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setNicknameDraft(nextVal);
                        setAssistantSavedMsg(null);
                      }}
                      onBlur={() => {
                        const trimmed = nicknameDraft.trim().slice(0, 30);
                        if (trimmed !== (assistantConfig.nickname || '')) {
                          applyAssistantPatch({ nickname: trimmed });
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && isEventComposing(e)) e.preventDefault();
                      }}
                      {...imeProps}
                      placeholder="VD: Sensei, Bơ, Mochi..."
                      className="mt-2 min-h-[42px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2 text-sm font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
                    />
                    <p className="mt-1.5 text-[11px] font-medium text-[#57534E] dark:text-[#B5AEA4]">
                      Để trống để dùng tên mặc định của nhân vật ({nicknameDraft.length}/30 ký tự).
                    </p>
                  </div>

                  {/* Size & Corner Position */}
                  <div className="min-w-0 space-y-3 rounded-2xl border-[1.5px] border-[#E7E0CC] bg-[#FCF9F0] p-4 dark:border-[#36302A] dark:bg-[#26221E]">
                    <div>
                      <span className="block text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                        Kích thước nhân vật
                      </span>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        {SIZE_OPTIONS.map((opt) => {
                          const active = assistantConfig.size === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() => applyAssistantPatch({ size: opt.value })}
                              className={`min-h-[42px] rounded-xl border-[1.5px] px-3 py-1.5 text-left transition-[background-color,color,border-color] duration-150 ${
                                active
                                  ? 'border-[#1E293B] bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                                  : 'border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                              }`}
                            >
                              <div className="text-xs font-extrabold">{opt.label}</div>
                              <div
                                className={`text-[10px] font-semibold ${
                                  active ? 'text-[#FDE68A] dark:text-[#57534E]' : 'text-[#57534E] dark:text-[#B5AEA4]'
                                }`}
                              >
                                {opt.hint}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <span className="block text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                        Vị trí góc màn hình
                      </span>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        {POSITION_OPTIONS.map((opt) => {
                          const active = assistantConfig.position === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() => applyAssistantPatch({ position: opt.value })}
                              className={`min-h-[40px] rounded-xl border-[1.5px] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,border-color] duration-150 ${
                                active
                                  ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:shadow-[2px_2px_0_#070605]'
                                  : 'border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Visibility Scope */}
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                    Phạm vi hiển thị
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {VISIBILITY_OPTIONS.map((opt) => {
                      const selected = assistantConfig.visibility === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => applyAssistantPatch({ visibility: opt.value })}
                          className={`min-h-[44px] min-w-0 rounded-2xl border-[1.5px] p-3.5 text-left transition-[background-color,border-color,box-shadow] duration-150 ${
                            selected
                              ? 'border-[#1E293B] bg-[#FBF2D5] shadow-[3px_3px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[3px_3px_0_#070605]'
                              : 'border-[#E7E0CC] bg-white hover:border-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-[#5C5349]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{opt.title}</span>
                            {selected && <Check className="h-4 w-4 shrink-0 text-[#1E293B] dark:text-[#FACC15]" />}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end border-t border-[#EFE8D5] pt-3 dark:border-[#36302A]">
                  <button
                    type="button"
                    onClick={() => setBuddyExpanded(false)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3 py-1 text-xs font-bold text-[#57534E] transition-colors duration-150 hover:border-[#1E293B] hover:text-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:border-[#5C5349] dark:hover:text-[#F3EFE6]"
                  >
                    <ChevronDown className="h-3.5 w-3.5 rotate-180" />
                    <span>Thu gọn tùy chỉnh</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 6. Theme / Appearance Selector */}
          <section id="appearance" className="kf-card kf-shadow scroll-mt-24 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                <Palette className="h-4.5 w-4.5 shrink-0 text-[#92400E] dark:text-[#FACC15]" />
                <span>6. Giao diện (Sáng / Tối)</span>
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#1E293B]/25 bg-[#FBF2D5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]">
                Áp dụng ngay lập tức
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
              Chọn chế độ sáng Washi, chế độ tối Sumi &amp; Gold dịu mắt hoặc tự động đồng bộ theo hệ thống.
            </p>

            <div
              role="group"
              aria-label="Chọn giao diện sáng hoặc tối"
              className="mt-4 grid gap-3 sm:grid-cols-3"
            >
              {themeOptions.map((opt) => {
                const Icon = opt.icon;
                const selected = themeMounted && themePreference === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setThemePreference(opt.value)}
                    className={`min-h-[44px] min-w-0 cursor-pointer rounded-2xl border-[1.5px] p-4 text-left transition-[background-color,border-color,box-shadow] duration-150 ${
                      selected
                        ? 'border-[#1E293B] bg-[#FBF2D5] shadow-[3px_3px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[3px_3px_0_#070605]'
                        : 'border-[#E7E0CC] bg-white hover:border-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#1E293B]/20 bg-[#FCF9F0] text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#FACC15]">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      {selected && (
                        <Check className="h-4 w-4 shrink-0 stroke-[2.5] text-[#1E293B] dark:text-[#FACC15]" />
                      )}
                    </div>
                    <div className="mt-2.5 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                      {opt.title}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="kf-btn-outline inline-flex min-h-[44px] w-full items-center justify-center px-5 py-2.5 text-sm font-bold sm:w-auto"
            >
              Để sau
            </button>
            <button
              type="submit"
              disabled={saving}
              className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-6 py-2.5 text-sm font-extrabold disabled:opacity-60 sm:w-auto"
            >
              <Save className="h-4 w-4 shrink-0" />
              {saving ? 'Đang lưu cài đặt...' : 'Lưu lộ trình & Bắt đầu học'}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <RequireAuth>
      <OnboardingContent />
    </RequireAuth>
  );
}
