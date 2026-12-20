import assert from "node:assert/strict";
import test from "node:test";
import { createSampleLocationReader } from "./sampleTemplateLocation.js";

const headers = ["Kode Sampel", "Provinsi Sampel", "Kabupaten/Kota Sampel", "Kecamatan Sampel", "Desa/Kelurahan Sampel"];
const catalog = {
  B2: { v: "Lampung|Lampung Selatan|Jati Agung" },
  C2: { v: "'SampleRegionCatalog'!$A$12:$A$13" },
  A12: { v: "Fajar Baru" },
  A13: { v: "Jatimulyo" },
};
const example = ["S1", "Lampung", "Lampung Selatan", "Jati Agung", "Fajar Baru"];

test("rebuilds location even with a missing or stale formula cache", () => {
  const read = createSampleLocationReader(headers, catalog);
  assert.equal(read(example, "", 2), "Lampung, Lampung Selatan, Jati Agung, Fajar Baru");
  assert.equal(read(example, "Stale cache", 2), "Lampung, Lampung Selatan, Jati Agung, Fajar Baru");
});

test("rejects partial selections and stale descendants with the Excel row number", () => {
  const read = createSampleLocationReader(headers, catalog);
  assert.throws(() => read(example.slice(0, -1), "", 9), /Baris 9: lengkapi/);
  assert.throws(() => read([...example.slice(0, 3), "Natar", "Fajar Baru"], "", 10), /Baris 10: pilihan wilayah tidak sesuai/);
});

test("keeps manual locations in old and new templates without selections", () => {
  assert.equal(createSampleLocationReader(["Lokasi Sampel"])(["Dusun Lama"], "Dusun Lama", 2), "Dusun Lama");
  assert.equal(createSampleLocationReader(headers, catalog)(["S2"], "Alamat manual", 3), "Alamat manual");
  assert.equal(createSampleLocationReader(headers, catalog)(["S2"], "Cache lama", 3, "SIBVETRegionLookup"), "");
});

test("reports a missing catalog when region selections were entered", () => {
  assert.throws(() => createSampleLocationReader(headers)(example, "", 2), /referensi wilayah tidak ditemukan/);
});
