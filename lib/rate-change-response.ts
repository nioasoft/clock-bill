import { NextResponse } from "next/server";
import type { ChangeRateFailure } from "@/lib/client-rates-server";
import type { ErrorCode } from "@/lib/error-codes";
import { lockedClientResponse } from "@/lib/plan-guard";

const FAILURES: Record<Exclude<ChangeRateFailure, "planLocked">, [status: number, code: ErrorCode, message: string]> = {
  clientNotFound: [404, "CLIENT_NOT_FOUND", "הלקוח לא נמצא"],
  notFound: [404, "RATE_NOT_FOUND", "התעריף לא נמצא"],
  invalidProject: [400, "INVALID_RATE_PROJECT", "הפרויקט לא שייך ללקוח הזה"],
  duplicate: [409, "RATE_DUPLICATE", "כבר קיים פריט או תעריף בשם הזה"],
  full: [409, "RATE_LIST_FULL", "הגעת למספר המרבי של פריטים ותעריפים ללקוח"],
};

/** The API response for the outcome of changeClientRate(). */
export function rateChangeResponse(failure: ChangeRateFailure | null): NextResponse {
  if (failure === null) return NextResponse.json({ success: true });
  if (failure === "planLocked") return lockedClientResponse();
  const [status, error_code, message] = FAILURES[failure];
  return NextResponse.json({ success: false, error_code, message }, { status });
}
