export default function ExamsLoading() {
  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B]">
      <main
        className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8"
        aria-busy="true"
        aria-label="Đang tải phòng thi thử JLPT"
      >
        {/* Hero Header */}
        <div className="mb-6 h-44 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-[#FBF2D5]/80 p-5 sm:mb-8 sm:p-7">
          <div className="h-5 w-52 rounded-full bg-white/75" />
          <div className="mt-3 h-9 w-80 max-w-full rounded-xl bg-[#E4DCC6]/70" />
          <div className="mt-2 h-4 w-96 max-w-full rounded-lg bg-[#E4DCC6]/50" />
        </div>

        {/* Filter Bar */}
        <div className="mb-6 h-14 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white" />

        {/* Exam Cards Grid */}
        <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2">
          <div className="h-52 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5" />
          <div className="h-52 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5" />
          <div className="h-52 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5" />
          <div className="h-52 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5" />
        </div>
      </main>
    </div>
  );
}
