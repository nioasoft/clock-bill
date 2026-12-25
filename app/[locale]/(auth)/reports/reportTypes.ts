/** Shapes of the ad-hoc report: API payload, presets and the business profile. */
export interface UserProfile {
  businessName: string | null;
  logoUrl: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  taxId: string | null;
  defaultCurrency: string;
  preferredPdfTemplate: string;
  pdfPrimaryColor: string;
  pdfAccentColor: string;
}

export interface Project {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
}

export interface Client {
  id: string;
  name: string;
  /** The client's document-language setting; null = "auto" (infer from currency). */
  documentLanguage: string | null;
  /** The client's billing currency (drives the auto document language). */
  currency: string;
}

export interface ReportEntry {
  id: string;
  projectId: string;
  projectName: string;
  clientId: string;
  clientName: string;
  clientContactName: string | null;
  clientEmail: string | null;
  clientPhone: string | null;
  clientAddress: string | null;
  description: string;
  duration: number;
  date: string;
  startTime: string | null;
  endTime: string | null;
  tags: string[];
  notes: string | null;
  isBillable: boolean;
  pricingModel: string;
  hourlyRate: number | null;
  currency: string;
  billingKind?: "hourly" | "item";
  rateLabel?: string | null;
  quantity?: number | null;
  itemRef?: number | null;
  unit?: string | null;
  amount?: number;
}

export interface ReportSummary {
  totalMinutes: number;
  totalHours: number;
  totalEntries: number;
  fixedAmounts: Record<string, number>;
  totalAmounts: Record<string, number>;
}

export interface FixedChargeEntry {
  projectId: string;
  projectName: string;
  clientId: string;
  clientName: string;
  month: string;
  amount: number;
  currency: string;
  type: "fixed_monthly" | "retainer";
}

export interface ClientSummary {
  clientId: string;
  clientName: string;
  clientContactName: string | null;
  clientEmail: string | null;
  clientPhone: string | null;
  clientAddress: string | null;
  totalMinutes: number;
  totalHours: number;
  totalAmounts: Record<string, number>;
  entries: ReportEntry[];
}

export interface ProjectSummary {
  projectId: string;
  projectName: string;
  clientId: string;
  clientName: string;
  pricingModel: string;
  hourlyRate: number | null;
  currency: string;
  totalMinutes: number;
  totalHours: number;
  totalAmount: number;
  entries: ReportEntry[];
}

export interface DateSummary {
  date: string;
  totalMinutes: number;
  totalHours: number;
  totalAmounts: Record<string, number>;
  entryCount: number;
  entries: ReportEntry[];
}

export interface WeekSummary {
  weekStart: string;
  weekEnd: string;
  totalMinutes: number;
  totalHours: number;
  totalAmounts: Record<string, number>;
  entryCount: number;
  entries: ReportEntry[];
}

export interface RateLabelSummary {
  label: string;
  kind: string;
  currency: string;
  totalMinutes: number;
  totalQuantity: number;
  totalAmount: number;
  entryCount: number;
}

export interface ReportData {
  entries: ReportEntry[];
  fixedCharges: FixedChargeEntry[];
  summary: ReportSummary;
  byClient: ClientSummary[];
  byProject: ProjectSummary[];
  byDate?: DateSummary[];
  byWeek?: WeekSummary[];
  byRateLabel?: RateLabelSummary[];
}

export type PdfTemplate = "modern" | "classic" | "bold" | "elegant" | "nature" | "ocean";

export interface ReportPreset {
  id: string;
  name: string;
  clientId: string | null;
  projectId: string | null;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
}
