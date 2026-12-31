/**
 * Shared PDF template styling + print helper for the reports screen.
 *
 * The 6 templates are defined ONCE as scopeable CSS rules (`templateRules`) so
 * the same look drives BOTH:
 *   - the printed charge document (scoped to `#pdf-content`, inside @media print)
 *   - the live settings preview (scoped to the preview root, on screen)
 * → the preview is genuinely WYSIWYG; it can never drift from the real output.
 *
 * Design rules:
 *  - The user's brand colors ALWAYS win (every template routes through
 *    `${primary}` / `${accent}`, never a hardcoded brand color).
 *  - Templates are visually DISTINCT by structure, not just fonts:
 *    modern (filled banner) · classic (serif, outlined) · bold (filled banner +
 *    filled table head + solid total bar) · elegant (hairline, airy, light) ·
 *    nature (accent-led, striped, pill total) · ocean (side-band header, striped).
 *  - The charge document uses `.pdf-banner`; the ad-hoc report keeps `.pdf-header`.
 */

export type PdfTemplate =
  | "modern"
  | "classic"
  | "bold"
  | "elegant"
  | "nature"
  | "ocean";

/** Print document direction. Hebrew documents print RTL, English LTR. */
export type PrintDirection = "rtl" | "ltr";

export const PDF_TEMPLATES: readonly PdfTemplate[] = [
  "modern",
  "classic",
  "bold",
  "elegant",
  "nature",
  "ocean",
];

/**
 * The CSS rules for one template, every selector prefixed with `scope` so the
 * same rules can target the print container OR an on-screen preview root.
 * @param scope - selector prefix, e.g. "#pdf-content" or "#tpl-preview-xyz"
 */
/** Text color sitting ON a filled brand color. */
export type OnColorText = "light" | "dark";

