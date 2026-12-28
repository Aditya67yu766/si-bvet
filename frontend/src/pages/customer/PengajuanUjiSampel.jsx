import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import * as XLSX from "xlsx";
import { apiFetch } from "../../services/api";
import { updateProfile } from "../../services/CustomerServices";
import { getCart, removeFromCart, addToCart } from "../../utils/cart";
import { parseSubmissionList } from "../../utils/parseList";
import { createSampleLocationReader } from "../../utils/sampleTemplateLocation";
import WilayahSelect from "../../components/WilayahSelect";
import {
  TYPE_SERVICE,
  PURPOSE,
  SAMPLE_MODELS,
  UNIT_AGES,
  VACCINATED,
  PRESERVATIVES,
  PACKAGES,
  SEXES_LIST,
  LOCATION_TYPES,
  SPECIMEN_GROUPS,
  getSpecimensByGroup,
  getAnimalsByGroup,
} from "../../utils/refData";

const EMPTY_SAMPLE = {
  sample_code_cust: "",
  sample_model: "",
  specimen_group: "",
  specimen_type: "",
  species: "",
  preservative: "",
  packaging: "",
  sex: "",
  age: "",
  unit_age: "bulan",
  owner: "",
  sampling: "",
  location_type: "",
  location_smpl: "",
  is_vaccinated: "Tidak Diketahui",
  total_sample: "1",
  test_services: [],
};

const EMPTY_STEP1 = {
  type_service: "",
  purpose_of_test: "",
  date_of_send: "",
  date_of_receive: "",
  courier_name: "",
  courier_contact: "",
  id_isikhnas: "",
  diagnosis_required: false,
  notes: "",
};

const EMPTY_STEP3 = {
  fullname: "",
  phone: "",
  institution: "",
  address: "",
  province: "",
  city: "",
  subdistrict: "",
  village: "",
  zip_code: "",
  pic_name: "",
  pic_contact: "",
  lhu_receiver: "",
  lhu_contact: "",
};

const DOCUMENT_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];
const MAX_DOCUMENT_SIZE = 5 * 1024 * 1024;

const isAcceptedDocument = (file) =>
  DOCUMENT_EXTENSIONS.some((extension) =>
    file.name.toLowerCase().endsWith(extension),
  );

const formatDocumentSize = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

// Download a template whose test dropdown only contains the selected services.
const TEMPLATE_DOWNLOAD_TIMEOUT_MS = 120_000;

const downloadTemplate = async (testServiceIds) => {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), TEMPLATE_DOWNLOAD_TIMEOUT_MS);
  let res;
  try {
    res = await apiFetch(
      "/customer/submissions/samples/template",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          test_service_ids: testServiceIds,
          dropdown_options: {
            sample_models: SAMPLE_MODELS,
            specimen_groups: SPECIMEN_GROUPS.map(({ name }) => name),
            specimens_by_group: Object.fromEntries(
              SPECIMEN_GROUPS.map(({ name }) => [
                name,
                getSpecimensByGroup(name).map(({ name: specimen }) => specimen),
              ]),
            ),
            species_by_group: Object.fromEntries(
              SPECIMEN_GROUPS.map(({ name }) => [
                name,
                getAnimalsByGroup(name).map(({ name: species }) => species),
              ]),
            ),
            preservatives: PRESERVATIVES,
            packagings: PACKAGES,
            sexes: SEXES_LIST,
            unit_ages: UNIT_AGES,
            vaccinated: VACCINATED,
          },
        }),
      },
    );
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("Waktu tunggu unduhan template Excel habis. Silakan coba lagi.", { cause: error });
    }
    throw new Error("Tidak dapat terhubung ke server untuk mengunduh template Excel.", { cause: error });
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (!res.ok) {
    let body;
    try {
      body = await res.json();
    } catch {
      body = {};
    }
    if (res.status === 504 || res.status === 408) {
      throw new Error("Server terlalu lama memproses template Excel. Silakan coba lagi.");
    }
    throw new Error(body.error ?? body.message ?? "Gagal mengunduh template Excel.");
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("spreadsheetml") && !contentType.includes("application/octet-stream")) {
    throw new Error("Server tidak mengembalikan file template Excel.");
  }

  const blob = await res.blob();
  if (blob.size === 0) {
    throw new Error("File template Excel yang diterima kosong.");
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "template_input_sample.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const TEMPLATE_FIELD_HEADERS = {
  sample_code_cust: ["kodesampel", "samplecode", "samplecodecust"],
  sample_model: ["modelsampel", "samplemodel"],
  specimen_group: ["specimengroup", "kelompokspesimen"],
  specimen_type: ["specimen", "specimentype", "jenisspesimen"],
  species: ["hewanspecies", "species"],
  preservative: ["pengawet", "preservative"],
  packaging: ["kemasan", "packaging"],
  sex: ["jeniskelamin", "sex"],
  age: ["umur", "age"],
  unit_age: ["unitumur", "unitage"],
  owner: ["pemilikhewan", "owner"],
  test_services: ["jenisuji", "testserviceids"],
  location_type: ["jenislokasi", "locationtype"],
  location_smpl: ["lokasisampel", "lokasipengambilan", "locationsmpl"],
  is_vaccinated: ["telahdivaksin", "isvaccinated"],
  total_sample: ["totalsampel", "totalsample"],
};

const normalizeTemplateHeader = (value) =>
  String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

const rowToSample = (row, cartItems = [], headers = []) => {
  const valueFor = (field, fallbackIndex) => {
    const aliases = TEMPLATE_FIELD_HEADERS[field];
    const headerIndex = headers.findIndex((header) =>
      aliases.includes(normalizeTemplateHeader(header)),
    );
    return String(row[headerIndex >= 0 ? headerIndex : fallbackIndex] ?? "").trim();
  };
  const rawUji = valueFor("test_services", 11);
  const test_services = rawUji
    ? rawUji
        .split(/[,;]+/)
        .map((name) => name.trim().toLowerCase().replace(/^\d+\s*-\s*/, ""))
        .flatMap((keyword) =>
          cartItems.filter((c) =>
            c.test_name?.toLowerCase().includes(keyword),
          ),
        )
        .filter((v, i, arr) => arr.findIndex((x) => x.id === v.id) === i)
    : [];

  return {
    sample_code_cust: valueFor("sample_code_cust", 0),
    sample_model: valueFor("sample_model", 1),
    specimen_group: valueFor("specimen_group", 2),
    specimen_type: valueFor("specimen_type", 3),
    species: valueFor("species", 4),
    preservative: valueFor("preservative", 5),
    packaging: valueFor("packaging", 6),
    sex: valueFor("sex", 7),
    age: valueFor("age", 8),
    unit_age: valueFor("unit_age", 9) || "bulan",
    owner: valueFor("owner", 10),
    location_type: valueFor("location_type", -1),
    location_smpl: valueFor("location_smpl", 12),
    is_vaccinated: valueFor("is_vaccinated", 13) || "Tidak Diketahui",
    total_sample: valueFor("total_sample", 14) || "1",
    test_services,
    sampling:         "",
  };
};

const parseCSV = (file, cartItems, callback) => {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const lines = e.target.result.split("\n").filter((l) => l.trim());
      if (lines.length < 2) { callback(null, "File kosong."); return; }
      const parseRow = (line) => {
        const cols = [];
        let cur = "", inQ = false;
        for (const ch of line) {
          if (ch === '"') inQ = !inQ;
          else if (ch === "," && !inQ) { cols.push(cur.trim()); cur = ""; }
          else cur += ch;
        }
        cols.push(cur.trim());
        return cols;
      };
      const headers = parseRow(lines[0]);
      const rows = lines
        .slice(1)
        .map(parseRow)
        .filter((r) => r[0] && String(r[0]).trim());
      callback(rows.map((r) => rowToSample(r, cartItems, headers)), null);
    } catch (err) {
      callback(null, "Gagal membaca CSV: " + err.message);
    }
  };
  reader.readAsText(file, "UTF-8");
};

const parseXLSX = (file, cartItems, callback) => {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const workbook = XLSX.read(e.target.result, { type: "array", cellDates: true });
      const sheet    = workbook.Sheets[workbook.SheetNames[0]];
      const allRows  = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", blankrows: true });
      if (allRows.length < 2) { callback(null, "File kosong atau hanya berisi header."); return; }
      const headers = allRows[0];
      const locationColumn = headers.findIndex((header) =>
        TEMPLATE_FIELD_HEADERS.location_smpl.includes(normalizeTemplateHeader(header)),
      );
      const start = XLSX.utils.decode_range(sheet["!ref"]).s;
      const readLocation = createSampleLocationReader(headers, workbook.Sheets.SampleRegionCatalog);
      const dataRows = allRows
        .slice(1)
        .flatMap((row, i) => {
          if (!String(row[0] ?? "").trim()) return [];
          const rowIndex = start.r + i + 1;
          const sample = rowToSample(row, cartItems, headers);
          const cell = locationColumn < 0 ? null : sheet[XLSX.utils.encode_cell({ r: rowIndex, c: start.c + locationColumn })];
          sample.location_smpl = readLocation(row, sample.location_smpl, rowIndex + 1, cell?.f);
          return [sample];
        });
      if (dataRows.length === 0) { callback(null, "Tidak ada data sampel di file."); return; }
      callback(dataRows, null);
    } catch (err) {
      callback(null, "Gagal membaca XLSX: " + err.message);
    }
  };
  reader.readAsArrayBuffer(file);
};

