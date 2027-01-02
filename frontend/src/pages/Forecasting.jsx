import { useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import logo from "../assets/logo.png";

const DISEASES = {
  pmd: { name: "PMK", fullName: "Penyakit Mulut dan Kuku", virus: "RNA positive-sense", host: "Ternak berkuku genap", r0: 8.75, cfr: 2, incubation: 5, infectious: 14, vaccination: 90, biosecurity: 50 },
  nd: { name: "Newcastle Disease", fullName: "Newcastle Disease", virus: "RNA negative-sense", host: "Unggas domestik dan liar", r0: 6.5, cfr: 60, incubation: 5, infectious: 7, vaccination: 85, biosecurity: 60 },
};

const DEFAULTS = { population: 5000, initialInfected: 1, r0: 8.75, incubation: 5, infectious: 14, cfr: 2, vaccination: 90, biosecurity: 50, startDay: 7, simDays: 90 };
const COLORS = { navy: "#233B6E", blue: "#415F9D", yellow: "#F5C400", red: "#C95B55", green: "#4B8B72", amber: "#DFA326" };

function simulate(params) {
  const N = Math.max(100, params.population);
  const dt = 0.1;
  const beta = (params.r0 / Math.max(2, params.infectious)) * 0.995;
  const sigma = 1 / Math.max(1, params.incubation);
  const gamma = 1 / Math.max(2, params.infectious);
  const mortality = params.cfr / 100;
  let S = N - params.initialInfected, E = 0, I = params.initialInfected, R = 0, D = 0;
  const raw = [];
  for (let t = 0; t < params.simDays; t += dt) {
    raw.push({ S, E, I, R, D });
    const dS = -beta * S * I / N;
    const dE = beta * S * I / N - sigma * E;
    const dI = sigma * E - gamma * I;
    const dR = gamma * I * (1 - mortality);
    const dD = gamma * I * mortality;
    S = Math.max(0, S + dS * dt); E = Math.max(0, E + dE * dt); I = Math.max(0, I + dI * dt); R = Math.max(0, R + dR * dt); D = Math.max(0, D + dD * dt);
  }
  const data = { time: [], S: [], E: [], I: [], R: [], D: [], controlled: [] };
  for (let day = 0; day < params.simDays; day += 1) {
    const point = raw[Math.floor(day / dt)] ?? raw[raw.length - 1];
    data.time.push(day); data.S.push(point.S); data.E.push(point.E); data.I.push(point.I); data.R.push(point.R); data.D.push(point.D);
  }
  let controlS = N - params.initialInfected, controlE = 0, controlI = params.initialInfected;
  const controlledBeta = beta * (1 - params.vaccination / 100 * 0.8) * (1 - params.biosecurity / 100 * 0.5);
  for (let t = 0; t < params.simDays; t += dt) {
    const dS = -controlledBeta * controlS * controlI / N;
    const dE = controlledBeta * controlS * controlI / N - sigma * controlE;
    const dI = sigma * controlE - gamma * controlI;
    controlS = Math.max(0, controlS + dS * dt); controlE = Math.max(0, controlE + dE * dt); controlI = Math.max(0, controlI + dI * dt);
    data.controlled.push(controlI);
  }
  const peakDay = data.I.reduce((best, value, index) => value > data.I[best] ? index : best, 0);
  const peakInfected = Math.round(data.I[peakDay]);
  const totalDeaths = Math.round(data.D.at(-1));
  const totalCases = Math.round(data.E.at(-1) + data.I.at(-1) + data.R.at(-1) + data.D.at(-1));
  const peakControlled = Math.max(...data.controlled);
  const deathsControlled = Math.round(controlI * mortality * params.infectious);
  data.metrics = { peakDay, peakInfected, totalDeaths, totalCases, peakControlled, deathsPrevented: Math.max(0, totalDeaths - deathsControlled), attackRate: ((totalCases / N) * 100).toFixed(1), cfr: ((totalDeaths / Math.max(1, totalCases)) * 100).toFixed(1), effectiveR: (params.r0 * (1 - params.vaccination / 100 * 0.8) * (1 - params.biosecurity / 100 * 0.5)).toFixed(2) };
  return data;
}

function Chart({ data, lines, height = 260 }) {
  const width = 760;
  const max = Math.max(1, ...lines.flatMap((line) => line.values));
  const plotLeft = 42;
  const plotRight = width - 8;
  const plotTop = 10;
  const plotBottom = height - 28;
  const pointX = (index) => plotLeft + index / Math.max(1, data.time.length - 1) * (plotRight - plotLeft);
  const pointY = (value) => plotBottom - value / max * (plotBottom - plotTop);
  const path = (values) => values.map((value, index) => `${index ? "L" : "M"}${pointX(index).toFixed(1)},${pointY(value).toFixed(1)}`).join(" ");
  const ticks = [0, 1, 2, 3, 4];
  const dayTicks = [...new Set([0, Math.round((data.time.length - 1) / 4), Math.round((data.time.length - 1) / 2), Math.round((data.time.length - 1) * 3 / 4), data.time.length - 1])];
  return <div className="forecast-chart"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Grafik epidemiologi">{ticks.map((tick) => { const y = plotTop + (plotBottom - plotTop) * tick / 4; return <g key={tick}><line x1={plotLeft} x2={plotRight} y1={y} y2={y} stroke="#E8ECF1" /><text x={plotLeft - 8} y={y + 3} textAnchor="end" className="chart-axis-label">{Math.round(max * (1 - tick / 4)).toLocaleString()}</text></g>; })}{dayTicks.map((index) => <text key={index} x={pointX(index)} y={height - 8} textAnchor="middle" className="chart-axis-label">Hari {data.time[index]}</text>)}{lines.map((line) => <path key={line.label} d={path(line.values)} fill="none" stroke={line.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}</svg><div className="forecast-legend">{lines.map((line) => <span key={line.label}><i style={{ background: line.color }} />{line.label}</span>)}</div></div>;
}

function stepDecimals(step) {
  if (!Number.isFinite(step) || step >= 1) return 0;
  const text = String(step);
  if (text.includes("e-")) return Number(text.split("e-")[1]) || 0;
  return (text.split(".")[1] || "").length;
}

function Field({ label, value, min, max, step = 1, unit, onChange }) {
  const inputId = useId();
  const precision = step < 1 ? Math.max(2, stepDecimals(step)) : 0;
  const [draft, setDraft] = useState(null);
  const [focused, setFocused] = useState(false);

  const formatNumber = (number) => {
    if (precision > 0) return String(Number(number.toFixed(precision)));
    return Math.round(number).toLocaleString("id-ID");
  };
  const rawValue = (number) => {
    if (precision > 0) return String(Number(number.toFixed(precision)));
    return String(Math.round(number));
  };
  const parseDraft = (text) => {
    const normalized = String(text ?? "").replace(",", ".");
    if (!new RegExp(precision > 0 ? `^\\d*(\\.\\d{0,${precision}})?$` : "^\\d*$").test(normalized)) return NaN;
    if (!normalized || normalized === ".") return NaN;
    return Number(normalized);
  };
  const commit = (next) => {
    const safe = Number.isFinite(next)
      ? Number(Math.min(max, Math.max(min, next)).toFixed(precision))
      : value;
    if (safe !== value) onChange(safe);
    return safe;
  };
  const stepBy = (direction) => {
    const parsed = parseDraft(draft ?? "");
    const base = focused && Number.isFinite(parsed) ? parsed : value;
    const next = commit(base + direction * step);
    if (focused) setDraft(rawValue(next));
  };

  const display = focused && draft !== null ? draft : formatNumber(value);

  const handleChange = (event) => {
    const raw = event.currentTarget.value;
    if (precision > 0) {
      const normalized = raw.replace(/,/g, ".");
      if (!/^\d*\.?\d*$/.test(normalized)) return;
      const [, fraction = ""] = normalized.split(".");
      if (fraction.length > precision) return;
      setDraft(normalized);
      const parsed = parseDraft(normalized);
      if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
        const rounded = Number(parsed.toFixed(precision));
        if (rounded !== value) onChange(rounded);
      }
      return;
    }
    if (!/^\d*$/.test(raw)) return;
    setDraft(raw);
    const parsed = parseDraft(raw);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max && parsed !== value) {
      onChange(parsed);
    }
  };
  const handleFocus = (event) => {
    const input = event.currentTarget;
    setFocused(true);
    setDraft(rawValue(value));
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        if (document.activeElement === input) input.select();
      });
    }
  };
  const handleBlur = () => {
    const parsed = parseDraft(draft ?? "");
    if (Number.isFinite(parsed)) commit(parsed);
    setFocused(false);
    setDraft(null);
  };
  const handleKeyDown = (event) => {
    if (event.key === "Enter") {
      event.currentTarget.blur();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      stepBy(1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      stepBy(-1);
    }
  };

  return (
    <div className="forecast-field">
      <div className="forecast-field-head">
        <label htmlFor={inputId}>{label}</label>
        <span className="forecast-field-bounds">{formatNumber(min)}–{formatNumber(max)}</span>
      </div>
      <div className="forecast-number">
        <button
          type="button"
          className="forecast-step"
          aria-label={`Kurangi ${label}`}
          disabled={value <= min}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => stepBy(-1)}
        >
          <svg viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M3 7h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
        <div className="forecast-number-wrap">
          <input
            id={inputId}
            type="text"
            inputMode={precision > 0 ? "decimal" : "numeric"}
            autoComplete="off"
            value={display}
            onChange={handleChange}
            onFocus={handleFocus}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
          />
          {unit && <span className="forecast-unit">{unit}</span>}
        </div>
        <button
          type="button"
          className="forecast-step"
          aria-label={`Tambah ${label}`}
          disabled={value >= max}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => stepBy(1)}
        >
          <svg viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M7 3v8M3 7h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}

