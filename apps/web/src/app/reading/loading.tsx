export default function ReadingLoading() {
  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main
        className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8"
        aria-busy="true"
        aria-label="Đang tải thư viện Đọc và Shadowing"
      >
        {/* Hero Banner */}
        <div className="mb-6 h-36 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-[#FBF2D5]/80 p-5 sm:p-6 dark:border-[#36302A] dark:bg-[#26221E]">
          <div className="h-5 w-48 rounded-full bg-white/75 dark:bg-[#2F2A24]" />
          <div className="mt-3 h-8 w-72 max-w-full rounded-xl bg-[#E4DCC6]/70 dark:bg-[#2F2A24]" />
        </div>

        {/* Studio Mode Tabs */}
        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="h-16 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#2F2A24]" />
          <div className="h-16 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#2F2A24]" />
        </div>

        {/* Passage Cards Grid */}
        <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-2">
          <div className="h-60 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#2F2A24]" />
          <div className="h-60 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#2F2A24]" />
          <div className="h-60 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#2F2A24]" />
          <div className="h-60 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#2F2A24]" />
        </div>
      </main>
    </div>
  );
}
