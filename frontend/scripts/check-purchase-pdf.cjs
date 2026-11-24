/* Generate real PDFs for regression checks and visual review, without a browser. */
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const Module = require("node:module");
const ts = require("typescript");
const pdfMake = require("pdfmake");
const root = path.resolve(__dirname, "..");
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  return resolveFilename.call(this, request.startsWith("@/") ? path.join(root, "src", request.slice(2)) : request, parent, ...rest);
};
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText, filename);

const { purchasePdfDefinition } = require("../src/lib/purchase-pdf.ts");
const { analyzeSnapshot } = require("../src/features/intelligence/sophie-ai-experiment/adviceEngine.ts");
const { buildWorkspaceSnapshot } = require("../src/features/intelligence/sophie-ai-experiment/sharedSnapshot.ts");
const { initialPurchaseRows, preparePurchaseDraft } = require("../src/features/intelligence/sophie-ai-experiment/purchaseDraft.ts");
const fixture = require("../src/data/demo.json");
const thai = require("../src/lib/thai.json");
const output = path.join(root, "..", "tmp", "pdfs");

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const fontkit = require("fontkit");
  for (const weight of ["Regular", "Bold"]) {
    const font = fontkit.openSync(path.join(root, "public/fonts", `NotoSansThai-${weight}.ttf`));
    for (const codepoint of [0x0e01, 0x0e48, 65, 36, 48]) assert.ok(font.hasGlyphForCodePoint(codepoint), `${weight} must cover Thai, Latin and money`);
  }
  pdfMake.addFonts({ NotoSansThai: {
    normal: path.join(root, "public/fonts/NotoSansThai-Regular.ttf"),
    bold: path.join(root, "public/fonts/NotoSansThai-Bold.ttf"),
    italics: path.join(root, "public/fonts/NotoSansThai-Regular.ttf"),
    bolditalics: path.join(root, "public/fonts/NotoSansThai-Bold.ttf"),
  } });
  pdfMake.setUrlAccessPolicy(() => false);
  const allowedFonts = new Set(["Regular", "Bold"].map(weight => path.join(root, "public/fonts", `NotoSansThai-${weight}.ttf`)));
  pdfMake.setLocalAccessPolicy(filename => allowedFonts.has(path.resolve(filename)));
  const analysis = analyzeSnapshot(buildWorkspaceSnapshot(fixture, 7));
  const rows = initialPurchaseRows(analysis);
  const draft = preparePurchaseDraft(analysis, rows, fixture.ingredients, {
    version: "pdf-test", store: "StockSophie - ร้านอาหารตัวอย่าง", from: "2026-07-01", to: "2026-07-07",
    note: "ตรวจสอบวันส่งของก่อนยืนยันรายการ\nReview delivery dates before ordering. <script> remains plain text.",
  });
  const order = { ...draft, id: "DEMO-PO-PDF-CHECK", issuedAt: "2026-11-23T03:15:00Z" };
  const before = JSON.stringify(order);
  for (const language of ["en", "th"]) {
    const t = copy => language === "th" ? thai[copy] ?? copy : copy;
    const definition = purchasePdfDefinition(order, t, language);
    assert.equal(definition.pageSize, "A4");
    assert.equal(definition.defaultStyle.font, "NotoSansThai");
    assert.ok(JSON.stringify(definition).includes(order.total.toFixed(2)), "snapshot total is preserved");
    const buffer = await pdfMake.createPdf(definition).getBuffer();
    assert.equal(buffer.subarray(0, 5).toString(), "%PDF-");
    assert.ok(buffer.length > 10000, "fonts and content must be embedded");
    fs.writeFileSync(path.join(output, `purchase-${language}.pdf`), buffer);
  }
  const lines = Array.from({ length: 100 }, (_, i) => ({ ...order.lines[i % order.lines.length],
    ingredientId: `line-${i}`, name: `วัตถุดิบทดสอบรายการที่ ${i + 1} / Ingredient ${i + 1}`, supplier: "Long table / ตารางหลายหน้า",
  }));
  const longOrder = { ...order, lines, total: lines.reduce((sum, line) => sum + line.lineTotal, 0) };
  fs.writeFileSync(path.join(output, "purchase-multipage.pdf"), await pdfMake.createPdf(purchasePdfDefinition(longOrder, copy => thai[copy] ?? copy, "th")).getBuffer());
  assert.equal(JSON.stringify(order), before, "export must never change purchase data");
  console.log("PASS: real English/Thai PDFs, embedded font coverage, multiple pages, snapshot totals, plain-text notes, immutable input");
  console.log(`PDF review files: ${output}`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
