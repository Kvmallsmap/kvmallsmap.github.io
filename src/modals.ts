import { trackEvent } from "./analytics";
import { CHANGELOG, markChangelogSeen } from "./changelog";
import { getLang, msg, onLangChange } from "./i18n";
import { CANONICAL_URL } from "./share";
import type { TransitMallsDataset } from "./types";

export interface FeedbackContext {
  stationName?: string;
  stationId?: string;
  source: "header" | "footer" | "popup" | "about";
}

interface FeedbackCategoryOption {
  value: string;
  labelMs: string;
  labelEn: string;
}

const FEEDBACK_CATEGORIES: FeedbackCategoryOption[] = [
  {
    value: "incorrect_info",
    labelMs: "Maklumat tidak tepat",
    labelEn: "Incorrect information",
  },
  {
    value: "incorrect_route",
    labelMs: "Laluan jalan kaki tidak tepat",
    labelEn: "Incorrect walking route",
  },
  {
    value: "missing_mall",
    labelMs: "Pusat beli-belah tiada dalam peta",
    labelEn: "Missing shopping mall",
  },
  {
    value: "missing_station",
    labelMs: "Stesen transit tiada dalam peta",
    labelEn: "Missing transit station",
  },
  {
    value: "feature_request",
    labelMs: "Cadangan ciri baharu",
    labelEn: "Feature suggestion",
  },
  {
    value: "technical_issue",
    labelMs: "Masalah teknikal / bug",
    labelEn: "Technical issue / bug",
  },
  {
    value: "general",
    labelMs: "Maklum balas umum",
    labelEn: "General feedback",
  },
];

const RAW_FEEDBACK_ENDPOINT = (import.meta.env.VITE_FEEDBACK_ENDPOINT ?? "").trim();
const FEEDBACK_ENDPOINT = /^https:\/\//i.test(RAW_FEEDBACK_ENDPOINT)
  ? RAW_FEEDBACK_ENDPOINT
  : "";

function escHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)
  );
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]):not([tabindex="-1"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => !el.classList.contains("hidden") && el.offsetParent !== null);
}

export class ModalManager {
  private backdrop: HTMLElement;
  private dialog: HTMLElement;
  private db: TransitMallsDataset;
  private lastFocused: HTMLElement | null = null;
  private activeKind: "info" | "feedback" | "whatsnew" | null = null;
  private feedbackContext: FeedbackContext | null = null;
  private lastSubmitSignature = "";
  private lastSubmitTime = 0;
  private submitting = false;

