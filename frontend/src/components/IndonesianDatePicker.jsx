import { useEffect, useMemo, useRef, useState } from "react";

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

function parseDateValue(value) {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatDateValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatVisibleDate(value) {
  const date = parseDateValue(value);
  return date
    ? date.toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      })
    : "Pilih tanggal";
}

export default function IndonesianDatePicker({
  label,
  value,
  onChange,
  holidays,
  minDate,
}) {
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const selectedDate = parseDateValue(value) ?? new Date();
    return new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
  });
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const holidaySet = useMemo(() => new Set(holidays), [holidays]);
  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthLabel = visibleMonth.toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
  });

  useEffect(() => {
    if (!open) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const selectDate = (dateValue) => {
    onChange(dateValue);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const toggleCalendar = () => {
    if (!open && !value && minDate) {
      const minimumDate = parseDateValue(minDate);
      setVisibleMonth(new Date(minimumDate.getFullYear(), minimumDate.getMonth(), 1));
    }
    setOpen((current) => !current);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`${label}: ${formatVisibleDate(value)}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggleCalendar}
        className="flex w-full items-center justify-between gap-3 rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-left font-normal text-gray-800 focus:border-[#415F9D] focus:outline-none focus:ring-2 focus:ring-[#415F9D]/20"
      >
        <span className={value ? "" : "text-gray-400"}>{formatVisibleDate(value)}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="h-5 w-5 shrink-0 text-[#233B6E]"
        >
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M3 10h18" />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`Pilih ${label.toLowerCase()}`}
          className="absolute left-0 top-full z-30 mt-2 w-[min(20rem,calc(100vw-2.5rem))] rounded-xl border border-gray-200 bg-white p-3 shadow-xl"
        >
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              aria-label="Bulan sebelumnya"
              onClick={() => setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#233B6E] hover:bg-[#EEF0F8] focus:outline-none focus:ring-2 focus:ring-[#415F9D]/30"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
            <p className="font-bold capitalize text-[#233B6E]">{monthLabel}</p>
            <button
              type="button"
              aria-label="Bulan berikutnya"
              onClick={() => setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#233B6E] hover:bg-[#EEF0F8] focus:outline-none focus:ring-2 focus:ring-[#415F9D]/30"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((weekday, index) => (
              <span
                key={weekday}
                className={`py-1 text-xs font-semibold ${index >= 5 ? "text-red-600" : "text-gray-500"}`}
              >
                {weekday}
              </span>
            ))}
            {Array.from({ length: firstWeekday }, (_, index) => (
              <span key={`empty-${index}`} aria-hidden="true" />
            ))}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const date = new Date(year, month, day);
              const dateValue = formatDateValue(date);
              const weekend = date.getDay() === 0 || date.getDay() === 6;
              const holiday = holidaySet.has(dateValue);
              const redDate = weekend || holiday;
              const selected = dateValue === value;
              const disabled = Boolean(minDate && dateValue < minDate);
              const description = [
                day,
                date.toLocaleDateString("id-ID", { month: "long", year: "numeric" }),
                weekend ? "akhir pekan" : "",
                holiday ? "libur nasional atau cuti bersama" : "",
              ].filter(Boolean).join(", ");

              return (
                <button
                  key={dateValue}
                  type="button"
                  disabled={disabled}
                  aria-label={description}
                  aria-pressed={selected}
                  onClick={() => selectDate(dateValue)}
                  className={`flex h-9 items-center justify-center rounded-lg border text-sm transition focus:outline-none focus:ring-2 focus:ring-[#415F9D]/40 disabled:cursor-not-allowed disabled:opacity-30 ${
                    selected
                      ? redDate
                        ? "border-red-300 bg-red-50 font-bold text-red-700 ring-2 ring-[#233B6E]/40"
                        : "border-[#233B6E] bg-[#233B6E] font-bold text-white"
                      : redDate
                        ? "border-transparent font-semibold text-red-600 hover:bg-red-50"
                        : "border-transparent text-gray-700 hover:bg-[#EEF0F8]"
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center gap-2 border-t border-gray-100 pt-3 text-xs text-gray-600">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-red-600" />
            <span>Sabtu, Minggu, libur nasional, atau cuti bersama</span>
          </div>
        </div>
      )}
    </div>
  );
}
