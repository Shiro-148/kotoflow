export default function SrsLoading() {
  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main
        className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8"
        aria-busy="true"
        aria-label="Đang tải kho thẻ FSRS"
      >
        {/* Top Hero + KPI Strip */}
        <div className="mb-6 h-44 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-[#FBF2D5]/80 p-5 sm:p-7 dark:border-[#36302A] dark:bg-[#2D2516]/80">
          <div className="h-5 w-44 rounded-full bg-white/75 dark:bg-[#2F2A24]" />
          <div className="mt-3 h-8 w-72 max-w-full rounded-xl bg-[#E4DCC6]/70 dark:bg-[#2F2A24]" />
          <div className="mt-2 h-4 w-96 max-w-full rounded-lg bg-[#E4DCC6]/50 dark:bg-[#26221E]" />
        </div>

        {/* Search & Filter Toolbar */}
        <div className="mb-6 h-14 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />

        {/* Deck Cards Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="h-48 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#1D1A17]" />
          <div className="h-48 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#1D1A17]" />
          <div className="h-48 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#1D1A17]" />
        </div>
      </main>
    </div>
  );
}
