import { CURRENCY_SYMBOLS } from "@/lib/currency";

/** Currencies offered in every picker (onboarding, settings, client forms). */
export const CURRENCY_CODES = ["ILS", "USD", "EUR", "USDT", "BTC", "ETH"] as const;

/** Compact "₪ ILS" options for a currency select. */
export function currencySelectOptions(): Array<{ value: string; label: string }> {
  return CURRENCY_CODES.map((code) => ({ value: code, label: `${CURRENCY_SYMBOLS[code]} ${code}` }));
}
