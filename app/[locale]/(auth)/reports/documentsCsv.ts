import { documentMoney } from "@/lib/charge-documents";
import { toDateOnly } from "./reportsUrl";

export interface CsvDocument {
  doc_number: number;
  issued_at: string;
  due_date: string | null;
  client_name: string;
  currency: string;
  total: number;
  discount_type: "percent" | "amount" | null;
  discount_value: number | null;
  vat_rate_snapshot: number | null;
  outstanding: number;
}

/** Quote a text cell and defuse spreadsheet formulas in user-entered text. */
function textCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * CSV of the listed documents for the accountant. Columns match `headers`:
 * number, issue date, due date, client, status, currency, net, VAT, gross, outstanding.
 * Starts with a BOM so Excel reads the Hebrew correctly.
 */
export function buildDocumentsCsv(
  rows: { doc: CsvDocument; status: string }[],
  headers: string[]
): string {
  const lines = rows.map(({ doc, status }) => {
    const money = documentMoney({
      total: doc.total ?? 0,
      discountType: doc.discount_type,
      discountValue: doc.discount_value,
      vatRate: doc.vat_rate_snapshot,
    });
    return [
      String(doc.doc_number),
      toDateOnly(doc.issued_at),
      doc.due_date ?? "",
      textCell(doc.client_name),
      textCell(status),
      textCell(doc.currency),
      (money.gross - money.vatAmount).toFixed(2),
      money.vatAmount.toFixed(2),
      money.gross.toFixed(2),
      doc.outstanding.toFixed(2),
    ].join(",");
  });
  return `\uFEFF${[headers.map(textCell).join(","), ...lines].join("\r\n")}\r\n`;
}
