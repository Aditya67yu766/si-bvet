import { useState, useEffect, useMemo } from "react";
import { getPaidSubmissions } from "../../services/superAdminServices";
import PaidSubmissionDeleteAction from "../../components/superAdmin/PaidSubmissionDeleteAction";

const PER_PAGE = 20;

const STATUS_CONFIG = {
  pending_verification: { label: "Menunggu Verifikasi", bg: "bg-yellow-100", text: "text-yellow-700", dot: "bg-yellow-500" },
  approved:             { label: "Disetujui",            bg: "bg-orange-100", text: "text-orange-700", dot: "bg-orange-500" },
  awaiting_payment:     { label: "Menunggu Pembayaran", bg: "bg-blue-100",   text: "text-blue-700",   dot: "bg-blue-500"   },
  in_process:           { label: "Sedang Diproses",     bg: "bg-purple-100", text: "text-purple-700", dot: "bg-purple-500" },
  processed:            { label: "Pembayaran Diterima", bg: "bg-purple-100", text: "text-purple-700", dot: "bg-purple-500" },
  done:                 { label: "Selesai",             bg: "bg-green-100",  text: "text-green-700",  dot: "bg-green-500"  },
  completed:            { label: "Selesai",             bg: "bg-green-100",  text: "text-green-700",  dot: "bg-green-500"  },
  selesai:              { label: "Selesai",             bg: "bg-green-100",  text: "text-green-700",  dot: "bg-green-500"  },
  rejected:             { label: "Ditolak",             bg: "bg-red-100",    text: "text-red-600",    dot: "bg-red-500"    },
};

function Spinner() {
  return (
    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
    </svg>
  );
}

function PBtn({ children, active, disabled, onClick }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`w-7 h-7 flex items-center justify-center rounded border text-xs
        font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed
        ${active ? "bg-[#233B6E] text-white border-[#233B6E]" : "border-gray-200 hover:bg-gray-100 text-gray-600"}`}>
      {children}
    </button>
  );
}

function StatusPill({ status }) {
  const cfg = STATUS_CONFIG[String(status ?? "").toLowerCase()] ?? {
    label: status || "-", bg: "bg-gray-100", text: "text-gray-600", dot: "bg-gray-400",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full
      text-xs font-semibold whitespace-nowrap ${cfg.bg} ${cfg.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

const fmtRupiah = (value) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 })
    .format(Number(value) || 0);

const fmtDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
};

