export default function ExportNoticeToast({ notice, onClose }) {
  if (!notice) return null;
  const isSuccess = notice.type === "success";

  return (
    <div
      role={isSuccess ? "status" : "alert"}
      aria-live={isSuccess ? "polite" : "assertive"}
      className={`fixed bottom-5 right-5 z-[80] flex max-w-sm items-start gap-3 rounded-2xl border border-white/10 px-4 py-3.5
        text-sm font-semibold text-white shadow-2xl shadow-[#233B6E]/35
        bg-[#233B6E]`}
    >
      <span className={`mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full ring-1 ring-white/15
        ${isSuccess ? "bg-emerald-400/20 text-emerald-200" : "bg-red-400/25 text-red-200"}`}>
        {isSuccess ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
            strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
            strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
            <path d="M12 8v5" />
            <circle cx="12" cy="16.5" r="0.75" fill="currentColor" />
            <path d="M10.3 3.8 2.6 17.2A1.8 1.8 0 0 0 4.2 20h15.6a1.8 1.8 0 0 0 1.6-2.8L13.7 3.8a2 2 0 0 0-3.4 0Z" />
          </svg>
        )}
      </span>
      <span className="flex-1 leading-snug">{notice.message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup notifikasi"
        className="rounded-lg p-1 opacity-75 transition-opacity hover:bg-white/15 hover:opacity-100"
      >
        <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" className="w-3.5 h-3.5" aria-hidden="true">
          <path d="M1 1l12 12M13 1L1 13" />
        </svg>
      </button>
    </div>
  );
}