  constructor(backdrop: HTMLElement, dialog: HTMLElement, db: TransitMallsDataset) {
    this.backdrop = backdrop;
    this.dialog = dialog;
    this.db = db;

    this.backdrop.addEventListener("click", (e) => {
      if (e.target === this.backdrop) this.close();
    });

    document.addEventListener("keydown", (e) => {
      if (!this.isOpen()) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.close();
        return;
      }
      if (e.key === "Tab") {
        const focusables = getFocusableElements(this.dialog);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    onLangChange(() => {
      if (this.activeKind === "info") {
        this.renderInfoModal();
      } else if (this.activeKind === "feedback") {
        this.renderFeedbackModal();
      } else if (this.activeKind === "whatsnew") {
        this.renderWhatsNewModal();
      }
    });
  }

  public isOpen(): boolean {
    return this.activeKind !== null;
  }

  public close(): void {
    if (!this.isOpen()) return;
    this.activeKind = null;
    this.backdrop.classList.add("hidden");
    this.dialog.innerHTML = "";
    const restore = this.lastFocused;
    this.lastFocused = null;
    restore?.focus();
  }

  /** Opens ONE unified popup window containing About, concise Disclaimer & Privacy Policy. */
  public openInfo(scrollToSection?: "about" | "disclaimer" | "privacy"): void {
    if (!this.isOpen()) {
      this.lastFocused = document.activeElement as HTMLElement | null;
    }
    this.activeKind = "info";
    this.backdrop.classList.remove("hidden");
    this.renderInfoModal();
    this.focusInitial();
    if (scrollToSection) {
      requestAnimationFrame(() => {
        this.dialog
          .querySelector<HTMLElement>(`#info-sec-${scrollToSection}`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  /** Opens the bilingual Terkini / What's New release history dialog and clears unread badge. */
  public openWhatsNew(): void {
    if (!this.isOpen()) {
      this.lastFocused = document.activeElement as HTMLElement | null;
    }
    markChangelogSeen();
    this.activeKind = "whatsnew";
    this.backdrop.classList.remove("hidden");
    this.renderWhatsNewModal();
    this.focusInitial();
  }

  public openFeedback(ctx: FeedbackContext): void {
    if (!this.isOpen()) {
      this.lastFocused = document.activeElement as HTMLElement | null;
    }
    trackEvent("feedback_click", { source: ctx.source });
    this.activeKind = "feedback";
    this.feedbackContext = ctx;
    this.backdrop.classList.remove("hidden");
    this.renderFeedbackModal();
    this.focusInitial();
  }

  private focusInitial(): void {
    requestAnimationFrame(() => {
      const target =
        this.dialog.querySelector<HTMLElement>("[data-autofocus]") ||
        getFocusableElements(this.dialog)[0];
      target?.focus();
    });
  }

  /* ==========================================================================
     TERKINI / WHAT'S NEW CHANGELOG MODAL
     ========================================================================== */

  private renderWhatsNewModal(): void {
    const isMs = getLang() === "ms";
    const t = msg();

    const releasesHtml = CHANGELOG.map((rel, idx) => {
      const title = isMs ? rel.titleMs : rel.titleEn;
      const items = isMs ? rel.itemsMs : rel.itemsEn;
      return `
        <article class="changelog-card ${idx === 0 ? "changelog-card-latest" : ""}">
          <div class="changelog-meta">
            <div class="changelog-badges">
              <span class="changelog-ver">v${escHtml(rel.version)}</span>
              ${idx === 0 ? `<span class="changelog-latest">${escHtml(t.whatsNewLatestBadge)}</span>` : ""}
            </div>
            <time class="changelog-date" datetime="${escHtml(rel.date)}">${escHtml(rel.date)}</time>
          </div>
          <h3 class="changelog-title">${escHtml(title)}</h3>
          <ul class="changelog-list">
            ${items.map((item) => `<li>${escHtml(item)}</li>`).join("")}
          </ul>
        </article>
      `;
    }).join("");

    this.dialog.setAttribute("aria-labelledby", "modal-heading");
    this.dialog.innerHTML = `
      <div class="modal-head">
        <div class="modal-head-top">
          <h2 id="modal-heading" class="modal-title">${escHtml(t.whatsNewTitle)}</h2>
          <button type="button" class="popup-close" id="modal-close-btn" aria-label="${isMs ? "Tutup tetingkap" : "Close dialog"}">✕</button>
        </div>
        <p class="modal-subtitle">${escHtml(t.whatsNewSubtitle)}</p>
      </div>
      <div class="modal-body">
        <div class="changelog-stack">${releasesHtml}</div>
      </div>
    `;

    this.dialog.querySelector("#modal-close-btn")?.addEventListener("click", () => this.close());
  }

  /* ==========================================================================
     SINGLE UNIFIED INFO MODAL (ABOUT + CONCISE DISCLAIMER + PRIVACY)
     ========================================================================== */

  private renderInfoModal(): void {
    const isMs = getLang() === "ms";
    const lastUpdated = this.db.meta.last_updated || "2026-12-03";
    const stationCount = this.db.stations.length;
    const mallCount = this.db.malls.length;
    const lineCount = this.db.lines.length;
    const linkCount = this.db.station_mall_links.length;

    const bodyHtml = isMs
      ? `
        <div class="legal-prose">
          <section id="info-sec-about" class="info-section">
            <div class="info-hero-card">
              <div class="info-hero-name">Klang Valley Malls Map</div>
              <p>Peta web komuniti bebas untuk mencari pusat beli-belah berhampiran stesen LRT, MRT, KTM, ERL, Monorel &amp; BRT di Lembah Klang beserta anggaran jarak jalan kaki (≤1km) atau bas/kereta.</p>
            </div>
            <div class="stats-grid">
              <div class="stat-chip"><strong>${lineCount}</strong><span>Laluan</span></div>
              <div class="stat-chip"><strong>${stationCount}</strong><span>Stesen</span></div>
              <div class="stat-chip"><strong>${mallCount}</strong><span>Mall</span></div>
              <div class="stat-chip"><strong>${linkCount}</strong><span>Sambungan</span></div>
            </div>
            <p class="meta-note">Sumber &amp; Kredit: Peta Transit RapidKL V2, MapLibre GL JS, OpenFreeMap, © OpenMapTiles, © penyumbang OpenStreetMap (ODbL), RapidKL/KTMB GTFS &amp; penghalaan Valhalla · Kemas kini terakhir: <strong>${escHtml(lastUpdated)}</strong>.</p>
          </section>

          <hr class="info-divider" />

          <section id="info-sec-disclaimer" class="info-section">
            <h3>Penafian</h3>
            <p>Ini ialah <strong>projek bebas</strong> dan tidak mempunyai kaitan rasmi dengan Rapid KL, Prasarana, MRT Corp, KTMB, ERL, atau mana-mana pengendali pusat beli-belah.</p>
            <ul>
              <li>Semua lokasi, laluan, dan jarak jalan kaki disediakan untuk <strong>rujukan umum sahaja</strong> dan mungkin berubah dari semasa ke semasa.</li>
              <li>Anggaran jarak dan masa perjalanan adalah kiraan peta terbuka — akses pejalan kaki sebenar mungkin dipengaruhi pembinaan, cuaca, atau laluan tertutup.</li>
              <li>Sila sahkan maklumat perjalanan penting melalui sumber rasmi. Pemilik laman tidak bertanggungjawab atas sebarang kelewatan atau kerugian.</li>
            </ul>
          </section>

          <hr class="info-divider" />

          <section id="info-sec-privacy" class="info-section">
            <h3>Dasar Privasi</h3>
            <ul>
              <li><strong>Tiada akaun diperlukan:</strong> Kami tidak mengumpul nama, e-mel, atau nombor telefon secara automatik.</li>
              <li><strong>Statistik penggunaan (GA4):</strong> Laman ini menggunakan Google Analytics 4 untuk statistik trafik umum tanpa pengesanan iklan. Koordinat GPS tepat dan teks carian anda <strong>tidak pernah</strong> dihantar ke GA4.</li>
              <li><strong>Storan pelayar:</strong> Hanya pilihan tema (<code>kv_malls_theme</code>), bahasa (<code>kv_malls_lang</code>), versi Terkini yang telah dibaca (<code>kv_malls_seen_version</code>), dan cache luar talian PWA disimpan secara tempatan pada peranti anda.</li>
              <li><strong>Pihak ketiga:</strong> Google Fonts (fon), OpenFreeMap (apabila membuka Peta GPS), Google Maps (jika klik <em>Maps ↗</em>), dan penghantar borang maklum balas (jika anda menghantar maklum balas).</li>
            </ul>
          </section>
        </div>
      `
      : `
        <div class="legal-prose">
          <section id="info-sec-about" class="info-section">
            <div class="info-hero-card">
              <div class="info-hero-name">Klang Valley Malls Map</div>
              <p>An independent community web map for discovering shopping malls near LRT, MRT, KTM, ERL, Monorail &amp; BRT stations across the Klang Valley, with estimated walking distances (≤1km) and bus/car options.</p>
            </div>
            <div class="stats-grid">
              <div class="stat-chip"><strong>${lineCount}</strong><span>Lines</span></div>
              <div class="stat-chip"><strong>${stationCount}</strong><span>Stations</span></div>
              <div class="stat-chip"><strong>${mallCount}</strong><span>Malls</span></div>
              <div class="stat-chip"><strong>${linkCount}</strong><span>Links</span></div>
            </div>
            <p class="meta-note">Sources &amp; Credits: RapidKL V2 Transit Map, MapLibre GL JS, OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors (ODbL), RapidKL/KTMB GTFS &amp; Valhalla routing · Last updated: <strong>${escHtml(lastUpdated)}</strong>.</p>
          </section>

          <hr class="info-divider" />

          <section id="info-sec-disclaimer" class="info-section">
            <h3>Disclaimer</h3>
            <p>This is an <strong>independent project</strong> and is not officially affiliated with Rapid KL, Prasarana, MRT Corp, KTMB, ERL, or any shopping mall operator.</p>
            <ul>
              <li>All locations, routes, and walking distances are provided for <strong>general informational purposes only</strong> and may change without notice.</li>
              <li>Distances and travel times are open-map estimates — actual pedestrian access may vary due to construction, weather, or restricted walkways.</li>
              <li>Please verify critical travel details with official sources. The site owner is not liable for any delays or losses.</li>
            </ul>
          </section>

          <hr class="info-divider" />

          <section id="info-sec-privacy" class="info-section">
            <h3>Privacy Policy</h3>
            <ul>
              <li><strong>No account required:</strong> We do not automatically collect your name, email, or phone number.</li>
              <li><strong>Usage analytics (GA4):</strong> This site uses Google Analytics 4 for aggregate traffic insights with ad tracking disabled. Precise GPS coordinates and raw search queries are <strong>never</strong> sent to GA4.</li>
              <li><strong>Local storage:</strong> Stores only your theme (<code>kv_malls_theme</code>), language (<code>kv_malls_lang</code>), read What's New version (<code>kv_malls_seen_version</code>), and offline PWA cache locally on your device.</li>
              <li><strong>Third parties:</strong> Google Fonts (typography), OpenFreeMap (when opening GPS Map), Google Maps (when clicking <em>Maps ↗</em>), and our form relay (only when you submit feedback).</li>
            </ul>
          </section>
        </div>
      `;

    this.dialog.setAttribute("aria-labelledby", "modal-heading");
    this.dialog.innerHTML = `
      <div class="modal-head">
        <div class="modal-head-top">
          <h2 id="modal-heading" class="modal-title">${isMs ? "Maklumat, Penafian & Privasi" : "About, Disclaimer & Privacy"}</h2>
          <button type="button" class="popup-close" id="modal-close-btn" aria-label="${isMs ? "Tutup tetingkap" : "Close dialog"}">✕</button>
        </div>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    `;

    this.dialog.querySelector("#modal-close-btn")?.addEventListener("click", () => this.close());
  }

  /* ==========================================================================
     DIRECT WEB FEEDBACK MODAL (NO GITHUB ACCOUNT REQUIRED)
     ========================================================================== */

  private renderFeedbackModal(): void {
    const isMs = getLang() === "ms";
    const ctx = this.feedbackContext;
    const defaultCategory = ctx?.stationName ? "incorrect_info" : "general";

    this.dialog.setAttribute("aria-labelledby", "modal-heading");
    this.dialog.innerHTML = `
      <div class="modal-head">
        <div class="modal-head-top">
          <h2 id="modal-heading" class="modal-title">${isMs ? "Maklum Balas" : "Feedback"}</h2>
          <button type="button" class="popup-close" id="modal-close-btn" aria-label="${isMs ? "Tutup borang maklum balas" : "Close feedback form"}">✕</button>
        </div>
        <p class="modal-subtitle">
          ${
            isMs
              ? "Hantar laporan mall/stesen tidak tepat atau cadangan terus dari sini — tiada akaun diperlukan."
              : "Report inaccurate mall/station info or suggest improvements directly here — no account needed."
          }
        </p>
      </div>
      <div class="modal-body">
        <form id="feedback-form" class="feedback-form" novalidate>
          ${
            ctx?.stationName
              ? `<div class="context-pill">📍 <strong>${escHtml(ctx.stationName)}</strong></div>`
              : ""
          }

          <div class="form-field">
            <label for="fb-category" class="form-label">${isMs ? "Kategori" : "Category"} <span aria-hidden="true">*</span></label>
            <select id="fb-category" name="category" class="form-control" required data-autofocus>
              ${FEEDBACK_CATEGORIES.map(
                (c) =>
                  `<option value="${c.value}" ${c.value === defaultCategory ? "selected" : ""}>${escHtml(isMs ? c.labelMs : c.labelEn)}</option>`
              ).join("")}
            </select>
          </div>

          <div class="form-field">
            <div class="form-label-row">
              <label for="fb-description" class="form-label">${isMs ? "Mesej / Penerangan" : "Message / Description"} <span aria-hidden="true">*</span></label>
              <span id="fb-char-count" class="char-count">0 / 1000</span>
            </div>
            <textarea id="fb-description" name="description" class="form-control form-textarea"
              rows="4" maxlength="1000" required
              placeholder="${
                isMs
                  ? "Nyatakan nama mall/stesen, maklumat yang kurang tepat, atau cadangan anda..."
                  : "Include the mall/station name, what needs fixing, or your suggestion..."
              }"></textarea>
          </div>

          <div class="form-field">
            <label for="fb-contact" class="form-label">${isMs ? "E-mel / Kontak (Pilihan)" : "Email / Contact (Optional)"}</label>
            <input id="fb-contact" name="contact" type="text" maxlength="140" class="form-control"
              placeholder="${isMs ? "Tidak wajib diisi" : "Optional — leave blank if preferred"}" autocomplete="off" />
          </div>

          <!-- Hidden honeypot anti-spam field -->
          <div class="hp-field" aria-hidden="true">
            <label for="fb-honey">Website</label>
            <input id="fb-honey" name="_honey" type="text" tabindex="-1" autocomplete="off" />
          </div>

          <div id="fb-status" class="fb-status hidden" role="status" aria-live="polite"></div>

          <div class="form-actions">
            <button type="submit" id="fb-submit-btn" class="btn-primary">
              ${isMs ? "Hantar Maklum Balas" : "Submit Feedback"}
            </button>
          </div>
        </form>
      </div>
    `;

    const closeBtn = this.dialog.querySelector("#modal-close-btn");
    const form = this.dialog.querySelector<HTMLFormElement>("#feedback-form")!;
    const catEl = this.dialog.querySelector<HTMLSelectElement>("#fb-category")!;
    const descEl = this.dialog.querySelector<HTMLTextAreaElement>("#fb-description")!;
    const contactEl = this.dialog.querySelector<HTMLInputElement>("#fb-contact")!;
    const hpEl = this.dialog.querySelector<HTMLInputElement>("#fb-honey")!;
    const countEl = this.dialog.querySelector<HTMLElement>("#fb-char-count")!;
    const statusEl = this.dialog.querySelector<HTMLElement>("#fb-status")!;
    const submitBtn = this.dialog.querySelector<HTMLButtonElement>("#fb-submit-btn")!;

    closeBtn?.addEventListener("click", () => this.close());
    descEl.addEventListener("input", () => {
      countEl.textContent = `${descEl.value.length} / 1000`;
    });

    const setStatus = (kind: "success" | "error" | "info", text: string) => {
      statusEl.className = `fb-status fb-status-${kind}`;
      statusEl.textContent = text;
      statusEl.classList.remove("hidden");
    };

    const getCategoryMeta = (val: string) =>
      FEEDBACK_CATEGORIES.find((c) => c.value === val) ||
      FEEDBACK_CATEGORIES[FEEDBACK_CATEGORIES.length - 1];

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (this.submitting) return;

      const langNow = getLang() === "ms";
      const category = catEl.value;
      const description = descEl.value.trim();
      const contact = contactEl.value.trim();

      if (description.length < 8) {
        setStatus(
          "error",
          langNow
            ? "Sila tulis sekurang-kurangnya 8 aksara."
            : "Please enter at least 8 characters."
        );
        descEl.focus();
        return;
      }

      // Silent honeypot drop for bots
      if (hpEl.value.trim().length > 0) {
        setStatus(
          "success",
          langNow ? "Terima kasih! Maklum balas anda telah dihantar." : "Thank you! Your feedback has been sent."
        );
        return;
      }

      // Duplicate submission guard (8 seconds cooldown for identical payload)
      const sig = `${category}::${description}`;
      const now = Date.now();
      if (sig === this.lastSubmitSignature && now - this.lastSubmitTime < 8000) {
        setStatus(
          "info",
          langNow
            ? "Maklum balas yang sama baru sahaja dihantar. Sila tunggu sebentar."
            : "The same feedback was just submitted. Please wait a moment."
        );
        return;
      }

      if (!FEEDBACK_ENDPOINT) {
        trackEvent("feedback_submit", {
          category,
          method: "endpoint",
          outcome: "failed",
        });
        setStatus(
          "error",
          langNow
            ? "Saluran maklum balas belum diaktifkan pada binaan tempatan ini."
            : "Feedback submission endpoint is not configured in this local build."
        );
        return;
      }

      this.submitting = true;
      submitBtn.disabled = true;
      const prevBtnText = submitBtn.textContent;
      submitBtn.textContent = langNow ? "Menghantar…" : "Sending…";

      try {
        const catMeta = getCategoryMeta(category);
        const subjectPrefix = ctx?.stationName ? `[${ctx.stationName}] ` : "";
        const res = await fetch(FEEDBACK_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            _subject: `[KV Malls Map] ${subjectPrefix}${catMeta.labelEn}`,
            _template: "table",
            _captcha: "false",
            _honey: "",
            ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? { _replyto: contact } : {}),
            category: `${catMeta.labelEn} (${catMeta.labelMs})`,
            station: ctx?.stationName || "-",
            message: description,
            contact: contact || "-",
            page_url: CANONICAL_URL,
            submitted_at: new Date().toISOString(),
          }),
        });

        let ok = res.ok;
        if (ok) {
          try {
            const json = (await res.json()) as { success?: boolean | string; ok?: boolean };
            if (json.success === false || json.success === "false" || json.ok === false) {
              ok = false;
            }
          } catch {
            // Non-JSON 2xx response is still considered success
          }
        }

        if (!ok) throw new Error(`HTTP ${res.status}`);

        this.lastSubmitSignature = sig;
        this.lastSubmitTime = Date.now();
        trackEvent("feedback_submit", {
          category,
          method: "endpoint",
          outcome: "success",
        });
        setStatus(
          "success",
          langNow
            ? "Terima kasih! Maklum balas anda telah berjaya dihantar terus kepada kami."
            : "Thank you! Your feedback has been submitted successfully."
        );
        descEl.value = "";
        contactEl.value = "";
        countEl.textContent = "0 / 1000";
      } catch {
        trackEvent("feedback_submit", {
          category,
          method: "endpoint",
          outcome: "failed",
        });
        setStatus(
          "error",
          langNow
            ? "Gagal menghantar buat masa ini. Sila semak sambungan internet dan cuba lagi."
            : "Could not send feedback right now. Please check your connection and try again."
        );
      } finally {
        this.submitting = false;
        submitBtn.textContent = prevBtnText;
        window.setTimeout(() => {
          submitBtn.disabled = false;
        }, 1200);
      }
    });
  }
}
