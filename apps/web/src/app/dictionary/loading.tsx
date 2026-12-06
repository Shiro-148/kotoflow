export default function DictionaryLoading() {
  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B]">
      <main
        className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8"
        aria-busy="true"
        aria-label="Đang tải từ điển và Kanji"
      >
        {/* Header & Search Panel */}
        <div className="mb-6 h-48 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-[#FBF2D5]/80 p-5 sm:p-6">
          <div className="h-5 w-56 rounded-full bg-white/75" />
          <div className="mt-3 h-8 w-80 max-w-full rounded-xl bg-[#E4DCC6]/70" />
          <div className="mt-4 h-12 w-full rounded-xl border-[1.5px] border-[#E4DCC6] bg-white" />
        </div>

        {/* Vocab Results + Kanji Inspector Split */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="h-24 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white" />
            <div className="h-24 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white" />
            <div className="h-24 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white" />
            <div className="h-24 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white" />
          </div>
          <div className="h-80 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white lg:col-span-5" />
        </div>
      </main>
    </div>
  );
}
