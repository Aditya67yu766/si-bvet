import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const MAX_REASON_LENGTH = 500;

const ACTION_CONFIG = {
  approve: {
    badge: "Konfirmasi Verifikasi",
    title: "Verifikasi pengajuan sampel?",
    description: "Pastikan dokumen dan data sampel sudah lengkap sebelum pengajuan diproses.",
    confirmLabel: "Ya, Verifikasi Pengajuan",
    loadingLabel: "Memverifikasi...",
    iconWrap: "bg-emerald-400/20 text-emerald-100 ring-emerald-200/30",
    accentBar: "from-emerald-400 to-teal-400",
    badgeClass: "bg-emerald-400/15 text-emerald-100 ring-emerald-200/20",
    confirmClass: "bg-[#233B6E] hover:bg-[#1a2d56] focus-visible:ring-[#233B6E]/40 shadow-[#233B6E]/25",
    infoClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
    infoTitle: "Setelah diverifikasi:",
  },
  reject: {
    badge: "Konfirmasi Penolakan",
    title: "Tolak pengajuan sampel?",
    description: "Pengajuan yang ditolak tidak dapat dikembalikan ke tahap verifikasi.",
    confirmLabel: "Ya, Tolak Pengajuan",
    loadingLabel: "Menolak...",
    iconWrap: "bg-red-400/20 text-red-100 ring-red-200/30",
    accentBar: "from-red-400 to-rose-400",
    badgeClass: "bg-red-400/15 text-red-100 ring-red-200/20",
    confirmClass: "bg-red-600 hover:bg-red-700 focus-visible:ring-red-500/40 shadow-red-600/25",
    infoClass: "border-red-200 bg-red-50 text-red-700",
    infoTitle: "Setelah ditolak:",
  },
};

const APPROVE_POINTS = [
  "Status pengajuan berubah menjadi Sedang Diproses.",
  "Pengajuan masuk ke daftar Proses Pengujian.",
  "Pelanggan menerima notifikasi bahwa pengajuan telah diverifikasi.",
];

const REJECT_POINTS = [
  "Status pengajuan berubah menjadi Ditolak.",
  "Pelanggan menerima notifikasi penolakan pengajuan.",
  "Tindakan ini tidak dapat dibatalkan.",
];

function Spinner() {
  return (
    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
    </svg>
  );
}

