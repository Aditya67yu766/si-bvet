import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getAdminSubmissions, exportSubmissions } from "../../services/superAdminServices";
import { apiFetch } from "../../services/api";
import VerifiedSubmissionDeleteAction from "../../components/admin/VerifiedSubmissionDeleteAction";
import ExportDropdownButton from "../../components/admin/ExportDropdownButton";
import ExportNoticeToast from "../../components/admin/ExportNoticeToast";
import { downloadExportResponse } from "../../utils/submissionExport";
import BersihkanPengajuan from "./BersihkanPengajuan";

const VERIF_CONFIG = {
  unverified: { label: "Belum Diverifikasi", bg: "bg-yellow-100", text: "text-yellow-700", dot: "bg-yellow-500" },
  verified:   { label: "Sudah Diverifikasi", bg: "bg-green-100",  text: "text-green-700",  dot: "bg-green-500"  },
  rejected:   { label: "Ditolak",            bg: "bg-red-100",    text: "text-red-600",    dot: "bg-red-500"    },
};

const verifOf = (s) =>
  s === "pending_verification" ? "unverified" : s === "rejected" ? "rejected" : "verified";

const ALL_STATUSES = Object.entries(VERIF_CONFIG).map(([value, cfg]) => ({ value, label: cfg.label }));

