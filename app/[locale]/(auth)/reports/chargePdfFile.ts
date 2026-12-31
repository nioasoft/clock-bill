/**
 * Builds the charge document as a real PDF file, for iPhone and iPad.
 *
 * iOS Safari's print dialog can lay a long document out on fewer pages than it
 * needs, and silently drops the rest: the last lines and the total. Here we
 * split the rows into A4 pages ourselves, so nothing can be cut off.
 */
import { templateRules, type OnColorText, type PdfTemplate, type PrintDirection } from "./printStyles";

const PAGE_WIDTH_PX = 794;
const PAGE_HEIGHT_PX = 1123;
const MARGIN_X_PX = 45;
const MARGIN_Y_PX = 34;
const CONTENT_HEIGHT_PX = PAGE_HEIGHT_PX - MARGIN_Y_PX * 2;
const HOST_ID = "pdf-file-container";

export interface ChargePdfOptions {
  template: PdfTemplate;
  primary: string;
  accent: string;
  primaryText: OnColorText;
  direction: PrintDirection;
  filename: string;
}

/** iPhone, iPod, and iPad (which reports itself as a Mac with a touch screen). */
export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/**
 * Split block heights into pages. `firstUsed` is what already sits on page one
 * above the rows; `headHeight` is the table header repeated on every page.
 * Returns the row indexes of each page, always at least one page.
 */
export function paginateRows(
  rowHeights: readonly number[],
  pageHeight: number,
  firstUsed: number,
  headHeight: number
): number[][] {
  const pages: number[][] = [[]];
  let used = firstUsed + headHeight;
  rowHeights.forEach((height, index) => {
    const current = pages[pages.length - 1];
    if (used + height > pageHeight && (current.length > 0 || pages.length === 1)) {
      pages.push([index]);
      used = headHeight + height;
      return;
    }
    current.push(index);
    used += height;
  });
  return pages;
}

function heightOf(el: Element): number {
  const style = getComputedStyle(el);
  return el.getBoundingClientRect().height + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
}

function newPage(host: HTMLElement): { page: HTMLElement; body: HTMLElement } {
  const page = document.createElement("div");
  page.className = "pdf-compact";
  page.style.cssText = `width:${PAGE_WIDTH_PX}px;height:${PAGE_HEIGHT_PX}px;padding:${MARGIN_Y_PX}px ${MARGIN_X_PX}px;box-sizing:border-box;background:#fff;overflow:hidden`;
  const body = document.createElement("div");
  body.className = "pdf-body";
  body.style.paddingTop = "0";
  body.style.paddingBottom = "0";
  page.appendChild(body);
  host.appendChild(page);
  return { page, body };
}

/** Lay the document out as A4 page elements inside `host`. */
function buildPages(source: HTMLElement, host: HTMLElement): HTMLElement[] {
  const flow = source.cloneNode(true) as HTMLElement;
  flow.removeAttribute("id");
  flow.className = "pdf-compact";
  flow.style.width = `${PAGE_WIDTH_PX - MARGIN_X_PX * 2}px`;
  host.appendChild(flow);

  const banner = flow.querySelector<HTMLElement>(".pdf-banner");
  const flowBody = flow.querySelector<HTMLElement>(".pdf-body");
  const scroll = flow.querySelector<HTMLElement>(".pdf-table-scroll");
  const table = flow.querySelector<HTMLTableElement>(".pdf-table");
  const head = table?.tHead;
  if (!flowBody || !scroll || !table || !head) throw new Error("charge document markup changed");

  const children = Array.from(flowBody.children);
  const tableAt = children.indexOf(scroll);
  const before = children.slice(0, tableAt);
  const after = children.slice(tableAt + 1);
  const rows = Array.from(table.tBodies[0]?.rows ?? []);
  // Freeze the column widths so every page's table lines up.
  const widths = Array.from(head.rows[0].cells, (cell) => cell.getBoundingClientRect().width);
  const headHeight = head.getBoundingClientRect().height;
  const firstUsed = scroll.getBoundingClientRect().top - flow.getBoundingClientRect().top;
  const rowPages = paginateRows(
    rows.map((row) => row.getBoundingClientRect().height), CONTENT_HEIGHT_PX, firstUsed, headHeight
  );
  const afterHeights = after.map(heightOf);

  const pages: HTMLElement[] = [];
  let last: { page: HTMLElement; body: HTMLElement } | null = null;
  rowPages.forEach((indexes, pageIndex) => {
    last = newPage(host);
    pages.push(last.page);
    if (pageIndex === 0) {
      if (banner) last.page.insertBefore(banner, last.body);
      last.body.style.paddingTop = "";
      before.forEach((el) => last?.body.appendChild(el));
    }
    if (indexes.length === 0) return;
    const pageTable = table.cloneNode(false) as HTMLTableElement;
    pageTable.style.tableLayout = "fixed";
    const pageHead = head.cloneNode(true) as HTMLTableSectionElement;
    Array.from(pageHead.rows[0].cells).forEach((cell, i) => {
      cell.style.width = `${widths[i]}px`;
      cell.style.boxSizing = "border-box";
    });
    const pageBody = document.createElement("tbody");
    indexes.forEach((i) => pageBody.appendChild(rows[i]));
    pageTable.append(pageHead, pageBody);
    last.body.appendChild(pageTable);
  });

  // Totals, notes, signature: each block stays whole and moves on when it no longer fits.
  after.forEach((el, i) => {
    const target = last as { page: HTMLElement; body: HTMLElement } | null;
    if (!target) return;
    const bottom = target.page.getBoundingClientRect().top + PAGE_HEIGHT_PX - MARGIN_Y_PX;
    const contentEnd = target.body.getBoundingClientRect().bottom;
    if (contentEnd + afterHeights[i] > bottom && target.body.children.length > 0) {
      last = newPage(host);
      pages.push(last.page);
    }
    last?.body.appendChild(el);
  });
  flow.remove();
  return pages;
}

/** Render the mounted `#pdf-content` into an A4 PDF file. */
export async function createChargePdf(options: ChargePdfOptions): Promise<File> {
  const source = document.getElementById("pdf-content");
  if (!source) throw new Error("charge document is not mounted");
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
    import("jspdf"),
    import("html2canvas-pro"),
  ]);

  const style = document.createElement("style");
  style.textContent = templateRules(
    options.template, options.primary, options.accent, `#${HOST_ID}`, options.primaryText
  );
  const host = document.createElement("div");
  host.id = HOST_ID;
  host.dir = options.direction;
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:absolute;top:0;left:-10000px;width:${PAGE_WIDTH_PX}px;direction:${options.direction}`;
  document.head.appendChild(style);
  document.body.appendChild(host);

  try {
    await document.fonts.ready;
    const pages = buildPages(source, host);
    const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
    for (const [index, page] of pages.entries()) {
      // One canvas per page keeps each well under the iOS canvas size limit.
      const canvas = await html2canvas(page, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false });
      if (index > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297);
      canvas.width = 0;
      canvas.height = 0;
    }
    return new File([pdf.output("blob")], `${options.filename}.pdf`, { type: "application/pdf" });
  } finally {
    host.remove();
    style.remove();
  }
}

/** Hand the file to the share sheet, or download it when sharing is unavailable. */
export async function shareOrDownload(file: File): Promise<void> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      // The tap may have expired while the file was built: fall through to a download.
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