export function templateRules(
  template: PdfTemplate,
  primary: string,
  accent: string,
  scope: string,
  primaryText: OnColorText = "light"
): string {
  const S = scope;
  // Consistent color model across all 6 templates: PRIMARY is the dominant color
  // (the banner / header) and ACCENT is the secondary touches (client bar, table
  // header underline, summary title). So only the banner ever has text sitting on
  // a filled brand color → a single on-color text toggle (primaryText). Resolve
  // it + a softer "sub" tone so a light primary can use dark text and stay legible.
  const pText = primaryText === "dark" ? "#111827" : "#ffffff";
  const pSub = primaryText === "dark" ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.85)";

  // ── Shared skeleton (neutral) — templates override the expressive bits ──
  const base = `
    ${S} { font-family: -apple-system, 'Segoe UI', Arial, sans-serif; font-size: 13px; color: #1a1a1a; line-height: 1.5; }
    ${S} .pdf-banner { display: flex; justify-content: space-between; align-items: flex-start; gap: 1.5rem; padding: 22px 26px; }
    ${S} .pdf-business-name { font-size: 21px; font-weight: 700; margin: 0 0 3px; }
    ${S} .pdf-doc-title { font-size: 16px; font-weight: 700; margin-bottom: 5px; }
    ${S} .pdf-banner-sub { font-size: 11.5px; line-height: 1.65; }
    ${S} .pdf-banner-logo { max-height: 50px; background: #fff; border-radius: 6px; padding: 4px; margin-bottom: 10px; }
    ${S} .pdf-banner-meta { text-align: start; white-space: nowrap; }
    ${S} .pdf-body { padding: 20px 26px 8px; }

    /* Accent = the secondary brand color. It owns the client bar + the table
       header underline + the summary title, so picking a second color is always
       visible (primary owns the banner + grand total). nature flips these since
       its banner already uses the accent. */
    ${S} .pdf-client-box { border-inline-start: 3px solid ${accent}; background: #f6f8fb; padding: 12px 16px; border-radius: 8px; margin-bottom: 18px; }
    ${S} .pdf-client-label { color: ${accent}; }

    ${S} .pdf-summary { border: 1px solid #e6e8ec; border-radius: 8px; overflow: hidden; margin-bottom: 18px; }
    ${S} .pdf-summary-title { background: #f1f5f9; color: ${accent}; border-bottom: 1px solid #e6e8ec; }
    ${S} .pdf-summary-table th { color: #64748b; text-transform: uppercase; letter-spacing: 0.3px; font-size: 10.5px; border-bottom: 1px solid #eef1f4; }
    ${S} .pdf-summary-table td { border-bottom: 1px solid #f3f5f7; }
    ${S} .pdf-summary-table tr:last-child td { border-bottom: none; }

    ${S} .pdf-table { width: 100%; border-collapse: collapse; }
    /* Print pagination: repeat the header on every page and never slice a row
       across the page break (a long description gets pushed whole to the next
       page instead of being cut at the paper edge). */
    ${S} .pdf-table thead { display: table-header-group; }
    ${S} .pdf-table tr { break-inside: avoid; page-break-inside: avoid; }
    ${S} .pdf-banner, ${S} .pdf-summary { break-inside: avoid; page-break-inside: avoid; }
    ${S} .pdf-table th { padding: 9px 12px; text-align: start; font-size: 10.5px; font-weight: 600; color: #555; text-transform: uppercase; letter-spacing: 0.3px; background: #f5f6f8; border-bottom: 2px solid ${accent}; }
    ${S} .pdf-table td { padding: 8px 12px; text-align: start; font-size: 12px; border-bottom: 1px solid #eef1f4; }
    /* Vertical column separators (RTL-safe; drop on the last cell so no line sits
       on the table's outer edge). Templates re-tint the color to match their row
       lines so each stays visually distinct. */
    ${S} .pdf-table th, ${S} .pdf-table td { border-inline-end: 1px solid #eef1f4; }
    ${S} .pdf-table th:last-child, ${S} .pdf-table td:last-child { border-inline-end: none; }

    ${S} .pdf-totals-row td { padding: 4px 12px; }
    ${S} .pdf-totals-label { color: #64748b; text-align: end; }
    ${S} .pdf-totals-value { text-align: start; white-space: nowrap; }
    ${S} .pdf-totals-grand td { background: #f6f8fb; }
    ${S} .pdf-totals-grand .pdf-totals-label, ${S} .pdf-totals-grand .pdf-totals-value { color: ${primary}; font-weight: 700; font-size: 15px; border-top: 2px solid ${primary}; padding-top: 8px; }

    ${S} .pdf-note { font-size: 11px; color: #94a3b8; }

    /* Ad-hoc report (no banner) keeps a simple colored header. */
    ${S} .pdf-header { margin-bottom: 1.5rem; padding-bottom: 1.25rem; border-bottom: 2px solid ${primary}; }
    ${S} .pdf-section { margin-bottom: 1rem; }
    ${S} .pdf-section-title { font-size: 14px; font-weight: 700; margin: 0; color: ${primary}; border-bottom: 1px solid #e5e5e5; padding-bottom: 6px; margin-bottom: 8px; }
  `;

  const byTemplate: Record<PdfTemplate, string> = {
    // FILLED banner, clean grey table head with primary underline.
    modern: `
      ${S} .pdf-banner { background: ${primary}; color: ${pText}; }
      ${S} .pdf-banner .pdf-business-name, ${S} .pdf-banner .pdf-doc-title { color: ${pText}; }
      ${S} .pdf-banner-sub { color: ${pSub}; }
      ${S} .pdf-header .pdf-business-name { color: ${primary}; font-size: 20px; }
    `,
    // OUTLINED serif header, traditional ledger look, no fills/stripes.
    classic: `
      ${S} { font-family: Georgia, 'Times New Roman', serif; }
      ${S} .pdf-banner { background: #fff; color: #1a1a1a; border-bottom: 3px double ${primary}; }
      ${S} .pdf-banner .pdf-business-name { color: ${primary}; font-family: Georgia, serif; letter-spacing: 0.5px; }
      ${S} .pdf-banner .pdf-doc-title { color: #334155; font-variant: small-caps; }
      ${S} .pdf-banner-sub { color: #64748b; }
      ${S} .pdf-table th { background: transparent; border-bottom: 1px solid ${accent}; color: #333; font-family: Georgia, serif; letter-spacing: 0; text-transform: none; font-size: 11.5px; }
      ${S} .pdf-table td { border-bottom: 1px solid #ddd; }
      ${S} .pdf-table th, ${S} .pdf-table td { border-inline-end-color: #ddd; }
      ${S} .pdf-summary-title { background: transparent; border-bottom: 1px solid #333; }
      ${S} .pdf-totals-grand td { background: transparent; }
      ${S} .pdf-totals-grand .pdf-totals-label, ${S} .pdf-totals-grand .pdf-totals-value { border-top: 1px double #333; }
    `,
    // HIGH-CONTRAST: filled banner, filled table head, solid total bar.
    bold: `
      ${S} .pdf-banner { background: ${primary}; color: ${pText}; padding: 26px; }
      ${S} .pdf-banner .pdf-business-name { color: ${pText}; font-weight: 900; font-size: 24px; }
      ${S} .pdf-banner .pdf-doc-title { color: ${pText}; text-transform: uppercase; letter-spacing: 1px; }
      ${S} .pdf-banner-sub { color: ${pSub}; }
      ${S} .pdf-table th { background: ${primary}; color: ${pText}; border-bottom: none; border-inline-end: none; text-transform: uppercase; letter-spacing: 0.5px; }
      ${S} .pdf-totals-grand td { background: ${primary}; }
      ${S} .pdf-totals-grand .pdf-totals-label, ${S} .pdf-totals-grand .pdf-totals-value { color: ${pText}; border-top: none; font-size: 16px; padding: 8px 12px; }
    `,
    // AIRY & light: hairline outlined header, thin weights, lots of space.
    elegant: `
      ${S} .pdf-banner { background: #fff; color: #1a1a1a; border-bottom: 1px solid ${primary}; padding: 26px 26px 20px; }
      ${S} .pdf-banner .pdf-business-name { color: ${primary}; font-weight: 400; letter-spacing: 1.5px; font-size: 20px; }
      ${S} .pdf-banner .pdf-doc-title { color: #64748b; font-weight: 400; letter-spacing: 1px; text-transform: uppercase; font-size: 13px; }
      ${S} .pdf-banner-sub { color: #94a3b8; }
      ${S} .pdf-table th { background: transparent; border-bottom: 1px solid ${accent}; color: #8a8a8a; font-weight: 400; letter-spacing: 0.8px; font-size: 10px; }
      ${S} .pdf-table td { padding: 10px 12px; border-bottom: 1px solid #f0f0f0; }
      ${S} .pdf-table th, ${S} .pdf-table td { border-inline-end-color: #f0f0f0; }
      ${S} .pdf-summary-title { background: transparent; }
      ${S} .pdf-totals-grand td { background: transparent; }
      ${S} .pdf-totals-grand .pdf-totals-label, ${S} .pdf-totals-grand .pdf-totals-value { font-weight: 400; border-top: 1px solid ${primary}; }
    `,
    // SOFT & striped, with a distinctive pill-shaped grand total. Primary-led
    // like the rest (banner = primary); its character is the stripes + pill, not
    // an inverted palette.
    nature: `
      ${S} .pdf-banner { background: ${primary}; color: ${pText}; }
      ${S} .pdf-banner .pdf-business-name, ${S} .pdf-banner .pdf-doc-title { color: ${pText}; }
      ${S} .pdf-banner-sub { color: ${pSub}; }
      ${S} .pdf-table th { background: #f4f8f5; }
      ${S} .pdf-table tbody tr:nth-child(even) td { background: #fafdfb; }
      ${S} .pdf-totals-grand td { background: transparent; }
      ${S} .pdf-totals-grand .pdf-totals-label { border-top: none; color: ${pText}; background: ${primary}; border-start-start-radius: 999px; border-end-start-radius: 999px; padding: 6px 6px 6px 14px; }
      ${S} .pdf-totals-grand .pdf-totals-value { border-top: none; color: ${pText}; background: ${primary}; border-start-end-radius: 999px; border-end-end-radius: 999px; padding: 6px 14px 6px 6px; }
    `,
    // SIDE-BAND header (thick primary band on the start edge), cool striped table.
    ocean: `
      ${S} .pdf-banner { background: #f7fafd; color: #1a1a1a; border-inline-start: 6px solid ${primary}; border-bottom: 1px solid #e3edf6; }
      ${S} .pdf-banner .pdf-business-name { color: ${primary}; }
      ${S} .pdf-banner .pdf-doc-title { color: #334155; }
      ${S} .pdf-banner-sub { color: #64748b; }
      ${S} .pdf-table th { background: #f3f7fc; }
      ${S} .pdf-table tbody tr:nth-child(even) td { background: #fafcff; }
    `,
  };

  // Charge documents list many short lines: keep them dense so a month fits a page.
  const compact = `
    ${S}.pdf-compact .pdf-banner, ${S} .pdf-compact .pdf-banner { padding: 10px 18px; }
    ${S}.pdf-compact .pdf-banner-sub, ${S} .pdf-compact .pdf-banner-sub { font-size: 10px; line-height: 1.45; }
    ${S}.pdf-compact .pdf-body, ${S} .pdf-compact .pdf-body { padding: 10px 0 0; }
    ${S}.pdf-compact .pdf-client-box, ${S} .pdf-compact .pdf-client-box { padding: 5px 12px; margin-bottom: 8px; }
    ${S} .pdf-table.pdf-lines th { padding: 4px 8px; font-size: 9.5px; }
    ${S} .pdf-table.pdf-lines td { padding: 1.5px 8px; font-size: 10px; line-height: 1.3; }
    ${S} .pdf-table.pdf-lines td:nth-child(2) { min-width: 145px; }
    /* Dates and numbers take only the width they need; item and details share the rest. */
    ${S} .pdf-table.pdf-lines .pdf-tight { width: 1%; white-space: nowrap; padding-inline: 6px; }
  `;

  return base + byTemplate[template] + compact;
}

