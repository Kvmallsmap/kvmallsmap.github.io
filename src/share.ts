import { trackEvent } from "./analytics";
import { showToast } from "./toast";

export const CANONICAL_URL = "https://afnanhuzaifi.github.io/klang-valley-malls-map/";
export const SHARE_TITLE = "Klang Valley Malls Map — Peta Mall Berhampiran Stesen Transit";
export const SHARE_TEXT =
  "Cari pusat beli-belah berhampiran stesen LRT, MRT, KTM, ERL, Monorel & BRT di Lembah Klang beserta anggaran jarak jalan kaki.";

function getShareUrl(): string {
  // Prefer canonical HTTPS URL on production; use current URL in local/staging previews.
  if (window.location.hostname === "afnanhuzaifi.github.io") {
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

  // 1. Prefer native Web Share API where supported (Android, iOS, macOS Safari, Windows Edge)
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: SHARE_TITLE,
        text: SHARE_TEXT,
        url,
      });
      trackEvent("share_click", { method: "web_share", outcome: "success" });
      showToast({
        message: "Pautan peta berjaya dikongsi!",
        tone: "success",
      });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        trackEvent("share_click", { method: "web_share", outcome: "cancelled" });
        return;
      }
      // Fall through to clipboard fallback if Web Share failed for non-cancel reason
    }
  }

  // 2. Clipboard fallback
  const copied = await copyTextToClipboard(url);
  if (copied) {
    trackEvent("share_click", { method: "clipboard", outcome: "success" });
    showToast({
      message: "Pautan disalin ke papan keratan! Anda boleh tampal untuk berkongsi.",
      tone: "success",
    });
    return;
  }

  // 3. Final graceful fallback for browsers restricting both Web Share & clipboard
  trackEvent("share_click", { method: "manual", outcome: "failed" });
  showToast({
    message: `Salin pautan ini secara manual: ${url}`,
    tone: "warn",
    durationMs: 8000,
  });
}