export default function BersihkanPengajuan({ embedded = false, refreshKey = 0 } = {}) {
  const [submissions, setSubmissions] = useState([]);
  const [meta, setMeta] = useState({ page: 1, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleteNotice, setDeleteNotice] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("terbaru");

  const fetchData = async (p = 1) => {
    setLoading(true);
    setError("");
    try {
      const res = await getPaidSubmissions(`?page=${p}&per_page=${PER_PAGE}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? json.message ?? "Gagal memuat data.");
      const inner = json.data ?? {};
      setSubmissions(inner.data ?? []);
      setMeta(inner.meta ?? { page: p, total: 0, total_pages: 1 });
    } catch (err) {
      setError(err.message ?? "Gagal memuat data pengajuan.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => { fetchData(page); }, 0);
    return () => clearTimeout(timer);
  }, [page, refreshKey]);

  const handleSubmissionDeleted = (id, message, cleanupPending) => {
    setSubmissions(current => current.filter(submission => submission.id !== id));
    setMeta(current => {
      const total = Math.max(0, current.total - 1);
      return { ...current, total, total_pages: Math.max(1, Math.ceil(total / PER_PAGE)) };
    });
    setDeleteNotice({ message, cleanupPending });
    if (submissions.length === 1 && page > 1) setPage(current => Math.max(1, current - 1));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = submissions.filter(s => {
      if (!q) return true;
      const customerName = (s.user_info?.fullname ?? "").toLowerCase();
      const customerEmail = (s.user_info?.email ?? "").toLowerCase();
      return (
        (s.no_ticket ?? "").toLowerCase().includes(q) ||
        (s.type_service ?? "").toLowerCase().includes(q) ||
        (s.purpose_of_test ?? "").toLowerCase().includes(q) ||
        String(s.user_id).includes(q) ||
        customerName.includes(q) ||
        customerEmail.includes(q)
      );
    });
    return [...base].sort((a, b) => {
      if (sort === "az") return (a.no_ticket ?? "").localeCompare(b.no_ticket ?? "");
      if (sort === "za") return (b.no_ticket ?? "").localeCompare(a.no_ticket ?? "");
      if (sort === "terlama") return (a.id ?? 0) - (b.id ?? 0);
      return (b.id ?? 0) - (a.id ?? 0);
    });
  }, [submissions, search, sort]);

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#233B6E]">Bersihkan Pengajuan</h1>
            <p className="text-xs text-gray-400 mt-0.5">
              Hapus permanen pengajuan sampel yang pembayarannya sudah terverifikasi (khusus superadmin)
            </p>
          </div>
          <button onClick={() => fetchData(page)}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#233B6E]
              bg-[#EEF0F8] hover:bg-[#dde0f0] px-3 py-2 rounded-lg transition-colors">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
            Refresh
          </button>
        </div>
      )}

      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800">
        Tab ini menampilkan pengajuan sampel dengan tagihan berstatus <strong>LUNAS</strong> (pembayaran sudah
        diverifikasi). Penghapusan bersifat permanen dan ikut membersihkan sampel, jenis uji, tagihan, LHU,
        lampiran, serta seluruh berkas terkait. Setiap penghapusan wajib menyertakan alasan dan password superadmin
        dan akan tercatat di log aktivitas.
      </div>

      {deleteNotice && (
        <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${
          deleteNotice.cleanupPending
            ? "border-amber-200 bg-amber-50 text-amber-800"
            : "border-green-200 bg-green-50 text-green-700"
        }`}>
          <div className="flex items-center justify-between gap-3">
            <span>{deleteNotice.message}</span>
            <button type="button" onClick={() => setDeleteNotice(null)} className="text-xs font-semibold hover:underline">
              Tutup
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-xl px-4 py-3 flex items-center justify-between">
          {error}
          <button onClick={() => fetchData(page)} className="text-xs font-semibold hover:underline ml-4">Coba Lagi</button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100 flex justify-between items-center gap-3 flex-wrap">
          <p className="text-xs text-gray-400">
            Total: <span className="font-bold text-[#233B6E]">{meta.total}</span> pengajuan lunas
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
              </svg>
              <input value={search} onChange={e => setSearch(e.target.value)}
                placeholder="Cari tiket, pelanggan, layanan..."
                className="border border-gray-200 rounded-lg pl-9 pr-3 py-2 text-sm
                  outline-none focus:ring-2 focus:ring-[#233B6E]/20 focus:border-[#233B6E] w-56" />
            </div>
            <div className="relative">
              <select value={sort} onChange={e => setSort(e.target.value)}
                className="appearance-none border border-gray-200 rounded-lg text-sm font-medium
                  text-gray-700 bg-white pl-3 pr-7 py-2 outline-none cursor-pointer
                  focus:ring-2 focus:ring-[#233B6E]/20 focus:border-[#233B6E]">
                <option value="terbaru">Terbaru</option>
                <option value="terlama">Terlama</option>
                <option value="az">No. Tiket A-Z</option>
                <option value="za">No. Tiket Z-A</option>
              </select>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-100">
              <tr>
                {["No.", "No. Tiket", "Pelanggan", "Jenis Layanan", "Tujuan Pengujian", "Jml Sampel",
                  "Nominal", "Dibayar", "Status", "Aksi"].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold
                    text-gray-500 uppercase tracking-wide whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {loading ? (
                <tr><td colSpan={10} className="px-4 py-14 text-center">
                  <span className="flex items-center justify-center gap-2 text-gray-400 text-sm">
                    <Spinner />Memuat data...
                  </span>
                </td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={10} className="px-4 py-14 text-center text-gray-400 text-sm">
                  {search ? "Tidak ada hasil yang cocok." : "Belum ada pengajuan dengan pembayaran terverifikasi."}
                </td></tr>
              ) : filtered.map((s, i) => (
                <tr key={s.id} className="hover:bg-[#F6F7FB] transition-colors">
                  <td className="px-4 py-3 text-gray-400 text-xs">{(page - 1) * PER_PAGE + i + 1}.</td>
                  <td className="px-4 py-3">
                    <span className="font-mono font-bold text-[#233B6E] text-xs">{s.no_ticket ?? "-"}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-xs text-gray-700 font-medium">{s.user_info?.fullname ?? `#${s.user_id}`}</div>
                    <div className="text-[11px] text-gray-400">{s.user_info?.email ?? `User #${s.user_id}`}</div>
                  </td>
                  <td className="px-4 py-3 font-medium text-gray-800">{s.type_service ?? "-"}</td>
                  <td className="px-4 py-3 text-gray-600 max-w-[200px]">
                    <span className="line-clamp-1">{s.purpose_of_test ?? "-"}</span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-full
                      bg-[#EEF0F8] text-[#233B6E] text-xs font-bold">
                      {s.samples_count ?? 0}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-gray-700 whitespace-nowrap">
                    {fmtRupiah(s.billing?.total_amount)}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                    {fmtDate(s.billing?.paid_at)}
                  </td>
                  <td className="px-4 py-3"><StatusPill status={s.process_status} /></td>
                  <td className="px-4 py-3">
                    <PaidSubmissionDeleteAction submission={s} onDeleted={handleSubmissionDeleted} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between flex-wrap gap-2">
          <span className="text-xs text-gray-400">
            Halaman {meta.page} dari {meta.total_pages} · {meta.total} data
          </span>
          <div className="flex items-center gap-1">
            <PBtn disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" className="w-3 h-3"><path d="M15 18l-6-6 6-6" /></svg>
            </PBtn>
            {Array.from({ length: meta.total_pages }, (_, i) => i + 1)
              .slice(Math.max(0, page - 3), Math.min(meta.total_pages, page + 2))
              .map(n => <PBtn key={n} active={n === page} onClick={() => setPage(n)}>{n}</PBtn>)}
            <PBtn disabled={page >= meta.total_pages} onClick={() => setPage(p => p + 1)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" className="w-3 h-3"><path d="M9 18l6-6-6-6" /></svg>
            </PBtn>
          </div>
        </div>
      </div>
    </div>
  );
}
