import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { apiFetch } from "../../services/api";
import { resolveFileUrl } from "../../utils/fileUrl";

const fmtDate = (v) => {
  if (!v) return "-";
  return new Date(v).toLocaleDateString("id-ID", {
    day: "2-digit", month: "long", year: "numeric",
  });
};
const rupiah = (n) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency", currency: "IDR", maximumFractionDigits: 0,
  }).format(n ?? 0);

function Row({ label, value }) {
  return (
    <div>
      <p className="text-[11px] text-gray-400 uppercase tracking-wide">{label}</p>
      <p className="text-sm font-semibold text-[#233B6E] mt-0.5">{value || "-"}</p>
    </div>
  );
}

function Card({ title, accent = "#233B6E", children }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="h-1" style={{ background: accent }} />
      <div className="p-5 space-y-4">
        {title && (
          <p className="text-xs font-bold text-[#415F9D] uppercase tracking-wider">
            {title}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

const STATUS_MAP = {
  pending:               { label: "Menunggu",                       cls: "bg-gray-100   text-gray-600",     dot: "bg-gray-400"    },
  pending_verification:  { label: "Menunggu Verifikasi",            cls: "bg-yellow-100 text-yellow-700",   dot: "bg-yellow-500"  },
  reviewing:             { label: "Kaji Ulang",                     cls: "bg-orange-100 text-orange-700",   dot: "bg-orange-500"  },
  approved:              { label: "Terverifikasi",                  cls: "bg-orange-100 text-orange-700",   dot: "bg-orange-500"  },
  in_process:            { label: "Sedang Diproses",                cls: "bg-purple-100 text-purple-700",   dot: "bg-purple-500"  },
  processed:             { label: "Sedang Proses Pengujian",        cls: "bg-indigo-100 text-indigo-700",   dot: "bg-indigo-500"  },
  done:                  { label: "Selesai",                        cls: "bg-green-100  text-green-700",    dot: "bg-green-500"   },
  completed:             { label: "Selesai",                        cls: "bg-green-100  text-green-700",    dot: "bg-green-500"   },
  rejected:              { label: "Ditolak",                        cls: "bg-red-100    text-red-600",      dot: "bg-red-500"     },
};

function StatusBadge({ status }) {
  const cfg = STATUS_MAP[status] ?? { label: status, cls: "bg-gray-100 text-gray-600", dot: "bg-gray-400" };
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full ${cfg.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

const TIMELINE_ICONS = [
  // 1. Pengajuan dibuat
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
    <polyline points="14 2 14 8 20 8"/>
    <line x1="12" y1="13" x2="12" y2="18"/>
    <line x1="9" y1="15.5" x2="15" y2="15.5"/>
  </svg>,

  // 2. Diverifikasi admin
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
    <polyline points="22 4 12 14.01 9 11.01"/>
  </svg>,

  // 3. Sedang diproses lab
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <path d="M9 2v6.5L4.5 17a2 2 0 0 0 1.8 3h11.4a2 2 0 0 0 1.8-3L15 8.5V2"/>
    <path d="M9 2h6"/><path d="M6.5 14h11"/>
  </svg>,

  // 4. LHU tersedia
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
    <polyline points="14 2 14 8 20 8"/>
    <path d="M9 15l2 2 4-4"/>
  </svg>,

  // 5. Berikan Penilaian
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
  </svg>,
];

function TrackingTimeline({ submissionId, isDone: submissionDone, hasFeedback }) {
  const [timeline, setTimeline] = useState([]);
  const [loading,  setLoading]  = useState(true);

  useEffect(() => {
    apiFetch(`/customer/submissions/${submissionId}/tracking`)
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (d) {
          const rawSteps = d.data?.timeline ?? [];
          const steps = rawSteps.map((s) => {
            if (!submissionDone) return s;
            if (s.label === "Berikan Penilaian") {
              return { ...s, status: hasFeedback ? "done" : "current" };
            }
            return { ...s, status: "done" };
          });
          if (!steps.some((s) => s.label === "Berikan Penilaian")) {
            steps.push({
              step: steps.length + 1,
              label: "Berikan Penilaian",
              status: submissionDone ? (hasFeedback ? "done" : "current") : "pending",
            });
          }
          setTimeline(steps);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [submissionId, submissionDone, hasFeedback]);

  if (loading) return (
    <div className="flex items-center gap-2 text-gray-400 text-xs py-3">
      <svg className="animate-spin w-3.5 h-3.5" viewBox="0 0 24 24" fill="none">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
      </svg>
      Memuat tracking...
    </div>
  );

  if (!timeline.length) return null;

  return (
    <>
      {/* Mobile Tracking */}
      <div className="lg:hidden">
        {timeline.map((t, i) => {
          const isDone    = t.status === "done" || t.status === "completed";
          const isCurrent = t.status === "current";
          const isLast    = i === timeline.length - 1;

          return (
            <div key={i} className="relative flex gap-3 pb-5 last:pb-0">
              {!isLast && (
                <div className={`absolute left-5 top-10 bottom-0 w-0.5 z-0
                  ${isDone ? "bg-[#233B6E]" : "bg-gray-200"}`} />
              )}

              <div className={`relative z-10 w-10 h-10 rounded-full flex items-center
                justify-center flex-shrink-0 transition-all
                ${isDone
                  ? "bg-[#233B6E] text-white"
                  : isCurrent
                    ? "bg-white border-[3px] border-[#233B6E] text-[#233B6E] ring-4 ring-[#233B6E]/10"
                    : "bg-white border-2 border-gray-200 text-gray-300"}`}>
                {TIMELINE_ICONS[i] ?? <span className="text-xs font-bold">{t.step}</span>}
              </div>

              <div className="pt-1.5 min-w-0">
                <p className={`text-sm font-semibold leading-tight
                  ${isDone || isCurrent ? "text-[#233B6E]" : "text-gray-400"}`}>
                  {t.label}
                </p>
                {t.date && (
                  <p className="text-[11px] text-gray-400 mt-0.5">{fmtDate(t.date)}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Tracking */}
      <div className="hidden lg:block w-full pb-1">
        <div className="flex items-start justify-between">
          {timeline.map((t, i) => {
            const isDone     = t.status === "done" || t.status === "completed";
            const isCurrent  = t.status === "current";
            const isLast     = i === timeline.length - 1;
            const lineBeforeDone = isDone || isCurrent;

            return (
              <div key={i}
                className="relative flex flex-col items-center flex-1 min-w-0">

                {i > 0 && (
                  <div className={`absolute top-[18px] right-1/2 w-1/2 h-1 z-0
                    ${lineBeforeDone ? "bg-[#233B6E]" : "bg-gray-200"}`} />
                )}
                {!isLast && (
                  <div className={`absolute top-[18px] left-1/2 w-1/2 h-1 z-0
                    ${isDone ? "bg-[#233B6E]" : "bg-gray-200"}`} />
                )}

                <div className={`relative z-10 w-10 h-10 rounded-full flex items-center
                  justify-center flex-shrink-0 transition-all
                  ${isDone
                    ? "bg-[#233B6E] text-white"
                    : isCurrent
                      ? "bg-white border-[3px] border-[#233B6E] text-[#233B6E] ring-4 ring-[#233B6E]/10"
                      : "bg-white border-2 border-gray-200 text-gray-300"}`}>
                  {TIMELINE_ICONS[i] ?? <span className="text-xs font-bold">{t.step}</span>}
                </div>

                <p className={`relative z-10 w-full text-[10px] text-center mt-2 leading-tight px-1
                  font-semibold break-words
                  ${isDone || isCurrent ? "text-[#233B6E]" : "text-gray-400"}`}>
                  {t.label}
                </p>

                {t.date && (
                  <p className="relative z-10 text-[10px] text-gray-400 mt-0.5 text-center">
                    {fmtDate(t.date)}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function Section({ title, children }) {
  return (
    <div className="border-t border-gray-100">
      <p className="text-xs font-bold text-[#415F9D] uppercase tracking-wider py-3">{title}</p>
      <div className="pb-4 space-y-3">{children}</div>
    </div>
  );
}

export default function DetailPengajuan() {
  const { id }   = useParams();
  const navigate = useNavigate();

  const [sub,         setSub]         = useState(null);
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState("");
  const [downloading, setDownloading] = useState(false);
  const [openReview, setOpenReview] = useState(true);
  const [profile, setProfile] = useState(null);

  useEffect(() => { fetchAll(); }, [id]);

  useEffect(() => {
    apiFetch("/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data) setProfile(data.profile ?? data); })
      .catch(() => {});
  }, []);

  const fetchAll = async () => {
    setLoading(true); setError("");
    try {
      const res  = await apiFetch(`/customer/submissions/${id}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? `HTTP ${res.status}`);
      }
      const json = await res.json();
      const subData = json.data ?? json;
      setSub(subData);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadLHU = async () => {
    setDownloading(true);
    try {
      const res = await apiFetch(`/customer/submissions/${id}/lhu/download`);
      if (!res.ok) throw new Error("Gagal mengunduh LHU.");
      const json = await res.json();
      const downloadUrl = json?.data?.download_url;
      if (!downloadUrl) throw new Error("Tautan LHU tidak tersedia.");
      window.open(resolveFileUrl(downloadUrl), "_blank", "noopener,noreferrer");
    } catch (e) {
      alert(e.message);
    } finally {
      setDownloading(false);
    }
  };

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="flex items-center gap-2 text-gray-400 text-sm">
        <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
        </svg>
        Memuat data pengajuan...
      </div>
    </div>
  );

  if (error) return (
    <div className="max-w-2xl mx-auto mt-10">
      <div className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-xl px-5 py-4 flex items-center justify-between">
        <span>Gagal memuat: {error}</span>
        <button onClick={fetchAll} className="text-xs font-bold hover:underline ml-4">Coba Lagi</button>
      </div>
    </div>
  );

  const status        = sub?.process_status;

  const prof = profile ?? {};
  const profUser = prof.fullname || prof.email ? prof : (prof.User ?? {});
  const profCust = prof.fullname || prof.email ? (prof.customer ?? {}) : prof;
  const info = sub?.user_info ?? sub?.user ?? (profile ? profUser : null);
  const cust = info?.customer ?? info?.Customer ?? info?.profile ?? profCust;
  const samples       = sub?.samples ?? [];
  const isDone        = ["done", "completed", "selesai"].includes(status);
  const lhu           = sub?.lhu_document;
  const hasLhu        = Boolean(lhu && (lhu.no_lhu || lhu.file_path));
  const hasLhuFile    = Boolean(lhu?.file_path);
  const hasFeedback   = Boolean(sub?.has_feedback);
  const attRaw        = sub?.attachment_doc;
  const attDocs       = Array.isArray(attRaw) ? attRaw : (attRaw ? [attRaw] : []);

  const estLines = (() => {
    const map = new Map();
    samples.forEach((s) => {
      const qty = Number(s.total_sample) || 0;
      (s.test_requests ?? s.test_services ?? []).forEach((tr) => {
        const svc = tr.test_service ?? tr;
        const key = svc.id ?? svc.test_name;
        if (key == null) return;
        const prev = map.get(key) ?? { name: svc.test_name ?? "-", price: Number(svc.price) || 0, qty: 0 };
        prev.qty += qty;
        map.set(key, prev);
      });
    });
    return Array.from(map.values());
  })();
  const estTotal = estLines.reduce((a, l) => a + l.price * l.qty, 0);

  return (
    <div className="space-y-4">

      <button onClick={() => navigate("/customer/pengajuan-saya")}
        className="flex items-center gap-1.5 text-sm text-[#233B6E] font-semibold hover:underline">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
          strokeLinecap="round" className="w-4 h-4">
          <path d="M15 18l-6-6 6-6"/>
        </svg>
        Kembali ke Pengajuan Saya
      </button>

      {/* 1. Tracking Timeline */}
      <Card title={undefined}>
        <div className="pb-4 border-b border-gray-100">
          <div className="flex justify-end mb-2">
            <StatusBadge status={status} />
          </div>
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div>
              <p className="text-xs text-gray-400">No. Tiket</p>
              <p className="text-lg sm:text-xl font-extrabold text-[#233B6E] font-mono tracking-wide break-all">
                {sub?.no_ticket ?? "-"}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-gray-400">No. EPI</p>
              <p className="text-lg font-extrabold text-[#233B6E] font-mono tracking-wide break-all">
                {sub?.no_epi ?? "-"}
              </p>
            </div>
          </div>
        </div>

        {/* Timeline */}
        <div>
          <p className="text-xs font-bold text-[#415F9D] uppercase tracking-wider mb-4">
            Tracking Pengajuan
          </p>
          <TrackingTimeline submissionId={id} isDone={isDone} hasFeedback={hasFeedback} />
        </div>
      </Card>

      {/* 2. Informasi Pengajuan */}
      <Card title="Informasi Pengajuan">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <Row label="Jenis Layanan"    value={sub?.type_service} />
          <Row label="Tujuan Pengujian" value={sub?.purpose_of_test} />
          <Row label="Jumlah Sampel"    value={sub?.samples_count ?? samples.length} />
          <Row label="Tanggal Kirim"    value={fmtDate(sub?.date_of_send)} />
          <Row label="Tanggal Terima"   value={fmtDate(sub?.date_of_receive)} />
          <Row label="Perlu Diagnosis"  value={sub?.diagnosis_required ? "Ya" : "Tidak"} />
          <Row label="Nama Kurir"       value={sub?.courier_name} />
          <Row label="Kontak Kurir"     value={sub?.courier_contact} />
          <Row label="Catatan"          value={sub?.notes} />
        </div>
      </Card>

      {/* 3. Estimasi Harga Pengujian */}
      {estLines.length > 0 && (
        <Card title="Estimasi Harga Pengujian">
          <div className="bg-[#F6F7FB] rounded-xl p-4">
            <div className="sm:hidden divide-y divide-gray-200/70">
              {estLines.map((l, i) => (
                <div key={i} className="py-2.5 flex justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-gray-700 break-words">{l.name}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{rupiah(l.price)} × {l.qty} sampel</p>
                  </div>
                  <span className="text-sm font-semibold text-gray-800 whitespace-nowrap">{rupiah(l.price * l.qty)}</span>
                </div>
              ))}
              <div className="py-2 flex justify-between items-center border-t border-gray-200">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Estimasi Total</span>
                <span className="text-sm font-semibold text-[#233B6E] whitespace-nowrap">{rupiah(estTotal)}</span>
              </div>
            </div>

            <table className="hidden sm:table w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] text-gray-400 uppercase tracking-wide border-b border-gray-200">
                  <th className="py-2 pr-3 font-semibold">Pengujian</th>
                  <th className="py-2 px-3 font-semibold text-right">Harga Satuan</th>
                  <th className="py-2 px-3 font-semibold text-center">Jml Sampel</th>
                  <th className="py-2 pl-3 font-semibold text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200/70">
                {estLines.map((l, i) => (
                  <tr key={i}>
                    <td className="py-2 pr-3 text-gray-700">{l.name}</td>
                    <td className="py-2 px-3 text-right text-gray-600">{rupiah(l.price)}</td>
                    <td className="py-2 px-3 text-center text-gray-600">{l.qty}</td>
                    <td className="py-2 pl-3 text-right font-semibold text-gray-800">{rupiah(l.price * l.qty)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-gray-200">
                  <td colSpan={3} className="py-2.5 pr-3 text-right text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Estimasi Total</td>
                  <td className="py-2.5 pl-3 text-right text-sm font-semibold text-[#233B6E]">{rupiah(estTotal)}</td>
                </tr>
              </tfoot>
            </table>
            <p className="text-[11px] text-gray-400 mt-2 italic">*Estimasi berdasarkan tarif layanan &amp; jumlah sampel.</p>
          </div>
        </Card>
      )}

      {/* 4. Keterangan verifikasi */}
      {status === "rejected" ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/>
              <path d="m15 9-6 6M9 9l6 6"/>
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-red-800">Pengajuan Anda telah ditolak</p>
            <p className="text-xs text-red-600 mt-0.5">
              Mohon maaf, pengajuan sampel Anda tidak dapat diproses. Silakan periksa alasan penolakan di bawah ini.
            </p>
            <div className="mt-3 rounded-xl border border-red-200/80 bg-white/70 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-red-500">
                Alasan Penolakan
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm font-medium text-red-700">
                {sub?.rejection_reason?.trim() || "Tidak ada keterangan penolakan dari admin."}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5 flex items-start gap-3">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/>
            <line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <div>
            <p className="text-sm font-bold text-blue-800">Keterangan</p>
            <p className="text-xs text-blue-700 mt-0.5">
              Dokumen sudah lengkap, silakan kirim sampel untuk proses pengujian.
            </p>
          </div>
        </div>
      )}
      {/* 5. Unduh LHU & Penilaian */}
      {isDone && (
        <div className="bg-green-50 border border-green-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-green-600">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
              <polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
            <p className="text-sm font-bold text-green-800">Pengujian Selesai</p>
          </div>
          <p className="text-xs text-green-700">
            {hasLhu
              ? hasLhuFile
                ? hasFeedback
                  ? "Sampel telah selesai diuji. Silakan unduh LHU Anda. Terima kasih telah memberikan penilaian pelayanan."
                  : "Sampel telah selesai diuji. Silakan unduh LHU dan berikan penilaian pelayanan."
                : hasFeedback
                  ? "Sampel telah selesai diuji. Nomor LHU Anda telah tersedia. Terima kasih telah memberikan penilaian pelayanan."
                  : "Sampel telah selesai diuji. Nomor LHU Anda telah tersedia. Silakan berikan penilaian pelayanan."
              : hasFeedback
                ? "Terima kasih sudah melakukan pengujian. Pengujian telah selesai. Terima kasih telah memberikan penilaian pelayanan."
                : "Terima kasih sudah melakukan pengujian. Pengujian telah selesai."}
          </p>
          {hasLhu && (
            <div className="bg-white/80 border border-green-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#233B6E]/10 text-[#233B6E] flex items-center justify-center flex-shrink-0">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                    strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                    <polyline points="14 2 14 8 20 8"/>
                    <path d="M9 15l2 2 4-4"/>
                  </svg>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-gray-400 uppercase tracking-wide">Nomor LHU</p>
                  <p className="text-sm font-bold text-[#233B6E] break-all">
                    {lhu?.no_lhu || "-"}
                  </p>
                </div>
              </div>
              {hasLhuFile && (
                <button onClick={handleDownloadLHU} disabled={downloading}
                  className="flex items-center gap-2 bg-[#233B6E] hover:bg-[#1a2d56]
                    text-white font-bold text-sm px-5 py-2.5 rounded-xl
                    transition-all disabled:opacity-60 shadow-sm flex-shrink-0">
                  {downloading ? (
                    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                      strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                      <polyline points="7 10 12 15 17 10"/>
                      <line x1="12" y1="15" x2="12" y2="3"/>
                    </svg>
                  )}
                  {downloading ? "Mengunduh..." : "Unduh LHU"}
                </button>
              )}
            </div>
          )}
          <div className="flex gap-2 flex-wrap">
            {hasFeedback ? (
              <span className="flex items-center gap-2 bg-green-100 text-green-700
                font-bold text-sm px-5 py-2.5 rounded-xl">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                  strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                  <path d="M20 6L9 17l-5-5"/>
                </svg>
                Penilaian Sudah Dikirim
              </span>
            ) : (
              <button onClick={() => navigate(`/customer/penilaian/${sub?.id}`, { state: { submission: sub } })}
                className="flex items-center gap-2 border-2 border-[#233B6E] text-[#233B6E]
                  font-bold text-sm px-5 py-2.5 rounded-xl
                  hover:bg-[#233B6E] hover:text-white transition-all">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
                Berikan Penilaian
              </button>
            )}
          </div>
        </div>
      )}

      {/* 6. Tinjauan */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="h-1 bg-[#415F9D]" />
                <button onClick={() => setOpenReview((o) => !o)}
          className="w-full flex items-center justify-between px-5 pt-4 pb-3">
          <p className="text-xs font-bold text-[#415F9D] uppercase tracking-wider">
            Tinjauan Pengajuan
          </p>
          <span className="flex items-center gap-1 text-xs font-semibold text-[#233B6E]">
            {openReview ? "Sembunyikan" : "Selengkapnya"}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
              strokeLinecap="round" className={`w-3.5 h-3.5 transition-transform ${openReview ? "rotate-180" : ""}`}>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </span>
        </button>

        {openReview && (
        <div className="px-5 pb-5 space-y-0">

          {/* Step 1: Data Pengajuan */}
          <Section title="Data Pengajuan" defaultOpen={true}>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              <Row label="Jenis Layanan"    value={sub?.type_service} />
              <Row label="Tujuan Pengujian" value={sub?.purpose_of_test} />
              <Row label="Tanggal Kirim"    value={fmtDate(sub?.date_of_send)} />
              <Row label="Nama Kurir"       value={sub?.courier_name} />
              <Row label="Kontak Kurir"     value={sub?.courier_contact} />
              <Row label="Perlu Diagnosis"  value={sub?.diagnosis_required ? "Ya" : "Tidak"} />
              <Row label="No. Registrasi"   value={sub?.no_registration} />
              <Row label="No. EPI"          value={sub?.no_epi} />
              <Row label="No. Agenda"       value={sub?.agenda_no} />
              <Row label="No. Surat"        value={sub?.cust_letter_no} />
              <Row label="Catatan"          value={sub?.notes} />
            </div>

            {/* Dokumen pendukung */}
            {attDocs.length > 0 && (
              <div>
                <p className="text-[11px] text-gray-400 uppercase tracking-wide mb-1.5">
                  Dokumen Pendukung
                </p>
                <div className="flex flex-col gap-1.5">
                  {attDocs.map((doc, i) => {
                    const raw   = typeof doc === "string" ? doc : (doc?.path ?? doc?.url ?? "");
                    const url   = resolveFileUrl(raw);
                    const fname = raw.split("/").pop() || `Dokumen ${i + 1}`;
                    return (
                      <a key={i} href={url} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[#233B6E] text-sm font-semibold hover:underline">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                          strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 flex-shrink-0">
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                          <polyline points="14 2 14 8 20 8"/>
                        </svg>
                        Lihat Dokumen Pendukung{attDocs.length > 1 ? ` ${i + 1}` : ""}
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </Section>

          {/* Step 2: Data Sampel */}
          <Section title={`Data Sampel — ${samples.length} sampel`}>
            {samples.length === 0 ? (
              <p className="text-sm text-gray-400 italic">Belum ada data sampel.</p>
            ) : samples.map((s, i) => (
              <div key={s.id ?? i} className="bg-[#F6F7FB] rounded-xl p-4 space-y-3 mb-3 last:mb-0">
                <p className="text-sm font-bold text-[#233B6E]">
                  Sampel {i + 1}{s.sample_code_cust ? ` — ${s.sample_code_cust}` : ""}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <Row label="Model Sampel"      value={s.sample_model} />
                  <Row label="Total Sampel"      value={s.total_sample} />
                  <Row label="Kelompok Spesimen" value={s.specimen_group} />
                  <Row label="Jenis Spesimen"    value={s.specimen_type} />
                  <Row label="Species / Hewan"   value={s.species} />
                  <Row label="Pengawet"          value={s.preservative} />
                  <Row label="Kemasan"           value={s.packaging} />
                  <Row label="Tgl. Produksi"     value={fmtDate(s.production_date)} />
                  <Row label="Tgl. Kadaluarsa"   value={fmtDate(s.expired_date)} />
                  <Row label="Jenis Kelamin"     value={s.sex} />
                  <Row label="Umur"              value={s.age ? `${s.age} ${s.unit_age ?? ""}`.trim() : null} />
                  <Row label="Pemilik Hewan"     value={s.owner} />
                  <Row label="Jenis Lokasi"      value={s.location_type} />
                  <Row label="Lokasi Pengambilan" value={s.location_smpl} />
                  <Row label="Telah Divaksin"    value={s.is_vaccinated} />
                </div>

                {/* Jenis Pengujian */}
                {(s.test_requests ?? s.test_services)?.length > 0 && (
                  <div>
                    <p className="text-[11px] text-gray-400 uppercase tracking-wide mb-1.5">
                      Jenis Pengujian
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(s.test_requests ?? s.test_services).map((tr, ti) => (
                        <span key={tr.id ?? ti}
                          className="bg-[#233B6E]/10 text-[#233B6E] text-[11px] font-bold px-2.5 py-1 rounded-full">
                          {tr.test_service?.test_name ?? tr.test_name ?? "-"}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </Section>

          {/* Step 3: Data Pelanggan */}
          <Section title="Data Pelanggan">
            {!info && !sub?.user_id ? (
              <p className="text-sm text-gray-400 italic">Data pelanggan tidak tersedia.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <Row label="Nama Lengkap"     value={info?.fullname} />
                <Row label="Email"            value={info?.email} />
                <Row label="No. Telepon"      value={info?.phone} />
                <Row label="Institusi"        value={info?.institution} />
                <Row label="Nama PIC"            value={cust?.pic_name} />
                <Row label="Kontak PIC"          value={cust?.pic_contact} />
                <Row label="Penerima LHU"        value={cust?.lhu_receiver_name} />
                <Row label="Kontak Penerima LHU" value={cust?.lhu_receiver_contact} />
                <Row label="Provinsi"         value={cust?.province} />
                <Row label="Kota/Kab."        value={cust?.city} />
                <Row label="Kecamatan"        value={cust?.subdistrict} />
                <Row label="Kelurahan/Desa"   value={cust?.village} />
                <Row label="Kode Pos"         value={cust?.zip_code} />
                <Row label="Alamat Lengkap"   value={cust?.address} />
              </div>
            )}
          </Section>
        </div>
        )}
      </div>
    </div>
  );
}