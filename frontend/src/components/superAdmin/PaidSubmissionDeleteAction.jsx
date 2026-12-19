import { useState } from "react";
import { createPortal } from "react-dom";
import { deletePaidSubmission } from "../../services/superAdminServices";

function Spinner() {
  return (
    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
    </svg>
  );
}

const formatRupiah = (value) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 })
    .format(Number(value) || 0);

export default function PaidSubmissionDeleteAction({ submission, onDeleted }) {
  const [isOpen, setIsOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const billing = submission.billing ?? {};

  const closeModal = () => {
    if (loading) return;
    setIsOpen(false);
    setPassword("");
    setReason("");
    setError("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await deletePaidSubmission(submission.id, {
        current_password: password,
        reason: reason.trim(),
      });
      let payload = {};
      try {
        payload = await response.json();
      } catch {
        if (response.ok) throw new Error("Respons penghapusan tidak dapat dibaca.");
      }
      if (!response.ok) {
        throw new Error(payload.error ?? payload.message ?? "Gagal menghapus pengajuan.");
      }

      const cleanupPending = Number(payload.data?.file_cleanup_pending ?? 0);
      const message = payload.message ?? "Pengajuan sampel berhasil dihapus.";
      setIsOpen(false);
      setPassword("");
      setReason("");
      onDeleted(submission.id, message, cleanupPending > 0);
    } catch (requestError) {
      setError(requestError.message ?? "Gagal menghapus pengajuan.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => { setIsOpen(true); setError(""); }}
        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200
          px-2.5 py-1.5 text-xs font-semibold text-red-600 transition-colors
          hover:border-red-300 hover:bg-red-50"
        aria-label={`Hapus pengajuan lunas ${submission.no_ticket ?? ""}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
          <path d="M3 6h18" />
          <path d="M8 6V4h8v2" />
          <path d="m19 6-1 14H6L5 6" />
          <path d="M10 11v5M14 11v5" />
        </svg>
        Hapus
      </button>

      {isOpen && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-paid-submission-title"
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="border-b border-red-100 bg-red-50 px-6 py-5">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                    strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                    <path d="M12 9v4M12 17h.01" />
                    <path d="M10.3 3.9 1.8 18.5A1.7 1.7 0 0 0 3.3 21h17.4a1.7 1.7 0 0 0 1.5-2.5L13.7 3.9a2 2 0 0 0-3.4 0Z" />
                  </svg>
                </span>
                <div>
                  <h2 id="delete-paid-submission-title" className="text-base font-bold text-red-800">
                    Hapus pengajuan dengan pembayaran lunas?
                  </h2>
                  <p className="mt-1 text-sm text-red-700">
                    Tiket <span className="font-mono font-bold">{submission.no_ticket ?? `#${submission.id}`}</span> akan
                    dihapus permanen dari sistem.
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800">
                Pembayaran pengajuan ini sudah terverifikasi
                {billing.total_amount != null ? ` sebesar ${formatRupiah(billing.total_amount)}` : ""}.
                Penghapusan akan membersihkan data sampel, jenis uji, tagihan, bukti pembayaran, LHU, lampiran,
                dan seluruh berkas terkait secara permanen. Tindakan ini dicatat lengkap di log aktivitas.
              </div>

              {error && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </div>
              )}

              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-gray-700">Alasan penghapusan</span>
                <textarea
                  required
                  maxLength={500}
                  rows={3}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Tuliskan alasan agar tercatat di log aktivitas"
                  className="w-full resize-y rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none
                    focus:border-[#233B6E] focus:ring-2 focus:ring-[#233B6E]/15"
                />
                <span className="mt-1 block text-right text-xs text-gray-400">{reason.length}/500</span>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-gray-700">Password akun superadmin Anda</span>
                <input
                  required
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none
                    focus:border-[#233B6E] focus:ring-2 focus:ring-[#233B6E]/15"
                />
                <span className="mt-1 block text-xs text-gray-400">Password hanya diverifikasi dan tidak disimpan dalam log.</span>
              </label>

              <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={loading}
                  className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-600
                    hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={loading || !password.trim() || !reason.trim()}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm
                    font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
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
