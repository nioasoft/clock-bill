export interface ShortcutKeyEvent {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
}

export interface ShortcutSpec {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

/**
 * Does the event match the shortcut? A letter also matches by physical key when
 * the active layout types a non-Latin character (Hebrew "א" on the T key), so
 * shortcuts work without switching layouts. Remapped Latin layouts keep
 * following the typed letter. Cmd and Ctrl are equivalent.
 */
export function matchesShortcut(event: ShortcutKeyEvent, spec: ShortcutSpec): boolean {
  if (event.repeat || !event.key || !spec.key) return false;
  const wanted = spec.key.toLowerCase();
  const typed = event.key.toLowerCase();
  const byPosition =
    /^[a-z]$/.test(wanted) && !/^[a-z]$/.test(typed) && event.code === `Key${wanted.toUpperCase()}`;
  if (typed !== wanted && !byPosition) return false;

  const wantsMod = Boolean(spec.metaKey || spec.ctrlKey);
  return (
    (event.metaKey || event.ctrlKey) === wantsMod &&
    event.shiftKey === Boolean(spec.shiftKey) &&
    event.altKey === Boolean(spec.altKey)
  );
}

interface ShortcutTarget {
  tagName: string;
  isContentEditable: boolean;
  closest(selector: string): unknown;
}

const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const OVERLAY_SELECTOR =
  '[role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"],[role="combobox"]';

/** Plain-letter shortcuts must not fire while typing or inside a dialog/select. */
export function isShortcutBlockedTarget(target: ShortcutTarget | null): boolean {
  if (!target?.tagName) return false;
  return (
    TYPING_TAGS.has(target.tagName) ||
    target.isContentEditable ||
    Boolean(target.closest(OVERLAY_SELECTOR))
  );
}
