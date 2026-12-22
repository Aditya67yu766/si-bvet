import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import ActionAlert from "../../components/ActionAlert";
import {
  getMyComplaints,
  updateMyComplaintSatisfaction,
} from "../../services/CustomerServices";

async function loadComplaints() {
  const response = await getMyComplaints();
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error ?? "Gagal memuat riwayat pengaduan.");
  }
  return Array.isArray(data.complaints) ? data.complaints : [];
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "-"
    : date.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
}

function StatusBadge({ complaint }) {
  const responded = complaint.status === "responded"
    || complaint.status === "resolved"
    || Boolean(complaint.admin_response);

  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full
      text-xs font-semibold ${responded
        ? "bg-green-100 text-green-700"
        : "bg-amber-100 text-amber-700"}`}>
      <span className={`w-1.5 h-1.5 rounded-full
        ${responded ? "bg-green-500" : "bg-amber-500"}`} />
      {responded ? "Sudah ditanggapi" : "Menunggu tanggapan"}
    </span>
  );
}

function SatisfactionForm({ complaint }) {
  const savedChoice = complaint.customer_satisfaction ?? "";
  const [choice, setChoice] = useState(savedChoice);
  const [saved, setSaved] = useState(savedChoice);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!complaint.admin_response) return null;

  const saveChoice = async () => {
    setSaving(true);
    setError("");
    try {
      const response = await updateMyComplaintSatisfaction(complaint.id, choice);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Gagal menyimpan penilaian.");
      }
      setSaved(choice);
    } catch (err) {
      setError(err.message ?? "Gagal menyimpan penilaian.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <fieldset className="mt-4 rounded-xl border border-[#D8E0F0] bg-white p-4">
      <legend className="px-1 text-sm font-bold text-[#233B6E]">
        Penyelesaian Laporan Pengaduan
      </legend>
      <p className="text-sm text-gray-600 mb-3">
        Apakah Anda puas dengan tanggapan yang diberikan?
      </p>
      <div className="flex flex-wrap gap-3">
        {[
          { value: "puas", label: "Puas" },
          { value: "tidak_puas", label: "Tidak Puas" },
        ].map((option) => (
          <label key={option.value}
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2.5
              text-sm font-semibold transition-colors
              ${saved ? "cursor-default" : "cursor-pointer"}
              ${choice === option.value
                ? "border-[#233B6E] bg-[#EEF0F8] text-[#233B6E]"
                : "border-gray-200 text-gray-600 hover:border-[#233B6E]/40"}`}>
            <input
              type="radio"
              name={`complaint-satisfaction-${complaint.id}`}
              value={option.value}
              checked={choice === option.value}
              disabled={Boolean(saved) || saving}
              onChange={() => {
                setChoice(option.value);
                setError("");
              }}
              className="accent-[#233B6E]"
            />
            {option.label}
          </label>
        ))}
        {saved ? (
          <span className="ml-auto self-center text-xs font-medium text-gray-500">
            Pilihan tersimpan dan tidak dapat diubah.
          </span>
        ) : (
          <button type="button" onClick={saveChoice}
            disabled={!choice || saving}
            className="ml-auto rounded-lg bg-[#233B6E] px-4 py-2.5 text-sm
              font-bold text-white transition-colors hover:bg-[#1a2d56]
              disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? "Menyimpan..." : "Simpan Pilihan"}
          </button>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </fieldset>
  );
}

export default function RiwayatPengaduan() {
  const location = useLocation();
  const navigate = useNavigate();
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(() => location.state?.successMessage ?? "");

  useEffect(() => {
    if (location.state?.successMessage) {
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  useEffect(() => {
    let active = true;
    loadComplaints()
      .then((data) => {
        if (active) setComplaints(data);
      })
      .catch((err) => {
        if (active) setError(err.message ?? "Gagal memuat riwayat pengaduan.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleRetry = async () => {
    setLoading(true);
    setError("");
    try {
      setComplaints(await loadComplaints());
    } catch (err) {
      setError(err.message ?? "Gagal memuat riwayat pengaduan.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#233B6E]">Riwayat Pengaduan</h1>
          <p className="text-sm text-[#415F9D] mt-1">
            Pantau status dan tanggapan atas pengaduan yang Anda kirim.
          </p>
        </div>
        <Link to="/customer/pengaduan"
          className="inline-flex items-center gap-2 bg-[#233B6E] hover:bg-[#1a2d56]
            text-white text-sm font-bold px-4 py-2.5 rounded-xl transition-colors">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" className="w-4 h-4">
            <line x1="12" y1="5" x2="12" y2="19"/>
            <line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
          Buat Pengaduan
        </Link>
      </div>

      <ActionAlert type="success" message={notice} onClose={() => setNotice("")} />

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-600
          text-sm rounded-xl px-4 py-3 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button onClick={handleRetry}
            className="text-xs font-semibold hover:underline whitespace-nowrap">
            Coba Lagi
          </button>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm
          flex items-center justify-center gap-2 py-16 text-gray-400 text-sm">
          <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10"
              stroke="currentColor" strokeWidth="4"/>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
          </svg>
          Memuat riwayat pengaduan...
        </div>
      ) : complaints.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm
          flex flex-col items-center text-center px-6 py-16">
          <div className="w-14 h-14 rounded-full bg-[#EEF0F8] text-[#415F9D]
            flex items-center justify-center mb-4">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
              className="w-7 h-7">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
            </svg>
          </div>
          <h2 className="text-base font-bold text-[#233B6E]">Belum ada pengaduan</h2>
          <p className="text-sm text-gray-500 mt-1">
            Pengaduan yang Anda kirim akan tampil di halaman ini.
          </p>
          <Link to="/customer/pengaduan"
            className="mt-5 text-sm font-semibold text-[#233B6E] hover:underline">
            Sampaikan pengaduan pertama
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {complaints.map((complaint) => (
            <article key={complaint.id}
              className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="h-1 bg-[#233B6E]" />
              <div className="p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-gray-400">
                      Pengaduan #{complaint.id} · {formatDate(complaint.date_of_complaint)}
                    </p>
                    <h2 className="text-base font-bold text-[#233B6E] mt-1">
                      {complaint.suggestion || "Pengaduan layanan"}
                    </h2>
                  </div>
                  <StatusBadge complaint={complaint} />
                </div>

                <div className="mt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                    Uraian Pengaduan
                  </p>
                  <p className="text-sm text-gray-700 leading-relaxed mt-1 whitespace-pre-line">
                    {complaint.description || "-"}
                  </p>
                </div>

                {complaint.admin_response && (
                  <div className="mt-4 rounded-xl border border-[#D8E0F0]
                    bg-[#F6F7FB] p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-[#233B6E]">
                      Tanggapan Petugas
                    </p>
                    <p className="text-sm text-gray-700 leading-relaxed mt-1 whitespace-pre-line">
                      {complaint.admin_response}
                    </p>
                  </div>
                )}
                <SatisfactionForm complaint={complaint} />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
