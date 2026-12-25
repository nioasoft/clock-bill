import type { ClientRateInput } from "@/lib/schemas/rates";

/** One brand-new hourly rate row, preselected as default. The caller translates its name. */
export const seedRates = (name: string): ClientRateInput[] => [
  { kind: "hourly", name, rate: 0, isDefault: true },
];

export interface ProfileDefaults {
  defaultRate: number | null;
  defaultCurrency: string | null;
}

/**
 * Fill a new client's form from the user's profile. Only fills what is still at
 * its starting value, so a profile that arrives late never overrides typing.
 */
export function applyProfileDefaults<T extends { currency: string; rates: ClientRateInput[] }>(
  form: T,
  profile: ProfileDefaults
): T {
  const defaultRate = profile.defaultRate ?? 0;
  return {
    ...form,
    currency: form.currency === "ILS" ? profile.defaultCurrency || "ILS" : form.currency,
    rates: form.rates.map((rate) =>
      rate.kind === "hourly" && rate.isDefault && rate.rate === 0 ? { ...rate, rate: defaultRate } : rate
    ),
  };
}