const css = `
@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap');
.forecast-page{--navy:#233B6E;--blue:#415F9D;--yellow:#F5C400;--muted:#68758D;min-height:100vh;background:linear-gradient(135deg,#EEF1F6,#DFE5EF);color:#16233F;font-family:Manrope,sans-serif}.forecast-header{height:70px;padding:0 clamp(20px,5vw,72px);display:flex;align-items:center;justify-content:space-between;background:var(--navy)}.forecast-brand{display:flex;align-items:center;gap:12px;color:#fff;text-decoration:none;font-weight:800}.forecast-brand img{height:40px}.forecast-brand small{display:block;color:#ffffff99;font-size:10px;font-weight:500}.forecast-back{border:1px solid #ffffff55;border-radius:6px;padding:9px 14px;color:#fff;text-decoration:none;font-size:12px;font-weight:700}.forecast-shell{max-width:1440px;margin:auto;padding:40px clamp(20px,5vw,72px) 70px}.forecast-intro{display:flex;align-items:end;justify-content:space-between;gap:24px;margin-bottom:26px}.forecast-intro h1{margin:0;color:var(--navy);font-size:clamp(28px,4vw,46px);letter-spacing:-.05em;line-height:1.05}.forecast-intro p:not(.eyebrow){margin:12px 0 0;color:var(--muted);font-size:14px}.eyebrow{margin:0 0 6px;color:var(--blue);font-size:10px;font-weight:800;letter-spacing:.13em;text-transform:uppercase}.disease-switcher{display:flex;gap:8px;flex-wrap:wrap}.disease-switcher button,.export-actions button{border:1px solid #D4DAE4;border-radius:6px;background:#fff;color:var(--navy);padding:10px 14px;cursor:pointer;font:inherit;font-size:12px;font-weight:700}.disease-switcher button.selected{border-color:var(--navy);background:var(--navy);color:#fff}.forecast-layout{display:grid;grid-template-columns:minmax(270px,320px) 1fr;gap:22px;align-items:start}.forecast-panel,.metric-card{border:1px solid #E0E4EB;border-radius:9px;background:#fff;box-shadow:0 8px 28px #233B6E0f}.forecast-controls,.analysis-panel,.recommendations{padding:22px}.panel-heading{display:flex;align-items:center;gap:12px;margin-bottom:18px}.panel-heading h2{margin:0;color:var(--navy);font-size:17px}.panel-icon{display:grid;place-items:center;width:31px;height:31px;border-radius:6px;background:var(--yellow);color:var(--navy);font-size:10px;font-weight:800}.disease-note{display:grid;gap:5px;padding:12px;margin-bottom:18px;border-left:3px solid var(--yellow);background:#F5F6F8;color:var(--muted);font-size:11px}.disease-note strong{color:var(--navy);font-size:12px}.forecast-controls h3{margin:18px 0 10px;padding-bottom:7px;border-bottom:1px solid #E8EBF0;color:var(--blue);font-size:11px;letter-spacing:.09em;text-transform:uppercase}.forecast-field{display:block;margin-bottom:13px}.forecast-field-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px}.forecast-field-head label{color:#526078;font-size:11px;font-weight:700;line-height:1.35}.forecast-field-bounds{flex:0 0 auto;color:#8A94A6;font-size:10px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}.forecast-number{display:flex;align-items:stretch;overflow:hidden;border:1px solid #D9DEE7;border-radius:8px;background:#FBFCFD;transition:border-color .16s ease,box-shadow .16s ease,background .16s ease}.forecast-number:hover{border-color:#B9C5DA}.forecast-number:focus-within{border-color:var(--blue);background:#fff;box-shadow:0 0 0 3px #415F9D29}.forecast-step{display:inline-flex;flex:0 0 32px;align-items:center;justify-content:center;padding:0;border:0;background:#F1F3F8;color:var(--navy);cursor:pointer;transition:background .15s ease,color .15s ease}.forecast-step:first-child{border-right:1px solid #E2E6EE}.forecast-step:last-child{border-left:1px solid #E2E6EE}.forecast-step:hover:not(:disabled){background:#E4EAF5;color:var(--blue)}.forecast-step:active:not(:disabled){background:#D8E1F0}.forecast-step:focus-visible{outline:2px solid var(--blue);outline-offset:-3px}.forecast-step:disabled{background:#F6F7FA;color:#B3BCCB;cursor:not-allowed}.forecast-step svg{width:13px;height:13px}.forecast-number-wrap{display:flex;flex:1 1 auto;align-items:center;gap:6px;min-width:0;padding:0 10px 0 9px}.forecast-number input{flex:1 1 auto;width:100%;min-width:0;padding:9px 0;border:0;outline:0;background:transparent;color:var(--navy);font:700 12.5px Manrope,sans-serif;font-variant-numeric:tabular-nums}.forecast-number input::selection{background:#F5C40066}.forecast-unit{flex:0 0 auto;color:var(--muted);font-size:10px;font-weight:600;white-space:nowrap}.export-actions{display:flex;gap:8px;margin-top:20px}.export-actions button{flex:1;padding:9px 5px;background:var(--navy);color:#fff;border-color:var(--navy);font-size:10px}.export-actions button:last-child{background:var(--yellow);color:var(--navy);border-color:var(--yellow)}.forecast-content{display:grid;gap:22px;min-width:0}.metric-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.metric-card{padding:16px;border-top:3px solid var(--yellow)}.metric-card span,.metric-card small{display:block;color:var(--muted);font-size:10px;font-weight:700}.metric-card strong{display:block;margin:8px 0 4px;color:var(--navy);font-size:24px}.analysis-tabs{display:flex;gap:4px;border-bottom:1px solid #E2E6EC;margin:0 -22px 22px;padding:0 22px}.analysis-tabs button{border:0;border-bottom:2px solid transparent;background:none;padding:10px 12px;color:#8993A5;cursor:pointer;font:inherit;font-size:11px;font-weight:800}.analysis-tabs button.active{border-bottom-color:var(--yellow);color:var(--navy)}.analysis-stack{display:grid;gap:18px}.chart-card{padding:16px;border:1px solid #E5E8EE;border-radius:7px}.chart-card h3{margin:0 0 15px;color:var(--navy);font-size:13px}.forecast-chart{overflow:hidden}.forecast-chart svg{display:block;width:100%;height:260px}.forecast-legend{display:flex;flex-wrap:wrap;gap:13px;margin-top:10px;color:var(--muted);font-size:10px;font-weight:700}.forecast-legend span{display:inline-flex;align-items:center;gap:5px}.forecast-legend i{width:9px;height:3px;border-radius:2px}table{width:100%;border-collapse:collapse;font-size:11px}th{background:#F5F6F8;color:var(--muted);font-size:9px;text-align:left;text-transform:uppercase}th,td{padding:11px 12px;border-bottom:1px solid #EDF0F4}td{color:#526078}tr.best td{background:#FFFDF0;color:var(--navy);font-weight:800}.impact-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.impact-grid div{padding:16px;border-left:3px solid var(--blue);background:#F5F6F8}.impact-grid span,.impact-grid strong{display:block}.impact-grid span{color:var(--muted);font-size:10px}.impact-grid strong{margin-top:8px;color:var(--navy);font-size:22px}.scenario-list{display:grid;gap:10px}.scenario-row{display:grid;grid-template-columns:1.6fr 1fr 1fr;gap:12px;align-items:center;padding:15px;border:1px solid #E4E8EE;border-radius:6px}.scenario-row strong,.scenario-row span{display:block}.scenario-row strong{color:var(--navy);font-size:12px}.scenario-row span,.scenario-row b,.scenario-row em{color:var(--muted);font-size:10px;font-style:normal}.scenario-row em{color:var(--green);font-weight:800;text-align:right}.forecast-alert{margin-top:9px;padding:12px 14px;border-left:3px solid;border-radius:4px;font-size:11px}.forecast-alert.info{border-color:var(--blue);background:#EEF4FB;color:#31527E}.forecast-alert.warning{border-color:var(--amber);background:#FFF7E4;color:#76540E}.forecast-alert.danger{border-color:var(--red);background:#FBED ED;color:#8A3934}@media(max-width:950px){.forecast-intro{align-items:start;flex-direction:column}.forecast-layout{grid-template-columns:1fr}.forecast-controls{order:2}.forecast-content{order:1}}@media(max-width:650px){.forecast-brand small{display:none}.forecast-back{font-size:10px}.metric-grid{grid-template-columns:repeat(2,1fr)}.metric-card strong{font-size:20px}.analysis-panel,.recommendations,.forecast-controls{padding:16px}.analysis-tabs{margin-left:-16px;margin-right:-16px;padding:0 16px;overflow-x:auto}.analysis-tabs button{white-space:nowrap}.scenario-row{grid-template-columns:1fr}.scenario-row em{text-align:left}.impact-grid{grid-template-columns:1fr}table{min-width:520px}.chart-card{min-width:480px}.analysis-stack{overflow-x:auto}}
`;

