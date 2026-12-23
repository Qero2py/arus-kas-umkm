const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(compiled.outputText, filename);
};

const { calculateSaleTotal } = require("../lib/cashier.ts");
const { parseQuantity, formatQuantity } = require("../lib/inventory.ts");

test("kasir menghitung harga barang pecahan dan menolak nominal tidak aman", () => {
  assert.equal(calculateSaleTotal("2.5", 12000), 30000);
  assert.equal(calculateSaleTotal("0.125", 1999), 250);
  assert.equal(calculateSaleTotal("0", 12000), null);
  assert.equal(calculateSaleTotal("1.2345", 12000), null);
  assert.equal(calculateSaleTotal("999999999", Number.MAX_SAFE_INTEGER), null);
});

test("jumlah stok Indonesia tidak dibaca sebagai pecahan yang salah", () => {
  assert.equal(formatQuantity(1_500_000), "1.500");
  assert.equal(parseQuantity("1.500"), null);
  assert.equal(parseQuantity("1500"), 1_500_000);
  assert.equal(parseQuantity("1,5"), 1_500);
  assert.equal(parseQuantity("2,5"), 2_500);
  assert.equal(parseQuantity("0.125"), 125);
});
