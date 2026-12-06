export default function DashboardLoading() {
  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main
        className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-7"
        aria-busy="true"
        aria-label="Đang tải Dashboard"
      >
        {/* Header row placeholder */}
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="space-y-2">
            <div className="h-8 w-56 rounded-xl bg-[#EFE8D5] dark:bg-[#2F2A24]" />
            <div className="h-4 w-72 max-w-full rounded-lg bg-[#EFE8D5]/70 dark:bg-[#26221E]" />
          </div>
          <div className="h-10 w-52 rounded-xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
        </div>

        {/* 4-Metric KPI Strip */}
        <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="h-28 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-[#FBF2D5]/75 p-4 dark:border-[#36302A] dark:bg-[#2D2516]/80" />
          <div className="h-28 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-4 dark:border-[#36302A] dark:bg-[#1D1A17]" />
          <div className="h-28 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-4 dark:border-[#36302A] dark:bg-[#1D1A17]" />
          <div className="h-28 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white p-4 dark:border-[#36302A] dark:bg-[#1D1A17]" />
        </div>

        {/* Primary Focus + Quests Band */}
        <div className="mb-6 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="h-64 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-[#FBF2D5]/60 lg:col-span-7 dark:border-[#36302A] dark:bg-[#2D2516]/75" />
          <div className="h-64 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white lg:col-span-5 dark:border-[#36302A] dark:bg-[#1D1A17]" />
        </div>

        {/* Courses & Heatmap Band */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="h-52 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
          <div className="h-52 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
        </div>
      </main>
    </div>
  );
}
