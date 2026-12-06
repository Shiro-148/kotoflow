export default function DictionaryLoading() {
  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main
        className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8"
        aria-busy="true"
        aria-label="Đang tải từ điển và Kanji"
      >
        {/* Header & Search Panel */}
        <div className="mb-6 h-48 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-[#FBF2D5]/80 p-5 sm:p-6 dark:border-[#36302A] dark:bg-[#2D2516]/80">
          <div className="h-5 w-56 rounded-full bg-white/75 dark:bg-[#2F2A24]" />
          <div className="mt-3 h-8 w-80 max-w-full rounded-xl bg-[#E4DCC6]/70 dark:bg-[#2F2A24]" />
          <div className="mt-4 h-12 w-full rounded-xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#26221E]" />
        </div>

        {/* Vocab Results + Kanji Inspector Split */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="h-24 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
            <div className="h-24 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
            <div className="h-24 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
            <div className="h-24 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
          </div>
          <div className="h-80 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white lg:col-span-5 dark:border-[#36302A] dark:bg-[#1D1A17]" />
        </div>
      </main>
    </div>
  );
}
