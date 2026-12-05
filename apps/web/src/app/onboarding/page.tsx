'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Check, Compass, Flame, Save, Sparkles } from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { RequireAuth, useAuth } from '@/components/auth-provider';
import { jlptBadgeStyle } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError } from '@/lib/api';
import type { FuriganaMode, JlptLevel } from '@/lib/types';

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

function OnboardingContent() {
  const { user, updateSettings, refreshUser } = useAuth();
  const router = useRouter();
  const { isComposing, imeProps, isEventComposing } = useImeGuard();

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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName || '');
      setCurrentLevel(user.currentLevel || 'N5');
      setTargetLevel(user.targetLevel || 'N4');
      setDailyNewCards(user.dailyNewCards ?? 15);
      setDailyXpGoal(user.dailyXpGoal ?? 50);
      setFuriganaMode(user.furiganaMode || 'above_level');
    }
  }, [user]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (isComposing) return;
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone ||
        user?.timezone ||
        'Asia/Ho_Chi_Minh';
      await updateSettings({
        displayName: displayName.trim() || undefined,
        currentLevel,
        targetLevel,
        dailyNewCards,
        dailyXpGoal,
        furiganaMode,
        timezone: tz,
      });
      await refreshUser();
      setSavedMsg('Đã lưu lộ trình cá nhân hóa! Đang chuyển tới Dashboard...');
      setTimeout(() => router.push('/dashboard'), 600);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể lưu cài đặt. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FBF2D5] px-3 py-1 text-xs font-extrabold text-[#92400E]">
            <Compass className="h-3.5 w-3.5" />
            Cá nhân hóa lộ trình KotoFlow
          </span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
            Thiết lập mục tiêu JLPT &amp; nhịp học mỗi ngày
          </h1>
          <p className="mt-1.5 text-sm text-[#57534E]">
            Thuật toán FSRS-5 và chế độ Furigana thông minh sẽ tự điều chỉnh theo cấu hình này.
          </p>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-3 text-sm font-semibold text-[#991B1B]">
            {error}
          </div>
        )}
        {savedMsg && (
          <div className="mb-5 rounded-xl border-[1.5px] border-[#059669] bg-[#D1FAE5] px-4 py-3 text-sm font-bold text-[#065F46]">
            {savedMsg}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-5 sm:space-y-6">
          {/* Display Name */}
          <section className="kf-card kf-shadow p-4 sm:p-6">
            <h2 className="text-base font-extrabold text-[#1E293B]">1. Thông tin hiển thị</h2>
            <div className="mt-3 max-w-md">
              <label htmlFor="displayName" className="mb-1.5 block text-xs font-bold text-[#57534E]">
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
                className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-2.5 text-base font-semibold text-[#1E293B] outline-none focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
              />
            </div>
          </section>

          {/* Current & Target JLPT */}
          <section className="kf-card kf-shadow p-4 sm:p-6">
            <h2 className="text-base font-extrabold text-[#1E293B]">
              2. Trình độ hiện tại &amp; Mục tiêu JLPT
            </h2>

            <div className="mt-4">
              <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#57534E]">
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
                      className={`min-h-[44px] min-w-0 rounded-2xl border-[1.5px] p-4 text-left transition ${
                        selected
                          ? 'border-[#1E293B] bg-[#FBF2D5] shadow-[3px_3px_0_#1E293B]'
                          : 'border-[#E7E0CC] bg-white hover:border-[#1E293B]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${jlptBadgeStyle(item.level)}`}
                        >
                          {item.level}
                        </span>
                        {selected && <Check className="h-4 w-4 shrink-0 stroke-[2.5] text-[#1E293B]" />}
                      </div>
                      <div className="mt-2.5 text-sm font-extrabold text-[#1E293B]">
                        {item.title}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#57534E]">{item.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 border-t border-[#EFE8D5] pt-5">
              <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#57534E]">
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
                      className={`min-h-[44px] min-w-0 rounded-2xl border-[1.5px] p-4 text-left transition ${
                        selected
                          ? 'border-[#1E293B] bg-[#FACC15]/40 shadow-[3px_3px_0_#1E293B]'
                          : 'border-[#E7E0CC] bg-white hover:border-[#1E293B]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${jlptBadgeStyle(item.level)}`}
                        >
                          Mục tiêu {item.level}
                        </span>
                        {selected && <Check className="h-4 w-4 shrink-0 stroke-[2.5] text-[#1E293B]" />}
                      </div>
                      <div className="mt-2.5 text-sm font-extrabold text-[#1E293B]">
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
            <h2 className="text-base font-extrabold text-[#1E293B]">
              3. Nhịp học &amp; Khối lượng FSRS mỗi ngày
            </h2>
            <div className="mt-4 grid gap-4 sm:gap-6 md:grid-cols-2">
              <div className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="dailyNewCards" className="text-sm font-extrabold text-[#1E293B]">
                    Số thẻ FSRS mới / ngày
                  </label>
                  <span className="shrink-0 rounded-lg border-[1.5px] border-[#1E293B] bg-[#FACC15] px-2.5 py-0.5 text-sm font-extrabold">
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
                  className="mt-4 w-full accent-[#1E293B]"
                />
                <div className="mt-1 flex justify-between gap-1 text-[10px] font-semibold text-[#57534E] sm:text-[11px]">
                  <span>5 thẻ (Nhẹ)</span>
                  <span>15–20 (Chuẩn)</span>
                  <span>50 thẻ (Cấp tốc)</span>
                </div>
              </div>

              <div className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-extrabold text-[#1E293B]">
                    <Flame className="h-4 w-4 shrink-0 text-[#DC2626]" />
                    Mục tiêu XP mỗi ngày
                  </span>
                  <span className="shrink-0 rounded-lg border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-2.5 py-0.5 text-sm font-extrabold text-[#065F46]">
                    {dailyXpGoal} XP
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 min-[380px]:grid-cols-4">
                  {XP_PRESETS.map((xp) => (
                    <button
                      key={xp}
                      type="button"
                      onClick={() => setDailyXpGoal(xp)}
                      className={`min-h-[44px] rounded-xl border-[1.5px] py-2 text-xs font-extrabold transition ${
                        dailyXpGoal === xp
                          ? 'border-[#1E293B] bg-[#1E293B] text-white'
                          : 'border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FBF2D5]'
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
              <h2 className="text-base font-extrabold text-[#1E293B]">
                4. Chế độ hiển thị Furigana (&lt;ruby&gt;)
              </h2>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#92400E]">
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
                    className={`min-h-[44px] min-w-0 rounded-2xl border-[1.5px] p-4 text-left transition ${
                      selected
                        ? 'border-[#1E293B] bg-[#FBF2D5] shadow-[3px_3px_0_#1E293B]'
                        : 'border-[#E7E0CC] bg-white hover:border-[#1E293B]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-[#1E293B]">{opt.title}</span>
                      {selected && <Check className="h-4 w-4 shrink-0 text-[#1E293B]" />}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Live Furigana Preview */}
            <div className="jp-furigana mt-4 break-words rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-3 text-sm sm:px-4 sm:text-base">
              <span className="mr-2 text-xs font-bold uppercase tracking-wider text-[#57534E]">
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
