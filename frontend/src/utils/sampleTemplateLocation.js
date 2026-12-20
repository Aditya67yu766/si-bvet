const REGION_HEADERS = [
  "provinsisampel",
  "kabupatenkotasampel",
  "kecamatansampel",
  "desakelurahansampel",
];

// Excel/SheetJS may not have calculated (or may have stale caches for) Lokasi
// Sampel. Rebuild it from the actual selections, and detect stale children.
export function createSampleLocationReader(headers, catalog) {
  const columns = REGION_HEADERS.map((name) => headers.findIndex((header) =>
    String(header ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") === name,
  ));
  let ranges;
  const allowedVillages = (parent) => {
    if (!ranges) {
      ranges = new Map();
      for (let row = 2; catalog?.[`B${row}`] && row <= 10000; row++) {
        ranges.set(String(catalog[`B${row}`].v).toLowerCase(), catalog[`C${row}`]?.v);
      }
    }
    const match = /^'SampleRegionCatalog'!\$A\$(\d+):\$A\$(\d+)$/.exec(ranges.get(parent));
    if (!match) return [];
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start < 2 || end > 1048576 || end - start > 32768) return [];
    const values = [];
    for (let row = start; row <= end; row++) {
      values.push(String(catalog[`A${row}`]?.v ?? "").toLowerCase());
    }
    return values;
  };

  return (row, manual, rowNumber, formula) => {
    const parts = columns.map((column) => String(row[column] ?? "").trim());
    if (!parts.some(Boolean)) return formula?.includes("SIBVETRegionLookup") ? "" : manual;
    if (parts.some((part) => !part || part.includes("|"))) {
      throw new Error(`Baris ${rowNumber}: lengkapi pilihan provinsi, kabupaten/kota, kecamatan, dan desa/kelurahan.`);
    }
    if (!catalog) {
      throw new Error(`Baris ${rowNumber}: referensi wilayah tidak ditemukan. Gunakan template Excel terbaru atau isi hanya kolom Lokasi Sampel dengan teks.`);
    }
    const parent = parts.slice(0, -1).join("|").toLowerCase();
    if (!allowedVillages(parent).includes(parts.at(-1).toLowerCase())) {
      throw new Error(`Baris ${rowNumber}: pilihan wilayah tidak sesuai. Pilih ulang dari provinsi hingga desa/kelurahan.`);
    }
    return parts.join(", ");
  };
}
