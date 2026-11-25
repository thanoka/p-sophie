import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import type { DemoPurchaseOrder } from "@/features/sophie-ai-experiment/purchaseDraft";
import type { Translate } from "./language";

/** One document definition for both browser downloads and PDF rendering checks. */
export function purchasePdfDefinition(order: DemoPurchaseOrder, t: Translate, language: "en" | "th"): TDocumentDefinitions {
  const locale = language === "th" ? "th-TH-u-ca-gregory" : "en-US";
  const money = (value: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(value);
  const quantity = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value);
  const date = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
  const issuedAt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(order.issuedAt));
  const headers = (): TableCell[] => ["Ingredient", "Order quantity", "Unit cost", "Amount"].map((label, index) => ({
    text: t(label), bold: true, color: "#164d80", fillColor: "#eaf3fc", alignment: index ? "right" : "left", margin: [0, 3, 0, 3],
  }));
  const sections: Content[] = [...new Set(order.lines.map(line => line.supplier))].flatMap(supplier => [
    { text: supplier, style: "supplier", headlineLevel: 1 },
    {
      table: {
        headerRows: 1,
        widths: ["*", 92, 86, 86],
        dontBreakRows: true,
        body: [headers(), ...order.lines.filter(line => line.supplier === supplier).map(line => [
          { stack: [{ text: line.name }, ...line.warnings.map(warning => ({ text: t(warning), style: "warning" }))], margin: [0, 3, 0, 3] },
          { text: `${quantity(line.quantity)} ${t(line.unit)}`, alignment: "right", margin: [0, 3, 0, 3] },
          { text: money(line.unitCost), alignment: "right", margin: [0, 3, 0, 3] },
          { text: money(line.lineTotal), alignment: "right", margin: [0, 3, 0, 3] },
        ] as TableCell[])],
      },
      layout: {
        hLineWidth: () => 0.5, vLineWidth: () => 0,
        hLineColor: () => "#d7e5f3",
        paddingLeft: () => 8, paddingRight: () => 8,
        paddingTop: () => 6, paddingBottom: () => 6,
      },
    },
  ] as Content[]);

  return {
    info: { title: `${t("Demo purchase document")} - ${order.id}`, author: "StockSophie", subject: t("Purchase documents") },
    pageSize: "A4", pageMargins: [40, 44, 40, 50],
    defaultStyle: { font: "NotoSansThai", fontSize: 10, lineHeight: 1.35, color: "#142c46" },
    content: [
      { text: "StockSophie", fontSize: 13, bold: true, color: "#2068ab", margin: [0, 0, 0, 16] },
      { text: t("Demo purchase document"), fontSize: 21, bold: true, margin: [0, 0, 0, 3] },
      { text: order.id, fontSize: 9, color: "#425d79", margin: [0, 0, 0, 14] },
      { text: t("DEMO ONLY · Review document only. Not a real order, not sent to suppliers, and no stock reservation or real PO is created."), fontSize: 9, color: "#74500b", margin: [0, 0, 0, 16] },
      { text: [{ text: `${t("Restaurant:")} `, bold: true }, { text: order.store }], margin: [0, 0, 0, 5] },
      { text: `${t("Issued at:")} ${issuedAt} (Asia/Bangkok)`, style: "metadata" },
      { text: `${t("Mock stock as of")} ${date(order.stockAsOf)}`, style: "metadata" },
      { text: `${t("Forecast")} ${date(order.from)} - ${date(order.to)}`, style: "metadata" },
      ...sections,
      {
        unbreakable: true,
        stack: [
          { text: `${t("Estimated total cost")}  ${money(order.total)}`, fontSize: 14, bold: true, alignment: "right", margin: [0, 20, 0, 5] },
          { text: t("Demo costs in USD, not supplier quotes. Tax and shipping excluded."), style: "metadata", alignment: "right" },
        ],
      },
      ...(order.note ? [{ text: t("Note:"), bold: true, margin: [0, 20, 0, 5] }, { text: order.note }] as Content[] : []),
    ],
    styles: {
      metadata: { fontSize: 9, color: "#425d79", margin: [0, 0, 0, 4] },
      supplier: { fontSize: 12, bold: true, margin: [0, 20, 0, 8] },
      warning: { fontSize: 8, color: "#8b5200", margin: [0, 4, 0, 0] },
    },
    footer: (page, total) => ({ columns: [
      { text: order.id, alignment: "left" },
      { text: `${t("Page")} ${page} / ${total}`, alignment: "right" },
    ], fontSize: 8, color: "#536b84", margin: [40, 15, 40, 0] }),
    pageBreakBefore: (node, nodes) => node.headlineLevel === 1 && !nodes.getFollowingNodesOnPage().length,
  };
}

export async function downloadPurchasePdf(order: DemoPurchaseOrder, t: Translate, language: "en" | "th") {
  return downloadPurchaseRecordPdf(purchasePdfDefinition(order,t,language),order.id);
}
/** Shared local-font PDF renderer for Demo documents and actual read-only PO copies. */
export async function downloadPurchaseRecordPdf(definition:TDocumentDefinitions,reference:string) {
  const pdfMake = (await import("pdfmake/build/pdfmake")).default;
  // Same-origin assets: exports work without calling a third-party font service.
  const font = (weight: string) => new URL(`/fonts/NotoSansThai-${weight}.ttf`, window.location.origin).href;
  const allowedFonts = new Set([font("Regular"), font("Bold")]);
  pdfMake.setUrlAccessPolicy(url => allowedFonts.has(url));
  pdfMake.addFonts({ NotoSansThai: { normal: font("Regular"), bold: font("Bold"), italics: font("Regular"), bolditalics: font("Bold") } });
  const filename = `${reference.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 100) || "purchase-document"}.pdf`;
  await pdfMake.createPdf(definition).download(filename);
}