/**
 * Build the `@media print` CSS for a charge document: hide everything else,
 * set the page box, then apply the template rules scoped to `#pdf-content`.
 * @param direction - document direction ("rtl" for Hebrew, "ltr" for English)
 */
export function buildPrintStyles(
  template: PdfTemplate,
  primaryColor: string,
  accentColor: string,
  direction: PrintDirection = "rtl",
  primaryText: OnColorText = "light"
): string {
  return `
    @media print {
      body > *:not(#pdf-content) { display: none !important; }
      #pdf-content {
        display: block !important;
        direction: ${direction} !important;
        /* Page margins come from @page so they repeat on EVERY page (top + bottom
           inset at each break, not just the first/last page). No container padding
           here — that only insets the first page top + last page bottom. */
        padding: 0;
      }
      /* Real per-page A4 margins: top/bottom 9mm, sides 12mm — applied on every
         printed page so content never runs to the paper edge at a page break.
         (Keep the print dialog's "Margins" on Default so these take effect.) */
      @page { size: A4; margin: 9mm 12mm; }
      body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      ${templateRules(template, primaryColor, accentColor, "#pdf-content", primaryText)}
    }
  `;
}

/**
 * Inject the print styles, clone `#pdf-content` into a body-level container,
 * trigger the browser print dialog, and clean up afterwards.
 * Caller must have an element with id `pdf-content` mounted in the DOM.
 * @param direction - document direction ("rtl" for Hebrew, "ltr" for English)
 */
