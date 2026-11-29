import { msg } from "./i18n";

export type ToastTone = "info" | "success" | "warn" | "error";

export interface ToastOptions {
  message: string;
  tone?: ToastTone;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
  persistent?: boolean;
}

let activeTimer: number | null = null;

function getContainer(): HTMLElement | null {
  return document.getElementById("toast-region");
}

export function hideToast(): void {
  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }
  const el = getContainer();
  if (!el) return;
  el.classList.add("hidden");
  el.innerHTML = "";
}

export function showToast(opts: ToastOptions): void {
  const el = getContainer();
  if (!el) return;

  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }

  const tone = opts.tone ?? "info";
  el.className = `toast-banner toast-${tone}`;
  el.innerHTML = "";

  const text = document.createElement("span");
  text.className = "toast-text";
  text.textContent = opts.message;
  el.appendChild(text);

  if (opts.actionLabel && opts.onAction) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action";
    btn.textContent = opts.actionLabel;
    btn.addEventListener("click", () => {
      opts.onAction!();
    });
    el.appendChild(btn);
  }

  const close = document.createElement("button");
  close.type = "button";
  close.className = "toast-close";
  close.setAttribute("aria-label", msg().closeNotif);
  close.textContent = "✕";
  close.addEventListener("click", hideToast);
  el.appendChild(close);

  if (!opts.persistent) {
    const duration = opts.durationMs ?? (tone === "error" || tone === "warn" ? 6500 : 4200);
    activeTimer = window.setTimeout(hideToast, duration);
  }
}