function StatusPill({ status }) {
  const cfg = VERIF_CONFIG[verifOf(status)] ?? { label: status, bg: "bg-gray-100", text: "text-gray-600", dot: "bg-gray-400" };
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full
      text-xs font-semibold whitespace-nowrap ${cfg.bg} ${cfg.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

function Spinner() {
  return (
    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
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

const PER_PAGE = 20;

export default function PengajuanMasuk() {
  const navigate    = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const templateRef = useRef(null);

  const activeTab = searchParams.get("tab") === "bersihkan" ? "bersihkan" : "masuk";
  const [bersihkanRefreshKey, setBersihkanRefreshKey] = useState(0);

  // template
  const [uploadingTpl, setUploadingTpl] = useState(false);
  const [tplSuccess,   setTplSuccess]   = useState("");
  const [tplError,     setTplError]     = useState("");
  const [showTplModal, setShowTplModal] = useState(false);

  // submissions
  const [submissions,  setSubmissions]  = useState([]);
  const [meta,         setMeta]         = useState({ page: 1, total: 0, total_pages: 1 });
  const [loading,      setLoading]      = useState(true);
  const [error,        setError]        = useState("");
  const [deleteNotice, setDeleteNotice] = useState(null);
  const [page,         setPage]         = useState(1);
  const [search,       setSearch]       = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [sort, setSort] = useState("terbaru");

  // pilih & expor
  const [selectMode,     setSelectMode]     = useState(false);
  const [selectedIds,    setSelectedIds]    = useState(() => new Set());
  const [exportingMode,  setExportingMode]  = useState(null); // "all" | "selected" | null
  const [exportNotice,   setExportNotice]   = useState(null);
  const [exportingId,    setExportingId]    = useState(null);
  const exporting = exportingMode !== null;

  useEffect(() => {
    if (!exportNotice || exportNotice.type !== "success") return undefined;
    const timer = window.setTimeout(() => setExportNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [exportNotice]);

  const fetchData = async (p = 1) => {
    setLoading(true); setError("");
    try {
      const res  = await getAdminSubmissions(`?page=${p}&per_page=${PER_PAGE}`);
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
    if (activeTab !== "masuk") return;
    const timer = setTimeout(() => { fetchData(page); }, 0);
    return () => clearTimeout(timer);
  }, [page, activeTab]);

  const changeTab = (tab) => {
    if (tab === "bersihkan") {
      setSearchParams({ tab: "bersihkan" }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  const handleRefresh = () => {
    if (activeTab === "bersihkan") {
      setBersihkanRefreshKey(key => key + 1);
    } else {
      fetchData(page);
    }
  };

  const handleUploadTemplate = async (file) => {
    if (!file) return;
    setUploadingTpl(true); setTplSuccess(""); setTplError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res  = await apiFetch("/superadmin/submissions/samples/template", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? json.message ?? "Gagal mengupload template.");
      setTplSuccess("Template berhasil diupload. Pelanggan dapat mengunduh template terbaru di Step 2 pengajuan.");
      setShowTplModal(false);
    } catch (err) {
      setTplError(err.message ?? "Gagal mengupload template.");
    } finally {
      setUploadingTpl(false);
      if (templateRef.current) templateRef.current.value = "";
    }
  };

  const handleSubmissionDeleted = (id, message, cleanupPending) => {
    setSubmissions(current => current.filter(submission => submission.id !== id));
    setSelectedIds(current => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    setMeta(current => {
      const total = Math.max(0, current.total - 1);
      return { ...current, total, total_pages: Math.max(1, Math.ceil(total / PER_PAGE)) };
    });
    setDeleteNotice({ message, cleanupPending });
    if (submissions.length === 1 && page > 1) setPage(current => Math.max(1, current - 1));
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    const base = submissions.filter(s => {
      const matchStatus = filterStatus === "all" || verifOf(s.process_status) === filterStatus;
      const matchSearch = !q ||
        s.no_ticket?.toLowerCase().includes(q) ||
        s.type_service?.toLowerCase().includes(q) ||
        s.purpose_of_test?.toLowerCase().includes(q) ||
        String(s.user_id).includes(q);
      return matchStatus && matchSearch;
    });
    return [...base].sort((a, b) => {
      if (sort === "az") return (a.no_ticket ?? "").localeCompare(b.no_ticket ?? "");
      if (sort === "za") return (b.no_ticket ?? "").localeCompare(a.no_ticket ?? "");
      if (sort === "terlama") return (a.id ?? 0) - (b.id ?? 0);
      return (b.id ?? 0) - (a.id ?? 0);
    });
  }, [submissions, search, filterStatus, sort]);

  const countByStatus = useMemo(() => {
    const map = { all: submissions.length };
    submissions.forEach(s => { const v = verifOf(s.process_status); map[v] = (map[v] ?? 0) + 1; });
    return map;
  }, [submissions]);

  const toggleSelectOne = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allVisibleSelected = filtered.length > 0 && filtered.every(s => selectedIds.has(s.id));

  const toggleSelectAllVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        filtered.forEach(s => next.delete(s.id));
      } else {
        filtered.forEach(s => next.add(s.id));
      }
      return next;
    });
  };

  const openSelectMode = () => setSelectMode(true);
  const closeSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleExport = async (mode) => {
    if (exporting) return;

    const ids = Array.from(selectedIds);
    if (mode === "selected" && ids.length === 0) {
      setExportNotice({ type: "error", message: "Pilih minimal 1 pengajuan untuk diekspor." });
      return;
    }

    const payload = mode === "all"
      ? { export_all: true }
      : { export_all: false, submission_ids: ids };

    setExportingMode(mode);
    setExportNotice(null);
    try {
      const res = await exportSubmissions(payload);
      const fallbackName = `pengajuan_export_${Date.now()}.xlsx`;
      const filename = await downloadExportResponse(res, fallbackName, "Gagal mengekspor data.");
      setExportNotice({
        type: "success",
        message: mode === "all"
          ? `Berhasil mengekspor semua pengajuan ke Excel (${filename}).`
          : `Berhasil mengekspor ${ids.length} pengajuan ke Excel (${filename}).`,
      });
      closeSelectMode();
    } catch (err) {
      setExportNotice({ type: "error", message: err.message ?? "Gagal mengekspor data." });
    } finally {
      setExportingMode(null);
    }
  };

  const handleExportOne = async (submission) => {
    if (exportingId !== null) return;
    setExportingId(submission.id);
    setExportNotice(null);
    try {
      const res = await exportSubmissions({ export_all: false, submission_ids: [submission.id] });
      const fallbackName = `pengajuan_${submission.no_ticket ?? submission.id}.xlsx`;
      const filename = await downloadExportResponse(res, fallbackName, "Gagal mengekspor pengajuan.");
      setExportNotice({
        type: "success",
        message: `Berhasil mengekspor pengajuan ${submission.no_ticket ?? `#${submission.id}`} (${filename}).`,
      });
    } catch (err) {
      setExportNotice({ type: "error", message: err.message ?? "Gagal mengekspor pengajuan." });
    } finally {
      setExportingId(null);
    }
  };

  return (
    <>
      <div className="space-y-5">

        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#233B6E]">Pengajuan Masuk</h1>
            <p className="text-xs text-gray-400 mt-0.5">
              {activeTab === "bersihkan"
                ? "Hapus permanen pengajuan dengan pembayaran yang sudah terverifikasi (khusus superadmin)"
                : "Tinjauan dan verifikasi pengajuan uji sampel dari pelanggan"}
            </p>
          </div>
          <div className="flex items-center gap-2">

            <button onClick={handleRefresh}
              className="flex items-center gap-1.5 text-xs font-semibold text-[#233B6E]
                bg-[#EEF0F8] hover:bg-[#dde0f0] px-3 py-2 rounded-lg transition-colors">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
                <polyline points="23 4 23 10 17 10"/>
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
              </svg>
              Refresh
            </button>
          </div>
        </div>

        <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 shadow-sm">
          <button
            type="button"
            onClick={() => changeTab("masuk")}
            aria-pressed={activeTab === "masuk"}
            className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm
              font-semibold transition-all focus-visible:outline-none focus-visible:ring-2
              focus-visible:ring-[#233B6E]/30
              ${activeTab === "masuk"
                ? "bg-[#233B6E] text-white shadow-sm"
                : "text-gray-500 hover:bg-[#EEF0F8] hover:text-[#233B6E]"}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 flex-shrink-0">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="8" y1="13" x2="16" y2="13"/>
              <line x1="8" y1="17" x2="16" y2="17"/>
            </svg>
            Daftar Pengajuan
          </button>
          <button
            type="button"
            onClick={() => changeTab("bersihkan")}
            aria-pressed={activeTab === "bersihkan"}
            className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm
              font-semibold transition-all focus-visible:outline-none focus-visible:ring-2
              focus-visible:ring-[#233B6E]/30
              ${activeTab === "bersihkan"
                ? "bg-[#233B6E] text-white shadow-sm"
                : "text-gray-500 hover:bg-[#EEF0F8] hover:text-[#233B6E]"}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 flex-shrink-0">
              <path d="M3 6h18"/>
              <path d="M8 6V4h8v2"/>
              <path d="m19 6-1 14H6L5 6"/>
              <path d="M10 11v5M14 11v5"/>
            </svg>
            Bersihkan Pengajuan
          </button>
        </div>

        {activeTab === "bersihkan" ? (
          <BersihkanPengajuan embedded refreshKey={bersihkanRefreshKey} />
        ) : (
          <>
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
          <div className="bg-red-50 border border-red-200 text-red-600 text-sm
            rounded-xl px-4 py-3 flex items-center justify-between">
            {error}
            <button onClick={() => fetchData(page)}
              className="text-xs font-semibold hover:underline ml-4">Coba Lagi</button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setFilterStatus("all")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs
              font-semibold border transition-all
              ${filterStatus === "all"
                ? "bg-[#233B6E] text-white border-[#233B6E]"
                : "bg-white text-gray-500 border-gray-200 hover:border-[#233B6E] hover:text-[#233B6E]"}`}>
            Semua
            <span className={`inline-flex items-center justify-center w-4 h-4 rounded-full
              text-[10px] font-bold
              ${filterStatus === "all" ? "bg-white/20 text-white" : "bg-gray-100 text-gray-500"}`}>
              {countByStatus.all ?? 0}
            </span>
          </button>
          {ALL_STATUSES.map(s => (
            <button key={s.value} onClick={() => setFilterStatus(s.value)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs
                font-semibold border transition-all
                ${filterStatus === s.value
                  ? "bg-[#233B6E] text-white border-[#233B6E]"
                  : "bg-white text-gray-500 border-gray-200 hover:border-[#233B6E] hover:text-[#233B6E]"}`}>
              {s.label}
              {(countByStatus[s.value] ?? 0) > 0 && (
                <span className={`inline-flex items-center justify-center w-4 h-4 rounded-full
                  text-[10px] font-bold
                  ${filterStatus === s.value ? "bg-white/20 text-white" : "bg-gray-100 text-gray-500"}`}>
                  {countByStatus[s.value]}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Tabel */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 flex justify-between
            items-center gap-3 flex-wrap">
            <p className="text-xs text-gray-400">
              Total: <span className="font-bold text-[#233B6E]">{meta.total}</span> pengajuan
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                  strokeLinecap="round"
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                  <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                </svg>
                <input value={search} onChange={e => setSearch(e.target.value)}
                  placeholder="Cari no. tiket, layanan, tujuan..."
                  className="border border-gray-200 rounded-lg pl-9 pr-3 py-2 text-sm
                    outline-none focus:ring-2 focus:ring-[#233B6E]/20 focus:border-[#233B6E] w-56" />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-gray-400 font-medium whitespace-nowrap">Status:</span>
                <div className="relative">
                  <select value={filterStatus} onChange={e => { setFilterStatus(e.target.value); setPage(1); }}
                    className="appearance-none border border-gray-200 rounded-lg text-sm font-medium
                      text-gray-700 bg-white pl-3 pr-7 py-2 outline-none cursor-pointer
                      focus:ring-2 focus:ring-[#233B6E]/20 focus:border-[#233B6E]">
                    <option value="all">Semua Status</option>
                    <option value="unverified">Belum Diverifikasi</option>
                    <option value="verified">Sudah Diverifikasi</option>
                    <option value="rejected">Ditolak</option>
                  </select>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round"
                    className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2
                      text-gray-400 pointer-events-none">
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-gray-400 font-medium whitespace-nowrap">Urutkan:</span>
                <div className="relative">
                  <select value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}
                    className="appearance-none border border-gray-200 rounded-lg text-sm font-medium
                      text-gray-700 bg-white pl-3 pr-7 py-2 outline-none cursor-pointer
                      focus:ring-2 focus:ring-[#233B6E]/20 focus:border-[#233B6E]">
                    <option value="terbaru">Terbaru</option>
                    <option value="terlama">Terlama</option>
                  </select>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round"
                    className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2
                      text-gray-400 pointer-events-none">
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </div>
              </div>
              <button
                onClick={() => { setShowTplModal(true); setTplSuccess(""); setTplError(""); }}
                className="flex items-center gap-1.5 text-xs font-semibold text-white
                  bg-[#233B6E] hover:bg-[#1a2d56] px-3 py-2 rounded-lg transition-colors shadow-sm">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                  strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="17 8 12 3 7 8"/>
                  <line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
                Template
              </button>
              {!selectMode && (
                <ExportDropdownButton
                  exporting={exporting}
                  onExportAll={() => handleExport("all")}
                  onSelectRows={openSelectMode}
                />
              )}
            </div>
          </div>

          {selectMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#233B6E]/10
              bg-[#EEF0F8] px-4 py-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#233B6E] cursor-pointer select-none">
                <input type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="w-4 h-4 rounded border-gray-300 accent-[#233B6E] cursor-pointer" />
                Pilih Semua di Halaman Ini
                <span className="rounded-full bg-[#233B6E]/10 px-2 py-0.5 font-bold text-[#233B6E]">
                  {selectedIds.size} dipilih
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => handleExport("selected")}
                  disabled={exporting || selectedIds.size === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#233B6E]
                    px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors
                    hover:bg-[#1a2d56]
                    disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none">
                  {exportingMode === "selected" ? <Spinner /> : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                      strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                  )}
                  Export yang Dipilih{selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
                </button>
                <button type="button" onClick={() => handleExport("all")}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#233B6E]/20 bg-white
                    px-3 py-2 text-xs font-semibold text-[#233B6E] shadow-sm transition-colors
                    hover:border-[#233B6E]/40 hover:bg-[#EEF0F8]
                    disabled:cursor-not-allowed disabled:opacity-40">
                  {exportingMode === "all" ? <Spinner /> : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                      strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
                      <rect x="3" y="3" width="18" height="18" rx="3" />
                      <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
                    </svg>
                  )}
                  Export Semua Data
                </button>
                <button type="button" onClick={closeSelectMode} disabled={exporting}
                  className="rounded-lg px-3 py-2 text-xs font-semibold text-gray-500 transition-colors
                    hover:bg-white hover:text-gray-700 disabled:opacity-40">
                  Batal
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  {selectMode && (
                    <th className="px-4 py-3 text-left w-8">
                      <input type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        className="w-4 h-4 rounded border-gray-300 accent-[#233B6E] cursor-pointer" />
                    </th>
                  )}
                  {["No.", "No. Tiket", "User ID", "Jenis Layanan", "Tujuan Pengujian",
                    "Jml Sampel", "Status", "Aksi"].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold
                      text-gray-500 uppercase tracking-wide whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {loading ? (
                  <tr><td colSpan={selectMode ? 9 : 8} className="px-4 py-14 text-center">
                    <span className="flex items-center justify-center gap-2 text-gray-400 text-sm">
                      <Spinner />Memuat data...
                    </span>
                  </td></tr>
                ) : filtered.length === 0 ? (
                  <tr><td colSpan={selectMode ? 9 : 8} className="px-4 py-14 text-center text-gray-400 text-sm">
                    {search || filterStatus !== "all" ? "Tidak ada hasil yang cocok." : "Belum ada pengajuan masuk."}
                  </td></tr>
                ) : filtered.map((s, i) => (
                  <tr key={s.id}
                    className="hover:bg-[#F6F7FB] transition-colors cursor-pointer"
                    onClick={() => selectMode ? toggleSelectOne(s.id) : navigate(`detail/${s.id}`, { state: { submission: s } })}>
                    {selectMode && (
                      <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                        <input type="checkbox"
                          checked={selectedIds.has(s.id)}
                          onChange={() => toggleSelectOne(s.id)}
                          className="w-4 h-4 rounded border-gray-300 accent-[#233B6E] cursor-pointer" />
                      </td>
                    )}
                    <td className="px-4 py-3 text-gray-400 text-xs">{(page - 1) * PER_PAGE + i + 1}.</td>
                    <td className="px-4 py-3">
                      <span className="font-mono font-bold text-[#233B6E] text-xs">{s.no_ticket ?? "-"}</span>
                    </td>
                    <td className="px-4 py-3 text-gray-500 text-xs">#{s.user_id}</td>
                    <td className="px-4 py-3 font-medium text-gray-800">{s.type_service ?? "-"}</td>
                    <td className="px-4 py-3 text-gray-600 max-w-[200px]">
                      <span className="line-clamp-1">{s.purpose_of_test ?? "-"}</span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="inline-flex items-center justify-center
                        w-7 h-7 rounded-full bg-[#EEF0F8] text-[#233B6E] text-xs font-bold">
                        {s.samples_count ?? 0}
                      </span>
                    </td>
                    <td className="px-4 py-3"><StatusPill status={s.process_status} /></td>
                    <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleExportOne(s)}
                          disabled={exportingId !== null || exporting}
                          title="Export pengajuan ini ke Excel"
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#233B6E]/15
                            bg-[#EEF0F8] px-2.5 py-1.5 text-xs font-semibold text-[#233B6E] shadow-sm
                            transition-all hover:border-[#233B6E]/30 hover:bg-[#dde0f0] hover:shadow
                            disabled:cursor-not-allowed disabled:opacity-60">
                          {exportingId === s.id ? <Spinner /> : (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                              strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5" aria-hidden="true">
                              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                              <polyline points="14 2 14 8 20 8" />
                              <path d="m9 13 2 2 4-4" />
                            </svg>
                          )}
                          Export
                        </button>
                        <VerifiedSubmissionDeleteAction
                          submission={s}
                          onDeleted={handleSubmissionDeleted}
                        />
                        <button
                          onClick={() => navigate(`detail/${s.id}`, { state: { submission: s } })}
                          className="inline-flex items-center gap-1.5 text-[#233B6E]
                            text-xs font-semibold hover:underline whitespace-nowrap">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
                            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
                            className="w-4 h-4">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                            <circle cx="12" cy="12" r="3"/>
                          </svg>
                          Detail
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-gray-100 flex items-center
            justify-between flex-wrap gap-2">
            <span className="text-xs text-gray-400">
              Halaman {meta.page} dari {meta.total_pages} · {meta.total} data
            </span>
            <div className="flex items-center gap-1">
              <PBtn disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" className="w-3 h-3"><path d="M15 18l-6-6 6-6"/></svg>
              </PBtn>
              {Array.from({ length: meta.total_pages }, (_, i) => i + 1)
                .slice(Math.max(0, page - 3), Math.min(meta.total_pages, page + 2))
                .map(n => <PBtn key={n} active={n === page} onClick={() => setPage(n)}>{n}</PBtn>)}
              <PBtn disabled={page >= meta.total_pages} onClick={() => setPage(p => p + 1)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" className="w-3 h-3"><path d="M9 18l6-6-6-6"/></svg>
              </PBtn>
            </div>
          </div>
        </div>
          </>
        )}
      </div>

      {tplSuccess && (
        <div className="fixed bottom-24 right-5 z-50 max-w-sm bg-green-600 text-white
          text-sm font-semibold px-5 py-3 rounded-xl shadow-xl flex items-start gap-3">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
            strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 flex-shrink-0 mt-0.5">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
          <span className="flex-1">{tplSuccess}</span>
          <button onClick={() => setTplSuccess("")}
            className="opacity-70 hover:opacity-100 flex-shrink-0">
            <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" className="w-3.5 h-3.5">
              <path d="M1 1l12 12M13 1L1 13"/>
            </svg>
          </button>
        </div>
      )}

      <ExportNoticeToast notice={exportNotice} onClose={() => setExportNotice(null)} />

      {showTplModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowTplModal(false)} />
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="h-1 bg-[#233B6E] rounded-t-2xl" />
            <div className="px-6 py-5 space-y-4">

              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-[#233B6E] text-base">Import Template Excel</h2>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Upload file template yang akan diunduh customer di Step 2 pengajuan massal.
                  </p>
                </div>
                <button onClick={() => setShowTplModal(false)}
                  className="text-gray-400 hover:text-gray-600 flex-shrink-0">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" className="w-5 h-5">
                    <path d="M18 6L6 18M6 6l12 12"/>
                  </svg>
                </button>
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3
                text-xs text-blue-700 space-y-1">
                <p className="font-semibold mb-1">Cara kerja:</p>
                <ol className="list-decimal list-inside space-y-0.5 text-blue-600">
                  <li>Upload template Excel di sini (superadmin)</li>
                  <li>Customer buka Pengajuan Uji Sampel → Step 2</li>
                  <li>Customer centang "pengajuan massal" → klik <strong>Unduh</strong></li>
                  <li>Customer isi template, lalu unggah kembali di Step 2</li>
                </ol>
              </div>

              {tplError && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-sm
                  rounded-xl px-4 py-3">
                  {tplError}
                </div>
              )}

              <div
                className="border-2 border-dashed border-gray-200 rounded-xl p-6
                  text-center cursor-pointer hover:border-[#233B6E]/50 hover:bg-[#F6F7FB]
                  transition-colors"
                onClick={() => templateRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => {
                  e.preventDefault();
                  const file = e.dataTransfer.files[0];
                  if (file) handleUploadTemplate(file);
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
                  strokeLinecap="round" strokeLinejoin="round"
                  className="w-10 h-10 mx-auto text-gray-300 mb-2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="17 8 12 3 7 8"/>
                  <line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
                {uploadingTpl ? (
                  <div className="flex items-center justify-center gap-2 text-sm text-gray-500">
                    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10"
                        stroke="currentColor" strokeWidth="4"/>
                      <path className="opacity-75" fill="currentColor"
                        d="M4 12a8 8 0 018-8v8H4z"/>
                    </svg>
                    Mengupload...
                  </div>
                ) : (
                  <>
                    <p className="text-sm font-semibold text-gray-600">
                      Klik atau drag &amp; drop file di sini
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      Format: .xlsx, .xls, .csv · Maks. 10 MB
                    </p>
                  </>
                )}
                <input ref={templateRef} type="file" accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={e => {
                    const file = e.target.files[0];
                    if (file) handleUploadTemplate(file);
                  }}
                />
              </div>

              <div className="flex justify-end pt-1">
                <button onClick={() => setShowTplModal(false)} disabled={uploadingTpl}
                  className="px-4 py-2 text-sm font-semibold text-gray-500
                    bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors
                    disabled:opacity-60">
                  Batal
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
