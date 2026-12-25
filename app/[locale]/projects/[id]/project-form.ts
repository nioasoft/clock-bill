import { dateInputValue } from "@/lib/date-input";
import type { RoundingMode } from "@/lib/rounding";

interface EditableProject {
  name: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  fixedMonthlyEnabled: boolean;
  fixedMonthlyFee: number | null;
  fixedMonthlyStartDate: string | null;
  fixedMonthlyEndDate: string | null;
  billingRounding: string | null;
  notes: string | null;
}

export interface ProjectForm {
  name: string;
  status: string;
  startDate: string;
  endDate: string;
  fixedMonthlyEnabled: boolean;
  fixedMonthlyFee: string;
  fixedMonthlyStartDate: string;
  fixedMonthlyEndDate: string;
  billingRounding: "" | RoundingMode;
  notes: string;
}

/** Map a loaded project into the edit form's controlled state. */
export function projectToForm(project: EditableProject): ProjectForm {
  return {
    name: project.name,
    status: project.status,
    startDate: dateInputValue(project.startDate),
    endDate: dateInputValue(project.endDate),
    fixedMonthlyEnabled: project.fixedMonthlyEnabled ?? false,
    fixedMonthlyFee: project.fixedMonthlyFee?.toString() || "",
    fixedMonthlyStartDate: dateInputValue(project.fixedMonthlyStartDate),
    fixedMonthlyEndDate: dateInputValue(project.fixedMonthlyEndDate),
    billingRounding: (project.billingRounding ?? "") as "" | RoundingMode,
    notes: project.notes || "",
  };
}
