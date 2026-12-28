import { useCallback, useEffect, useState } from "react";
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
const DEFAULT_MAGANG_VERIFICATION_NOTE = "Berkas persyaratan sudah lengkap dan memenuhi ketentuan.";
const isPendingReview = (application) => application.status === "Menunggu Verifikasi";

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

const statusCardTheme = (status) => {
  if (status === "Berkas Terverifikasi") {
    return {
      card: "border-green-200 border-l-4 border-l-green-500 ring-1 ring-green-100",
      header: "border-green-100 bg-gradient-to-r from-green-50 via-white to-emerald-50",
      label: "text-green-700",
    };
  }
  if (status === "Berkas Tidak Terverifikasi") {
    return {
      card: "border-red-200 border-l-4 border-l-red-500 ring-1 ring-red-100",
      header: "border-red-100 bg-gradient-to-r from-red-50 via-white to-rose-50",
      label: "text-red-700",
    };
  }
  if (status === "Surat Balasan Terkirim") {
    return {
      card: "border-blue-200 border-l-4 border-l-blue-500 ring-1 ring-blue-100",
      header: "border-blue-100 bg-gradient-to-r from-blue-50 via-white to-sky-50",
      label: "text-blue-700",
    };
  }
  return {
    card: "border-amber-200 border-l-4 border-l-amber-400 ring-1 ring-amber-100",
    header: "border-amber-100 bg-gradient-to-r from-amber-50 via-white to-yellow-50",
    label: "text-amber-700",
  };
};

function formatDate(value) {
  return value
    ? new Date(value).toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "-";
}

function applicationNumber(application) {
  return application?.application_no ?? application?.id ?? "-";
}

function formatRupiah(value) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value ?? 0);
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
  const number = applicationNumber(application);
  const customer = sanitizeFilePart(application.user_info?.fullname) || `Pengajuan-${number}`;
  const label = sanitizeFilePart(document.label) || "Dokumen";
  return `${label} - ${customer} - ${number}${extensionOf(url, blob?.type)}`;
}

