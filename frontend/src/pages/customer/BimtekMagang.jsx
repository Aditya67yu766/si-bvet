import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  createBimtekMagangApplication,
  getBimtekMagangDurationEstimate,
  getIndonesianPublicHolidays,
  getMyBimtekMagangApplications,
  getMyBimtekMagangReplyLetter,
} from "../../services/CustomerServices";
import { resolveFileUrl } from "../../utils/fileUrl";
import ActionAlert from "../../components/ActionAlert";
import IndonesianDatePicker from "../../components/IndonesianDatePicker";

const DOCUMENTS = [
  { name: "identity_document", label: "KTP / KTM / Identitas Pengenal" },
  { name: "request_letter", label: "Surat Permohonan Izin Penelitian / Magang" },
  { name: "proposal_document", label: "Proposal Penelitian / Magang" },
];

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const CONSULTATION_PROOF_FIELD = "consultation_proof";
const CONSULTATION_PROOF_LABEL = "Bukti konsultasi";
const FILE_ACCEPT = ".pdf,.doc,.docx,.jpg,.jpeg,.png";
const CONSULTATION_PROOF_ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";

function rupiah(value) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value ?? 0);
}

function formatDate(value) {
  return value
    ? new Date(value).toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      })
    : "-";
}

function applicationNumber(application) {
  return application?.application_no ?? application?.id ?? "-";
}