export function printPdfContent(
  template: PdfTemplate,
  primaryColor: string,
  accentColor: string,
  filename?: string,
  direction: PrintDirection = "rtl",
  primaryText: OnColorText = "light"
): void {
  // Optionally override the document title so the browser's "Save as PDF"
  // dialog suggests a meaningful filename; restore it during cleanup.
  const originalTitle = document.title;
  if (filename !== undefined) {
    document.title = filename;
  }

  // Inject print styles dynamically.
  const styleId = "pdf-print-styles";
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = buildPrintStyles(template, primaryColor, accentColor, direction, primaryText);

  // Clone #pdf-content and append directly to body so print CSS works reliably
  // (the original is nested deep in the React tree and gets hidden by ancestor rules).
  const pdfContent = document.getElementById("pdf-content");
  if (!pdfContent) {
    if (filename !== undefined) document.title = originalTitle;
    return;
  }

  const printContainer = pdfContent.cloneNode(true) as HTMLElement;
  printContainer.id = "pdf-print-container";
  printContainer.setAttribute("dir", direction);
  printContainer.style.display = "none";
  document.body.appendChild(printContainer);

  // Re-target the print styles at the body-level clone.
  styleEl.textContent = (styleEl.textContent || "").replace(
    /#pdf-content/g,
    "#pdf-print-container"
  );

  // Trigger browser print (which allows "Save as PDF").
  const styleElToClean = styleEl;
  setTimeout(() => {
    printContainer.style.display = "block";
    window.print();
    // Clean up after print.
    setTimeout(() => {
      printContainer.remove();
      if (styleElToClean.parentNode) {
        styleElToClean.parentNode.removeChild(styleElToClean);
      }
      if (filename !== undefined) {
        document.title = originalTitle;
      }
    }, 1000);
  }, 100);
}

const KNOWN_TEMPLATES: readonly PdfTemplate[] = [
  "modern",
  "classic",
  "bold",
  "elegant",
  "nature",
  "ocean",
];

/** A stored template name, or the default when it is missing or unknown. */
export function asPdfTemplate(value: string | null | undefined): PdfTemplate {
  return value && (KNOWN_TEMPLATES as readonly string[]).includes(value)
    ? (value as PdfTemplate)
    : "modern";
}