const parseFile = (file, cartItems, callback) => {
  const ext = file.name.split(".").pop().toLowerCase();
  apiFetch("/customer/test-services")
    .then((res) => res.json())
    .then((data) => {
      const allServices = data.test_services ?? data.services ?? data ?? [];
      const merged = [
        ...allServices,
        ...cartItems.filter((c) => !allServices.some((s) => s.id === c.id)),
      ];
      if (ext === "xlsx" || ext === "xls") parseXLSX(file, merged, callback);
      else parseCSV(file, merged, callback);
    })
    .catch(() => {
      if (ext === "xlsx" || ext === "xls") parseXLSX(file, cartItems, callback);
      else parseCSV(file, cartItems, callback);
    });
};

const STEP_ICONS = [
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-5 h-5"
  >
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="16" y1="13" x2="8" y2="13" />
    <line x1="16" y1="17" x2="8" y2="17" />
  </svg>,
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-5 h-5"
  >
    <polyline points="23 4 23 10 17 10" />
    <polyline points="1 20 1 14 7 14" />
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
  </svg>,
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-5 h-5"
  >
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>,
];

function StepBar({ step }) {
  const steps = ["Data Pengajuan", "Data Sampel", "Data Pelanggan"];
  return (
    <div className="flex items-start w-full max-w-md mx-auto">
      {steps.map((s, i) => {
        const n = i + 1;
        const done = step > n;
        const active = step === n;
        return (
          <div
            key={s}
            className={`flex items-start ${i < steps.length - 1 ? "flex-1" : "flex-none"}`}
          >
            <div className="flex flex-col items-center gap-1.5 w-14 flex-shrink-0">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center
                border-2 transition-all
                ${
                  done
                    ? "bg-[#233B6E] border-[#233B6E] text-white"
                    : active
                      ? "bg-white border-[#233B6E] text-[#233B6E]"
                      : "bg-white border-gray-200 text-gray-300"
                }`}
              >
                {done ? (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="white"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    className="w-5 h-5"
                  >
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                ) : (
                  STEP_ICONS[i]
                )}
              </div>
              <span
                className={`text-[10px] text-center leading-tight font-semibold
                ${active || done ? "text-[#233B6E]" : "text-gray-400"}`}
              >
                {s}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div
                className={`flex-1 h-0.5 mt-5 mx-1 ${step > n ? "bg-[#233B6E]" : "bg-gray-200"}`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function Field({ label, required, hint, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-[#233B6E]">
        {label}
        {required && <span className="text-red-500 ml-0.5">*</span>}
      </span>
      {children}
      {hint && <p className="text-[11px] text-gray-400">{hint}</p>}
    </div>
  );
}

function Input({ value, onChange, placeholder, type = "text", disabled }) {
  const base =
    "w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm outline-none " +
    "transition placeholder-gray-400 disabled:bg-gray-50 disabled:text-gray-500 " +
    "focus:ring-2 focus:ring-[#233B6E]/25 focus:border-[#233B6E]";

  if (type === "date") {
    return (
      <div className="relative w-full">
        <input
          type="date"
          value={value ?? ""}
          onChange={onChange}
          disabled={disabled}
          className={`${base} pr-10 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:right-0 [&::-webkit-calendar-picker-indicator]:top-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-11 [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer`}
        />
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-4 h-4 text-[#415F9D] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </div>
    );
  }

  return (
    <input
      type={type}
      value={value ?? ""}
      onChange={onChange}
      placeholder={placeholder}
      disabled={disabled}
      className={base}
    />
  );
}

function Select({ value, onChange, options, placeholder, disabled }) {
  return (
    <div className="relative">
      <select
        value={value ?? ""}
        onChange={onChange}
        disabled={disabled}
        className="w-full appearance-none border border-gray-300 rounded-xl px-3 py-2.5
          text-sm outline-none bg-white pr-9 text-gray-800
          focus:ring-2 focus:ring-[#233B6E]/25 focus:border-[#233B6E]
          disabled:bg-gray-50 disabled:text-gray-400 transition"
      >
        <option value="">{placeholder ?? "Pilih..."}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
      >
        <polyline points="6 9 12 15 18 9" />
      </svg>
    </div>
  );
}

function SearchableSelect({ value, onChange, options, placeholder, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef(null);

  const keyword = search.trim().toLowerCase();
  const filtered = keyword
    ? options.filter((o) => o.name.toLowerCase().includes(keyword))
    : options;

  useEffect(() => {
    const fn = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", fn);
    return () => document.removeEventListener("mousedown", fn);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setOpen((p) => !p);
          setSearch("");
        }}
        className="w-full flex items-center justify-between border border-gray-300
          rounded-xl px-3 py-2.5 text-sm bg-white outline-none text-left
          focus:ring-2 focus:ring-[#233B6E]/25 focus:border-[#233B6E] transition
          disabled:bg-gray-50 disabled:text-gray-400 disabled:cursor-not-allowed"
      >
        <span className={value ? "text-gray-800" : "text-gray-400"}>
          {value || placeholder}
        </span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          className="w-4 h-4 text-gray-400 flex-shrink-0"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <div
          className="absolute z-50 mt-1 w-full bg-white border border-gray-200
          rounded-xl shadow-lg overflow-hidden"
        >
          <div className="p-2 border-b border-gray-100">
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari..."
              className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm
                outline-none focus:ring-2 focus:ring-[#233B6E]/25 focus:border-[#233B6E]"
            />
          </div>
          <div className="max-h-48 overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className="w-full text-left px-3 py-2 text-sm text-gray-400 hover:bg-gray-50"
            >
              -- Pilih --
            </button>
            {filtered.length === 0 ? (
              <p className="px-3 py-3 text-sm text-gray-400 text-center">
                Tidak ditemukan
              </p>
            ) : (
              filtered.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    onChange(o.name);
                    setOpen(false);
                    setSearch("");
                  }}
                  className={`w-full text-left px-3 py-2 text-sm transition
                      ${o.name === value ? "bg-[#EEF0F8] text-[#233B6E] font-semibold" : "hover:bg-gray-50 text-gray-800"}`}
                >
                  {o.name}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* Pilih Pengujian */
function MultiSelectPengujian({ selected, onChange, cartItems }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef(null);

  const filtered = search
    ? cartItems.filter((s) =>
        s.test_name?.toLowerCase().includes(search.toLowerCase()),
      )
    : cartItems;

  useEffect(() => {
    const fn = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", fn);
    return () => document.removeEventListener("mousedown", fn);
  }, []);

  const toggle = (svc) => {
    const has = selected.some((x) => x.id === svc.id);
    onChange(
      has ? selected.filter((x) => x.id !== svc.id) : [...selected, svc],
    );
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          setOpen((p) => !p);
          setSearch("");
        }}
        className="w-full flex items-center justify-between border border-gray-300
          rounded-xl px-3 py-2.5 text-sm bg-white outline-none text-left
          focus:ring-2 focus:ring-[#233B6E]/25 focus:border-[#233B6E] transition min-h-[42px]"
      >
        <div className="flex flex-wrap gap-1 flex-1 min-w-0">
          {selected.length === 0 ? (
            <span className="text-gray-400">Pilih jenis pengujian...</span>
          ) : (
            selected.map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1 bg-[#EEF0F8]
                  text-[#233B6E] text-xs font-semibold px-2 py-0.5 rounded-full"
              >
                {s.test_name}
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(s);
                  }}
                  className="hover:text-red-500 cursor-pointer"
                >
                  ×
                </span>
              </span>
            ))
          )}
        </div>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          className="w-4 h-4 text-gray-400 flex-shrink-0 ml-2"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <div
          className="absolute z-50 mt-1 w-full bg-white border border-gray-200
          rounded-xl shadow-lg overflow-hidden"
        >
          <div className="p-2 border-b border-gray-100">
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari jenis pengujian..."
              className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm
                outline-none focus:ring-2 focus:ring-[#233B6E]/25"
            />
          </div>
          {filtered.length === 0 ? (
            <p className="px-3 py-4 text-sm text-gray-400 text-center">
              {cartItems.length === 0 ? "Keranjang kosong" : "Tidak ditemukan"}
            </p>
          ) : (
            <div className="max-h-52 overflow-y-auto">
              {filtered.map((svc) => {
                const checked = selected.some((x) => x.id === svc.id);
                return (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => toggle(svc)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-left
                        text-sm transition ${checked ? "bg-[#EEF0F8]" : "hover:bg-gray-50"}`}
                  >
                    <div
                      className={`w-4 h-4 rounded border-2 flex items-center
                        justify-center flex-shrink-0 transition
                        ${checked ? "bg-[#233B6E] border-[#233B6E]" : "border-gray-300"}`}
                    >
                      {checked && (
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="white"
                          strokeWidth="3"
                          strokeLinecap="round"
                          className="w-2.5 h-2.5"
                        >
                          <path d="M20 6L9 17l-5-5" />
                        </svg>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-[#233B6E] truncate">
                        {svc.test_name}
                      </p>
                      {svc.unit_lab && (
                        <p className="text-xs text-gray-400">{svc.unit_lab}</p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          <div className="px-3 py-2 border-t border-gray-100 text-right">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs font-bold text-[#233B6E] hover:underline"
            >
              Selesai ({selected.length} dipilih)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function NavButtons({ step, onBack, onNext }) {
  return (
    <div className="flex items-center justify-between pt-4 border-t border-gray-100 mt-4">
      <p className="text-xs text-gray-400 italic">
        Silahkan isi data{" "}
        {step === 1 ? "pengajuan" : step === 2 ? "sampel" : "pelanggan"} untuk
        lanjut ke tahap berikutnya
      </p>
      <div className="flex gap-2">
        {step > 1 && (
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 border border-gray-300 text-gray-600
              hover:bg-gray-100 text-sm font-semibold px-4 py-2 rounded-xl transition-all"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="w-4 h-4"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
            Kembali
          </button>
        )}
        <button
          onClick={onNext}
          className="flex items-center gap-1.5 bg-[#233B6E] hover:bg-[#1a2d56]
            text-white text-sm font-bold px-5 py-2 rounded-xl transition-all"
        >
          {step === 3 ? "Lanjut ke Pratinjau" : "Lanjut"}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="w-4 h-4"
          >
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>
      </div>
    </div>
  );
}

export default function PengajuanUjiSampel() {
  const navigate = useNavigate();
  const [cartItems, setCartItems] = useState(() => getCart());
  const [templateDownloading, setTemplateDownloading] = useState(false);
  const [templateDownloadNotice, setTemplateDownloadNotice] = useState(null);
  const selectedTestServiceIds = Array.from(
    new Set(
      cartItems
        .map((service) => Number(service.id))
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  );
  const [step, setStep] = useState(1);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [docFiles, setDocFiles] = useState([]);
  const [docError, setDocError] = useState("");
  const [draftAttachmentNames, setDraftAttachmentNames] = useState([]);
  const [availableDraft, setAvailableDraft] = useState(null);
  const [draftLoading, setDraftLoading] = useState(true);
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftDeleting, setDraftDeleting] = useState(false);
  const [draftDeleteConfirm, setDraftDeleteConfirm] = useState(false);
  const [draftNotice, setDraftNotice] = useState(null);
  const [draftSavedAt, setDraftSavedAt] = useState("");
  const [profileLoaded, setProfileLoaded] = useState(false);

  /* Step 1 */
  const [step1, setStep1] = useState({ ...EMPTY_STEP1 });

  /* Step 2 */
  const [samples, setSamples] = useState([{ ...EMPTY_SAMPLE }]);
  const SAMPLES_PER_PAGE = 5;
  const [samplePage, setSamplePage] = useState(1);
  const [previewPage, setPreviewPage] = useState(1);
  const [parseMsg, setParseMsg] = useState("");
  const [showImport, setShowImport] = useState(false);
  const xlsxRef = useRef();

  /* Step 3 */
  const [profile, setProfile] = useState(null);
  const [step3, setStep3] = useState({ ...EMPTY_STEP3 });
  const draftFilesToReselect = draftAttachmentNames.filter(
    (name) => !docFiles.some((file) => file.name === name),
  );

  useEffect(() => {
    let active = true;
    apiFetch("/profile")
      .then((r) => r.json())
      .then((data) => {
        const prof = data.profile ?? data;

        let user, c;
        if (prof.fullname || prof.email) {
          user = prof;
          c    = prof.customer ?? {};
        } else {
          user = prof.User ?? {};
          c    = prof;
        }

        if (!active) return;
        setProfile({ ...user });
        setStep3((current) => ({
          ...current,
          fullname:     user.fullname     ?? "",
          phone:        user.phone        ?? "",
          institution:  user.institution  ?? "",
          address:      c.address         ?? "",
          province:     c.province        ?? "",
          city:         c.city            ?? "",
          subdistrict:  c.subdistrict     ?? "",
          village:      c.village         ?? "",
          zip_code:     c.zip_code        ?? "",
          pic_name:     c.pic_name        ?? "",
          pic_contact:  c.pic_contact     ?? "",
          lhu_receiver: c.lhu_receiver_name    ?? c.lhu_receiver ?? "",
          lhu_contact:  c.lhu_receiver_contact ?? c.lhu_contact  ?? "",
        }));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setProfileLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch("/customer/submissions/draft")
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? body.message ?? "Gagal memuat draft.");
        }
        return res.json();
      })
      .then((body) => {
        if (active && body.data) setAvailableDraft(body.data);
      })
      .catch((draftError) => {
        if (active) {
          setDraftNotice({
            type: "error",
            message: draftError.message || "Draft tidak dapat dimuat.",
          });
        }
      })
      .finally(() => {
        if (active) setDraftLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const setS1 = (k) => (e) =>
    setStep1((p) => ({
      ...p,
      [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value,
    }));
  const setS3 = (k) => (e) => setStep3((p) => ({ ...p, [k]: e.target.value }));

  const setSample = (i, k, v) =>
    setSamples((prev) => {
      const next = [...prev];
      next[i] = { ...next[i], [k]: v };
      return next;
    });
  const addSample = () =>
    setSamples((p) => {
      const next = [...p, { ...EMPTY_SAMPLE }];
      setSamplePage(Math.ceil(next.length / SAMPLES_PER_PAGE));
      return next;
    });
  const removeSample = (i) =>
    setSamples((p) => {
      const next = p.filter((_, idx) => idx !== i);
      const maxPage = Math.max(1, Math.ceil(next.length / SAMPLES_PER_PAGE));
      setSamplePage((pg) => Math.min(pg, maxPage));
      return next;
    });

  const handleDownloadTemplate = async () => {
    setTemplateDownloadNotice(null);
    if (selectedTestServiceIds.length === 0) {
      setTemplateDownloadNotice({
        type: "error",
        message: "Pilih minimal satu jenis uji dari keranjang agar dropdown Excel dapat disesuaikan.",
      });
      return;
    }

    setTemplateDownloading(true);
    try {
      await downloadTemplate(selectedTestServiceIds);
      setTemplateDownloadNotice({
        type: "success",
        message: `Template diunduh dengan ${selectedTestServiceIds.length} pilihan jenis uji dari keranjang.`,
      });
    } catch (downloadError) {
      setTemplateDownloadNotice({
        type: "error",
        message: downloadError.message || "Gagal mengunduh template Excel.",
      });
    } finally {
      setTemplateDownloading(false);
    }
  };

  const handleSaveDraft = async () => {
    setDraftSaving(true);
    setDraftNotice(null);
    try {
      const attachmentNames = Array.from(
        new Set([
          ...draftAttachmentNames,
          ...docFiles.map((file) => file.name),
        ]),
      );
      const payload = {
        version: 1,
        step,
        samplePage,
        previewPage,
        showPreview,
        step1,
        samples,
        step3,
        docFileNames: attachmentNames,
      };
      const res = await apiFetch("/customer/submissions/draft", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? body.message ?? "Gagal menyimpan draft.");
      }

      const updatedAt = body.data?.updated_at ?? new Date().toISOString();
      setDraftAttachmentNames(attachmentNames);
      setAvailableDraft(null);
      setDraftSavedAt(updatedAt);
      setDraftNotice({
        type: "success",
        message: "Draft berhasil disimpan dan tersedia di akun Anda.",
      });
    } catch (draftError) {
      setDraftNotice({
        type: "error",
        message: draftError.message || "Draft gagal disimpan. Silakan coba lagi.",
      });
    } finally {
      setDraftSaving(false);
    }
  };

  const handleResumeDraft = () => {
    const payload = availableDraft?.payload;
    if (
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload) ||
      !payload.step1 ||
      typeof payload.step1 !== "object" ||
      Array.isArray(payload.step1) ||
      !payload.step3 ||
      typeof payload.step3 !== "object" ||
      Array.isArray(payload.step3) ||
      !Array.isArray(payload.samples)
    ) {
      setDraftNotice({
        type: "error",
        message: "Isi draft tidak valid dan tidak dapat dilanjutkan.",
      });
      return;
    }

    const restoredSamples = payload.samples
      .filter((sample) => sample && typeof sample === "object" && !Array.isArray(sample))
      .map((sample) => ({
        ...EMPTY_SAMPLE,
        ...sample,
        test_services: Array.isArray(sample.test_services) ? sample.test_services : [],
      }));
    const restoredPageCount = Math.max(
      1,
      Math.ceil(restoredSamples.length / SAMPLES_PER_PAGE),
    );
    setStep1({ ...EMPTY_STEP1, ...payload.step1 });
    setSamples(restoredSamples.length > 0 ? restoredSamples : [{ ...EMPTY_SAMPLE }]);
    setStep3({ ...EMPTY_STEP3, ...payload.step3 });
    setStep([1, 2, 3].includes(Number(payload.step)) ? Number(payload.step) : 1);
    setSamplePage(
      Math.min(restoredPageCount, Math.max(1, Number(payload.samplePage) || 1)),
    );
    setPreviewPage(
      Math.min(restoredPageCount, Math.max(1, Number(payload.previewPage) || 1)),
    );
    setShowPreview(Boolean(payload.showPreview && Number(payload.step) === 3));
    setDraftAttachmentNames(
      Array.isArray(payload.docFileNames)
        ? payload.docFileNames.filter((name) => typeof name === "string")
        : [],
    );
    setAvailableDraft(null);
    setDraftSavedAt(availableDraft.updated_at ?? "");
    setDraftNotice({
      type: "success",
      message: "Draft dilanjutkan. Simpan kembali setelah mengubah data; file dokumen perlu dipilih ulang.",
    });
    setError("");
  };

  const handleDeleteDraft = async () => {
    setDraftDeleting(true);
    setDraftNotice(null);
    try {
      const res = await apiFetch("/customer/submissions/draft", {
        method: "DELETE",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? body.message ?? "Gagal menghapus draft.");
      }
      setAvailableDraft(null);
      setDraftAttachmentNames([]);
      setDraftSavedAt("");
      setDraftDeleteConfirm(false);
      setDraftNotice({ type: "success", message: "Draft berhasil dihapus." });
    } catch (draftError) {
      setDraftNotice({
        type: "error",
        message: draftError.message || "Draft gagal dihapus. Silakan coba lagi.",
      });
    } finally {
      setDraftDeleting(false);
    }
  };

  const draftSaveButton = (
    <button
      type="button"
      onClick={handleSaveDraft}
      disabled={draftSaving || draftLoading || Boolean(availableDraft)}
      className="inline-flex items-center gap-2 rounded-xl border border-[#233B6E]/20
        bg-white px-4 py-2 text-sm font-semibold text-[#233B6E] transition
        hover:bg-[#F3F5FA] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {draftSaving ? (
        <>
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#233B6E]/25 border-t-[#233B6E]" />
          Menyimpan...
        </>
      ) : (
        <>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4"
          >
            <path d="M5 4h12l3 3v13H4V4h1Z" />
            <path d="M8 4v6h8V4M8 20v-6h8v6" />
          </svg>
          Simpan Draft
        </>
      )}
    </button>
  );

  const draftPanel = (
    <div className="space-y-3">
      {draftNotice && (
        <div
          role={draftNotice.type === "error" ? "alert" : "status"}
          aria-live="polite"
          className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${
            draftNotice.type === "error"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          <span className="mt-0.5 font-bold" aria-hidden="true">
            {draftNotice.type === "error" ? "!" : "✓"}
          </span>
          <p className="flex-1">{draftNotice.message}</p>
          <button
            type="button"
            onClick={() => setDraftNotice(null)}
            aria-label="Tutup notifikasi draft"
            className="font-bold opacity-60 hover:opacity-100"
          >
            ×
          </button>
        </div>
      )}

      {availableDraft && (
        <div className="rounded-2xl border border-[#D8E2F3] bg-gradient-to-r from-[#F5F8FE] to-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="rounded-xl bg-[#E8EEF9] p-2 text-[#233B6E]">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                >
                  <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                </svg>
              </span>
              <div>
                <p className="font-bold text-[#233B6E]">Draft pengajuan tersedia</p>
                <p className="mt-0.5 text-xs text-gray-500">
                  {availableDraft.updated_at
                    ? `Terakhir disimpan ${new Date(availableDraft.updated_at).toLocaleString("id-ID")}.`
                    : "Lanjutkan pengisian dari data yang tersimpan."}
                  {Array.isArray(availableDraft.payload?.docFileNames) &&
                    availableDraft.payload.docFileNames.length > 0 &&
                    " Dokumen pendukung perlu dipilih ulang."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <button
                type="button"
                onClick={handleResumeDraft}
                disabled={!profileLoaded}
                className="rounded-xl bg-[#233B6E] px-4 py-2 text-sm font-semibold text-white
                  transition hover:bg-[#1A2D56] disabled:cursor-wait disabled:opacity-60"
              >
                {profileLoaded ? "Lanjutkan Draft" : "Memuat profil..."}
              </button>
              {!draftDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setDraftDeleteConfirm(true)}
                  className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold
                    text-gray-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                >
                  Hapus Draft
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setDraftDeleteConfirm(false)}
                    disabled={draftDeleting}
                    className="rounded-xl border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-600"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteDraft}
                    disabled={draftDeleting}
                    className="rounded-xl bg-red-600 px-3 py-2 text-sm font-semibold text-white
                      hover:bg-red-700 disabled:opacity-60"
                  >
                    {draftDeleting ? "Menghapus..." : "Ya, hapus"}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {draftSavedAt && !availableDraft && (
        <p className="text-right text-xs text-gray-400">
          Draft tersimpan {new Date(draftSavedAt).toLocaleString("id-ID")}
        </p>
      )}
    </div>
  );

  const handleAddDocuments = (event) => {
    const newFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (newFiles.length === 0) return;

    const accepted = [];
    const rejected = [];
    newFiles.forEach((file) => {
      if (!isAcceptedDocument(file)) {
        rejected.push(`${file.name} (format tidak didukung)`);
      } else if (file.size > MAX_DOCUMENT_SIZE) {
        rejected.push(`${file.name} (melebihi 5 MB)`);
      } else {
        accepted.push(file);
      }
    });

    if (accepted.length > 0) {
      setDocFiles((previous) => [...previous, ...accepted]);
    }
    setDocError(
      rejected.length > 0
        ? `File tidak dapat ditambahkan: ${rejected.join(", ")}. Gunakan format PDF, JPG, atau PNG maksimal 5 MB per file.`
        : "",
    );
  };

  const validate = () => {
    if (step === 1) {
      if (!step1.type_service) return "Jenis layanan wajib dipilih.";
      if (!step1.purpose_of_test) return "Tujuan pengujian wajib dipilih.";
      if (!step1.date_of_send) return "Tanggal kirim wajib diisi.";
    }
    if (step === 2) {
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        if (!s.sample_code_cust)
          return `Sampel ${i + 1}: Kode sampel wajib diisi.`;
        if (!s.sample_model)
          return `Sampel ${i + 1}: Model sampel wajib dipilih.`;
        if (!s.specimen_group)
          return `Sampel ${i + 1}: Kelompok spesimen wajib dipilih.`;
        if (!s.specimen_type)
          return `Sampel ${i + 1}: Jenis spesimen wajib dipilih.`;
        if (!s.test_services?.length)
          return `Sampel ${i + 1}: Pilih minimal 1 jenis pengujian.`;
      }
    }
    if (step === 3) {
      if (!step3.fullname) return "Nama lengkap wajib diisi.";
      if (!step3.phone) return "No. telepon wajib diisi.";
      if (!step3.institution) return "Institusi/Perusahaan wajib diisi.";
      if (!step3.address) return "Alamat wajib diisi.";
      if (!step3.province) return "Provinsi wajib dipilih.";
      if (!step3.city) return "Kabupaten/Kota wajib dipilih.";
      if (!step3.subdistrict) return "Kecamatan wajib dipilih.";
      if (!step3.village) return "Kelurahan/Desa wajib dipilih.";
    }
    return null;
  };

  const handleNext = () => {
    const err = validate();
    if (err) {
      setError(err);
      return;
    }
    setError("");
    if (step < 3) setStep((s) => s + 1);
    else {
      setPreviewPage(1);
      setShowPreview(true);
    }
  };

  const handleBack = () => {
    setError("");
    if (showPreview) setShowPreview(false);
    else setStep((s) => s - 1);
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError("");
    try {
      const samplesPayload = samples.map((s) => ({
        sample_code_cust: s.sample_code_cust,
        sample_model: s.sample_model,
        total_sample: Number(s.total_sample) || 1,
        specimen_group: s.specimen_group,
        specimen_type: s.specimen_type,
        species: s.species,
        batch: s.batch,
        preservative: s.preservative,
        packaging: s.packaging,
        sex: s.sex,
        age: s.age ? Number(s.age) : undefined,
        unit_age: s.unit_age,
        owner: s.owner,
        sampling: s.sampling,
        sampling_infra: s.sampling_infra,
        location_type: s.location_type,
        location_smpl: s.location_smpl,
        is_vaccinated: s.is_vaccinated,
        volume: s.volume,
        condition: s.condition,
        tests: s.test_services?.map((t) => ({ test_service_id: t.id })),
      }));

      const fd = new FormData();
      fd.append("type_service", step1.type_service);
      fd.append("purpose_of_test", step1.purpose_of_test);
      fd.append("date_of_send", step1.date_of_send);
      if (step1.date_of_receive) fd.append("date_of_receive", step1.date_of_receive);
      if (step1.courier_name) fd.append("courier_name", step1.courier_name);
      if (step1.courier_contact) fd.append("courier_contact", step1.courier_contact);
      if (step1.id_isikhnas) fd.append("id_isikhnas", step1.id_isikhnas);
      fd.append("diagnosis_required", String(step1.diagnosis_required));
      if (step1.notes) fd.append("notes", step1.notes);
      fd.append(
        "samples_count",
        String(samples.reduce((a, s) => a + (Number(s.total_sample) || 1), 0)),
      );
      fd.append("samples", JSON.stringify(samplesPayload));

      // Dokumen pendukung
      docFiles.forEach((f) => fd.append("attachment_doc", f));

      const res = await apiFetch("/customer/submissions", {
        method: "POST",
        body: fd,
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error ?? d.message ?? "Gagal mengirim pengajuan.");
      }

      const usedTestIds = new Set();
      samples.forEach((s) => {
        (s.test_services ?? []).forEach((t) => usedTestIds.add(t.id));
      });
      usedTestIds.forEach((id) => removeFromCart(id));
      window.dispatchEvent(new Event("cart-updated"));

      try {
        const myRes = await apiFetch("/customer/submissions/my");
        const myJson = await myRes.json();
        const mine = parseSubmissionList(myJson);
        if (mine.length) {
          const newest = mine.reduce((a, b) => (b.id > a.id ? b : a));
          localStorage.setItem(
            `tinjauan_sampel_${newest.id}`,
            JSON.stringify({
              step1,
              samples,
              step3,
              docFileNames: docFiles.map(f => f.name),
              savedAt: Date.now(),
            }),
          );
        }
      } catch (error) {
        console.warn("Gagal menyimpan draf pengajuan.", error);
      }

      try {
        await updateProfile({
          fullname:             step3.fullname    || undefined,
          phone:                step3.phone       || undefined,
          pic_name:             step3.pic_name    || undefined,
          pic_contact:          step3.pic_contact || undefined,
          province:             step3.province    || undefined,
          city:                 step3.city        || undefined,
          subdistrict:          step3.subdistrict || undefined,
          village:              step3.village     || undefined,
          address:              step3.address     || undefined,
          zip_code:             step3.zip_code    || undefined,
          lhu_receiver_name:    step3.lhu_receiver    || undefined,
          lhu_receiver_contact: step3.lhu_contact     || undefined,
          // institution tidak ada di ProfileRequest backend
        });
      } catch (error) {
        console.warn("Pengajuan terkirim, tetapi profil pelanggan gagal diperbarui.", error);
      }

      navigate("/customer/pengajuan-saya");
    } catch (e) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  /* Pratinjau */
  if (showPreview)
    return (
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-[#233B6E]">
            Pengajuan Uji Sampel
          </h1>
          {draftSaveButton}
        </div>
        {draftPanel}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="h-1 bg-[#233B6E]" />
          <div className="p-6 space-y-5">
            <div className="flex items-center gap-2">
              <button
                onClick={handleBack}
                className="p-1 rounded-lg hover:bg-gray-100 text-gray-500"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="w-4 h-4"
                >
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <h2 className="font-bold text-[#233B6E]">
                Pratinjau Pengajuan Sampel
              </h2>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-xl px-4 py-3">
                {error}
              </div>
            )}

            <section>
              <p className="text-xs font-bold text-[#415F9D] uppercase tracking-wider mb-3">
                Data Pengajuan
              </p>
              <div className="grid grid-cols-2 gap-3 text-sm">
                {[
                  { label: "Jenis Layanan", val: step1.type_service },
                  { label: "Tujuan Pengujian", val: step1.purpose_of_test },
                  { label: "Tanggal Kirim", val: step1.date_of_send },
                  { label: "Tanggal Terima", val: step1.date_of_receive || "-" },
                  { label: "Nama Kurir", val: step1.courier_name || "-" },
                  { label: "Kontak Kurir", val: step1.courier_contact || "-" },
                  { label: "ID iSIKHNAS", val: step1.id_isikhnas || "-" },
                  {
                    label: "Perlu Diagnosis",
                    val: step1.diagnosis_required ? "Ya" : "Tidak",
                  },
                  { label: "Catatan", val: step1.notes || "-" },
                ].map((r) => (
                  <div key={r.label}>
                    <p className="text-xs text-gray-400">{r.label}</p>
                    <p className="font-semibold text-[#233B6E] mt-0.5">
                      {r.val}
                    </p>
                  </div>
                ))}
                {docFiles.length > 0 && (
                  <div className="col-span-2">
                    <p className="text-xs text-gray-400 mb-1">
                      Dokumen Pendukung
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {docFiles.map((f, i) => (
                        <span
                          key={i}
                          className="text-xs bg-[#EEF0F8] text-[#233B6E] font-medium px-2.5 py-1 rounded-full"
                        >
                          {f.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="border-t border-gray-100 pt-4">
              <p className="text-xs font-bold text-[#415F9D] uppercase tracking-wider mb-3">
                Data Sampel ({samples.length} sampel)
              </p>
              {samples.map((s, i) => {
                if (
                  i < (previewPage - 1) * SAMPLES_PER_PAGE ||
                  i >= previewPage * SAMPLES_PER_PAGE
                )
                  return null;
                return (
                <div key={i} className="bg-[#F6F7FB] rounded-xl p-4 mb-3 text-sm">
                  <p className="font-bold text-[#233B6E] mb-3">
                    Sampel {i + 1}: {s.sample_code_cust}
                  </p>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                    {[
                      { label: "Model Sampel",       val: s.sample_model },
                      { label: "Total Sampel",        val: s.total_sample || "1" },
                      { label: "Kelompok Spesimen",   val: s.specimen_group },
                      { label: "Jenis Spesimen",      val: s.specimen_type },
                      { label: "Hewan / Species",     val: s.species },
                      { label: "Pengawet",            val: s.preservative },
                      { label: "Kemasan",             val: s.packaging },
                      { label: "Jenis Kelamin",       val: s.sex },
                      { label: "Umur",                val: s.age ? `${s.age} ${s.unit_age ?? ""}`.trim() : "-" },
                      { label: "Pemilik Hewan",       val: s.owner },
                      { label: "Telah Divaksin",      val: s.is_vaccinated },
                      { label: "Jenis Lokasi",        val: s.location_type },
                      { label: "Lokasi Pengambilan",  val: s.location_smpl },
                    ].map((r) => (
                      <div key={r.label}>
                        <p className="text-[11px] text-gray-400">{r.label}</p>
                        <p className="font-medium text-[#233B6E]">{r.val || "-"}</p>
                      </div>
                    ))}
                  </div>

                  {/* Jenis Pengujian */}
                  {s.test_services?.length > 0 && (
                    <div className="mt-3 pt-2 border-t border-gray-200">
                      <p className="text-[11px] text-gray-400 mb-1.5">Jenis Pengujian</p>
                      <div className="flex flex-wrap gap-1">
                        {s.test_services.map((t) => (
                          <span key={t.id}
                            className="bg-[#233B6E]/10 text-[#233B6E] text-[10px] font-bold px-2 py-0.5 rounded-full">
                            {t.test_name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                );
              })}

              {samples.length > SAMPLES_PER_PAGE &&
                (() => {
                  const totalPages = Math.ceil(
                    samples.length / SAMPLES_PER_PAGE,
                  );
                  const start = (previewPage - 1) * SAMPLES_PER_PAGE;
                  const from = start + 1;
                  const to = Math.min(
                    start + SAMPLES_PER_PAGE,
                    samples.length,
                  );
                  return (
                    <div className="flex items-center justify-between flex-wrap gap-3 mt-1">
                      <span className="text-xs text-gray-400">
                        Menampilkan sampel {from}–{to} dari {samples.length}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={previewPage === 1}
                          onClick={() => setPreviewPage((pg) => Math.max(1, pg - 1))}
                          className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="w-3.5 h-3.5">
                            <path d="M15 18l-6-6 6-6" />
                          </svg>
                        </button>
                        {Array.from({ length: totalPages }, (_, idx) => idx + 1).map(
                          (n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setPreviewPage(n)}
                              className={`w-8 h-8 flex items-center justify-center rounded-lg border text-xs font-semibold transition-colors ${
                                n === previewPage
                                  ? "bg-[#233B6E] text-white border-[#233B6E]"
                                  : "border-gray-200 text-gray-600 hover:bg-gray-100"
                              }`}
                            >
                              {n}
                            </button>
                          ),
                        )}
                        <button
                          type="button"
                          disabled={previewPage === totalPages}
                          onClick={() => setPreviewPage((pg) => Math.min(totalPages, pg + 1))}
                          className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="w-3.5 h-3.5">
                            <path d="M9 18l6-6-6-6" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  );
                })()}
            </section>

            <section className="border-t border-gray-100 pt-4">
              <p className="text-xs font-bold text-[#415F9D] uppercase tracking-wider mb-3">
                Data Pelanggan
              </p>
              <div className="grid grid-cols-2 gap-3 text-sm">
                {[
                  { label: "Nama Lengkap", val: step3.fullname },
                  { label: "No. Telepon", val: step3.phone },
                  { label: "Institusi", val: step3.institution },
                  { label: "Alamat", val: step3.address },
                  { label: "Provinsi", val: step3.province },
                  { label: "Kota", val: step3.city },
                  { label: "Kecamatan", val: step3.subdistrict },
                  { label: "Kelurahan", val: step3.village },
                  { label: "Nama PIC", val: step3.pic_name },
                  { label: "Kontak PIC", val: step3.pic_contact },
                  { label: "Nama Penerima LHU", val: step3.lhu_receiver },
                  { label: "Kontak Penerima LHU", val: step3.lhu_contact },
                ].map((r) => (
                  <div key={r.label}>
                    <p className="text-xs text-gray-400">{r.label}</p>
                    <p className="font-semibold text-[#233B6E] mt-0.5">
                      {r.val || "-"}
                    </p>
                  </div>
                ))}
              </div>
            </section>
            <section className="border-t border-gray-100 pt-4">
  <p className="text-xs font-bold text-[#415F9D] uppercase tracking-wider mb-3">
    Estimasi Harga
  </p>
  {(() => {
    const rupiah = (n) =>
      new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0,
      }).format(n ?? 0);
    const map = new Map();
    samples.forEach((s) => {
      const qty = Number(s.total_sample) || 1;
      (s.test_services ?? []).forEach((t) => {
        const key = t.id ?? t.test_name;
        const prev = map.get(key) ?? {
          name: t.test_name ?? "-",
          price: Number(t.price) || 0,
          qty: 0,
        };
        prev.qty += qty;
        map.set(key, prev);
      });
    });
    const estLines = [...map.values()];
    if (estLines.length === 0)
      return (
        <p className="text-sm text-gray-400">
          Belum ada pengujian dipilih.
        </p>
      );
    const estTotal = estLines.reduce((a, l) => a + l.price * l.qty, 0);
    return (
      <div className="border border-[#233B6E]/20 rounded-2xl bg-white overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-3 border-b border-gray-100 bg-[#EEF0F8]">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-4 h-4 flex-shrink-0 text-[#233B6E]"
          >
            <line x1="12" y1="1" x2="12" y2="23" />
            <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
          </svg>
          <p className="text-sm font-bold text-[#233B6E]">
            Estimasi Harga Pengujian
          </p>
        </div>
        <div className="px-5 py-4">
          <table className="hidden sm:table w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] text-gray-400 uppercase tracking-wide border-b border-gray-100">
                <th className="py-2 pr-3 font-semibold">Pengujian</th>
                <th className="py-2 px-3 font-semibold text-right">Harga Satuan</th>
                <th className="py-2 px-3 font-semibold text-center">Jml Sampel</th>
                <th className="py-2 pl-3 font-semibold text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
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
                <td colSpan={3} className="py-2.5 pr-3 text-right text-xs font-bold text-gray-500 uppercase tracking-wide">Estimasi Total</td>
                <td className="py-2.5 pl-3 text-right text-sm font-semibold text-[#233B6E]">{rupiah(estTotal)}</td>
              </tr>
            </tfoot>
          </table>

          <div className="sm:hidden divide-y divide-gray-100">
            {estLines.map((l, i) => (
              <div key={i} className="flex justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-gray-700 break-words leading-snug">{l.name}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    {rupiah(l.price)} × {l.qty} sampel
                  </p>
                </div>
                <p className="text-sm font-semibold text-gray-800 whitespace-nowrap">{rupiah(l.price * l.qty)}</p>
              </div>
            ))}
            <div className="flex justify-between items-center pt-3 mt-1 border-t border-gray-200">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Estimasi Total</span>
              <span className="text-sm font-semibold text-[#233B6E]">{rupiah(estTotal)}</span>
            </div>
          </div>
          <p className="text-[11px] text-gray-400 mt-2 italic">
            *Estimasi berdasarkan tarif layanan &amp; jumlah sampel.
          </p>
        </div>
      </div>
    );
  })()}
</section>
          </div>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          <strong>Keterangan:</strong> Dokumen sudah lengkap, silakan kirim sampel untuk proses pengujian.
        </div>

        <div className="flex items-center justify-between">
          <p className="text-xs text-gray-400 italic">
            Silahkan periksa kembali data sebelum pengajuan
          </p>
          <div className="flex gap-2">
            <button
              onClick={handleBack}
              className="border border-gray-300 text-gray-600 hover:bg-gray-100
              text-sm font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                className="w-4 h-4"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
              Kembali
            </button>
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="bg-[#233B6E] hover:bg-[#1a2d56] text-white font-bold text-sm
              px-6 py-2 rounded-xl disabled:opacity-60 flex items-center gap-1.5"
            >
              {submitting ? (
                <>
                  <svg
                    className="animate-spin w-4 h-4"
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v8H4z"
                    />
                  </svg>
                  Mengirim...
                </>
              ) : (
                "Ajukan"
              )}
            </button>
          </div>
        </div>
      </div>
    );

  /* ── Step Formulir ── */
  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-[#233B6E]">Pengajuan Uji Sampel</h1>
        {draftSaveButton}
      </div>
      {draftPanel}

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
        <StepBar step={step} />
      </div>

      <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
        <strong>Keterangan:</strong> Dokumen sudah lengkap, silakan kirim sampel untuk proses pengujian.
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="h-1 bg-[#233B6E]" />
        <div className="p-6">
          {error && (
            <div
              className="bg-red-50 border border-red-200 text-red-600 text-sm
              rounded-xl px-4 py-3 mb-5"
            >
              {error}
            </div>
          )}

          {/* Step 1 */}
          {step === 1 && (
            <div className="space-y-4">
              <h2 className="font-bold text-[#233B6E]">
                1. Formulir Data Pengajuan
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Jenis Layanan" required>
                  <Select
                    value={step1.type_service}
                    onChange={setS1("type_service")}
                    options={TYPE_SERVICE}
                    placeholder="Pilih jenis layanan"
                  />
                </Field>
                <Field label="Tujuan Pengujian" required>
                  <Select
                    value={step1.purpose_of_test}
                    onChange={setS1("purpose_of_test")}
                    options={PURPOSE}
                    placeholder="Pilih tujuan pengujian"
                  />
                </Field>
                <Field label="Tanggal Kirim" required>
                  <Input
                    type="date"
                    value={step1.date_of_send}
                    onChange={setS1("date_of_send")}
                  />
                </Field>
                <Field label="Tanggal Terima">
                  <Input
                    type="date"
                    value={step1.date_of_receive}
                    onChange={setS1("date_of_receive")}
                  />
                </Field>
                <Field label="ID iSIKHNAS">
                  <Input
                    value={step1.id_isikhnas}
                    onChange={setS1("id_isikhnas")}
                    placeholder="ID iSIKHNAS (jika ada)"
                  />
                </Field>
                <Field label="Nama Kurir">
                  <Input
                    value={step1.courier_name}
                    onChange={setS1("courier_name")}
                    placeholder="cth: JNE, TIKI, Pribadi"
                  />
                </Field>
                <Field label="Kontak Kurir">
                  <Input
                    value={step1.courier_contact}
                    onChange={setS1("courier_contact")}
                    placeholder="No. HP kurir"
                  />
                </Field>
                <Field label="Perlu Diagnosis">
                  <div className="flex items-center gap-2 h-10">
                    <input
                      type="checkbox"
                      checked={step1.diagnosis_required}
                      onChange={setS1("diagnosis_required")}
                      className="w-4 h-4 accent-[#233B6E] cursor-pointer"
                    />
                    <span className="text-sm text-gray-700">
                      Ya, diperlukan diagnosis
                    </span>
                  </div>
                </Field>
              </div>
              <Field label="Catatan">
                <textarea
                  value={step1.notes}
                  onChange={setS1("notes")}
                  rows={3}
                  placeholder="Catatan tambahan (opsional)..."
                  className="border border-gray-300 rounded-xl px-3 py-2.5 text-sm
                    outline-none resize-none transition placeholder-gray-400
                    focus:ring-2 focus:ring-[#233B6E]/25 focus:border-[#233B6E]"
                />
              </Field>

              <Field
                label={
                  <>
                    Dokumen Pendukung{" "}
                    <span className="text-gray-400 font-normal text-xs">(KTM/Surat Instansi/KTP)</span>
                  </>
                }
              >
                <div className="space-y-2.5">
                  <div className="flex items-start gap-3 rounded-2xl border border-[#D8E2F3] bg-gradient-to-r from-[#F5F8FE] via-white to-[#F8FAFF] px-4 py-3">
                    <span
                      className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl
                        bg-[#233B6E] text-white shadow-sm shadow-[#233B6E]/20"
                      aria-hidden="true"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-5 w-5"
                      >
                        <path d="M22 10 12 5 2 10l10 5 10-5Z" />
                        <path d="M6 12v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5" />
                        <path d="M22 10v6" />
                      </svg>
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#233B6E]">
                          Keterangan untuk Mahasiswa
                        </p>
                        <span
                          className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5
                            text-[10px] font-bold uppercase tracking-wide text-amber-700 ring-1 ring-amber-200"
                        >
                          Wajib
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-gray-600">
                        Mahasiswa wajib melampirkan{" "}
                        <span className="font-semibold text-[#233B6E]">
                          KTM (Kartu Tanda Mahasiswa)
                        </span>{" "}
                        sebagai dokumen pendukung pengajuan uji sampel.
                      </p>
                    </div>
                  </div>

                  {draftFilesToReselect.length > 0 && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      Draft menyimpan nama file, bukan isi dokumen. Pilih ulang:{" "}
                      {draftFilesToReselect.join(", ")}
                    </p>
                  )}

                  <label
                    className="group flex cursor-pointer items-center gap-3 rounded-2xl border
                      border-dashed border-gray-300 bg-white px-4 py-3.5 text-sm transition
                      hover:border-[#233B6E]/60 hover:bg-[#F8FAFF]
                      focus-within:border-[#233B6E] focus-within:ring-2 focus-within:ring-[#233B6E]/15"
                  >
                    <span
                      className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl
                        bg-[#EEF0F8] text-[#233B6E] transition group-hover:bg-[#E1E8F6]"
                      aria-hidden="true"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-4 w-4"
                      >
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="17 8 12 3 7 8" />
                        <line x1="12" y1="3" x2="12" y2="15" />
                      </svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-[#233B6E]">
                        {docFiles.length > 0
                          ? `${docFiles.length} file dipilih`
                          : "Pilih file dokumen pendukung"}
                      </span>
                      <span className="mt-0.5 block text-xs text-gray-400">
                        {docFiles.length > 0
                          ? "Klik untuk menambah dokumen lain"
                          : "PDF, JPG, atau PNG — maks. 5 MB per file"}
                      </span>
                    </span>
                    <span
                      className="hidden flex-shrink-0 items-center rounded-lg border border-[#233B6E]/15
                        bg-[#EEF0F8] px-2.5 py-1.5 text-xs font-bold text-[#233B6E] sm:inline-flex"
                    >
                      {docFiles.length > 0 ? "Tambah" : "Unggah"}
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.jpg,.jpeg,.png"
                      className="hidden"
                      onChange={handleAddDocuments}
                    />
                  </label>

                  {docError && (
                    <p
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-red-200
                        bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-600"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="mt-0.5 h-3.5 w-3.5 flex-shrink-0"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 8v5M12 16h.01" />
                      </svg>
                      <span className="min-w-0 flex-1">{docError}</span>
                    </p>
                  )}

                  {docFiles.length > 0 && (
                    <div className="space-y-1.5">
                      {docFiles.map((f, idx) => (
                        <div
                          key={`${f.name}-${f.size}-${idx}`}
                          className="flex items-center gap-2.5 rounded-xl border border-gray-100
                            bg-[#F6F7FB] px-3 py-2.5 text-sm"
                        >
                          <span
                            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg
                              bg-white text-[#415F9D] ring-1 ring-gray-200"
                            aria-hidden="true"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="h-4 w-4"
                            >
                              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                              <polyline points="14 2 14 8 20 8" />
                            </svg>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold text-[#233B6E]">
                              {f.name}
                            </span>
                            <span className="text-xs text-gray-400">
                              {formatDocumentSize(f.size)}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setDocFiles((p) => p.filter((_, i) => i !== idx))
                            }
                            aria-label={`Hapus ${f.name}`}
                            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg
                              text-gray-400 transition hover:bg-red-50 hover:text-red-600
                              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/30"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              className="h-4 w-4"
                              aria-hidden="true"
                            >
                              <path d="M18 6L6 18M6 6l12 12" />
                            </svg>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Field>
            </div>
          )}

          {/* Step 2 */}
          {step === 2 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="font-bold text-[#233B6E]">
                  2. Formulir Data Sampel
                </h2>
                {cartItems.length === 0 && (
                  <span className="text-xs text-red-500 bg-red-50 px-3 py-1 rounded-full">
                    Keranjang kosong — tambah pengujian dari katalog
                  </span>
                )}
              </div>

              <div
                className="border border-gray-200 rounded-xl px-4 py-3
                flex items-center justify-between gap-3 flex-wrap"
              >
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showImport}
                    onChange={(e) => setShowImport(e.target.checked)}
                    className="w-4 h-4 accent-[#233B6E] cursor-pointer"
                  />
                  <span className="text-sm text-gray-600">
                    Memasukkan sampel dengan jumlah banyak (unggah template)
                  </span>
                </label>
                {showImport && (
                  <div className="flex flex-col gap-2">
                    <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      disabled={templateDownloading || selectedTestServiceIds.length === 0}
                      className="flex items-center gap-1.5 bg-[#EEF0F8] hover:bg-[#dde0ee]
                        text-[#233B6E] text-xs font-bold px-4 py-2 rounded-xl transition border
                        border-[#233B6E]/20 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-3.5 h-3.5"
                      >
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                      {templateDownloading ? "Mengunduh..." : "Unduh"}
                    </button>
                    <button
                      type="button"
                      onClick={() => xlsxRef.current.click()}
                      className="flex items-center gap-1.5 bg-[#233B6E] hover:bg-[#1a2d56]
                        text-white text-xs font-bold px-4 py-2 rounded-xl transition"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-3.5 h-3.5"
                      >
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="17 8 12 3 7 8" />
                        <line x1="12" y1="3" x2="12" y2="15" />
                      </svg>
                      Unggah
                    </button>
                    <input
                      ref={xlsxRef}
                      type="file"
                      accept=".csv,.xlsx,.xls"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files[0];
                        if (!file) return;
                        setParseMsg("Membaca file...");
                        parseFile(file, cartItems, (parsed, err) => {
                          if (err) {
                            setParseMsg("✗ " + err);
                            return;
                          }
                          const allFromFile = parsed.flatMap((s) => s.test_services ?? []);
                          const unique = [...new Map(allFromFile.map((t) => [t.id, t])).values()];
                          unique.forEach((svc) => addToCart(svc));
                          if (unique.length > 0) setCartItems(getCart());

                          setSamples(
                            parsed.length > 0 ? parsed : [{ ...EMPTY_SAMPLE }],
                          );

                          const addedCount = unique.filter(
                            (svc) => !cartItems.some((c) => c.id === svc.id)
                          ).length;
                          setParseMsg(
                            `✓ ${parsed.length} sampel berhasil diimpor.` +
                            (addedCount > 0
                              ? ` (${addedCount} pengujian otomatis ditambah ke keranjang)`
                              : ""),
                          );
                        });
                        e.target.value = "";
                      }}
                    />
                    </div>
                    <p
                      role={selectedTestServiceIds.length === 0 ? "alert" : "status"}
                      className={`text-xs ${
                        selectedTestServiceIds.length === 0
                          ? "text-amber-700"
                          : "text-gray-500"
                      }`}
                    >
                      {selectedTestServiceIds.length === 0
                        ? "Tambahkan jenis uji ke keranjang untuk mengaktifkan dropdown Excel."
                        : `Dropdown Jenis Uji akan memuat ${selectedTestServiceIds.length} pilihan dari keranjang.`}
                    </p>
                    <p className="text-xs text-gray-500">
                      Isi Provinsi, Kabupaten/Kota, Kecamatan, dan Desa/Kelurahan dari kiri ke kanan. Lokasi Sampel terisi otomatis. Jika pilihan induk berubah, pilih ulang wilayah setelahnya.
                    </p>
                    {templateDownloadNotice && (
                      <p
                        role={templateDownloadNotice.type === "error" ? "alert" : "status"}
                        aria-live="polite"
                        className={`text-xs font-medium ${
                          templateDownloadNotice.type === "error"
                            ? "text-red-600"
                            : "text-green-700"
                        }`}
                      >
                        {templateDownloadNotice.message}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {parseMsg && (
                <p
                  className={`text-xs font-medium px-1
                  ${
                    parseMsg.startsWith("✓")
                      ? "text-green-600"
                      : parseMsg.startsWith("✗")
                        ? "text-red-500"
                        : "text-gray-500"
                  }`}
                >
                  {parseMsg}
                </p>
              )}

              {samples.map((s, i) => {
                if (
                  i < (samplePage - 1) * SAMPLES_PER_PAGE ||
                  i >= samplePage * SAMPLES_PER_PAGE
                )
                  return null;
                return (
                <div
                  key={i}
                  className="border border-gray-200 rounded-2xl p-4 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-[#233B6E] text-sm">
                      Sampel {i + 1}
                    </h3>
                    {samples.length > 1 && (
                      <button
                        onClick={() => removeSample(i)}
                        className="text-red-400 hover:text-red-600 text-xs font-medium flex items-center gap-1"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="w-3.5 h-3.5"
                        >
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6l-1 14H6L5 6M10 11v6M14 11v6M9 6V4h6v2" />
                        </svg>
                        Hapus
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="Kode Sampel Pelanggan" required>
                      <Input
                        value={s.sample_code_cust}
                        onChange={(e) =>
                          setSample(i, "sample_code_cust", e.target.value)
                        }
                        placeholder="Masukkan kode sampel Anda"
                      />
                    </Field>
                    <Field label="Model Sampel" required>
                      <Select
                        value={s.sample_model}
                        onChange={(e) =>
                          setSample(i, "sample_model", e.target.value)
                        }
                        options={SAMPLE_MODELS}
                        placeholder="Pilih model sampel"
                      />
                    </Field>
                    <Field label="Total Sampel">
                      <Input
                        type="number"
                        value={s.total_sample}
                        onChange={(e) =>
                          setSample(i, "total_sample", e.target.value)
                        }
                        placeholder="1"
                      />
                    </Field>
                    <Field label="Kelompok Spesimen" required>
                      <Select
                        value={s.specimen_group}
                        onChange={(e) => {
                          setSample(i, "specimen_group", e.target.value);
                          setSample(i, "specimen_type", "");
                          setSample(i, "species", "");
                        }}
                        options={SPECIMEN_GROUPS.map((g) => g.name)}
                        placeholder="Pilih kelompok spesimen"
                      />
                    </Field>
                    <Field
                      label="Jenis Spesimen"
                      required
                      hint={
                        !s.specimen_group ? "Pilih kelompok spesimen dulu" : ""
                      }
                    >
                      <SearchableSelect
                        value={s.specimen_type}
                        onChange={(v) => setSample(i, "specimen_type", v)}
                        options={getSpecimensByGroup(s.specimen_group)}
                        placeholder={
                          !s.specimen_group
                            ? "Pilih kelompok spesimen dulu"
                            : "Cari jenis spesimen..."
                        }
                      />
                    </Field>
                    <Field
                      label="Hewan / Species"
                      hint={
                        !s.specimen_group ? "Pilih kelompok spesimen dulu" : ""
                      }
                    >
                      <SearchableSelect
                        value={s.species}
                        onChange={(v) => setSample(i, "species", v)}
                        options={
                          s.specimen_group
                            ? getAnimalsByGroup(s.specimen_group)
                            : []
                        }
                        disabled={!s.specimen_group}
                        placeholder={
                          !s.specimen_group
                            ? "Pilih kelompok spesimen dulu"
                            : "Cari hewan / species..."
                        }
                      />
                    </Field>
                    <Field label="Pengawet">
                      <Select
                        value={s.preservative}
                        onChange={(e) =>
                          setSample(i, "preservative", e.target.value)
                        }
                        options={PRESERVATIVES}
                        placeholder="Pilih pengawet"
                      />
                    </Field>
                    <Field label="Kemasan">
                      <Select
                        value={s.packaging}
                        onChange={(e) =>
                          setSample(i, "packaging", e.target.value)
                        }
                        options={PACKAGES}
                        placeholder="Pilih kemasan"
                      />
                    </Field>
                    <Field label="Jenis Kelamin">
                      <Select
                        value={s.sex}
                        onChange={(e) => setSample(i, "sex", e.target.value)}
                        options={SEXES_LIST}
                        placeholder="Pilih jenis kelamin"
                      />
                    </Field>
                    <Field label="Umur">
                      <div className="flex gap-2">
                        <Input
                          type="number"
                          value={s.age}
                          onChange={(e) => setSample(i, "age", e.target.value)}
                          placeholder="0"
                        />
                        <div className="w-32">
                          <Select
                            value={s.unit_age}
                            onChange={(e) =>
                              setSample(i, "unit_age", e.target.value)
                            }
                            options={UNIT_AGES}
                            placeholder=""
                          />
                        </div>
                      </div>
                    </Field>
                    <Field label="Pemilik Hewan">
                      <Input
                        value={s.owner}
                        onChange={(e) => setSample(i, "owner", e.target.value)}
                        placeholder="Nama pemilik hewan"
                      />
                    </Field>
                    <Field label="Telah Divaksin">
                      <Select
                        value={s.is_vaccinated}
                        onChange={(e) =>
                          setSample(i, "is_vaccinated", e.target.value)
                        }
                        options={VACCINATED}
                        placeholder="Status vaksinasi"
                      />
                    </Field>
                    <Field label="Lokasi Pengambilan">
                      <Input
                        value={s.location_smpl}
                        onChange={(e) =>
                          setSample(i, "location_smpl", e.target.value)
                        }
                        placeholder="cth: Bandar Lampung"
                      />
                    </Field>
                    <Field label="Jenis Lokasi">
                      <Select
                        value={s.location_type}
                        onChange={(e) =>
                          setSample(i, "location_type", e.target.value)
                        }
                        options={LOCATION_TYPES}
                        placeholder="Pilih jenis lokasi"
                      />
                    </Field>
                  </div>

                  <Field
                    label="Jenis Pengujian Sampel"
                    required
                    hint={
                      cartItems.length === 0
                        ? "Keranjang kosong — tambah dari katalog dulu"
                        : `${cartItems.length} pengujian tersedia`
                    }
                  >
                    {cartItems.length === 0 ? (
                      <div className="border border-dashed border-gray-300 rounded-xl p-4 text-center text-sm text-gray-400">
                        Keranjang kosong.{" "}
                        <button
                          onClick={() =>
                            navigate("/customer/katalog-pengujian")
                          }
                          className="text-[#233B6E] font-semibold hover:underline"
                        >
                          Tambah dari katalog
                        </button>
                      </div>
                    ) : (
                      <MultiSelectPengujian
                        selected={s.test_services ?? []}
                        onChange={(v) => setSample(i, "test_services", v)}
                        cartItems={cartItems}
                      />
                    )}
                  </Field>
                </div>
                );
              })}

              {samples.length > SAMPLES_PER_PAGE &&
                (() => {
                  const totalPages = Math.ceil(
                    samples.length / SAMPLES_PER_PAGE,
                  );
                  const start = (samplePage - 1) * SAMPLES_PER_PAGE;
                  const from = start + 1;
                  const to = Math.min(
                    start + SAMPLES_PER_PAGE,
                    samples.length,
                  );
                  return (
                    <div className="flex items-center justify-between flex-wrap gap-3">
                      <span className="text-xs text-gray-400">
                        Menampilkan sampel {from}–{to} dari {samples.length}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={samplePage === 1}
                          onClick={() => setSamplePage((pg) => Math.max(1, pg - 1))}
                          className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="w-3.5 h-3.5">
                            <path d="M15 18l-6-6 6-6" />
                          </svg>
                        </button>
                        {Array.from({ length: totalPages }, (_, idx) => idx + 1).map(
                          (n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setSamplePage(n)}
                              className={`w-8 h-8 flex items-center justify-center rounded-lg border text-xs font-semibold transition-colors ${
                                n === samplePage
                                  ? "bg-[#233B6E] text-white border-[#233B6E]"
                                  : "border-gray-200 text-gray-600 hover:bg-gray-100"
                              }`}
                            >
                              {n}
                            </button>
                          ),
                        )}
                        <button
                          type="button"
                          disabled={samplePage === totalPages}
                          onClick={() => setSamplePage((pg) => Math.min(totalPages, pg + 1))}
                          className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="w-3.5 h-3.5">
                            <path d="M9 18l6-6-6-6" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  );
                })()}

              <button
                onClick={addSample}
                className="w-full border-2 border-dashed border-[#233B6E]/30
                  hover:border-[#233B6E] text-[#233B6E] text-sm font-semibold
                  py-3 rounded-2xl flex items-center justify-center gap-2"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="w-4 h-4"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                Tambah Sampel
              </button>

              {/* Estimasi Harga */}
              {(() => {
                const rupiah = (n) =>
                  new Intl.NumberFormat("id-ID", {
                    style: "currency",
                    currency: "IDR",
                    maximumFractionDigits: 0,
                  }).format(n ?? 0);
                const map = new Map();
                samples.forEach((s) => {
                  const qty = Number(s.total_sample) || 1;
                  (s.test_services ?? []).forEach((t) => {
                    const key = t.id ?? t.test_name;
                    const prev = map.get(key) ?? {
                      name: t.test_name ?? "-",
                      price: Number(t.price) || 0,
                      qty: 0,
                    };
                    prev.qty += qty;
                    map.set(key, prev);
                  });
                });
                const estLines = [...map.values()];
                if (estLines.length === 0) return null;
                const estTotal = estLines.reduce(
                  (a, l) => a + l.price * l.qty,
                  0,
                );
                return (
                  <div className="border border-[#233B6E]/20 rounded-2xl bg-white overflow-hidden">
                    <div className="flex items-center gap-2 px-5 py-3 border-b border-gray-100 bg-[#EEF0F8]">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-4 h-4 flex-shrink-0 text-[#233B6E]"
                      >
                        <line x1="12" y1="1" x2="12" y2="23" />
                        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                      </svg>
                      <p className="text-sm font-bold text-[#233B6E]">
                        Estimasi Harga Pengujian
                      </p>
                    </div>
                    <div className="px-5 py-4">
                      <table className="hidden sm:table w-full text-sm">
                        <thead>
                          <tr className="text-left text-[11px] text-gray-400 uppercase tracking-wide border-b border-gray-100">
                            <th className="py-2 pr-3 font-semibold">Pengujian</th>
                            <th className="py-2 px-3 font-semibold text-right">Harga Satuan</th>
                            <th className="py-2 px-3 font-semibold text-center">Jml Sampel</th>
                            <th className="py-2 pl-3 font-semibold text-right">Subtotal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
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
                            <td colSpan={3} className="py-2.5 pr-3 text-right text-xs font-bold text-gray-500 uppercase tracking-wide">Estimasi Total</td>
                            <td className="py-2.5 pl-3 text-right text-sm font-semibold text-[#233B6E]">{rupiah(estTotal)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    
                      <div className="sm:hidden divide-y divide-gray-100">
                        {estLines.map((l, i) => (
                          <div key={i} className="flex justify-between gap-3 py-2.5">
                            <div className="min-w-0">
                              <p className="text-sm text-gray-700 break-words leading-snug">{l.name}</p>
                              <p className="text-[11px] text-gray-400 mt-0.5">
                                {rupiah(l.price)} × {l.qty} sampel
                              </p>
                            </div>
                            <p className="text-sm font-semibold text-gray-800 whitespace-nowrap">{rupiah(l.price * l.qty)}</p>
                          </div>
                        ))}
                        <div className="flex justify-between items-center pt-3 mt-1 border-t border-gray-200">
                          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Estimasi Total</span>
                          <span className="text-sm font-semibold text-[#233B6E]">{rupiah(estTotal)}</span>
                        </div>
                      </div>
                      <p className="text-[11px] text-gray-400 mt-2 italic">
                        *Estimasi berdasarkan tarif layanan &amp; jumlah sampel.
                      </p>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Step 3 */}
          {step === 3 && (
            <div className="space-y-4">
              <h2 className="font-bold text-[#233B6E]">
                3. Formulir Data Pelanggan
              </h2>
              <p className="text-xs text-gray-500">
                Data diambil dari profil Anda. Field kosong harap dilengkapi.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Nama Lengkap/Perusahaan" required>
                  <Input
                    value={step3.fullname}
                    onChange={setS3("fullname")}
                    placeholder="Nama lengkap"
                  />
                </Field>
                <Field label="Email">
                  <Input value={profile?.email ?? ""} disabled />
                </Field>
                <Field label="No. Telepon" required>
                  <Input
                    value={step3.phone}
                    onChange={setS3("phone")}
                    placeholder="08XXXXXXXXXX"
                  />
                </Field>
                <Field label="Institusi/Perusahaan" required>
                  <Input
                    value={step3.institution}
                    onChange={setS3("institution")}
                    placeholder="Nama institusi"
                  />
                </Field>
                <Field label="Alamat" required>
                  <Input
                    value={step3.address}
                    onChange={setS3("address")}
                    placeholder="Alamat lengkap"
                  />
                </Field>
                <Field label="Kode Pos">
                  <Input
                    value={step3.zip_code}
                    onChange={setS3("zip_code")}
                    placeholder="cth: 35141"
                  />
                </Field>
                <WilayahSelect
                  value={step3}
                  onChange={(f) => setStep3((p) => ({ ...p, ...f }))}
                  required
                />
                <Field label="Nama PIC">
                  <Input
                    value={step3.pic_name}
                    onChange={setS3("pic_name")}
                    placeholder="Nama narahubung"
                  />
                </Field>
                <Field label="Kontak PIC">
                  <Input
                    value={step3.pic_contact}
                    onChange={setS3("pic_contact")}
                    placeholder="No. HP narahubung"
                  />
                </Field>
                <Field label="Nama Penerima LHU">
                  <Input
                    value={step3.lhu_receiver}
                    onChange={setS3("lhu_receiver")}
                    placeholder="Nama penerima Laporan Hasil Uji"
                  />
                </Field>
                <Field label="Kontak Penerima LHU">
                  <Input
                    value={step3.lhu_contact}
                    onChange={setS3("lhu_contact")}
                    placeholder="No. HP penerima LHU"
                  />
                </Field>
              </div>
            </div>
          )}

          <NavButtons step={step} onBack={handleBack} onNext={handleNext} />
        </div>
      </div>
    </div>
  );
}