export default function BimtekMagang({ view = "apply" }) {
  const isHistory = view === "history";
  const location = useLocation();
  const navigate = useNavigate();
  const [applications, setApplications] = useState([]);
  const [form, setForm] = useState({
    request_type: "magang",
    topic: "",
    start_date: "",
    end_date: "",
  });
  const [files, setFiles] = useState({});
  const [consultationProof, setConsultationProof] = useState(null);
  const [consulted, setConsulted] = useState(false);
  const [loading, setLoading] = useState(isHistory);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(() => location.state?.successMessage ?? "");
  const [holidayDates, setHolidayDates] = useState([]);
  const [holidayCalendarError, setHolidayCalendarError] = useState("");
  const [durationEstimate, setDurationEstimate] = useState(null);
  const estimateKey = `${form.start_date}|${form.end_date}`;
  const plannedEstimate = durationEstimate?.key === estimateKey ? durationEstimate : null;
  const plannedDuration = plannedEstimate?.duration_days ?? null;
  const plannedTariff = plannedEstimate?.total_amount ?? null;
  const hasValidDateRange = form.start_date && form.end_date && form.end_date >= form.start_date;

  useEffect(() => {
    if (!isHistory) return undefined;
    let active = true;
    getMyBimtekMagangApplications()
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
  }, [isHistory]);

  useEffect(() => {
    if (location.state?.successMessage) {
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  useEffect(() => {
    if (isHistory) return undefined;
    let active = true;
    getIndonesianPublicHolidays()
      .then(async (response) => {
        const json = await response.json();
        if (!response.ok) throw new Error(json.error ?? "Gagal memuat kalender hari libur.");
        if (!Array.isArray(json.data)) throw new Error("Format kalender hari libur tidak valid.");
        if (active) setHolidayDates(json.data);
      })
      .catch((err) => {
        if (active) setHolidayCalendarError(err.message ?? "Gagal memuat kalender hari libur.");
      });
    return () => { active = false; };
  }, [isHistory]);

  useEffect(() => {
    if (isHistory || form.request_type !== "magang" || !hasValidDateRange) return undefined;

    let active = true;
    getBimtekMagangDurationEstimate(form.start_date, form.end_date)
      .then(async (response) => {
        const json = await response.json();
        if (!response.ok) throw new Error(json.error ?? "Gagal menghitung hari kerja dan tarif.");
        if (active) setDurationEstimate({ key: estimateKey, ...json.data });
      })
      .catch((err) => {
        if (active) {
          setDurationEstimate({ key: estimateKey, error: err.message ?? "Gagal menghitung hari kerja dan tarif." });
        }
      });

    return () => { active = false; };
  }, [isHistory, form.request_type, form.start_date, form.end_date, hasValidDateRange, estimateKey]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (!consulted) {
      setError("Silakan berkonsultasi terlebih dahulu dengan petugas BVET.");
      return;
    }
    if (form.request_type === "magang" && (!form.start_date || !form.end_date)) {
      setError("Tanggal mulai dan selesai wajib diisi untuk magang/penelitian.");
      return;
    }
    if (form.start_date && form.end_date && form.end_date < form.start_date) {
      setError("Tanggal selesai tidak boleh sebelum tanggal mulai.");
      return;
    }
    if (form.request_type === "magang") {
      if (!plannedEstimate) {
        setError("Perhitungan hari kerja dan tarif belum selesai. Tunggu sebentar lalu coba lagi.");
        return;
      }
      if (plannedEstimate.error) {
        setError(plannedEstimate.error);
        return;
      }
      if (!plannedDuration || plannedTariff === null) {
        setError("Rentang tanggal tidak memiliki hari kerja atau berada di luar rentang tarif. Silakan pilih tanggal lain.");
        return;
      }
    }
    for (const document of DOCUMENTS) {
      const file = files[document.name];
      if (!file) {
        setError(`${document.label} wajib diunggah.`);
        return;
      }
      if (file.size > MAX_FILE_SIZE) {
        setError(`Ukuran ${document.label} maksimal 10 MB.`);
        return;
      }
    }
    if (!consultationProof) {
      setError(`${CONSULTATION_PROOF_LABEL} wajib diunggah.`);
      return;
    }
    if (consultationProof.size === 0 || consultationProof.size > MAX_FILE_SIZE) {
      setError(`Ukuran ${CONSULTATION_PROOF_LABEL.toLowerCase()} harus lebih dari 0 dan maksimal 10 MB.`);
      return;
    }

    const formData = new FormData();
    Object.entries(form).forEach(([key, value]) => formData.append(key, value));
    formData.append("consulted", String(consulted));
    DOCUMENTS.forEach((document) => formData.append(document.name, files[document.name]));
    formData.append(CONSULTATION_PROOF_FIELD, consultationProof);

    setSubmitting(true);
    try {
      const response = await createBimtekMagangApplication(formData);
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Gagal mengirim pengajuan.");
      setForm({ request_type: "magang", topic: "", start_date: "", end_date: "" });
      setFiles({});
      setConsultationProof(null);
      event.target.reset();
      navigate("/customer/bimtek-magang/riwayat", {
        replace: true,
        state: { successMessage: "Permohonan magang berhasil terkirim. Pantau statusnya di riwayat pengajuan." },
      });
    } catch (err) {
      setError(err.message ?? "Gagal mengirim pengajuan.");
    } finally {
      setSubmitting(false);
    }
  };

  const openReplyLetter = async (application) => {
    const preview = window.open("about:blank", "_blank");
    if (!preview) {
      setError("Izinkan pop-up di browser untuk membuka surat balasan.");
      return;
    }
    setError("");
    try {
      const response = await getMyBimtekMagangReplyLetter(application.id);
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Gagal membuka surat balasan.");
      preview.opener = null;
      preview.location.href = resolveFileUrl(json.data.url);
    } catch (err) {
      preview.close();
      setError(err.message ?? "Gagal membuka surat balasan.");
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {!isHistory && (
        <>
      <header className="rounded-2xl bg-[#233B6E] px-6 py-7 text-white shadow-sm sm:px-8">
        <p className="text-sm font-semibold uppercase tracking-wider text-[#F5C400]">
          Layanan SI-BVET Lampung
        </p>
        <h1 className="mt-2 text-2xl font-extrabold sm:text-3xl">BIMTEK / Magang</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-white/80">
          Ajukan permohonan bimbingan teknis atau magang setelah berkonsultasi mengenai topik kegiatan.
        </p>
      </header>

      <section className="rounded-2xl border border-[#D3D6DB] bg-white p-5 shadow-sm sm:p-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF7CC] text-[#233B6E]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
            <circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>
          </svg>
        </div>
        <h2 className="mt-4 text-lg font-bold text-[#233B6E]">Sebelum mengisi formulir</h2>
        <p className="mt-1 text-sm leading-6 text-gray-600">
          Pemohon wajib berkonsultasi mengenai topik penelitian atau kegiatan magang terlebih dahulu.
          Setelah konsultasi, siapkan identitas, surat permohonan izin, dan proposal untuk diunggah.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a href="https://wa.me/6281379230195" target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-lg bg-[#233B6E] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#1a2d56]">
            Konsultasi WhatsApp: 0813-7923-0195
          </a>
          <a href="mailto:bvetlampung@pertanian.go.id"
            className="inline-flex items-center gap-2 rounded-lg border border-[#233B6E] px-4 py-2.5 text-sm font-bold text-[#233B6E] transition hover:bg-[#EEF0F8]">
            Email bvetlampung@pertanian.go.id
          </a>
        </div>
      </section>

      <form onSubmit={handleSubmit} className="space-y-6 rounded-2xl border border-[#D3D6DB] bg-white p-5 shadow-sm sm:p-7">
        <div>
          <h2 className="text-xl font-bold text-[#233B6E]">Formulir Permohonan</h2>
          <p className="mt-1 text-sm text-gray-500">Pastikan semua berkas yang diperlukan sudah siap.</p>
        </div>

        <ActionAlert type="error" message={error} onClose={() => setError("")} />

        <div className="grid gap-5 sm:grid-cols-2">
          <label className="flex flex-col gap-2 text-sm font-semibold text-[#233B6E]">
            Jenis Permohonan
            <select value={form.request_type}
              onChange={(event) => setForm((current) => ({ ...current, request_type: event.target.value }))}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 font-normal text-gray-800 focus:border-[#415F9D] focus:outline-none focus:ring-2 focus:ring-[#415F9D]/20">
              <option value="magang">Magang / Penelitian</option>
              <option value="bimtek">Bimbingan Teknis (BIMTEK)</option>
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-semibold text-[#233B6E]">
            Topik penelitian / kegiatan
            <input required value={form.topic} maxLength={2000}
              onChange={(event) => setForm((current) => ({ ...current, topic: event.target.value }))}
              placeholder="Tuliskan topik yang sudah dikonsultasikan"
              className="rounded-lg border border-gray-300 px-3 py-2.5 font-normal text-gray-800 focus:border-[#415F9D] focus:outline-none focus:ring-2 focus:ring-[#415F9D]/20" />
          </label>
          <div className="flex flex-col gap-2 text-sm font-semibold text-[#233B6E]">
            <span>Rencana tanggal mulai {form.request_type === "magang" ? <span className="text-red-500">*</span> : <span className="font-normal text-gray-500">(opsional)</span>}</span>
            <IndonesianDatePicker
              label="Tanggal mulai"
              value={form.start_date}
              holidays={holidayDates}
              onChange={(start_date) => setForm((current) => ({ ...current, start_date }))}
            />
          </div>
          <div className="flex flex-col gap-2 text-sm font-semibold text-[#233B6E]">
            <span>Rencana tanggal selesai {form.request_type === "magang" ? <span className="text-red-500">*</span> : <span className="font-normal text-gray-500">(opsional)</span>}</span>
            <IndonesianDatePicker
              label="Tanggal selesai"
              value={form.end_date}
              holidays={holidayDates}
              minDate={form.start_date}
              onChange={(end_date) => setForm((current) => ({ ...current, end_date }))}
            />
          </div>
        </div>
        {holidayCalendarError && (
          <p role="status" className="text-sm text-red-600">
            {holidayCalendarError} Hari Sabtu dan Minggu tetap ditandai merah.
          </p>
        )}
        {form.request_type === "magang" && (
          <section className="overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-sm">
            <div className="flex flex-col gap-3 bg-gradient-to-r from-[#233B6E] to-[#415F9D] p-4 text-white sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-white/70">Informasi tarif</p>
                <h3 className="mt-1 text-base font-bold">Magang / Penelitian</h3>
              </div>
              <div className="rounded-xl bg-white/10 px-4 py-2 text-left sm:text-right">
                <p className="text-[11px] text-white/70">
                  {plannedDuration === null ? "Estimasi durasi" : `Estimasi ${plannedDuration} hari kerja`}
                </p>
                <p className="text-xl font-extrabold">
                  {plannedEstimate?.error
                    ?? (plannedTariff !== null
                      ? rupiah(plannedTariff)
                      : hasValidDateRange
                        ? "Menghitung estimasi..."
                        : "Pilih tanggal kegiatan")}
                </p>
              </div>
            </div>
            <div className="grid gap-2 p-4 sm:grid-cols-2 sm:p-5">
              {[
                { range: "1–7 hari kerja", amount: 200000, active: plannedDuration >= 1 && plannedDuration <= 7 },
                { range: "8–14 hari kerja", amount: 300000, active: plannedDuration >= 8 && plannedDuration <= 14 },
                { range: "15–30 hari kerja", amount: 500000, active: plannedDuration >= 15 && plannedDuration <= 30 },
                { range: "31–90 hari kerja", amount: 1000000, active: plannedDuration >= 31 && plannedDuration <= 90 },
              ].map((tier) => (
                <div key={tier.range}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                    tier.active
                      ? "border-[#233B6E] bg-[#EEF0F8] ring-1 ring-[#233B6E]/10"
                      : "border-gray-100 bg-[#F8F9FC]"
                  }`}>
                  <span className={`text-sm ${tier.active ? "font-bold text-[#233B6E]" : "text-gray-600"}`}>
                    {tier.range}
                  </span>
                  <span className={`whitespace-nowrap text-sm font-bold ${tier.active ? "text-[#233B6E]" : "text-gray-800"}`}>
                    {rupiah(tier.amount)}
                  </span>
                </div>
              ))}
            </div>
            <p className="border-t border-gray-100 px-4 py-3 text-xs leading-5 text-gray-500 sm:px-5">
              Tarif dihitung berdasarkan hari kerja (Senin–Jumat), tidak termasuk hari libur nasional dan cuti bersama.
            </p>
          </section>
        )}
        <div className="space-y-4">
          <h3 className="font-bold text-[#233B6E]">Dokumen Persyaratan</h3>
          {DOCUMENTS.map((document) => (
            <label key={document.name} className="block rounded-xl border border-dashed border-[#AAB4C8] bg-[#F8F9FC] p-4">
              <span className="block text-sm font-semibold text-[#233B6E]">{document.label} <span className="text-red-500">*</span></span>
              <span className="mt-1 block text-xs text-gray-500">PDF, DOC, DOCX, JPG, JPEG, atau PNG — maksimal 10 MB.</span>
              <input required type="file" accept={FILE_ACCEPT}
                onChange={(event) => setFiles((current) => ({ ...current, [document.name]: event.target.files?.[0] }))}
                className="mt-3 block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#233B6E] file:px-3 file:py-2 file:font-semibold file:text-white hover:file:bg-[#1a2d56]" />
            </label>
          ))}
          <label className="block rounded-xl border border-dashed border-[#AAB4C8] bg-[#F8F9FC] p-4">
            <span className="block text-sm font-semibold text-[#233B6E]">{CONSULTATION_PROOF_LABEL} <span className="text-red-500">*</span></span>
            <span className="mt-1 block text-xs text-gray-500">PDF, JPG, JPEG, atau PNG — maksimal 10 MB.</span>
            <input required type="file" accept={CONSULTATION_PROOF_ACCEPT}
              onChange={(event) => setConsultationProof(event.target.files?.[0] ?? null)}
              className="mt-3 block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#233B6E] file:px-3 file:py-2 file:font-semibold file:text-white hover:file:bg-[#1a2d56]" />
          </label>
        </div>

        <label className="flex items-start gap-3 rounded-xl bg-[#EEF0F8] p-4 text-sm leading-6 text-gray-700">
          <input required type="checkbox" checked={consulted}
            onChange={(event) => setConsulted(event.target.checked)}
            className="mt-1 h-4 w-4 accent-[#233B6E]" />
          <span>Saya telah berkonsultasi dengan petugas BVET Lampung mengenai topik permohonan ini.</span>
        </label>

        <button type="submit" disabled={submitting}
          className="w-full rounded-xl bg-[#233B6E] px-5 py-3.5 font-bold text-white transition hover:bg-[#1a2d56] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">
          {submitting ? "Mengirim pengajuan..." : "Kirim Permohonan"}
        </button>
      </form>
        </>
      )}

      {isHistory && (
      <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#233B6E]">Riwayat Pengajuan BIMTEK / Magang</h1>
          <p className="mt-1 text-sm text-gray-500">Pantau status permohonan dan catatan petugas di sini.</p>
        </div>
        <Link to="/customer/bimtek-magang"
          className="rounded-xl bg-[#233B6E] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#1a2d56]">
          Buat Pengajuan
        </Link>
      </header>
      <section className="rounded-2xl border border-[#D3D6DB] bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-[#233B6E]">Riwayat Pengajuan Saya</h2>
            <p className="mt-1 text-sm text-gray-500">Pantau status permohonan dan catatan petugas di sini.</p>
          </div>
        </div>
        <div className="mt-4">
          <ActionAlert type="error" message={error} onClose={() => setError("")} />
          <ActionAlert type="success" message={success} onClose={() => setSuccess("")} />
        </div>
        {loading ? (
          <p className="mt-4 text-sm text-gray-500">Memuat riwayat...</p>
        ) : applications.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">Belum ada pengajuan BIMTEK/Magang.</p>
        ) : (
          <div className="mt-5 space-y-5">
            {applications.map((application) => {
              const isRejected = application.status === "Berkas Tidak Terverifikasi";
              const isVerified = application.status === "Berkas Terverifikasi"
                || application.status === "Surat Balasan Terkirim";
              return (
              <article key={application.id} className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition hover:shadow-md ${
                isVerified
                  ? "border-green-200 ring-1 ring-green-100 hover:border-green-300"
                  : "border-[#C7D2E8] hover:border-[#9AAAD0]"
              }`}>
                <div className={`flex flex-col gap-4 border-b px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
                  isVerified
                    ? "border-green-100 bg-gradient-to-r from-green-50 via-white to-emerald-50"
                    : "border-[#DCE3F0] bg-gradient-to-r from-[#EEF0F8] via-white to-[#FFFBEA]"
                }`}>
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl ${
                      isVerified ? "bg-green-600 text-white" : "bg-[#233B6E] text-[#F5C400]"
                    }`}>
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                        <path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
                        <path d="M14 3v6h6M9 14h6m-6 4h6" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <p className={`text-[11px] font-bold uppercase tracking-wider ${
                        isVerified ? "text-green-700" : "text-[#64748B]"
                      }`}>
                        Pengajuan #{applicationNumber(application)}
                      </p>
                      <p className="mt-0.5 break-words font-bold text-[#233B6E]">
                        {application.request_type === "bimtek" ? "Bimbingan Teknis" : "Magang / Penelitian"}
                      </p>
                      <p className="mt-1 text-xs text-gray-500">Dikirim {formatDate(application.created_at)}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end sm:pl-4">
                    <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${
                      isVerified ? "bg-green-100 text-green-800"
                        : isRejected ? "bg-red-100 text-red-800"
                            : "bg-amber-100 text-amber-800"
                    }`}>
                      <span className="h-2 w-2 rounded-full bg-current" />
                      {application.status}
                    </span>
                    {application.reply_letter_available && (
                      <button type="button" onClick={() => openReplyLetter(application)}
                        className="rounded-lg bg-[#233B6E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1a2d56]">
                        Lihat surat balasan
                      </button>
                    )}
                  </div>
                </div>
                <div className="space-y-4 p-4 sm:p-5">
                  {isVerified && (
                    <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-green-800">
                      <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-green-600 text-white">
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                          <path d="m5 12 5 5L20 7" />
                        </svg>
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold">Berkas sudah terverifikasi</p>
                        <p className="mt-0.5 break-words text-xs leading-5 text-green-700">
                          {application.request_type === "magang"
                            ? "Pengajuan Anda telah disetujui dan berkas dinyatakan lengkap."
                            : application.reply_letter_available
                              ? "Surat balasan sudah tersedia dan dapat dilihat melalui tombol di atas."
                              : "Pengajuan Anda telah disetujui. Surat balasan akan dikirim oleh petugas."}
                        </p>
                      </div>
                    </div>
                  )}
                  <div className="rounded-xl border border-gray-100 bg-[#F8F9FC] p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Topik pengajuan</p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm font-medium leading-6 text-gray-800">
                      {application.topic}
                    </p>
                  </div>
                  {application.request_type === "magang" && (
                    <div className="flex flex-col gap-1 rounded-xl border border-[#F2D675] bg-[#FFFBEA] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wide text-[#8A6D00]">Rencana tanggal kegiatan</p>
                        <p className="mt-1 font-semibold text-[#233B6E]">
                          {formatDate(application.start_date)} – {formatDate(application.end_date)}
                        </p>
                      </div>
                      <div className="text-sm sm:text-right">
                        <p className="font-semibold text-[#233B6E]">
                          {application.duration_days ?? "-"} hari kerja
                        </p>
                        <p className="text-xs text-gray-600">
                          Estimasi tarif: {application.estimated_amount == null
                            ? application.duration_days == null ? "-" : "di luar rentang tarif"
                            : rupiah(application.estimated_amount)}
                        </p>
                      </div>
                    </div>
                  )}
                {(application.review_note || isRejected) && (
                  <div className={`space-y-1 rounded-lg border px-3 py-2.5 text-sm ${
                    isRejected
                      ? "border-red-100 bg-red-50 text-red-800"
                      : isVerified
                        ? "border-green-100 bg-green-50 text-green-800"
                        : "border-blue-100 bg-blue-50 text-blue-800"
                  }`}>
                    {application.review_note && (
                      <p className="break-words">
                        <span className="font-semibold">Catatan petugas:</span>{" "}
                        {application.review_note}
                      </p>
                    )}
                    {isRejected && (
                      <p className="font-semibold">Mohon untuk ajukan ulang.</p>
                    )}
                  </div>
                )}
                </div>
              </article>
              );
            })}
          </div>
        )}
      </section>
      </>
      )}
    </div>
  );
}
