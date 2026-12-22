import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  getBimtekMagangApplications,
  getBimtekMagangDocument,
  reviewBimtekMagangApplication,
  deleteBimtekMagangApplication,
  verifyBimtekMagangApplicationWithReplyLetter,
  sendBimtekMagangReplyLetter,
} from "../../services/adminServices";
import { resolveFileUrl } from "../../utils/fileUrl";
import { blobToDataUrl, isImageUrl, writeDocumentLoading, writeImageViewer } from "../../utils/documentPreview";
import ActionAlert from "../../components/ActionAlert";

const DOCUMENTS = [
  { key: "identity", label: "Identitas" },
  { key: "request-letter", label: "Surat Permohonan" },
  { key: "proposal", label: "Proposal" },
  { key: "consultation-proof", label: "Bukti Konsultasi" },
];

const VERIFIED_STATUSES = new Set(["Berkas Terverifikasi", "Surat Balasan Terkirim"]);

const STATUS_FILTERS = [
  { value: "all", label: "Semua" },
  { value: "Menunggu Verifikasi", label: "Menunggu Verifikasi" },
  { value: "Berkas Terverifikasi", label: "Berkas Terverifikasi" },
  { value: "Surat Balasan Terkirim", label: "Surat Balasan Terkirim" },
  { value: "Berkas Tidak Terverifikasi", label: "Tidak Terverifikasi" },
];

const TYPE_FILTERS = [
  { value: "all", label: "Semua Jenis" },
  { value: "bimtek", label: "BIMTEK" },
  { value: "magang", label: "Magang / Penelitian" },
];

const isVerifiedApplication = (application) => VERIFIED_STATUSES.has(application.status);

const statusBadgeClass = (status) =>
  status === "Berkas Terverifikasi"
    ? "bg-green-100 text-green-800"
    : status === "Berkas Tidak Terverifikasi"
      ? "bg-red-100 text-red-700"
      : status === "Surat Balasan Terkirim"
        ? "bg-blue-100 text-blue-800"
        : "bg-yellow-100 text-yellow-800";

function formatDate(value) {
  return value
    ? new Date(value).toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "-";
}

