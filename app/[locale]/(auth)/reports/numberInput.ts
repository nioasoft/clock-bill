/**
 * Parse a typed decimal. Accepts "10.5", "10,5" (decimal comma) and "1,000.50"
 * (thousands). Returns null for anything else, so callers can show an error
 * instead of silently saving 0.
 */
export function parseDecimalInput(raw: string): number | null {
  const text = raw.trim();
  let normalized = text;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) normalized = text.replaceAll(",", "");
  else if (/^\d+,\d{1,2}$/.test(text)) normalized = text.replace(",", ".");
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(normalized)) return null;
  return Number(normalized);
}

/**
 * Text to show after a refetch: the fresh server value, unless the user has
 * typed something that differs from what was last saved.
 */
export function mergeDraft(draft: string, lastSaved: string, fresh: string): string {
  return draft === lastSaved ? fresh : draft;
}
