import { toast } from "@/hooks/use-toast";
import type { ToastActionElement } from "@/components/ui/toast";

/** Called outside React, so the locale comes from <html lang>. */
function title(he: string, en: string): string {
  return typeof document !== "undefined" && document.documentElement.lang === "en" ? en : he;
}

/**
 * Show a success toast notification
 * @param message - The success message to display
 * @param action - Optional action element (e.g. a link button)
 */
export function showSuccessToast(message: string, action?: ToastActionElement) {
  toast({
    variant: "success",
    title: title("הצלחה", "Success"),
    description: message,
    action,
  });
}

/**
 * Show an error toast notification
 * @param message - The error message to display
 */
export function showErrorToast(message: string) {
  toast({
    variant: "destructive",
    title: title("שגיאה", "Error"),
    description: message,
  });
}