function sanitizeFilePart(value) {
  return String(value ?? "")
    .replace(/[\\/:*?"<>|\r\n]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function extensionOf(url, blobType = "") {
  try {
    const pathname = new URL(url, window.location.origin).pathname;
    const match = pathname.match(/\.([A-Za-z0-9]{2,5})$/);
    if (match) return `.${match[1].toLowerCase()}`;
  } catch {
    // Abaikan URL yang tidak dapat diparse, lanjut ke deteksi dari tipe berkas.
  }
  const byType = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
  };
  return byType[blobType] ?? "";
}

function documentFileName(application, document, url, blob) {
  const customer = sanitizeFilePart(application.user_info?.fullname) || `Pengajuan-${application.id}`;
  const label = sanitizeFilePart(document.label) || "Dokumen";
  return `${label} - ${customer} - ${application.id}${extensionOf(url, blob?.type)}`;
}

export default function BimtekMagangApplications() {
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [downloading, setDownloading] = useState("");
  const [reviewNotes, setReviewNotes] = useState({});
  const [replyFiles, setReplyFiles] = useState({});
  const [actioning, setActioning] = useState("");
  const [search, setSearch] = useState("");
  const [deletionTarget, setDeletionTarget] = useState(null);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [deletionError, setDeletionError] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkTargets, setBulkTargets] = useState([]);
  const [bulkSelected, setBulkSelected] = useState(() => new Set());
  const [bulkPassword, setBulkPassword] = useState("");
  const [bulkReason, setBulkReason] = useState("");
  const [bulkError, setBulkError] = useState("");
  const [bulkFailures, setBulkFailures] = useState([]);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 });
  const isSuperAdmin = useLocation().pathname.startsWith("/superadmin");

  const loadApplications = useCallback(async () => {
    try {
      const response = await getBimtekMagangApplications();
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Gagal memuat pengajuan.");
      setError("");
      setApplications(json.data ?? []);
    } catch (err) {
      setError(err.message ?? "Gagal memuat pengajuan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    getBimtekMagangApplications()
      .then(async (response) => {
        const json = await response.json();
        if (!response.ok) throw new Error(json.error ?? "Gagal memuat pengajuan.");
        if (active) setApplications(json.data ?? []);
      })
      .catch((err) => {
        if (active) setError(err.message ?? "Gagal memuat pengajuan.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const downloadDocument = async (application, doc) => {
    const key = `${application.id}-${doc.key}`;
    if (downloading === key) return;

    const preview = window.open("about:blank", "_blank");
    if (!preview) {
      setError("Izinkan pop-up di browser untuk membuka dokumen.");
      return;
    }

    writeDocumentLoading(preview);
    setDownloading(key);
    setError("");
    try {
      const response = await getBimtekMagangDocument(application.id, doc.key);
      if (!response.ok) {
        const json = await response.json().catch(() => ({}));
        throw new Error(json.error ?? "Gagal membuka dokumen.");
      }
      const json = await response.json();
      const url = resolveFileUrl(json.data?.url);
      if (!url) throw new Error("Berkas dokumen tidak tersedia.");

      // PDF dan dokumen lain, termasuk bukti konsultasi, dibuka di tab baru
      // seperti unduhan proposal agar bisa dilihat dan diunduh dari viewer browser.
      if (!isImageUrl(url) || doc.key === "consultation-proof") {
        preview.opener = null;
        preview.location.href = url;
        return;
      }

      // Gambar persyaratan lain tidak punya tombol unduh di viewer bawaan browser,
      // jadi tampilkan pratinjau dengan tombol unduh sendiri.
      let blob = null;
      try {
        const fileResponse = await fetch(url, { cache: "no-store" });
        if (!fileResponse.ok) {
          throw new Error(`Gagal membuka berkas (kode ${fileResponse.status}).`);
        }
        blob = await fileResponse.blob();
      } catch (fetchError) {
        if (fetchError instanceof TypeError) {
          // Bila browser memblokir pengambilan berkas langsung (mis. CORS),
          // tetap buka berkasnya di tab baru agar dapat dilihat.
          preview.opener = null;
          preview.location.href = url;
          return;
        }
        throw fetchError;
      }

      if (blob.size === 0 || blob.type.startsWith("text/html")) {
        // Server mengembalikan halaman, bukan gambar: buka langsung di tab baru.
        preview.opener = null;
        preview.location.href = url;
        return;
      }

      writeImageViewer(preview, {
        title: doc.label,
        subtitle: `${application.user_info?.fullname ?? "Customer"} · Pengajuan #${application.id}`,
        fileName: documentFileName(application, doc, url, blob),
        dataUrl: await blobToDataUrl(blob),
      });
      preview.opener = null;
    } catch (err) {
      preview.close();
      setError(err.message ?? "Gagal membuka dokumen.");
    } finally {
      setDownloading("");
    }
  };

  const reviewApplication = async (application, verified) => {
    const note = (reviewNotes[application.id] ?? "").trim();
    if (!verified && !note) {
      setError("Isi alasan berkas tidak terverifikasi terlebih dahulu.");
      return;
    }
    const replyFile = replyFiles[application.id];
    if (verified && !replyFile) {
      setError("Unggah surat balasan PDF sebelum memverifikasi pengajuan.");
      return;
    }
    if (verified && (replyFile.size === 0 || replyFile.size > 10 * 1024 * 1024 || !replyFile.name.toLowerCase().endsWith(".pdf"))) {
      setError("Surat balasan harus berupa PDF berukuran maksimal 10 MB.");
      return;
    }
    const key = `${application.id}-review`;
    setActioning(key);
    setError("");
    setSuccess("");
    try {
      let response;
      if (verified) {
        const formData = new FormData();
        formData.append("reply_letter", replyFile);
        response = await verifyBimtekMagangApplicationWithReplyLetter(application.id, formData);
      } else {
        response = await reviewBimtekMagangApplication(application.id, { verified, note });
      }
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Gagal menyimpan verifikasi.");
      setSuccess(verified
        ? "Dokumen berhasil diverifikasi dan surat balasan tersimpan."
        : "Status pengajuan diperbarui menjadi tidak terverifikasi.");
      setReviewNotes((current) => ({ ...current, [application.id]: "" }));
      setReplyFiles((current) => ({ ...current, [application.id]: null }));
      await loadApplications();
    } catch (err) {
      setError(err.message ?? "Gagal menyimpan verifikasi dan surat balasan.");
    } finally {
      setActioning("");
    }
  };

  const sendReplyLetter = async (application) => {
    const file = replyFiles[application.id];
    if (!file) {
      setError("Pilih surat balasan PDF yang akan dikirim.");
      return;
    }
    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      setError("Surat balasan harus berukuran maksimal 10 MB.");
      return;
    }
    const key = `${application.id}-reply`;
    setActioning(key);
    setError("");
    setSuccess("");
    try {
      const formData = new FormData();
      formData.append("reply_letter", file);
      const response = await sendBimtekMagangReplyLetter(application.id, formData);
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Gagal mengirim surat balasan.");
      setSuccess("Surat balasan berhasil dikirim kepada pelanggan.");
      setReplyFiles((current) => ({ ...current, [application.id]: null }));
      await loadApplications();
    } catch (err) {
      setError(err.message ?? "Gagal mengirim surat balasan.");
    } finally {
      setActioning("");
    }
  };

  const deleteApplication = async (application) => {
    setDeletionTarget(application);
    setDeletePassword("");
    setDeleteReason("");
    setDeletionError("");
  };

  const closeDeleteDialog = useCallback(() => {
    if (actioning) return;
    setDeletionTarget(null);
    setDeletePassword("");
    setDeleteReason("");
    setDeletionError("");
  }, [actioning]);

  const confirmDeleteApplication = async (event) => {
    event.preventDefault();
    if (!deletionTarget) return;

    const application = deletionTarget;
    const key = `${application.id}-delete`;
    setActioning(key);
    setDeletionError("");
    setSuccess("");
    try {
      const response = await deleteBimtekMagangApplication(application.id, {
        current_password: deletePassword,
        reason: deleteReason.trim(),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Gagal menghapus pengajuan.");
      setApplications((current) => current.filter((item) => item.id !== application.id));
      setSuccess(json.message ?? "Pengajuan berhasil dihapus.");
      setDeletionTarget(null);
      setDeletePassword("");
      setDeleteReason("");
    } catch (err) {
      setDeletionError(err.message ?? "Gagal menghapus pengajuan.");
    } finally {
      setDeletePassword("");
      setActioning("");
    }
  };

  const openBulkDelete = () => {
    const candidates = filteredApplications.filter(isVerifiedApplication);
    if (candidates.length === 0) {
      setError("Tidak ada pengajuan terverifikasi pada filter saat ini.");
      return;
    }
    setBulkTargets(candidates);
    setBulkSelected(new Set(candidates.map((application) => application.id)));
    setBulkPassword("");
    setBulkReason("");
    setBulkError("");
    setBulkFailures([]);
    setBulkProgress({ done: 0, total: 0 });
    setBulkOpen(true);
  };

  const closeBulkDelete = useCallback(() => {
    if (bulkRunning) return;
    setBulkOpen(false);
    setBulkTargets([]);
    setBulkSelected(new Set());
    setBulkPassword("");
    setBulkReason("");
    setBulkError("");
    setBulkFailures([]);
    setBulkProgress({ done: 0, total: 0 });
  }, [bulkRunning]);

  const toggleBulkTarget = (id) => {
    if (bulkRunning) return;
    setBulkSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allBulkSelected = bulkTargets.length > 0 && bulkTargets.every((application) => bulkSelected.has(application.id));

  const toggleBulkAll = () => {
    if (bulkRunning) return;
    setBulkSelected(allBulkSelected
      ? new Set()
      : new Set(bulkTargets.map((application) => application.id)));
  };

  const confirmBulkDelete = async (event) => {
    event.preventDefault();
    if (bulkRunning) return;

    const targets = bulkTargets.filter((application) => bulkSelected.has(application.id));
    if (targets.length === 0) {
      setBulkError("Pilih minimal satu pengajuan yang akan dihapus.");
      return;
    }

    const reason = bulkReason.trim();
    if (!reason) {
      setBulkError("Alasan penghapusan wajib diisi.");
      return;
    }
    if (!bulkPassword.trim()) {
      setBulkError("Password akun admin wajib diisi.");
      return;
    }

    setBulkRunning(true);
    setBulkError("");
    setBulkFailures([]);
    setBulkProgress({ done: 0, total: targets.length });
    setSuccess("");

    const deletedIds = [];
    const failures = [];
    let authFailed = false;

    for (let index = 0; index < targets.length; index += 1) {
      const application = targets[index];
      let failureMessage = "Gagal menghapus pengajuan.";
      try {
        const response = await deleteBimtekMagangApplication(application.id, {
          current_password: bulkPassword,
          reason,
        });
        let json = {};
        try {
          json = await response.json();
        } catch {
          json = {};
        }
        if (!response.ok) {
          failureMessage = json.error ?? failureMessage;
          if (response.status === 401 || response.status === 403) authFailed = true;
          throw new Error(failureMessage);
        }
        deletedIds.push(application.id);
      } catch (err) {
        failures.push({
          id: application.id,
          name: application.user_info?.fullname ?? `Pengajuan #${application.id}`,
          message: err.message ?? failureMessage,
        });
        if (authFailed) break;
      } finally {
        setBulkProgress({ done: index + 1, total: targets.length });
      }
    }

    if (deletedIds.length > 0) {
      const deletedSet = new Set(deletedIds);
      setApplications((current) => current.filter((application) => !deletedSet.has(application.id)));
    }

    const remaining = targets.filter((application) => !deletedIds.includes(application.id));
    setBulkPassword("");

    if (failures.length === 0) {
      setBulkOpen(false);
      setBulkTargets([]);
      setBulkSelected(new Set());
      setBulkReason("");
      setBulkProgress({ done: 0, total: 0 });
      setSuccess(`${deletedIds.length} pengajuan terverifikasi berhasil dihapus permanen.`);
    } else {
      setBulkTargets(remaining);
      setBulkSelected(new Set(remaining.map((application) => application.id)));
      setBulkFailures(failures);
      setBulkError(
        `${deletedIds.length} pengajuan dihapus, ${failures.length} gagal` +
        (remaining.length > failures.length ? `, ${remaining.length - failures.length} belum diproses` : "") +
        "." +
        (authFailed ? " Password salah atau sesi berakhir; masukkan password yang benar untuk melanjutkan." : "")
      );
    }

    setBulkRunning(false);
  };

  useEffect(() => {
    if (!bulkOpen && !deletionTarget) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      if (bulkOpen) closeBulkDelete();
      if (deletionTarget) closeDeleteDialog();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bulkOpen, deletionTarget, actioning, bulkRunning, closeBulkDelete, closeDeleteDialog]);

  const normalizedSearch = search.trim().toLocaleLowerCase("id-ID");
  const searchFiltered = applications.filter((application) => {
    const user = application.user_info ?? {};
    return [
      user.fullname,
      user.institution,
      user.email,
      user.phone,
      application.request_type === "bimtek" ? "Bimbingan Teknis" : "Magang / Penelitian",
      application.topic,
      application.status,
      application.review_note,
    ].some((value) => String(value ?? "").toLocaleLowerCase("id-ID").includes(normalizedSearch));
  });

  const typeFiltered = typeFilter === "all"
    ? searchFiltered
    : searchFiltered.filter((application) => application.request_type === typeFilter);

  const filteredApplications = statusFilter === "all"
    ? typeFiltered
    : typeFiltered.filter((application) => application.status === statusFilter);

  const statusCounts = typeFiltered.reduce((counts, application) => {
    counts[application.status] = (counts[application.status] ?? 0) + 1;
    return counts;
  }, {});

  const verifiedVisible = filteredApplications.filter(isVerifiedApplication);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-bold text-[#233B6E]">Pengajuan BIMTEK / Magang</h1>
        <p className="mt-1 text-sm text-gray-500">Daftar permohonan customer beserta dokumen persyaratannya.</p>
      </header>

      <ActionAlert type="error" message={error} onClose={() => setError("")} />
      <ActionAlert type="success" message={success} onClose={() => setSuccess("")} />

      <label className="block">
        <span className="sr-only">Cari pengajuan BIMTEK/Magang</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Cari nama, instansi, jenis, topik, atau status..."
          className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-800 outline-none transition focus:border-[#415F9D] focus:ring-2 focus:ring-[#415F9D]/20"
        />
      </label>

      <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold text-gray-400">Jenis</span>
          {TYPE_FILTERS.map((option) => (
            <button key={option.value} type="button"
              onClick={() => setTypeFilter(option.value)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-all ${
                typeFilter === option.value
                  ? "border-[#233B6E] bg-[#233B6E] text-white"
                  : "border-gray-200 bg-white text-gray-500 hover:border-[#233B6E] hover:text-[#233B6E]"
              }`}>
              {option.label}
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
          <span className="mr-1 text-xs font-semibold text-gray-400">Status</span>
          {STATUS_FILTERS.map((option) => {
            const count = option.value === "all"
              ? typeFiltered.length
              : (statusCounts[option.value] ?? 0);
            return (
              <button key={option.value} type="button"
                onClick={() => setStatusFilter(option.value)}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all ${
                  statusFilter === option.value
                    ? "border-[#233B6E] bg-[#233B6E] text-white"
                    : "border-gray-200 bg-white text-gray-500 hover:border-[#233B6E] hover:text-[#233B6E]"
                }`}>
                {option.label}
                {count > 0 && (
                  <span className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                    statusFilter === option.value ? "bg-white/20 text-white" : "bg-gray-100 text-gray-500"
                  }`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-gray-500">
          Menampilkan <span className="font-bold text-[#233B6E]">{filteredApplications.length}</span> dari {applications.length} pengajuan
        </p>
        <button type="button" onClick={openBulkDelete}
          disabled={bulkRunning || verifiedVisible.length === 0}
          title="Hapus permanen data berstatus Berkas Terverifikasi atau Surat Balasan Terkirim sesuai pencarian dan filter saat ini."
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
            <path d="M3 6h18" />
            <path d="M8 6V4h8v2" />
            <path d="m19 6-1 14H6L5 6" />
            <path d="M10 11v5M14 11v5" />
          </svg>
          Hapus terverifikasi{verifiedVisible.length > 0 ? ` (${verifiedVisible.length})` : ""}
        </button>
      </div>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {loading ? (
          <p className="p-6 text-sm text-gray-500">Memuat pengajuan...</p>
        ) : applications.length === 0 ? (
          <p className="p-6 text-sm text-gray-500">Belum ada pengajuan BIMTEK/Magang.</p>
        ) : filteredApplications.length === 0 ? (
          <p className="p-6 text-sm text-gray-500">Tidak ada pengajuan yang cocok dengan pencarian atau filter.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-[#EEF0F8] text-xs uppercase tracking-wide text-[#233B6E]">
                <tr>
                  <th className="px-4 py-3">Pemohon</th>
                  <th className="px-4 py-3">Jenis / Topik</th>
                  <th className="px-4 py-3">Periode</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Dokumen</th>
                  <th className="px-4 py-3">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredApplications.map((application) => {
                  const user = application.user_info ?? {};
                  return (
                    <tr key={application.id} className="align-top">
                      <td className="px-4 py-4">
                        <p className="font-semibold text-gray-800">{user.fullname ?? "Customer"}</p>
                        <p className="mt-1 text-xs text-gray-500">{user.institution || "-"}</p>
                        <p className="mt-1 text-xs text-gray-500">{user.email ?? ""}</p>
                        <p className="mt-1 text-xs text-gray-500">{user.phone ?? ""}</p>
                      </td>
                      <td className="max-w-sm px-4 py-4">
                        <p className="font-semibold text-[#233B6E]">
                          {application.request_type === "bimtek" ? "Bimbingan Teknis" : "Magang / Penelitian"}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-gray-600">{application.topic}</p>
                        <p className="mt-1 text-xs text-gray-400">Dikirim {formatDate(application.created_at)}</p>
                      </td>
                      <td className="px-4 py-4 text-gray-600">
                        {formatDate(application.start_date)} – {formatDate(application.end_date)}
                      </td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                          statusBadgeClass(application.status)
                        }`}>
                          {application.status}
                        </span>
                        {application.review_note && (
                          <p className="mt-2 max-w-[220px] text-xs text-red-700">
                            Catatan: {application.review_note}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-col items-start gap-2">
                          {DOCUMENTS.filter((document) => (
                            document.key !== "consultation-proof" || application.consultation_proof_available
                          )).map((document) => {
                            const key = `${application.id}-${document.key}`;
                            return (
                              <button key={document.key} type="button"
                                disabled={downloading === key}
                                onClick={() => downloadDocument(application, document)}
                                className="text-left text-xs font-semibold text-[#233B6E] underline decoration-[#F5C400] underline-offset-2 hover:text-[#415F9D] disabled:opacity-50">
                                {downloading === key ? "Mengunduh..." : `Unduh ${document.label}`}
                              </button>
                            );
                          })}
                          {application.reply_letter_available && (
                            <button type="button"
                              disabled={downloading === `${application.id}-reply-letter`}
                              onClick={() => downloadDocument(application, { key: "reply-letter", label: "Surat Balasan" })}
                              className="text-left text-xs font-bold text-green-700 underline decoration-green-300 underline-offset-2 disabled:opacity-50">
                              {downloading === `${application.id}-reply-letter` ? "Membuka..." : "Lihat Surat Balasan"}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="min-w-[240px] px-4 py-4">
                        <div className="space-y-3">
                          {application.status === "Menunggu Verifikasi" ? (
                            application.request_type === "magang" ? (
                                <div className="space-y-2">
                                  <Link to={`${isSuperAdmin ? "/superadmin" : "/admin"}/bimtek-magang/pembayaran`}
                                    className="inline-flex rounded-lg bg-[#233B6E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1a2d56]">
                                    Kelola e-billing dan pembayaran
                                  </Link>
                                  <label className="block text-xs font-semibold text-[#233B6E]">
                                    Alasan penolakan <span className="font-normal text-gray-500">(wajib diisi jika menolak)</span>
                                    <textarea value={reviewNotes[application.id] ?? ""}
                                      onChange={(event) => setReviewNotes((current) => ({
                                        ...current,
                                        [application.id]: event.target.value,
                                      }))}
                                      maxLength={2000}
                                      placeholder="Contoh: proposal belum ditandatangani atau dokumen tidak sesuai persyaratan."
                                      className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-xs font-normal focus:border-[#415F9D] focus:outline-none" />
                                  </label>
                                  <button type="button"
                                    disabled={actioning === `${application.id}-review` || !(reviewNotes[application.id] ?? "").trim()}
                                    onClick={() => reviewApplication(application, false)}
                                    className="rounded-lg bg-[#F5C400] px-3 py-2 text-xs font-semibold text-[#233B6E] hover:bg-[#e0b300] disabled:cursor-not-allowed disabled:opacity-50">
                                    Tidak Terverifikasi
                                  </button>
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  <label className="block text-xs font-semibold text-[#233B6E]">
                                    Alasan penolakan <span className="font-normal text-gray-500">(wajib diisi jika menolak)</span>
                                    <textarea value={reviewNotes[application.id] ?? ""}
                                      onChange={(event) => setReviewNotes((current) => ({
                                        ...current,
                                        [application.id]: event.target.value,
                                      }))}
                                      maxLength={2000}
                                      placeholder="Contoh: proposal belum ditandatangani atau dokumen tidak sesuai persyaratan."
                                      className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-xs font-normal focus:border-[#415F9D] focus:outline-none" />
                                  </label>
                                  <label className="block text-xs font-semibold text-[#233B6E]">
                                    Surat balasan PDF (wajib saat verifikasi)
                                    <input type="file" accept=".pdf,application/pdf"
                                      onChange={(event) => setReplyFiles((current) => ({
                                        ...current,
                                        [application.id]: event.target.files?.[0] ?? null,
                                      }))}
                                      className="mt-1 block w-full text-xs font-normal text-gray-600 file:mr-2 file:rounded-md file:border-0 file:bg-[#EEF0F8] file:px-2 file:py-1.5 file:font-semibold file:text-[#233B6E]" />
                                  </label>
                                  <div className="flex flex-wrap gap-2">
                                    <button type="button"
                                      disabled={actioning === `${application.id}-review`}
                                      onClick={() => reviewApplication(application, true)}
                                      className="rounded-lg bg-[#233B6E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1a2d56] disabled:opacity-50">
                                      Verifikasi
                                    </button>
                                    <button type="button"
                                      disabled={actioning === `${application.id}-review` || !(reviewNotes[application.id] ?? "").trim()}
                                      onClick={() => reviewApplication(application, false)}
                                      className="rounded-lg bg-[#F5C400] px-3 py-2 text-xs font-semibold text-[#233B6E] hover:bg-[#e0b300] disabled:cursor-not-allowed disabled:opacity-50">
                                      Tidak Terverifikasi
                                    </button>
                                  </div>
                                </div>
                              )
                          ) : application.status === "Berkas Terverifikasi" ? (
                            <div className="space-y-2">
                              <label className="block text-xs font-semibold text-[#233B6E]">
                                Surat balasan PDF
                                <input type="file" accept=".pdf,application/pdf"
                                  onChange={(event) => setReplyFiles((current) => ({
                                    ...current,
                                    [application.id]: event.target.files?.[0] ?? null,
                                  }))}
                                  className="mt-1 block w-full text-xs font-normal text-gray-600 file:mr-2 file:rounded-md file:border-0 file:bg-[#EEF0F8] file:px-2 file:py-1.5 file:font-semibold file:text-[#233B6E]" />
                              </label>
                              <button type="button" disabled={actioning === `${application.id}-reply`}
                                onClick={() => sendReplyLetter(application)}
                                className="rounded-lg bg-[#233B6E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1a2d56] disabled:opacity-50">
                                {actioning === `${application.id}-reply` ? "Mengirim..." : "Kirim Surat Balasan"}
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-gray-400">Tidak ada tindakan tersedia.</span>
                          )}
                          <button
                            type="button"
                            disabled={bulkRunning || actioning === `${application.id}-delete`}
                            onClick={() => deleteApplication(application)}
                            aria-label={`Hapus pengajuan ${application.user_info?.fullname ?? `#${application.id}`}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                              strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                              <path d="M3 6h18" />
                              <path d="M8 6V4h8v2" />
                              <path d="m19 6-1 14H6L5 6" />
                              <path d="M10 11v5M14 11v5" />
                            </svg>
                            {actioning === `${application.id}-delete` ? "Menghapus..." : "Hapus"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <button type="button" onClick={() => { setLoading(true); loadApplications(); }} disabled={loading}
        className="rounded-lg border border-[#233B6E] px-4 py-2 text-sm font-semibold text-[#233B6E] hover:bg-[#EEF0F8] disabled:opacity-50">
        Muat ulang
      </button>
      {deletionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDeleteDialog();
          }}>
          <section role="dialog" aria-modal="true" aria-labelledby="delete-application-title"
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl">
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
                  <h2 id="delete-application-title" className="text-base font-bold text-red-800">
                    Hapus pengajuan secara permanen?
                  </h2>
                  <p className="mt-1 text-sm text-red-700">
                    {deletionTarget.user_info?.fullname ?? "Customer"}
                    {" · "}
                    {deletionTarget.request_type === "bimtek" ? "Bimbingan Teknis" : "Magang / Penelitian"}
                    {" · "}
                    <span className="font-semibold">{deletionTarget.status}</span>
                  </p>
                </div>
              </div>
            </div>
            <div className="px-6 py-5">
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800">
                Pengajuan #{deletionTarget.id} akan dihapus permanen dari sistem, termasuk semua dokumen yang diunggah dan data pembayarannya. Data yang sudah dihapus tidak bisa dikembalikan.
                {" "}Jika pembayaran sudah dilakukan, dana tetap tercatat pada kanal pembayaran resmi dan tidak otomatis dikembalikan.
                {deletionTarget.billing?.payment_status === "paid" && " Catatan: pembayaran untuk pengajuan ini sudah lunas."}
              </div>
              <ActionAlert type="error" message={deletionError} />
              <form className="mt-5 space-y-4" onSubmit={confirmDeleteApplication}>
                <label className="block text-sm font-semibold text-gray-700">
                  Alasan penghapusan
                  <textarea value={deleteReason} onChange={(event) => setDeleteReason(event.target.value)}
                    maxLength={500} required rows={3}
                    placeholder="Contoh: permohonan duplikat berdasarkan permintaan pemohon"
                    className="mt-1 w-full rounded-lg border border-gray-300 p-3 text-sm font-normal focus:border-[#415F9D] focus:outline-none focus:ring-2 focus:ring-[#415F9D]/20" />
                </label>
                <label className="block text-sm font-semibold text-gray-700">
                  Password akun admin yang sedang login
                  <input type="password" value={deletePassword}
                    onChange={(event) => setDeletePassword(event.target.value)}
                    autoComplete="current-password" required
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal focus:border-[#415F9D] focus:outline-none focus:ring-2 focus:ring-[#415F9D]/20" />
                </label>
                <p className="text-xs text-gray-500">
                  Password hanya dipakai untuk memastikan tindakan ini benar-benar Anda. Password tidak disimpan, dan penghapusan akan tercatat pada riwayat aktivitas.
                </p>
                <div className="flex justify-end gap-3 pt-1">
                  <button type="button" disabled={Boolean(actioning)}
                    onClick={closeDeleteDialog}
                    className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                    Batal
                  </button>
                  <button type="submit" disabled={Boolean(actioning) || !deletePassword || !deleteReason.trim()}
                    className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50">
                    {actioning === `${deletionTarget.id}-delete` ? "Menghapus..." : "Verifikasi dan hapus"}
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      )}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeBulkDelete();
          }}>
          <section role="dialog" aria-modal="true" aria-labelledby="bulk-delete-title"
            aria-describedby="bulk-delete-description"
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="border-b border-red-100 bg-red-50 px-6 py-5">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                    strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                    <path d="M3 6h18" />
                    <path d="M8 6V4h8v2" />
                    <path d="m19 6-1 14H6L5 6" />
                    <path d="M10 11v5M14 11v5" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <h2 id="bulk-delete-title" className="text-base font-bold text-red-800">
                    Bersihkan pengajuan terverifikasi
                  </h2>
                  <p id="bulk-delete-description" className="mt-1 text-sm text-red-700">
                    Pilih data lama yang sudah diverifikasi untuk dihapus permanen agar daftar tidak menumpuk.
                  </p>
                </div>
              </div>
            </div>

            <form id="bulk-delete-form" onSubmit={confirmBulkDelete}
              className="flex-1 overflow-y-auto px-6 py-5">
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800">
                Pengajuan yang dipilih akan dihapus permanen dari sistem, termasuk semua dokumen yang diunggah dan data pembayarannya. Data yang sudah dihapus tidak bisa dikembalikan.
                {" "}Jika ada pembayaran yang sudah dilakukan, dana tetap tercatat pada kanal pembayaran resmi dan tidak otomatis dikembalikan. Setiap penghapusan tercatat pada riwayat aktivitas admin.
              </div>

              {bulkError && (
                <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {bulkError}
                </div>
              )}

              {bulkFailures.length > 0 && (
                <ul className="mt-3 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-red-100 bg-white px-3 py-2 text-xs text-red-700">
                  {bulkFailures.map((failure) => (
                    <li key={failure.id}>
                      <span className="font-semibold">{failure.name}</span> (#{failure.id}): {failure.message}
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-gray-700">
                    Pengajuan yang akan dihapus
                    <span className="ml-1.5 text-xs font-normal text-gray-500">
                      ({bulkSelected.size} dari {bulkTargets.length} dipilih)
                    </span>
                  </p>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#233B6E]">
                    <input type="checkbox" checked={allBulkSelected} onChange={toggleBulkAll}
                      disabled={bulkRunning}
                      className="h-4 w-4 cursor-pointer rounded border-gray-300 accent-[#233B6E] disabled:cursor-not-allowed" />
                    Pilih semua
                  </label>
                </div>
                <div className="max-h-56 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200">
                  {bulkTargets.map((application) => {
                    const user = application.user_info ?? {};
                    const checked = bulkSelected.has(application.id);
                    return (
                      <label key={application.id}
                        className={`flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors ${
                          bulkRunning ? "cursor-not-allowed opacity-60" : "hover:bg-[#F6F7FB]"
                        }`}>
                        <input type="checkbox" checked={checked}
                          onChange={() => toggleBulkTarget(application.id)}
                          disabled={bulkRunning}
                          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 accent-[#233B6E] disabled:cursor-not-allowed" />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm font-semibold text-gray-800">
                              {user.fullname ?? `Pengajuan #${application.id}`}
                            </span>
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(application.status)}`}>
                              {application.status}
                            </span>
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-gray-500">
                            {application.request_type === "bimtek" ? "Bimbingan Teknis" : "Magang / Penelitian"}
                            {user.institution ? ` · ${user.institution}` : ""}
                          </span>
                          <span className="mt-0.5 block text-xs text-gray-400">
                            #{application.id} · Dikirim {formatDate(application.created_at)}
                            {application.start_date || application.end_date
                              ? ` · ${formatDate(application.start_date)} – ${formatDate(application.end_date)}`
                              : ""}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {bulkRunning && (
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-gray-600">
                    <span>Menghapus data... jangan tutup halaman ini.</span>
                    <span>{bulkProgress.done}/{bulkProgress.total}</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-gray-100">
                    <div className="h-full rounded-full bg-red-600 transition-all"
                      style={{ width: `${bulkProgress.total ? (bulkProgress.done / bulkProgress.total) * 100 : 0}%` }} />
                  </div>
                </div>
              )}

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-semibold text-gray-700">
                  Alasan penghapusan
                  <textarea value={bulkReason} disabled={bulkRunning}
                    onChange={(event) => setBulkReason(event.target.value)}
                    maxLength={500} required rows={3}
                    placeholder="Contoh: pembersihan data magang lama yang sudah selesai"
                    className="mt-1 w-full rounded-lg border border-gray-300 p-3 text-sm font-normal focus:border-[#415F9D] focus:outline-none focus:ring-2 focus:ring-[#415F9D]/20 disabled:bg-gray-50" />
                  <span className="mt-1 block text-right text-xs font-normal text-gray-400">{bulkReason.length}/500</span>
                </label>
                <label className="block self-start text-sm font-semibold text-gray-700">
                  Password akun admin Anda
                  <input type="password" value={bulkPassword} disabled={bulkRunning}
                    onChange={(event) => setBulkPassword(event.target.value)}
                    autoComplete="current-password" required
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-normal focus:border-[#415F9D] focus:outline-none focus:ring-2 focus:ring-[#415F9D]/20 disabled:bg-gray-50" />
                  <span className="mt-1 block text-xs font-normal text-gray-400">
                    Password hanya dipakai untuk memastikan tindakan ini benar-benar Anda dan tidak disimpan.
                  </span>
                </label>
              </div>
            </form>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-gray-100 bg-gray-50 px-6 py-4">
              <button type="button" disabled={bulkRunning} onClick={closeBulkDelete}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50">
                Batal
              </button>
              <button type="submit" form="bulk-delete-form"
                disabled={bulkRunning || bulkSelected.size === 0 || !bulkPassword || !bulkReason.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50">
                {bulkRunning && (
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                  </svg>
                )}
                {bulkRunning
                  ? "Menghapus..."
                  : `Hapus ${bulkSelected.size} pengajuan`}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