export default function SubmissionReviewConfirmModal({
  open,
  action,
  submission,
  loading = false,
  error = "",
  onClose,
  onConfirm,
}) {
  const confirmRef = useRef(null);
  const reasonRef = useRef(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => {
      if (action === "reject") {
        reasonRef.current?.focus();
      } else {
        confirmRef.current?.focus();
      }
    }, 80);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
    };
  }, [open, action]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !loading) onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, loading, onClose]);

  const cfg = ACTION_CONFIG[action];
  if (!open || !cfg) return null;

  const isApprove = action === "approve";
  const ticket = submission?.no_ticket ?? `#${submission?.id ?? "-"}`;
  const service = submission?.type_service || "-";
  const samplesCount = submission?.samples_count ?? 0;
  const points = isApprove ? APPROVE_POINTS : REJECT_POINTS;

  const handleSubmit = (event) => {
    event.preventDefault();
    if (loading) return;
    if (!isApprove) {
      const trimmedReason = reason.trim();
      if (!trimmedReason) {
        setReasonError("Alasan penolakan wajib diisi.");
        reasonRef.current?.focus();
        return;
      }
      if (trimmedReason.length > MAX_REASON_LENGTH) {
        setReasonError(`Alasan penolakan maksimal ${MAX_REASON_LENGTH} karakter.`);
        reasonRef.current?.focus();
        return;
      }
      setReasonError("");
      onConfirm?.(trimmedReason);
      return;
    }
    onConfirm?.();
  };

  return createPortal(
    <div
      className="modal-backdrop-enter fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loading) onClose?.();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-confirm-title"
        aria-describedby="review-confirm-description"
        className="modal-panel-enter w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/5"
      >
        <div className="relative overflow-hidden bg-gradient-to-br from-[#1a2d56] via-[#233B6E] to-[#415F9D] px-6 pb-5 pt-6 text-white">
          <div className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-white/10" />
          <div className="pointer-events-none absolute -bottom-16 left-10 h-28 w-28 rounded-full bg-white/5" />
          <div className={`absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r ${cfg.accentBar}`} />

          <div className="relative flex items-start gap-3.5">
            <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ring-1 ${cfg.iconWrap}`}>
              {isApprove ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <path d="m15 9-6 6M9 9l6 6" />
                </svg>
              )}
            </span>
            <div className="min-w-0 flex-1">
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px]
                font-semibold uppercase tracking-wide ring-1 ${cfg.badgeClass}`}>
                {cfg.badge}
              </span>
              <h2 id="review-confirm-title" className="mt-2 text-lg font-bold leading-tight">
                {cfg.title}
              </h2>
              <p id="review-confirm-description" className="mt-1 text-sm leading-relaxed text-blue-100/85">
                {cfg.description}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              aria-label="Tutup dialog"
              className="rounded-lg p-1.5 text-white/75 transition-colors hover:bg-white/15 hover:text-white
                disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" className="h-4 w-4" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5" noValidate>
          <div className="overflow-hidden rounded-xl border border-[#233B6E]/10 bg-[#F8F9FC]">
            <div className="grid grid-cols-1 gap-3 px-4 py-3.5 sm:grid-cols-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">No. Tiket</p>
                <p className="mt-1 truncate font-mono text-sm font-bold text-[#233B6E]" title={ticket}>
                  {ticket}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Jenis Layanan</p>
                <p className="mt-1 truncate text-sm font-semibold text-gray-800" title={service}>
                  {service}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Jumlah Sampel</p>
                <p className="mt-1 text-sm font-semibold text-gray-800">{samplesCount} sampel</p>
              </div>
            </div>
          </div>

          {!isApprove && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="rejection-reason" className="text-sm font-semibold text-[#233B6E]">
                  Alasan Penolakan <span className="text-red-500" aria-hidden="true">*</span>
                </label>
                <span
                  className={`text-[11px] font-medium tabular-nums ${
                    reason.length >= MAX_REASON_LENGTH ? "text-red-500" : "text-gray-400"
                  }`}
                >
                  {reason.length}/{MAX_REASON_LENGTH}
                </span>
              </div>
              <textarea
                ref={reasonRef}
                id="rejection-reason"
                name="reason"
                rows={3}
                maxLength={MAX_REASON_LENGTH}
                value={reason}
                disabled={loading}
                onChange={(event) => {
                  setReason(event.target.value);
                  if (reasonError) setReasonError("");
                }}
                placeholder="Contoh: Dokumen pendukung belum lengkap atau data sampel tidak sesuai."
                aria-required="true"
                aria-invalid={reasonError ? "true" : undefined}
                aria-describedby={reasonError ? "rejection-reason-error" : "rejection-reason-help"}
                className={`mt-2 w-full resize-y rounded-xl border bg-white px-3.5 py-2.5 text-sm
                  text-gray-800 placeholder:text-gray-400 shadow-sm transition-colors focus:outline-none
                  focus:ring-2 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400 ${
                    reasonError
                      ? "border-red-300 focus:border-red-400 focus:ring-red-200"
                      : "border-[#233B6E]/15 focus:border-[#415F9D] focus:ring-[#415F9D]/20"
                  }`}
              />
              {reasonError ? (
                <p
                  id="rejection-reason-error"
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 8v5M12 16h.01" />
                  </svg>
                  {reasonError}
                </p>
              ) : (
                <p id="rejection-reason-help" className="mt-1.5 text-xs text-gray-500">
                  Alasan akan ditampilkan kepada pelanggan pada detail pengajuan dan notifikasi.
                </p>
              )}
            </div>
          )}

          <div className={`rounded-xl border px-4 py-3.5 text-xs leading-relaxed ${cfg.infoClass}`}>
            <p className="text-sm font-semibold">{cfg.infoTitle}</p>
            <ul className="mt-2 space-y-1.5">
              {points.map((point) => (
                <li key={point} className="flex items-start gap-2">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
                    strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3
                text-sm text-red-700"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v5M12 16h.01" />
              </svg>
              <span className="min-w-0 flex-1 break-words">{error}</span>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600
                transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Batal
            </button>
            <button
              ref={confirmRef}
              type="submit"
              disabled={loading}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm
                font-semibold text-white shadow-sm transition-all hover:shadow-md focus-visible:outline-none
                focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed
                disabled:opacity-60 disabled:shadow-none ${cfg.confirmClass}`}
            >
              {loading ? <Spinner /> : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                  {isApprove ? (
                    <>
                      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                      <polyline points="22 4 12 14.01 9 11.01" />
                    </>
                  ) : (
                    <>
                      <circle cx="12" cy="12" r="10" />
                      <path d="m15 9-6 6M9 9l6 6" />
                    </>
                  )}
                </svg>
              )}
              {loading ? cfg.loadingLabel : cfg.confirmLabel}
            </button>
          </div>
        </form>
      </section>
    </div>,
    document.body
  );
}