export default function BimtekMagangApplications() {
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [downloading, setDownloading] = useState("");
  const [reviewNotes, setReviewNotes] = useState({});
  const [verificationNotes, setVerificationNotes] = useState({});
  const [replyFiles, setReplyFiles] = useState({});
  const [actioning, setActioning] = useState("");
  const [reviewDialog, setReviewDialog] = useState(null);
  const [reviewDialogError, setReviewDialogError] = useState("");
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
        subtitle: `${application.user_info?.fullname ?? "Customer"} · Pengajuan #${applicationNumber(application)}`,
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
    const verificationNote = (verificationNotes[application.id] ?? DEFAULT_MAGANG_VERIFICATION_NOTE).trim();
    if (!verified && !note) {
      return "Isi alasan berkas tidak terverifikasi terlebih dahulu.";
    }
    if (verified && application.request_type === "magang" && !verificationNote) {
      return "Keterangan verifikasi wajib diisi.";
    }
    const replyFile = replyFiles[application.id];
    if (verified && application.request_type !== "magang" && !replyFile) {
      return "Unggah surat balasan PDF sebelum memverifikasi pengajuan.";
    }
    if (verified && application.request_type !== "magang"
      && (replyFile.size === 0 || replyFile.size > 10 * 1024 * 1024 || !replyFile.name.toLowerCase().endsWith(".pdf"))) {
      return "Surat balasan harus berupa PDF berukuran maksimal 10 MB.";
    }
    const key = `${application.id}-review`;
    setActioning(key);
    setError("");
    setSuccess("");
    try {
      let response;
      if (verified && application.request_type === "magang") {
        response = await reviewBimtekMagangApplication(application.id, {
          verified,
          note: verificationNote,
        });
      } else if (verified) {
        const formData = new FormData();
        formData.append("reply_letter", replyFile);
        response = await verifyBimtekMagangApplicationWithReplyLetter(application.id, formData);
      } else {
        response = await reviewBimtekMagangApplication(application.id, { verified, note });
      }
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Gagal menyimpan verifikasi.");
      setSuccess(verified
        ? application.request_type === "magang"
          ? "Pengajuan berhasil diverifikasi dan keterangan verifikasi disampaikan."
          : "Dokumen berhasil diverifikasi dan surat balasan tersimpan."
        : "Status pengajuan diperbarui menjadi tidak terverifikasi.");
      setReviewNotes((current) => ({ ...current, [application.id]: "" }));
      setVerificationNotes((current) => ({ ...current, [application.id]: "" }));
      setReplyFiles((current) => ({ ...current, [application.id]: null }));
      await loadApplications();
      return "";
    } catch (err) {
      const message = err.message ?? "Gagal menyimpan verifikasi dan surat balasan.";
      setError(message);
      return message;
    } finally {
      setActioning("");
    }
  };

  const openReviewDialog = (application, action) => {
    setReviewDialogError("");
    if (action === "verify" && application.request_type === "magang") {
      setVerificationNotes((current) => (
        (current[application.id] ?? "").trim()
          ? current
          : { ...current, [application.id]: DEFAULT_MAGANG_VERIFICATION_NOTE }
      ));
    }
    setReviewDialog({ application, action });
  };

  const closeReviewDialog = useCallback(() => {
    if (actioning) return;
    setReviewDialog(null);
    setReviewDialogError("");
  }, [actioning]);

  const confirmReviewDialog = async () => {
    if (!reviewDialog) return;
    const verified = reviewDialog.action === "verify";
    setReviewDialogError("");
    const message = await reviewApplication(reviewDialog.application, verified);
    if (message) {
      setReviewDialogError(message);
      return;
    }
    setReviewDialog(null);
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
          number: applicationNumber(application),
          name: application.user_info?.fullname ?? `Pengajuan #${applicationNumber(application)}`,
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
    if (!bulkOpen && !deletionTarget && !reviewDialog) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      if (reviewDialog) closeReviewDialog();
      if (bulkOpen) closeBulkDelete();
      if (deletionTarget) closeDeleteDialog();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bulkOpen, deletionTarget, reviewDialog, actioning, bulkRunning, closeBulkDelete, closeDeleteDialog, closeReviewDialog]);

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

  const reviewTarget = reviewDialog?.application ?? null;
  const isVerifyDialog = reviewDialog?.action === "verify";
  const isReviewSubmitting = Boolean(reviewDialog) && actioning === `${reviewDialog.application.id}-review`;
  const reviewNoteValue = reviewTarget ? (reviewNotes[reviewTarget.id] ?? "") : "";
  const verifyNoteValue = reviewTarget
    ? (verificationNotes[reviewTarget.id] ?? DEFAULT_MAGANG_VERIFICATION_NOTE)
    : "";
  const reviewReplyFile = reviewTarget ? replyFiles[reviewTarget.id] : null;
  const canConfirmReview = Boolean(reviewDialog) && (
    isVerifyDialog
      ? reviewTarget.request_type === "magang"
        ? verifyNoteValue.trim().length > 0
        : Boolean(reviewReplyFile)
      : reviewNoteValue.trim().length > 0
  );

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

      <div className="rounded-2xl border border-[#D9E1F2] bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-[#415F9D]" aria-hidden="true">
              <path d="M3 5h18l-7 8v5l-4 2v-7L3 5Z" />
            </svg>
            Filter pengajuan
          </p>
          {(typeFilter !== "all" || statusFilter !== "all") && (
            <button type="button"
              onClick={() => {
                setTypeFilter("all");
                setStatusFilter("all");
              }}
              className="rounded-md px-2 py-1 text-[11px] font-semibold text-[#415F9D] transition-colors hover:bg-[#EEF0F8] hover:text-[#233B6E]">
              Reset filter
            </button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block min-w-0">
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
              Jenis pengajuan
            </span>
            <span className="relative block">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[#415F9D]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                  strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                  <path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
                  <path d="M14 3v6h6M9 14h6m-6 4h6" />
                </svg>
              </span>
              <select value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value)}
                className="w-full cursor-pointer appearance-none truncate rounded-xl border border-[#D9E1F2] bg-[#F8F9FC] py-2.5 pl-10 pr-10 text-sm font-semibold text-[#233B6E] outline-none transition hover:border-[#415F9D] focus:border-[#415F9D] focus:bg-white focus:ring-2 focus:ring-[#415F9D]/20">
                {TYPE_FILTERS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-[#415F9D]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </span>
          </label>
          <label className="block min-w-0">
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
              Status pengajuan
            </span>
            <span className="relative block">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[#415F9D]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                  strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                  <path d="M9 11l3 3 8-8" />
                  <path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" />
                </svg>
              </span>
              <select value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="w-full cursor-pointer appearance-none truncate rounded-xl border border-[#D9E1F2] bg-[#F8F9FC] py-2.5 pl-10 pr-10 text-sm font-semibold text-[#233B6E] outline-none transition hover:border-[#415F9D] focus:border-[#415F9D] focus:bg-white focus:ring-2 focus:ring-[#415F9D]/20">
                {STATUS_FILTERS.map((option) => {
                  const count = option.value === "all"
                    ? typeFiltered.length
                    : (statusCounts[option.value] ?? 0);
                  return (
                    <option key={option.value} value={option.value}>
                      {option.label} ({count})
                    </option>
                  );
                })}
              </select>
              <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-[#415F9D]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </span>
          </label>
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

      {loading ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-500 shadow-sm">
          Memuat pengajuan...
        </div>
      ) : applications.length === 0 ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-500 shadow-sm">
          Belum ada pengajuan BIMTEK/Magang.
        </div>
      ) : filteredApplications.length === 0 ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-500 shadow-sm">
          Tidak ada pengajuan yang cocok dengan pencarian atau filter.
        </div>
      ) : (
        <div className="grid gap-4">
          {filteredApplications.map((application) => {
            const user = application.user_info ?? {};
            const isMagang = application.request_type === "magang";
            const isRejected = application.status === "Berkas Tidak Terverifikasi";
            const theme = statusCardTheme(application.status);
            return (
              <article key={application.id}
                className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition hover:shadow-md ${theme.card}`}>
                <div className={`flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4 ${theme.header}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex shrink-0 rounded-md bg-white/80 px-2 py-0.5 text-[11px] font-bold text-[#233B6E] ring-1 ring-black/5">
                        #{applicationNumber(application)}
                      </span>
                      <h2 className="break-words text-base font-bold text-[#233B6E]">
                        {user.fullname || "Customer"}
                      </h2>
                      <span className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        isMagang ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-800"
                      }`}>
                        {isMagang ? "Magang / Penelitian" : "Bimbingan Teknis"}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-xs text-gray-500">
                      {user.institution || "Instansi belum diisi"}
                    </p>
                    <p className={`mt-1 text-[11px] font-medium ${theme.label}`}>
                      Dikirim {formatDate(application.created_at)}
                    </p>
                  </div>
                  <span className={`inline-flex shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    statusBadgeClass(application.status)
                  }`}>
                    {application.status}
                  </span>
                </div>

                <div className="flex flex-1 flex-col gap-4 px-5 py-4">
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="min-w-0 space-y-4">
                      <dl className="grid gap-2 text-xs sm:grid-cols-2">
                        <div className="min-w-0">
                          <dt className="font-semibold text-gray-400">Email</dt>
                          <dd className="mt-0.5 break-words text-gray-700">{user.email || "-"}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="font-semibold text-gray-400">No. HP</dt>
                          <dd className="mt-0.5 break-words text-gray-700">{user.phone || "-"}</dd>
                        </div>
                      </dl>

                      <div className="rounded-xl border border-gray-100 bg-white px-4 py-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Topik kegiatan</p>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">
                          {application.topic}
                        </p>
                      </div>
                    </div>

                    <div className="min-w-0 space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="min-w-0 rounded-xl bg-[#F8F9FC] px-4 py-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Periode</p>
                          <p className="mt-1 break-words text-sm font-semibold text-[#233B6E]">
                            {formatDate(application.start_date)} – {formatDate(application.end_date)}
                          </p>
                        </div>
                        {isMagang && (
                          <div className="min-w-0 rounded-xl border border-[#F2D675] bg-[#FFFBEA] px-4 py-3 text-xs">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8A6D00]">
                              Hari kerja &amp; tarif
                            </p>
                            <p className="mt-1 text-gray-700">
                              Durasi:{" "}
                              <span className="font-semibold text-[#233B6E]">
                                {application.duration_days ?? "-"} hari kerja
                              </span>
                            </p>
                            <p className="mt-0.5 text-gray-700">
                              Estimasi tarif:{" "}
                              <span className="font-semibold text-[#233B6E]">
                                {application.estimated_amount == null
                                  ? application.duration_days == null ? "-" : "di luar rentang tarif"
                                  : formatRupiah(application.estimated_amount)}
                              </span>
                            </p>
                          </div>
                        )}
                      </div>

                      {application.review_note && (
                        <div className={`whitespace-pre-wrap break-words rounded-xl border px-4 py-3 text-xs leading-relaxed ${
                          isRejected
                            ? "border-red-100 bg-red-50 text-red-800"
                            : "border-blue-100 bg-blue-50 text-blue-800"
                        }`}>
                          <span className="font-semibold">Catatan petugas:</span>{" "}
                          {application.review_note}
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Dokumen persyaratan</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {DOCUMENTS.filter((document) => (
                        document.key !== "consultation-proof" || application.consultation_proof_available
                      )).map((document) => {
                        const key = `${application.id}-${document.key}`;
                        return (
                          <button key={document.key} type="button"
                            disabled={downloading === key}
                            onClick={() => downloadDocument(application, document)}
                            className="inline-flex max-w-full items-center rounded-lg border border-[#D9E1F2] bg-[#EEF0F8] px-3 py-1.5 text-left text-xs font-semibold text-[#233B6E] transition-colors hover:border-[#233B6E] hover:bg-white disabled:opacity-50">
                            <span className="break-words">
                              {downloading === key ? "Mengunduh..." : `Unduh ${document.label}`}
                            </span>
                          </button>
                        );
                      })}
                      {application.reply_letter_available && (
                        <button type="button"
                          disabled={downloading === `${application.id}-reply-letter`}
                          onClick={() => downloadDocument(application, { key: "reply-letter", label: "Surat Balasan" })}
                          className="inline-flex max-w-full items-center rounded-lg border border-green-200 bg-green-50 px-3 py-1.5 text-left text-xs font-bold text-green-700 transition-colors hover:border-green-400 hover:bg-white disabled:opacity-50">
                          <span className="break-words">
                            {downloading === `${application.id}-reply-letter` ? "Membuka..." : "Lihat Surat Balasan"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 border-t border-gray-100 bg-[#FBFCFE] px-5 py-4">
                  {isPendingReview(application) ? (
                    <div className="flex flex-wrap gap-2">
                      <button type="button"
                        onClick={() => openReviewDialog(application, "verify")}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-green-700">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
                          strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                          <path d="m5 12 5 5L20 7" />
                        </svg>
                        Verifikasi
                      </button>
                      <button type="button"
                        onClick={() => openReviewDialog(application, "reject")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-600 transition-colors hover:border-red-300 hover:bg-red-50">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                          strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                          <path d="M18 6 6 18M6 6l12 12" />
                        </svg>
                        Tidak Terverifikasi
                      </button>
                    </div>
                  ) : application.status === "Berkas Terverifikasi" && application.request_type !== "magang" ? (
                    <div className="space-y-3">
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
                  ) : application.status === "Berkas Terverifikasi" ? (
                    <p className="text-xs text-gray-500">Keterangan verifikasi telah disampaikan kepada pemohon.</p>
                  ) : (
                    <p className="text-xs text-gray-400">Tidak ada tindakan tersedia.</p>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={bulkRunning || actioning === `${application.id}-delete`}
                      onClick={() => deleteApplication(application)}
                      aria-label={`Hapus pengajuan ${application.user_info?.fullname ?? `#${applicationNumber(application)}`}`}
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
                </div>
              </article>
            );
          })}
        </div>
      )}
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
                Pengajuan #{applicationNumber(deletionTarget)} akan dihapus permanen dari sistem, termasuk semua dokumen yang diunggah. Data yang sudah dihapus tidak bisa dikembalikan.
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
                Pengajuan yang dipilih akan dihapus permanen dari sistem, termasuk semua dokumen yang diunggah. Data yang sudah dihapus tidak bisa dikembalikan. Setiap penghapusan tercatat pada riwayat aktivitas admin.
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
                      <span className="font-semibold">{failure.name}</span> (#{failure.number ?? failure.id}): {failure.message}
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
                              {user.fullname ?? `Pengajuan #${applicationNumber(application)}`}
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
                            #{applicationNumber(application)} · Dikirim {formatDate(application.created_at)}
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
      {reviewDialog && reviewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeReviewDialog();
          }}>
          <section role="dialog" aria-modal="true" aria-labelledby="review-dialog-title"
            aria-describedby="review-dialog-description"
            className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className={`border-b px-6 py-5 ${
              isVerifyDialog
                ? "border-green-100 bg-gradient-to-r from-green-50 via-white to-emerald-50"
                : "border-red-100 bg-gradient-to-r from-red-50 via-white to-rose-50"
            }`}>
              <div className="flex items-start gap-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                  isVerifyDialog
                    ? "bg-green-100 text-green-700"
                    : "bg-red-100 text-red-600"
                }`}>
                  {isVerifyDialog ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
                      strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                      <path d="m5 12 5 5L20 7" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
                      strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                      <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                  )}
                </span>
                <div className="min-w-0">
                  <h2 id="review-dialog-title" className={`text-base font-bold ${
                    isVerifyDialog ? "text-green-800" : "text-red-800"
                  }`}>
                    {isVerifyDialog ? "Verifikasi pengajuan ini?" : "Tandai pengajuan tidak terverifikasi?"}
                  </h2>
                  <p id="review-dialog-description" className={`mt-1 text-sm ${
                    isVerifyDialog ? "text-green-700" : "text-red-700"
                  }`}>
                    {isVerifyDialog
                      ? "Pastikan seluruh dokumen persyaratan sudah sesuai sebelum memverifikasi."
                      : "Pengajuan akan ditandai tidak terverifikasi dan pemohon diminta mengajukan ulang."}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
              <div className="rounded-xl border border-gray-200 bg-[#F8F9FC] px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-[#233B6E] ring-1 ring-black/5">
                    #{applicationNumber(reviewTarget)}
                  </span>
                  <span className="break-words text-sm font-bold text-[#233B6E]">
                    {reviewTarget.user_info?.fullname || "Customer"}
                  </span>
                  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    reviewTarget.request_type === "magang"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-blue-100 text-blue-800"
                  }`}>
                    {reviewTarget.request_type === "magang" ? "Magang / Penelitian" : "Bimbingan Teknis"}
                  </span>
                </div>
                {reviewTarget.user_info?.institution && (
                  <p className="mt-1 break-words text-gray-500">{reviewTarget.user_info.institution}</p>
                )}
                <p className="mt-2 whitespace-pre-wrap break-words leading-relaxed text-gray-700">
                  <span className="font-semibold text-gray-500">Topik:</span> {reviewTarget.topic}
                </p>
                {(reviewTarget.start_date || reviewTarget.end_date) && (
                  <p className="mt-1 text-gray-600">
                    <span className="font-semibold text-gray-500">Periode:</span>{" "}
                    {formatDate(reviewTarget.start_date)} – {formatDate(reviewTarget.end_date)}
                  </p>
                )}
                {reviewTarget.request_type === "magang" && (
                  <p className="mt-1 text-gray-600">
                    <span className="font-semibold text-gray-500">Hari kerja &amp; tarif:</span>{" "}
                    {reviewTarget.duration_days ?? "-"} hari kerja
                    {" · "}
                    {reviewTarget.estimated_amount == null
                      ? reviewTarget.duration_days == null ? "-" : "di luar rentang tarif"
                      : formatRupiah(reviewTarget.estimated_amount)}
                  </p>
                )}
              </div>

              {isVerifyDialog && reviewTarget.request_type === "magang" && (
                <label className="block text-sm font-semibold text-[#233B6E]">
                  Keterangan verifikasi
                  <textarea value={verifyNoteValue}
                    onChange={(event) => setVerificationNotes((current) => ({
                      ...current,
                      [reviewTarget.id]: event.target.value,
                    }))}
                    maxLength={2000} rows={3} autoFocus
                    className="mt-1 w-full rounded-lg border border-gray-300 p-3 text-sm font-normal focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20" />
                  <span className="mt-1 block text-xs font-normal text-gray-500">
                    Keterangan ini akan dikirim ke pemohon.
                  </span>
                </label>
              )}

              {isVerifyDialog && reviewTarget.request_type !== "magang" && (
                <label className="block text-sm font-semibold text-[#233B6E]">
                  Surat balasan PDF <span className="font-normal text-red-600">(wajib)</span>
                  <input type="file" accept=".pdf,application/pdf"
                    onChange={(event) => setReplyFiles((current) => ({
                      ...current,
                      [reviewTarget.id]: event.target.files?.[0] ?? null,
                    }))}
                    className="mt-1 block w-full text-xs font-normal text-gray-600 file:mr-2 file:rounded-md file:border-0 file:bg-[#EEF0F8] file:px-3 file:py-2 file:font-semibold file:text-[#233B6E]" />
                  <span className="mt-1 block text-xs font-normal text-gray-500">
                    Format PDF, ukuran maksimal 10 MB.
                    {reviewReplyFile ? ` Dipilih: ${reviewReplyFile.name}` : ""}
                  </span>
                </label>
              )}

              {!isVerifyDialog && (
                <label className="block text-sm font-semibold text-[#233B6E]">
                  Alasan tidak terverifikasi <span className="font-normal text-red-600">(wajib)</span>
                  <textarea value={reviewNoteValue}
                    onChange={(event) => setReviewNotes((current) => ({
                      ...current,
                      [reviewTarget.id]: event.target.value,
                    }))}
                    maxLength={2000} rows={3} autoFocus
                    placeholder="Contoh: proposal belum ditandatangani atau dokumen tidak sesuai persyaratan."
                    className="mt-1 w-full rounded-lg border border-gray-300 p-3 text-sm font-normal focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20" />
                  <span className="mt-1 block text-xs font-normal text-gray-500">
                    Alasan ini akan disampaikan kepada pemohon.
                  </span>
                </label>
              )}

              {reviewDialogError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {reviewDialogError}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-gray-100 bg-gray-50 px-6 py-4">
              <button type="button" disabled={isReviewSubmitting} onClick={closeReviewDialog}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50">
                Batal
              </button>
              <button type="button" disabled={isReviewSubmitting || !canConfirmReview}
                onClick={confirmReviewDialog}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
                  isVerifyDialog
                    ? "bg-green-600 hover:bg-green-700"
                    : "bg-red-700 hover:bg-red-800"
                }`}>
                {isReviewSubmitting && (
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                  </svg>
                )}
                {isReviewSubmitting
                  ? "Menyimpan..."
                  : isVerifyDialog ? "Konfirmasi verifikasi" : "Konfirmasi tidak terverifikasi"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

