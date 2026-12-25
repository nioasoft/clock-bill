/** WhatsApp compose link with prefilled text; the user picks the recipient. */
export function whatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Copy text that is still being fetched. Safari only allows clipboard writes
 * started inside the click, so the pending promise is handed to ClipboardItem;
 * browsers without that support copy after it resolves. Rejects when either the
 * fetch or the copy fails.
 */
export async function copyPendingText(pending: Promise<string>): Promise<void> {
  if (typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function") {
    try {
      const blob = pending.then((text) => new Blob([text], { type: "text/plain" }));
      blob.catch(() => undefined); // a rejected fetch is reported by the fallback below
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
      return;
    } catch {
      // Promise-valued items are not supported everywhere: try a plain write.
    }
  }
  await navigator.clipboard.writeText(await pending);
}
