import { useEffect, useRef, useState, useCallback } from "react";

function ExcelIcon({ className = "w-4 h-4" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M7.5 3.5h9A2.5 2.5 0 0 1 19 6v12a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 18V6a2.5 2.5 0 0 1 2.5-2.5Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path d="M5 9h14M5 13h14M5 17h14M10 4v16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="m14.5 10.2-2.8 3.6 2.9 3.6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v8H4z" />
    </svg>
  );
}

export default function ExportDropdownButton({
  onExportAll,
  onSelectRows,
  exporting = false,
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const wrapRef = useRef(null);
  const menuRef = useRef(null);

  const updateMenuPosition = useCallback(() => {
    if (!wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    setMenuStyle({
      position: "fixed",
      top: Math.round(rect.bottom + 8),
      right: Math.max(8, Math.round(window.innerWidth - rect.right)),
      zIndex: 70,
    });
  }, []);

  const isOpen = open && !exporting && !disabled;

  useEffect(() => {
    if (!isOpen) return undefined;
    updateMenuPosition();

    const handlePointerDown = (event) => {
      const insideButton = wrapRef.current?.contains(event.target);
      const insideMenu = menuRef.current?.contains(event.target);
      if (!insideButton && !insideMenu) setOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [isOpen, updateMenuPosition]);

  const choose = (handler) => {
    setOpen(false);
    handler?.();
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={disabled || exporting}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className="group inline-flex items-center gap-1.5 rounded-lg bg-[#233B6E]
          px-3 py-2 text-xs font-semibold text-white shadow-sm
          transition-colors duration-200 hover:bg-[#1a2d56]
          focus:outline-none focus-visible:ring-2 focus-visible:ring-[#233B6E]/40 focus-visible:ring-offset-2
          disabled:cursor-not-allowed disabled:opacity-60"
      >
        {exporting ? <Spinner /> : <ExcelIcon className="w-4 h-4" />}
        <span className="whitespace-nowrap">{exporting ? "Mengekspor..." : "Export Excel"}</span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`w-3 h-3 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {isOpen && menuStyle && (
        <div
          ref={menuRef}
          role="menu"
          style={menuStyle}
          className="w-64 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-gray-100
            bg-white p-1.5 shadow-xl shadow-slate-900/15 ring-1 ring-black/5"
        >
          <div className="px-3 pb-1 pt-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Format Excel</p>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => choose(onExportAll)}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors
              hover:bg-[#EEF0F8] focus:bg-[#EEF0F8] focus:outline-none"
          >
            <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md
              bg-[#233B6E] text-white">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-gray-800">Export Semua Data</span>
              <span className="mt-0.5 block text-xs leading-snug text-gray-400">
                Unduh seluruh pengajuan masuk ke file Excel
              </span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => choose(onSelectRows)}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors
              hover:bg-[#EEF0F8] focus:bg-[#EEF0F8] focus:outline-none"
          >
            <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md
              bg-[#EEF0F8] text-[#233B6E]">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="m8.5 12 2.5 2.5 4.5-5" />
              </svg>
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-gray-800">Pilih Data Tertentu</span>
              <span className="mt-0.5 block text-xs leading-snug text-gray-400">
                Centang pengajuan yang ingin diekspor saja
              </span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
