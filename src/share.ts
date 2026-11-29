import { trackEvent } from "./analytics";
import { msg } from "./i18n";
import { showToast } from "./toast";

export const CANONICAL_URL = "https://kvmallsmap.github.io/";

function getShareUrl(): string {
  if (window.location.hostname === "kvmallsmap.github.io") {
    return CANONICAL_URL;
  }
  return window.location.href;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export async function shareWebsite(): Promise<void> {
  const url = getShareUrl();
  const t = msg();

  // 1. Prefer native Web Share API where supported
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: t.shareTitle,
        text: t.shareText,
        url,
      });
      trackEvent("share_click", { method: "web_share", outcome: "success" });
      showToast({
        message: t.shareSuccess,
        tone: "success",
      });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        trackEvent("share_click", { method: "web_share", outcome: "cancelled" });
        return;
      }
    }
  }

  // 2. Clipboard fallback
  const copied = await copyTextToClipboard(url);
  if (copied) {
    trackEvent("share_click", { method: "clipboard", outcome: "success" });
    showToast({
      message: t.shareCopied,
      tone: "success",
    });
    return;
  }

  // 3. Final graceful fallback
  trackEvent("share_click", { method: "manual", outcome: "failed" });
  showToast({
    message: t.shareManual(url),
    tone: "warn",
    durationMs: 8000,
  });
}
