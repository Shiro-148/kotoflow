export default function CoursesLoading() {
  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main
        className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8"
        aria-busy="true"
        aria-label="Đang tải lộ trình khóa học"
      >
        {/* Header strip */}
        <div className="mb-6 flex flex-col justify-between gap-4 sm:mb-8 sm:flex-row sm:items-end">
          <div className="space-y-2.5">
            <div className="h-6 w-48 rounded-full bg-[#FBF2D5] dark:bg-[#2D2516]" />
            <div className="h-8 w-72 max-w-full rounded-xl bg-[#EFE8D5] dark:bg-[#2F2A24]" />
            <div className="h-4 w-96 max-w-full rounded-lg bg-[#EFE8D5]/70 dark:bg-[#26221E]" />
          </div>
          <div className="h-10 w-44 rounded-xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
        </div>

        {/* 2x2 JLPT Course Cards */}
        <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2">
          <div className="h-64 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#1D1A17]">
            <div className="h-24 rounded-xl bg-[#FBF2D5]/80 dark:bg-[#2D2516]/80" />
            <div className="mt-4 h-5 w-48 rounded-lg bg-[#EFE8D5] dark:bg-[#2F2A24]" />
            <div className="mt-2 h-4 w-64 max-w-full rounded-lg bg-[#EFE8D5]/60 dark:bg-[#26221E]" />
          </div>
          <div className="h-64 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#1D1A17]">
            <div className="h-24 rounded-xl bg-[#FBF2D5]/80 dark:bg-[#2D2516]/80" />
            <div className="mt-4 h-5 w-48 rounded-lg bg-[#EFE8D5] dark:bg-[#2F2A24]" />
            <div className="mt-2 h-4 w-64 max-w-full rounded-lg bg-[#EFE8D5]/60 dark:bg-[#26221E]" />
          </div>
          <div className="h-64 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#1D1A17]">
            <div className="h-24 rounded-xl bg-[#FBF2D5]/80 dark:bg-[#2D2516]/80" />
            <div className="mt-4 h-5 w-48 rounded-lg bg-[#EFE8D5] dark:bg-[#2F2A24]" />
            <div className="mt-2 h-4 w-64 max-w-full rounded-lg bg-[#EFE8D5]/60 dark:bg-[#26221E]" />
          </div>
          <div className="h-64 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-5 dark:border-[#36302A] dark:bg-[#1D1A17]">
            <div className="h-24 rounded-xl bg-[#FBF2D5]/80 dark:bg-[#2D2516]/80" />
            <div className="mt-4 h-5 w-48 rounded-lg bg-[#EFE8D5] dark:bg-[#2F2A24]" />
            <div className="mt-2 h-4 w-64 max-w-full rounded-lg bg-[#EFE8D5]/60 dark:bg-[#26221E]" />
          </div>
        </div>
      </main>
    </div>
  );
}
