import assert from "node:assert/strict";
import test from "node:test";
import { formatRupiahInput, parseRupiahInput } from "./rupiahInput.js";

test("formatRupiahInput adds thousand separators", () => {
  assert.equal(formatRupiahInput("200000"), "200.000");
  assert.equal(formatRupiahInput("250000"), "250.000");
  assert.equal(formatRupiahInput("1000000"), "1.000.000");
  assert.equal(formatRupiahInput(200000), "200.000");
});

test("formatRupiahInput is idempotent and strips non-digits", () => {
  assert.equal(formatRupiahInput("200.000"), "200.000");
  assert.equal(formatRupiahInput("Rp 200.000"), "200.000");
  assert.equal(formatRupiahInput("200000abc"), "200.000");
  assert.equal(formatRupiahInput("000200000"), "200.000");
});

test("formatRupiahInput handles empty and zero values", () => {
  assert.equal(formatRupiahInput(""), "");
  assert.equal(formatRupiahInput(null), "");
  assert.equal(formatRupiahInput("0"), "0");
  assert.equal(formatRupiahInput("000"), "0");
});

test("parseRupiahInput returns the numeric value", () => {
  assert.equal(parseRupiahInput("200.000"), 200000);
  assert.equal(parseRupiahInput("1.000.000"), 1000000);
  assert.equal(parseRupiahInput("200000"), 200000);
  assert.equal(parseRupiahInput(""), NaN);
  assert.equal(parseRupiahInput("abc"), NaN);
});
