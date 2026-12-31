import type { CollectionDocument } from "./DocumentCollection";

export interface DocumentLine {
  id: string;
  source_type: string;
  time_entry_id: string | null;
  period_month: string | null;
  date: string | null;
  label: string;
  description: string | null;
  notes: string | null;
  item_ref: number | null;
  billing_kind: string;
  quantity: number | null;
  unit: string | null;
  rate: number | null;
  amount: number;
  /** Per-entry discount (%) snapshot; `amount` is already net of it. */
  discount_percent: number | null;
  project_name: string | null;
}

export interface ChargeDocument extends CollectionDocument {
  id: string;
  doc_number: number;
  status: string;
  currency: string;
  total: number;
  notes: string | null;
  issued_at: string;
  paid_at: string | null;
  client_name: string;
  pdf_template: string | null;
  /** Snapshotted document language at issuance ("he" | "en"); null on legacy docs. */
  document_language: string | null;
  /** The client's CURRENT document-language setting (for legacy-doc fallback). */
  client_document_language: string | null;
  /** VAT rate (%) snapshot, or null when no VAT applies. */
  vat_rate_snapshot: number | null;
  /** Optional summary grouping: 'project' | 'type' | null. */
  summary_mode: string | null;
  /** Whether the header shows the items' date range (default true). */
  show_date_range: boolean;
  /** When the document was last emailed to the client (ISO timestamp), or null. */
  last_sent_at: string | null;
  /** The email address the document was last sent to, or null. */
  sent_to_email: string | null;
  /** Expiry of the current public bearer link, or null when revoked/not sent. */
  public_token_expires_at: string | null;
  /** The client's current email address (used as the send recipient suggestion). */
  client_email: string | null;
  /** Document-level discount type ('percent' | 'amount'), or null when none. */
  discount_type: string | null;
  /** Document-level discount value (percentage or absolute), or null when none. */
  discount_value: number | null;
  /** Approval lock: when set, the document is locked for editing until unapproved. */
  approved_at: string | null;
  /** Who approved: 'owner' (marked manually) | 'client' (via the public link). */
  approved_by: "owner" | "client" | null;
}

/** Business-profile fields needed for the PDF header + template/colors. */
export interface BusinessProfile {
  businessName: string | null;
  logoUrl: string | null;
  signatureUrl: string | null;
  taxId: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  showWebsiteOnDoc: boolean | null;
  pdfHideLineNotes: boolean;
  pdfExclVatNote: boolean;
  bankName: string | null;
  bankBranch: string | null;
  bankAccountNumber: string | null;
  bankSwift: string | null;
  preferredPdfTemplate: string | null;
  pdfPrimaryColor: string | null;
  pdfAccentColor: string | null;
  pdfPrimaryText: string | null;
  pdfAccentText: string | null;
}
