export default function SrsLoading() {
  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B]">
      <main
        className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8"
        aria-busy="true"
        aria-label="Đang tải kho thẻ FSRS"
      >
        {/* Top Hero + KPI Strip */}
        <div className="mb-6 h-44 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-[#FBF2D5]/80 p-5 sm:p-7">
          <div className="h-5 w-44 rounded-full bg-white/75" />
          <div className="mt-3 h-8 w-72 max-w-full rounded-xl bg-[#E4DCC6]/70" />
          <div className="mt-2 h-4 w-96 max-w-full rounded-lg bg-[#E4DCC6]/50" />
        </div>

        {/* Search & Filter Toolbar */}
        <div className="mb-6 h-14 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white" />

        {/* Deck Cards Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="h-48 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5" />
          <div className="h-48 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5" />
          <div className="h-48 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5" />
        </div>
      </main>
    </div>
  );
}