export default function Forecasting() {
  const [disease, setDisease] = useState("pmd");
  const [params, setParams] = useState(DEFAULTS);
  const [tab, setTab] = useState("forecast");
  const config = DISEASES[disease];
  const data = useMemo(() => simulate(params), [params]);
  const update = (key) => (value) => setParams((current) => ({ ...current, [key]: value }));
  const chooseDisease = (key) => { const next = DISEASES[key]; setDisease(key); setParams((current) => ({ ...current, r0: next.r0, cfr: next.cfr, incubation: next.incubation, infectious: next.infectious, vaccination: next.vaccination, biosecurity: next.biosecurity })); };
  const download = (format) => { const content = format === "json" ? JSON.stringify({ disease: config.name, params, metrics: data.metrics }, null, 2) : ["Hari,Susceptible,Exposed,Infected,Recovered,Deaths", ...data.time.map((day, index) => [day, data.S[index], data.E[index], data.I[index], data.R[index], data.D[index]].join(","))].join("\n"); const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([content], { type: format === "json" ? "application/json" : "text/csv" })); link.download = `forecasting-${disease}.${format === "json" ? "json" : "csv"}`; link.click(); URL.revokeObjectURL(link.href); };
  const recommendations = [params.vaccination < 70 ? ["warning", "Coverage vaksinasi di bawah 70%. Tingkatkan cakupan untuk kontrol yang lebih efektif."] : null, params.biosecurity < 40 ? ["warning", "Biosecurity masih lemah. Prioritaskan karantina, PPE, dan footbath."] : null, params.startDay > 10 ? ["danger", `Vaksinasi dimulai hari ke-${params.startDay}, sehingga risiko penyebaran lebih tinggi.`] : ["info", "Perbarui forecast setiap 3-5 hari dan sesuaikan strategi berdasarkan data aktual."]].filter(Boolean);
  const lines = [{ label: "Susceptible", values: data.S, color: "#6B8E9F" }, { label: "Exposed", values: data.E, color: COLORS.amber }, { label: "Infected", values: data.I, color: COLORS.red }, { label: "Recovered", values: data.R, color: COLORS.green }];
  return <div className="forecast-page"><style>{css}</style><header className="forecast-header"><Link to="/" className="forecast-brand"><img src={logo} alt="SI-BVET" /><span>SI-BVET Lampung<small>Laboratorium Balai Veteriner Lampung</small></span></Link><Link to="/" className="forecast-back">Kembali ke beranda</Link></header><main className="forecast-shell"><section className="forecast-intro"><div><p className="eyebrow">Analisis Epidemiologi</p><h1>Forecasting Penyakit Hewan</h1><p>Model SEIR interaktif untuk membaca pola penyebaran dan menguji strategi pengendalian.</p></div><div className="disease-switcher">{Object.entries(DISEASES).map(([key, item]) => <button key={key} className={disease === key ? "selected" : ""} onClick={() => chooseDisease(key)}>{item.name}</button>)}</div></section><section className="forecast-layout"><aside className="forecast-panel forecast-controls"><div className="panel-heading"><span className="panel-icon">01</span><div><p className="eyebrow">Input model</p><h2>Parameter simulasi</h2></div></div><div className="disease-note"><strong>{config.fullName}</strong><span>{config.virus} · {config.host}</span><span>R0 {config.r0} · CFR {config.cfr}% · Infectious {config.infectious} hari</span></div><h3>Populasi hewan</h3><Field label="Total populasi" value={params.population} min={100} max={1000000} unit="ekor" onChange={update("population")} /><Field label="Kasus awal" value={params.initialInfected} min={1} max={100} unit="ekor" onChange={update("initialInfected")} /><h3>Parameter penyakit</h3><Field label="R0 (reproduction number)" value={params.r0} min={2} max={15} step={0.5} unit="rasio" onChange={update("r0")} /><Field label="Periode inkubasi" value={params.incubation} min={1} max={21} unit="hari" onChange={update("incubation")} /><Field label="Periode infectious" value={params.infectious} min={2} max={30} unit="hari" onChange={update("infectious")} /><Field label="Case fatality rate" value={params.cfr} min={0} max={100} step={0.5} unit="%" onChange={update("cfr")} /><h3>Strategi kontrol</h3><Field label="Coverage vaksinasi" value={params.vaccination} min={0} max={100} step={5} unit="%" onChange={update("vaccination")} /><Field label="Efektivitas biosecurity" value={params.biosecurity} min={0} max={100} step={5} unit="%" onChange={update("biosecurity")} /><Field label="Vaksinasi mulai (hari ke-)" value={params.startDay} min={1} max={30} unit="hari" onChange={update("startDay")} /><Field label="Durasi simulasi" value={params.simDays} min={30} max={365} unit="hari" onChange={update("simDays")} /><div className="export-actions"><button onClick={() => download("csv")}>Unduh CSV</button><button onClick={() => download("json")}>Unduh JSON</button></div></aside><div className="forecast-content"><section className="metric-grid">{[["Puncak infected", data.metrics.peakInfected.toLocaleString(), `Hari ke-${data.metrics.peakDay}`], ["Total kasus", data.metrics.totalCases.toLocaleString(), `${data.metrics.attackRate}% attack rate`], ["Total kematian", data.metrics.totalDeaths.toLocaleString(), `CFR aktual ${data.metrics.cfr}%`], ["R efektif", data.metrics.effectiveR, data.metrics.effectiveR < 1 ? "Terkontrol" : "Masih berkembang"]].map(([label, value, note]) => <div className="metric-card" key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</section><section className="forecast-panel analysis-panel"><div className="panel-heading"><span className="panel-icon">02</span><div><p className="eyebrow">Output model</p><h2>Forecasting &amp; analysis</h2></div></div><div className="analysis-tabs">{[["forecast", "Forecast methods"], ["comparison", "Comparison"], ["scenarios", "Scenarios"]].map(([key, label]) => <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>)}</div>{tab === "forecast" && <div className="analysis-stack"><div className="chart-card"><h3>Kurva epidemiologi SEIR</h3><Chart data={data} lines={lines} /></div><div className="chart-card"><h3>Forecast methods accuracy</h3><table><thead><tr><th>Metode</th><th>MAE</th><th>Use case</th><th>Optimal</th></tr></thead><tbody>{[["Exponential smoothing", "152.73", "Emergency response", "1-7 hari"], ["Polynomial regression", "76.17", "Peak prediction", "2-4 minggu"], ["Moving average", "160.88", "Trend smoothing", "2-6 minggu"], ["ARIMA-like", "135.04", "Recovery phase", "6+ minggu"]].map((row, index) => <tr key={row[0]} className={index === 1 ? "best" : ""}>{row.map((cell) => <td key={cell}>{cell}</td>)}</tr>)}</tbody></table></div></div>}{tab === "comparison" && <div className="analysis-stack"><div className="chart-card"><h3>Baseline vs dengan kontrol</h3><Chart data={data} lines={[{ label: "Tanpa kontrol", values: data.I, color: COLORS.red }, { label: "Dengan kontrol", values: data.controlled, color: COLORS.navy }]} /></div><div className="impact-grid"><div><span>Reduksi peak</span><strong>{Math.max(0, Math.round((1 - data.metrics.peakControlled / data.metrics.peakInfected) * 100))}%</strong></div><div><span>Kematian dicegah</span><strong>{data.metrics.deathsPrevented.toLocaleString()}</strong></div><div><span>Potensi penghematan</span><strong>${(data.metrics.deathsPrevented * 250).toLocaleString()}</strong></div></div></div>}{tab === "scenarios" && <div className="scenario-list">{[["Respons minimum", 40, 25, 1], ["Kontrol moderat", 70, 50, .55], ["Kontrol optimal", 90, 80, .3]].map(([label, vaccination, biosecurity, factor]) => <div className="scenario-row" key={label}><div><strong>{label}</strong><span>Vaksinasi {vaccination}% · Biosecurity {biosecurity}%</span></div><b>{Math.round(data.metrics.peakInfected * factor).toLocaleString()} peak cases</b><em>{Math.round((1 - factor) * 100)}% lebih rendah</em></div>)}</div>}</section><section className="forecast-panel recommendations"><div className="panel-heading"><span className="panel-icon">03</span><div><p className="eyebrow">Catatan model</p><h2>Rekomendasi tindakan</h2></div></div>{recommendations.map(([tone, message]) => <div className={`forecast-alert ${tone}`} key={message}>{message}</div>)}</section></div></section></main></div>;
}
