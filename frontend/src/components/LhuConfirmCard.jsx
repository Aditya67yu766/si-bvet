function MiniSpinner() {
  return (
    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
    </svg>
  );
}

export default function LhuConfirmCard({
  open,
  existing,
  noLhu,
  file,
  loading,
  onCancel,
  onConfirm,
}) {
  if (!open) return null;

  const trimmedNo = (noLhu ?? "").trim();
  const hasNo = Boolean(trimmedNo);
  const hasFile = Boolean(file);
  const hasLhu = hasNo || hasFile;
  const keepExistingFile = !hasFile && Boolean(existing?.file_path);
  const keepExistingLhu = Boolean(existing && (existing.no_lhu || existing.file_path));

  const title = !hasLhu
    ? keepExistingLhu
      ? "Selesaikan Pengujian"
      : "Selesaikan Pengujian Tanpa LHU"
    : existing
      ? "Perbarui LHU & Selesaikan Pengujian"
      : "Unggah LHU & Selesaikan Pengujian";

  const description = !hasLhu
    ? keepExistingLhu
      ? "Nomor LHU dan file LHU tidak diisi. Data LHU yang sudah ada tetap disimpan dan pengujian ditandai sebagai selesai."
      : "Nomor LHU dan file LHU tidak diisi. Pengujian akan ditandai selesai dan pelanggan akan menerima pesan terima kasih karena pengujian telah selesai."
    : existing
      ? "Data LHU akan diperbarui dan pengujian ditandai sebagai selesai."
      : "Data LHU akan disimpan dan pengujian ditandai sebagai selesai.";

  const confirmLabel = loading
    ? "Memproses..."
    : !hasLhu
      ? "Ya, Selesaikan Pengujian"
      : hasFile
        ? "Ya, Unggah & Selesaikan"
        : "Ya, Simpan & Selesaikan";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lhu-confirm-title"
        className="w-full max-w-md bg-white rounded-3xl border border-gray-200 shadow-2xl overflow-hidden"
      >
        <div className="h-1.5 bg-gradient-to-r from-[#233B6E] via-[#415F9D] to-[#7C93C4]" />
        <div className="p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 ${hasLhu ? "bg-[#233B6E]/10 text-[#233B6E]" : "bg-green-100 text-green-700"}`}>
                {hasLhu ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <path d="M12 18v-6" />
                    <path d="M9 15l3-3 3 3" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                )}
              </div>
              <div className="min-w-0">
                <h2 id="lhu-confirm-title" className="text-lg font-bold text-[#233B6E] leading-tight">
                  {title}
                </h2>
                <p className="text-xs text-gray-500 mt-1.5 leading-relaxed">
                  {description}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              aria-label="Tutup konfirmasi"
              className="p-1.5 rounded-lg text-gray-400 hover:text-[#233B6E] hover:bg-[#EEF2FA] transition-colors disabled:opacity-50 flex-shrink-0"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="w-4 h-4">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          {hasLhu ? (
            <div className="mt-5 rounded-2xl border border-gray-200 bg-[#F6F7FB] p-4 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">Nomor LHU</span>
                <span className="text-sm font-semibold text-[#233B6E] text-right break-all">
                  {hasNo ? trimmedNo : "Tidak diisi"}
                </span>
              </div>
              <div className="h-px bg-gray-200/80" />
              <div className="flex items-start justify-between gap-4">
                <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">File LHU</span>
                <span className="text-sm font-semibold text-[#233B6E] text-right break-all">
                  {hasFile ? file.name : keepExistingFile ? "Menggunakan file sebelumnya" : "Tidak diunggah"}
                </span>
              </div>
              {!hasNo && (
                <div className="bg-[#EEF2FA] border border-[#D7DFEE] rounded-xl px-3 py-2.5 text-[11px] text-[#415F9D] leading-relaxed">
                  Nomor LHU tidak diisi. Pelanggan akan melihat dokumen LHU tanpa nomor LHU.
                </div>
              )}
              {hasNo && !hasFile && !keepExistingFile && (
                <div className="bg-[#EEF2FA] border border-[#D7DFEE] rounded-xl px-3 py-2.5 text-[11px] text-[#415F9D] leading-relaxed">
                  File LHU tidak diunggah. Pelanggan hanya akan melihat nomor LHU.
                </div>
              )}
            </div>
          ) : (
            <div className="mt-5 rounded-2xl border border-[#D7DFEE] bg-[#EEF2FA] p-4 flex items-start gap-2.5">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 text-[#415F9D] flex-shrink-0 mt-0.5">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
              <p className="text-xs text-[#415F9D] leading-relaxed">
                {keepExistingLhu
                  ? "Dokumen LHU yang sudah diunggah sebelumnya tetap tersedia untuk pelanggan."
                  : "Pelanggan tidak akan menerima dokumen LHU. Mereka hanya melihat pemberitahuan bahwa pengujian telah selesai. LHU masih dapat diunggah nanti bila diperlukan."}
              </p>
            </div>
          )}

          <div className="mt-6 flex flex-col-reverse sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              className="flex-1 bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 font-semibold text-sm px-4 py-2.5 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Periksa Kembali
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={loading}
              className={`flex-1 text-white font-bold text-sm px-4 py-2.5 rounded-xl transition-all disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 shadow-sm ${hasLhu ? "bg-[#233B6E] hover:bg-[#1a2d56]" : "bg-green-600 hover:bg-green-700"}`}
            >
              {loading && <MiniSpinner />}
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
