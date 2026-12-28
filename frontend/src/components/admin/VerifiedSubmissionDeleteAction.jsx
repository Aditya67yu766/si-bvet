import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { deleteVerifiedSubmission } from "../../services/adminServices";

const DELETABLE_STATUSES = new Set([
  "approved",
  "in_process",
  "processed",
  "diproses",
  "done",
  "completed",
  "selesai",
  "rejected",
  "ditolak",
]);

const COMPLETED_STATUSES = new Set(["done", "completed", "selesai"]);

const STATUS_LABELS = {
  approved: "Terverifikasi",
  in_process: "Diproses",
  processed: "Diproses",
  diproses: "Diproses",
  done: "Selesai",
  completed: "Selesai",
  selesai: "Selesai",
  rejected: "Ditolak",
  ditolak: "Ditolak",
};

const QUICK_REASONS = [
  "Data pengajuan sudah selesai dan tidak diperlukan lagi",
  "Pembersihan data pengajuan lama",
  "Pengajuan duplikat",
];

function Spinner() {
  return (
    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
    </svg>
  );
}

export default function VerifiedSubmissionDeleteAction({ submission, onDeleted }) {
  const [isOpen, setIsOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const reasonRef = useRef(null);

  const status = String(submission?.process_status ?? "").trim().toLowerCase();
  const isDeletable = DELETABLE_STATUSES.has(status);
  const isCompleted = COMPLETED_STATUSES.has(status);
  const statusLabel = STATUS_LABELS[status] ?? (submission?.process_status || "-");
  const ticket = submission?.no_ticket ?? `#${submission?.id ?? ""}`;
  const trimmedReason = reason.trim();

  const closeModal = useMemo(
    () => () => {
      if (loading) return;
      setIsOpen(false);
      setPassword("");
      setShowPassword(false);
      setReason("");
      setError("");
    },
    [loading]
  );

  useEffect(() => {
    if (!isOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => reasonRef.current?.focus(), 60);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, closeModal]);

  if (!isDeletable) return null;

  const openModal = () => {
    setIsOpen(true);
    setError("");
    setPassword("");
    setShowPassword(false);
    setReason("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;
    if (!password || !trimmedReason) {
      setError("Password akun dan alasan penghapusan wajib diisi.");
      return;
    }
    if (trimmedReason.length > 500) {
      setError("Alasan penghapusan maksimal 500 karakter.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const response = await deleteVerifiedSubmission(submission.id, {
        current_password: password,
        reason: trimmedReason,
      });

      let payload = {};
      let rawText = "";
      try {
        rawText = await response.text();
        if (rawText) payload = JSON.parse(rawText);
      } catch {
        payload = {};
      }

      if (!response.ok) {
        const fallback = rawText && rawText.length <= 200 && !rawText.trim().startsWith("<")
          ? rawText.trim()
          : "Gagal menghapus pengajuan. Silakan coba lagi.";
        throw new Error(payload.error ?? payload.message ?? fallback);
      }

      const cleanupPending = Number(
        payload.data?.file_cleanup_pending ?? payload.file_cleanup_pending ?? 0
      );
      const message = payload.message ?? "Pengajuan sampel berhasil dihapus.";
      setIsOpen(false);
      setPassword("");
      setShowPassword(false);
      setReason("");
      setError("");
      if (typeof onDeleted === "function") {
        onDeleted(submission.id, message, cleanupPending > 0);
      }
    } catch (requestError) {
      const message = requestError?.message === "Failed to fetch"
        ? "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi."
        : requestError?.message;
      setError(message ?? "Gagal menghapus pengajuan. Silakan coba lagi.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          openModal();
        }}
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200
          bg-red-50/70 px-2.5 py-1.5 text-xs font-semibold text-red-600 shadow-sm
          transition-all hover:border-red-300 hover:bg-red-100 hover:text-red-700
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/30
          active:scale-[0.98]"
        title="Hapus pengajuan"
        aria-label={`Hapus pengajuan ${ticket}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5" aria-hidden="true">
          <path d="M3 6h18" />
          <path d="M8 6V4h8v2" />
          <path d="m19 6-1 14H6L5 6" />
          <path d="M10 11v5M14 11v5" />
        </svg>
        Hapus
      </button>

      {isOpen && createPortal(
        <div
          className="modal-backdrop-enter fixed inset-0 z-[100] flex items-center justify-center
            bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-submission-title"
            aria-describedby="delete-submission-description"
            className="modal-panel-enter w-full max-w-lg overflow-hidden rounded-2xl bg-white
              shadow-2xl ring-1 ring-slate-900/5"
          >
            <div className="relative overflow-hidden bg-gradient-to-br from-red-600 to-rose-700 px-6 py-5 text-white">
              <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-white/10" />
              <div className="pointer-events-none absolute -bottom-12 right-16 h-24 w-24 rounded-full bg-white/5" />
              <div className="relative flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                    strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                    <path d="M3 6h18" />
                    <path d="M8 6V4h8v2" />
                    <path d="m19 6-1 14H6L5 6" />
                    <path d="M10 11v5M14 11v5" />
                  </svg>
                </span>
                <div className="min-w-0 flex-1">
                  <h2 id="delete-submission-title" className="text-base font-bold">
                    Hapus pengajuan sampel?
                  </h2>
                  <p id="delete-submission-description" className="mt-1 text-sm text-red-50">
                    Tiket <span className="font-mono font-bold">{ticket}</span> akan dihapus permanen dari sistem.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={loading}
                  aria-label="Tutup dialog"
                  className="rounded-lg p-1.5 text-white/80 transition-colors hover:bg-white/15 hover:text-white
                    disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" className="h-4 w-4" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-3">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Status</p>
                  <span className={`mt-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                    isCompleted
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-[#EEF0F8] text-[#233B6E]"
                  }`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${isCompleted ? "bg-emerald-500" : "bg-[#233B6E]"}`} />
                    {statusLabel}
                  </span>
                </div>
                <div className="rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-3">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Jumlah sampel</p>
                  <p className="mt-1 text-sm font-bold text-gray-800">{submission?.samples_count ?? 0} sampel</p>
                </div>
              </div>

              <div className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${
                isCompleted
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : "border-red-100 bg-red-50 text-red-700"
              }`}>
                <p className="font-semibold">
                  {isCompleted
                    ? "Pengajuan selesai akan dibersihkan permanen."
                    : "Tindakan ini tidak dapat dibatalkan."}
                </p>
                <p className="mt-1">
                  Data sampel, jenis uji, LHU, lampiran, tagihan, dan seluruh berkas terkait akan ikut dihapus.
                  {isCompleted && " Tagihan yang sudah lunas tetap tercatat di log aktivitas."}
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                    strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 8v5M12 16h.01" />
                  </svg>
                  <span className="min-w-0 flex-1 break-words">{error}</span>
                </div>
              )}

              <div>
                <label htmlFor="delete-submission-reason" className="mb-1.5 block text-sm font-semibold text-gray-700">
                  Alasan penghapusan
                </label>
                <textarea
                  id="delete-submission-reason"
                  ref={reasonRef}
                  required
                  maxLength={500}
                  rows={3}
                  value={reason}
                  disabled={loading}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Tuliskan alasan agar tercatat di log aktivitas"
                  className="w-full resize-y rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm
                    outline-none transition focus:border-[#233B6E] focus:ring-2 focus:ring-[#233B6E]/15
                    disabled:cursor-not-allowed disabled:bg-gray-50"
                />
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_REASONS.map((option) => (
                      <button
                        key={option}
                        type="button"
                        disabled={loading}
                        onClick={() => setReason(option)}
                        className="rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[11px]
                          font-medium text-gray-500 transition-colors hover:border-[#233B6E]/30
                          hover:bg-[#EEF0F8] hover:text-[#233B6E] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {option.length > 30 ? `${option.slice(0, 28)}…` : option}
                      </button>
                    ))}
                  </div>
                  <span className="shrink-0 text-xs text-gray-400">{reason.length}/500</span>
                </div>
              </div>

              <div>
                <label htmlFor="delete-submission-password" className="mb-1.5 block text-sm font-semibold text-gray-700">
                  Password akun admin Anda
                </label>
                <div className="relative">
                  <input
                    id="delete-submission-password"
                    required
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    disabled={loading}
                    onChange={(event) => setPassword(event.target.value)}
                    className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 pr-11 text-sm
                      outline-none transition focus:border-[#233B6E] focus:ring-2 focus:ring-[#233B6E]/15
                      disabled:cursor-not-allowed disabled:bg-gray-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    disabled={loading}
                    aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-gray-400
                      transition-colors hover:bg-gray-100 hover:text-gray-600
                      disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {showPassword ? (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                        strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                        <path d="M17.94 17.94A10.4 10.4 0 0 1 12 20C5 20 1 12 1 12a19.8 19.8 0 0 1 5.06-6.94" />
                        <path d="M9.9 4.24A9.7 9.7 0 0 1 12 4c7 0 11 8 11 8a19.8 19.8 0 0 1-3.16 4.19" />
                        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                        <path d="m1 1 22 22" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                        strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-gray-400">
                  Password hanya diverifikasi ulang dan tidak disimpan dalam log.
                </p>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={loading}
                  className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600
                    transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={loading || !password || !trimmedReason}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5
                    text-sm font-semibold text-white shadow-sm shadow-red-600/20 transition-all
                    hover:bg-red-700 hover:shadow-md focus-visible:outline-none focus-visible:ring-2
                    focus-visible:ring-red-500/40 focus-visible:ring-offset-2
                    disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
                >
                  {loading && <Spinner />}
                  {loading ? "Menghapus..." : "Ya, hapus permanen"}
                </button>
              </div>
            </form>
          </section>
        </div>,
        document.body
      )}
    </>
  );
}
