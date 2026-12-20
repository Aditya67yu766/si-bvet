import assert from "node:assert/strict";
import test from "node:test";
import { SPECIMEN_GROUPS, getAnimalsByGroup, getSpecimensByGroup } from "./refData.js";

const expectedAnimalCounts = {
  "Hewan/Manusia": 639,
  "Produk asal hewan": 639,
  "Lainnya (Lingkungan, Pakan, Mineral, dll.)": 0,
  "Isolat Bakteri": 33,
  "Isolat Virus": 4,
  "Isolat Fungi": 0,
};

const expectedSpecimenCounts = {
  "Hewan/Manusia": 240,
  "Produk asal hewan": 111,
  "Lainnya (Lingkungan, Pakan, Mineral, dll.)": 121,
  "Isolat Bakteri": 6,
  "Isolat Virus": 4,
  "Isolat Fungi": 1,
};

const assertCleanUnique = (items) => {
  const names = items.map((item) => item.name);
  for (const name of names) {
    assert.equal(name, name.trim(), `nama memiliki spasi tepi: ${JSON.stringify(name)}`);
    assert.notEqual(name, "", "nama tidak boleh kosong");
  }
  assert.equal(new Set(names).size, names.length, "nama tidak boleh duplikat");
};

test("Hewan / Species di form sama dengan daftar Excel (trim, unik, urutan tetap)", () => {
  for (const group of SPECIMEN_GROUPS) {
    const animals = getAnimalsByGroup(group.name);
    assertCleanUnique(animals);
    assert.equal(animals.length, expectedAnimalCounts[group.name], group.name);
  }

  const hewan = getAnimalsByGroup("Hewan/Manusia");
  assert.equal(hewan.filter((a) => a.name === "Anjing Shih Tzu").length, 1);
  assert.equal(hewan.filter((a) => a.name === "Ayam Ketawa").length, 1);
  assert.equal(hewan.filter((a) => a.name === "Burung Pleci").length, 1);
  assert.ok(hewan.some((a) => a.name === "Anjing Shar Pei"));

  const bakteri = getAnimalsByGroup("Isolat Bakteri");
  assert.ok(bakteri.some((a) => a.name === "Pseudomonas sp."));
  assert.ok(!bakteri.some((a) => a.name !== a.name.trim()));
});

test("Jenis Spesimen di form juga sudah dinormalisasi", () => {
  for (const group of SPECIMEN_GROUPS) {
    const specimens = getSpecimensByGroup(group.name);
    assertCleanUnique(specimens);
    assert.equal(specimens.length, expectedSpecimenCounts[group.name], group.name);
  }

  const lainnya = getSpecimensByGroup("Lainnya (Lingkungan, Pakan, Mineral, dll.)");
  assert.equal(lainnya.filter((s) => s.name === "Sedimen sungai").length, 1);

  const hewan = getSpecimensByGroup("Hewan/Manusia");
  assert.ok(hewan.some((s) => s.name === "Burung kangkareng perut putih"));
  assert.ok(hewan.some((s) => s.name === "Ileum"));
  assert.ok(hewan.some((s) => s.name === "Isi usus besar"));
});
