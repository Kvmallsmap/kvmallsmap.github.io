import {
  getStoredConsent,
  isAnalyticsConfigured,
  onConsentChange,
  setAnalyticsConsent,
  trackEvent,
} from "./analytics";
import { CANONICAL_URL, copyTextToClipboard } from "./share";
import { showToast } from "./toast";
import type { TransitMallsDataset } from "./types";

export type InfoTab = "about" | "disclaimer" | "privacy";
export type InfoLang = "ms" | "en";

export interface FeedbackContext {
  stationName?: string;
  stationId?: string;
  source: "header" | "footer" | "popup" | "about";
}

interface FeedbackCategoryOption {
  value: string;
  labelMs: string;
  labelEn: string;
  ghLabel: string;
}

const FEEDBACK_CATEGORIES: FeedbackCategoryOption[] = [
  {
    value: "incorrect_info",
    labelMs: "Laporkan maklumat tidak tepat",
    labelEn: "Report incorrect information",
    ghLabel: "data-accuracy",
  },
  {
    value: "incorrect_route",
    labelMs: "Laporkan laluan jalan kaki tidak tepat",
    labelEn: "Report incorrect walking route",
    ghLabel: "walking-route",
  },
  {
    value: "missing_mall",
    labelMs: "Pusat beli-belah tiada dalam peta",
    labelEn: "Missing shopping mall",
    ghLabel: "missing-mall",
  },
  {
    value: "missing_station",
    labelMs: "Stesen transit tiada dalam peta",
    labelEn: "Missing transit station",
    ghLabel: "missing-station",
  },
  {
    value: "feature_request",
    labelMs: "Cadangkan ciri baharu",
    labelEn: "Suggest a new feature",
    ghLabel: "enhancement",
  },
  {
    value: "technical_issue",
    labelMs: "Laporkan masalah teknikal",
    labelEn: "Report a technical problem",
    ghLabel: "bug",
  },
  {
    value: "general",
    labelMs: "Maklum balas umum",
    labelEn: "General feedback",
    ghLabel: "feedback",
  },
];

const GITHUB_ISSUES_NEW_URL =
  "https://github.com/afnanhuzaifi/klang-valley-malls-map/issues/new";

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
  private activeKind: "info" | "feedback" | null = null;
  private currentTab: InfoTab = "about";
  private currentLang: InfoLang = "ms";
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

    onConsentChange(() => {
      if (this.activeKind === "info" && this.currentTab === "privacy") {
        this.renderInfoModal();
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

  public openInfo(tab: InfoTab = "about", lang?: InfoLang): void {
    if (!this.isOpen()) {
      this.lastFocused = document.activeElement as HTMLElement | null;
    }
    this.activeKind = "info";
    this.currentTab = tab;
    if (lang) this.currentLang = lang;
    this.backdrop.classList.remove("hidden");
    this.renderInfoModal();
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
     BILINGUAL INFO MODAL (ABOUT / DISCLAIMER / PRIVACY POLICY)
     ========================================================================== */

  private renderInfoModal(): void {
    const isMs = this.currentLang === "ms";
    const tabLabels: Record<InfoTab, string> = isMs
      ? { about: "Tentang", disclaimer: "Penafian", privacy: "Privasi" }
      : { about: "About", disclaimer: "Disclaimer", privacy: "Privacy Policy" };

    const headingTitle = tabLabels[this.currentTab];

    this.dialog.setAttribute("aria-labelledby", "modal-heading");
    this.dialog.innerHTML = `
      <div class="modal-head">
        <div class="modal-head-top">
          <h2 id="modal-heading" class="modal-title">${escHtml(headingTitle)}</h2>
          <div class="modal-head-actions">
            <div class="lang-switch" role="group" aria-label="Language / Bahasa">
              <button type="button" class="lang-btn ${isMs ? "active" : ""}" data-lang="ms" aria-pressed="${isMs}">BM</button>
              <button type="button" class="lang-btn ${!isMs ? "active" : ""}" data-lang="en" aria-pressed="${!isMs}">EN</button>
            </div>
            <button type="button" class="popup-close" id="modal-close-btn" aria-label="${isMs ? "Tutup tetingkap" : "Close dialog"}">✕</button>
          </div>
        </div>
        <div class="modal-tabs" role="tablist" aria-label="${isMs ? "Maklumat laman" : "Site information"}">
          ${(["about", "disclaimer", "privacy"] as InfoTab[])
            .map(
              (t) => `
            <button type="button" class="modal-tab ${this.currentTab === t ? "active" : ""}"
              role="tab" aria-selected="${this.currentTab === t}" data-tab="${t}">
              ${escHtml(tabLabels[t])}
            </button>`
            )
            .join("")}
        </div>
      </div>
      <div class="modal-body" id="modal-body-content">
        ${this.renderInfoTabContent()}
      </div>
    `;

    this.dialog.querySelector("#modal-close-btn")?.addEventListener("click", () => this.close());
    this.dialog.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.currentTab = btn.dataset.tab as InfoTab;
        this.renderInfoModal();
      });
    });
    this.dialog.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.currentLang = btn.dataset.lang as InfoLang;
        this.renderInfoModal();
      });
    });

    this.dialog.querySelector("#info-open-feedback")?.addEventListener("click", () => {
      this.openFeedback({ source: "about" });
    });

    this.dialog.querySelector("#privacy-accept-btn")?.addEventListener("click", () => {
      setAnalyticsConsent("accepted", "settings");
      showToast({
        message: isMs
          ? "Persetujuan analitik disimpan (Diterima)."
          : "Analytics preference saved (Accepted).",
        tone: "success",
      });
    });
    this.dialog.querySelector("#privacy-reject-btn")?.addEventListener("click", () => {
      setAnalyticsConsent("rejected", "settings");
      showToast({
        message: isMs
          ? "Analitik telah ditolak / dimatikan."
          : "Analytics rejected / disabled.",
        tone: "info",
      });
    });
  }

  private renderInfoTabContent(): string {
    if (this.currentTab === "about") return this.renderAboutContent();
    if (this.currentTab === "disclaimer") return this.renderDisclaimerContent();
    return this.renderPrivacyContent();
  }

  private renderAboutContent(): string {
    const isMs = this.currentLang === "ms";
    const lastUpdated = this.db.meta.last_updated || "2026-11-28";
    const stationCount = this.db.stations.length;
    const mallCount = this.db.malls.length;
    const lineCount = this.db.lines.length;
    const linkCount = this.db.station_mall_links.length;
    const sources = this.db.meta.data_sources || [
      "RapidKL / APAD Integrated Transit Map V2",
      "Transit Map Malls Edition 2025 HD",
      "OpenStreetMap & Nominatim",
      "RapidKL & KTMB GTFS",
      "Valhalla OpenStreetMap routing",
    ];

    if (isMs) {
      return `
        <div class="legal-prose">
          <div class="info-hero-card">
            <div class="info-hero-name">Klang Valley Malls Map</div>
            <p>Peta web bebas untuk membantu pengguna meneroka pusat beli-belah dan stesen pengangkutan awam terdekat (LRT, MRT, KTM Komuter, ERL, Monorel &amp; BRT) di sekitar Lembah Klang, termasuk anggaran jarak berjalan kaki dan pilihan bas/Grab.</p>
          </div>

          <h3>Status Projek</h3>
          <p>Ini ialah <strong>projek komuniti bebas</strong> dan bukan aplikasi rasmi mana-mana pengendali pengangkutan awam atau pusat beli-belah.</p>

          <h3>Liputan Data Semasa</h3>
          <div class="stats-grid">
            <div class="stat-chip"><strong>${lineCount}</strong><span>Laluan rel &amp; BRT</span></div>
            <div class="stat-chip"><strong>${stationCount}</strong><span>Stesen transit</span></div>
            <div class="stat-chip"><strong>${mallCount}</strong><span>Mall &amp; destinasi</span></div>
            <div class="stat-chip"><strong>${linkCount}</strong><span>Sambungan laluan</span></div>
          </div>
          <p class="meta-note">Kemas kini data terakhir: <strong>${escHtml(lastUpdated)}</strong></p>

          <h3>Sumber Data</h3>
          <ul>
            ${sources.map((s) => `<li>${escHtml(s)}</li>`).join("")}
          </ul>

          <h3>Laporkan Ralat atau Cadangan</h3>
          <p>Menjumpai pin lokasi yang kurang tepat, pusat beli-belah baharu yang belum tersenarai, atau cadangan penambahbaikan? Gunakan borang maklum balas kami.</p>
          <div class="inline-actions">
            <button type="button" id="info-open-feedback" class="btn-primary">Buka Borang Maklum Balas</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="legal-prose">
        <div class="info-hero-card">
          <div class="info-hero-name">Klang Valley Malls Map</div>
          <p>An independent interactive web map that helps everyday commuters discover shopping malls and nearby public transport stations (LRT, MRT, KTM Komuter, ERL, Monorail &amp; BRT) across the Klang Valley, including estimated walking distances and bus/Grab options.</p>
        </div>

        <h3>Project Status</h3>
        <p>This is an <strong>independent community project</strong>. It is not officially affiliated with any transit authority or shopping mall operator.</p>

        <h3>Current Dataset Coverage</h3>
        <div class="stats-grid">
          <div class="stat-chip"><strong>${lineCount}</strong><span>Rail &amp; BRT lines</span></div>
          <div class="stat-chip"><strong>${stationCount}</strong><span>Transit stations</span></div>
          <div class="stat-chip"><strong>${mallCount}</strong><span>Malls &amp; hubs</span></div>
          <div class="stat-chip"><strong>${linkCount}</strong><span>Station-mall links</span></div>
        </div>
        <p class="meta-note">Last dataset update: <strong>${escHtml(lastUpdated)}</strong></p>

        <h3>Data Sources</h3>
        <ul>
          ${sources.map((s) => `<li>${escHtml(s)}</li>`).join("")}
        </ul>

        <h3>Report Inaccuracies or Suggest Improvements</h3>
        <p>Spotted an inaccurate pin, a newly opened mall, an outdated route, or have a feature idea? Share it with us via the feedback form.</p>
        <div class="inline-actions">
          <button type="button" id="info-open-feedback" class="btn-primary">Open Feedback Form</button>
        </div>
      </div>
    `;
  }

  private renderDisclaimerContent(): string {
    const isMs = this.currentLang === "ms";
    if (isMs) {
      return `
        <div class="legal-prose">
          <div class="notice-box">
            <strong>Projek Komuniti Bebas:</strong> Klang Valley Malls Map dibangunkan secara bebas dan <strong>tidak mempunyai kaitan rasmi</strong> dengan Rapid KL, Prasarana Malaysia Berhad, MRT Corp, KTMB, ERL, pengendali pusat beli-belah, atau mana-mana pihak berkuasa pengangkutan awam.
          </div>

          <h3>Tujuan Maklumat Umum</h3>
          <p>Semua lokasi pusat beli-belah, maklumat stesen transit, kod laluan bas, jarak berjalan kaki, dan anggaran masa perjalanan disediakan untuk <strong>tujuan rujukan dan maklumat umum sahaja</strong>.</p>

          <h3>Ketepatan &amp; Perubahan Semasa</h3>
          <ul>
            <li>Maklumat mungkin tidak lengkap, lapuk, atau mengandungi ralat dari semasa ke semasa.</li>
            <li>Jarak berjalan kaki (seperti kategori ≤750m) dan anggaran masa perjalanan adalah <strong>anggaran berdasarkan data penghalaan peta terbuka</strong>, bukannya ukuran rasmi di tapak.</li>
            <li>Akses pejalan kaki sebenar boleh berbeza disebabkan kerja pembinaan, pintu pagar berkunci, jejantas/lintasan jalan, cuaca, atau perubahan laluan setempat. Penyenaraian jarak berjalan kaki <strong>tidak menjamin</strong> laluan berbumbung atau akses mesra OKU.</li>
          </ul>

          <h3>Pengesahan &amp; Had Tanggungjawab</h3>
          <p>Pengguna dinasihatkan supaya mengesahkan maklumat perjalanan penting (seperti waktu operasi tren, laluan bas terkini, dan akses pejalan kaki) melalui sumber rasmi pengendali transit atau pusat beli-belah berkenaan.</p>
          <p>Pemilik laman web ini tidak bertanggungjawab atas sebarang kesulitan, kelewatan, kos tambahan, atau kerugian akibat pergantungan kepada maklumat yang tidak tepat atau lapuk di laman ini.</p>
        </div>
      `;
    }

    return `
      <div class="legal-prose">
        <div class="notice-box">
          <strong>Independent Community Project:</strong> Klang Valley Malls Map is an independent project and is <strong>not officially affiliated</strong> with Rapid KL, Prasarana Malaysia Berhad, MRT Corp, KTMB, ERL, shopping mall operators, or any public transit authority.
        </div>

        <h3>General Informational Purpose</h3>
        <p>All shopping mall locations, transit station details, bus route references, walking distances, and travel times are provided for <strong>general informational purposes only</strong>.</p>

        <h3>Approximations &amp; Real-World Conditions</h3>
        <ul>
          <li>Information may be incomplete, outdated, or inaccurate at any time.</li>
          <li>Displayed walking distances (including the ≤750m walking category) and travel times are <strong>approximate estimates</strong> derived from open map routing data, not officially audited surveys.</li>
          <li>Actual pedestrian access may differ due to construction, access restrictions, road crossings, gated compounds, weather, or local changes. An estimated walking distance does <strong>not guarantee</strong> safe, covered, or step-free pedestrian accessibility.</li>
        </ul>

        <h3>Verification &amp; Limitation of Liability</h3>
        <p>Users should verify important journey details — such as transit operating hours, feeder bus routes, and mall opening times — through official transit and mall operator channels.</p>
        <p>The website owner is not responsible for any inconvenience, delays, or losses resulting from reliance on inaccurate or outdated information presented on this website.</p>
      </div>
    `;
  }

  private renderPrivacyContent(): string {
    const isMs = this.currentLang === "ms";
    const consent = getStoredConsent();
    const configured = isAnalyticsConfigured();

    const statusLabelMs =
      consent?.status === "accepted"
        ? "Diterima (Aktif)"
        : consent?.status === "rejected"
        ? "Ditolak (Dimatikan)"
        : "Belum ditetapkan (Dimatikan)";
    const statusLabelEn =
      consent?.status === "accepted"
        ? "Accepted (Enabled)"
        : consent?.status === "rejected"
        ? "Rejected (Disabled)"
        : "Not yet set (Disabled)";

    const consentBox = `
      <div class="consent-settings-card">
        <div class="consent-settings-row">
          <div>
            <div class="consent-settings-title">${isMs ? "Status Analitik (GA4)" : "Analytics Status (GA4)"}</div>
            <div class="consent-settings-status">
              ${isMs ? statusLabelMs : statusLabelEn}
              ${!configured ? (isMs ? " · ID GA4 belum dikonfigurasi pada binaan ini" : " · GA4 Measurement ID is not configured in this build") : ""}
            </div>
          </div>
          <div class="consent-settings-btns">
            <button type="button" id="privacy-accept-btn" class="btn-secondary ${consent?.status === "accepted" ? "btn-active" : ""}">
              ${isMs ? "Terima Analitik" : "Accept Analytics"}
            </button>
            <button type="button" id="privacy-reject-btn" class="btn-secondary ${consent?.status === "rejected" ? "btn-active" : ""}">
              ${isMs ? "Tolak / Matikan" : "Reject / Disable"}
            </button>
          </div>
        </div>
      </div>
    `;

    if (isMs) {
      return `
        <div class="legal-prose">
          ${consentBox}

          <h3>1. Maklumat yang Dikumpul</h3>
          <p>Laman ini tidak memerlukan akaun pengguna dan tidak mengumpul nama, e-mel, atau nombor telefon secara automatik. Jika anda memilih untuk menghantar maklum balas, sebarang maklumat hubungan adalah pilihan sepenuhnya.</p>

          <h3>2. Penggunaan Google Analytics 4 (GA4) &amp; Persetujuan</h3>
          <ul>
            <li>Google Analytics 4 digunakan (apabila dikonfigurasi oleh pemilik laman) untuk memahami penggunaan umum seperti stesen dan mall yang paling kerap dilihat, kadar kegagalan carian, penggunaan GPS, dan jenis peranti.</li>
            <li><strong>Tiada skrip atau data analitik dihantar sebelum persetujuan:</strong> Tag Google hanya dimuatkan selepas anda menekan <em>Terima Analitik</em>.</li>
            <li><strong>Tiada koordinat GPS tepat dihantar ke GA4:</strong> Ciri <em>Stesen Terdekat</em> mengira stesen paling hampir terus dalam pelayar anda. Jika analitik dibenarkan, hanya status umum (berjaya/ditolak/tamat masa) dan julat jarak kasar (contohnya &lt;500m atau 2km–10km) direkodkan.</li>
            <li><strong>Tiada teks carian mentah dihantar ke GA4:</strong> Hanya panjang julat carian dan bilangan keputusan direkodkan untuk mengesan carian gagal tanpa merakam perkataan yang anda taip.</li>
          </ul>

          <h3>3. Storan Tempatan (Local Storage &amp; Cache PWA)</h3>
          <p>Laman ini menggunakan storan tempatan pelayar (<code>localStorage</code>) untuk menyimpan pilihan persetujuan analitik anda (<code>kv_malls_analytics_consent</code>) dan pilihan tema cerah/gelap (<code>kv_malls_theme</code>). Service Worker juga menyimpan fail peta dan dataset dalam cache pelayar supaya Peta Rasmi boleh berfungsi luar talian (offline).</p>

          <h3>4. Perkhidmatan Pihak Ketiga</h3>
          <ul>
            <li><strong>Google Fonts:</strong> Memuatkan fon paparan teks.</li>
            <li><strong>OpenFreeMap (<code>tiles.openfreemap.org</code>):</strong> Hanya dihubungi apabila anda membuka tab <em>Peta GPS</em> untuk memuatkan jubin peta jalan.</li>
            <li><strong>Google Maps:</strong> Hanya dibuka dalam tab baharu apabila anda menekan pautan <em>Maps ↗</em>.</li>
            <li><strong>GitHub (atau titik akhir maklum balas pilihan):</strong> Hanya digunakan apabila anda memilih untuk menghantar maklum balas.</li>
            <li><strong>Google Analytics:</strong> Hanya dihubungi jika anda memberi persetujuan analitik dan ID pengukuran diaktifkan.</li>
          </ul>

          <h3>5. Cara Menolak atau Menarik Balik Persetujuan</h3>
          <p>Anda boleh menolak analitik pada sepanduk persetujuan atau mengubah pilihan anda pada bila-bila masa menggunakan butang <strong>Tolak / Matikan</strong> di atas. Anda juga boleh memadam data tapak melalui tetapan pelayar anda.</p>
        </div>
      `;
    }

    return `
      <div class="legal-prose">
        ${consentBox}

        <h3>1. Information Collected</h3>
        <p>This website requires no account and does not automatically collect your name, email address, or phone number. If you voluntarily submit feedback, providing contact details is completely optional.</p>

        <h3>2. Google Analytics 4 (GA4) &amp; Explicit Consent</h3>
        <ul>
          <li>When configured by the site owner, Google Analytics 4 is used to understand aggregated usage patterns — such as popular stations and malls, search failure rates, GPS usage outcomes, map mode preferences, and device categories.</li>
          <li><strong>No analytics before consent:</strong> The Google tag is not loaded and no analytics events are transmitted until you explicitly click <em>Accept Analytics</em>.</li>
          <li><strong>No precise GPS coordinates sent to GA4:</strong> The <em>Nearest Station</em> feature computes the nearest station locally inside your browser. If analytics is accepted, only coarse outcome status and a broad distance range (e.g. &lt;500m, 2km–10km) are logged.</li>
          <li><strong>No raw search queries sent to GA4:</strong> Only bucketed query length and result counts are tracked — never the exact text you typed.</li>
        </ul>

        <h3>3. Local Storage &amp; Offline Cache</h3>
        <p>The website stores your analytics consent choice (<code>kv_malls_analytics_consent</code>) and light/dark theme preference (<code>kv_malls_theme</code>) in browser <code>localStorage</code>. A Service Worker caches app assets and transit data locally so the schematic map works offline.</p>

        <h3>4. Third-Party Services</h3>
        <ul>
          <li><strong>Google Fonts:</strong> Serves web typography stylesheets and font files.</li>
          <li><strong>OpenFreeMap (<code>tiles.openfreemap.org</code>):</strong> Contacted only when you switch to the <em>Peta GPS</em> street map view to fetch map vector tiles.</li>
          <li><strong>Google Maps:</strong> Opened in a new tab only when you click an external <em>Maps ↗</em> directions link.</li>
          <li><strong>GitHub (or an optional configured feedback endpoint):</strong> Contacted only when you choose to submit feedback.</li>
          <li><strong>Google Analytics:</strong> Contacted only after you grant consent and when a Measurement ID is configured.</li>
        </ul>

        <h3>5. Rejecting or Withdrawing Consent</h3>
        <p>You can reject analytics from the initial consent banner or withdraw consent at any time using the <strong>Reject / Disable</strong> button above. You may also clear site data in your browser settings.</p>
      </div>
    `;
  }

  /* ==========================================================================
     FEEDBACK MODAL (HONEST SUBMISSION: OPTIONAL ENDPOINT OR GITHUB ISSUES + COPY)
     ========================================================================== */

  private renderFeedbackModal(): void {
    const ctx = this.feedbackContext;
    const hasEndpoint = FEEDBACK_ENDPOINT.length > 0;
    const defaultCategory = ctx?.stationName ? "incorrect_info" : "general";

    this.dialog.setAttribute("aria-labelledby", "modal-heading");
    this.dialog.innerHTML = `
      <div class="modal-head">
        <div class="modal-head-top">
          <h2 id="modal-heading" class="modal-title">Maklum Balas / Feedback</h2>
          <button type="button" class="popup-close" id="modal-close-btn" aria-label="Tutup borang maklum balas">✕</button>
        </div>
        <p class="modal-subtitle">
          Bantu kami perbaiki ketepatan data mall, stesen, dan laluan jalan kaki di Lembah Klang.
        </p>
      </div>
      <div class="modal-body">
        <form id="feedback-form" class="feedback-form" novalidate>
          ${
            ctx?.stationName
              ? `<div class="context-pill">📍 Konteks stesen: <strong>Stesen ${escHtml(ctx.stationName)}</strong></div>`
              : ""
          }

          <div class="form-field">
            <label for="fb-category" class="form-label">Kategori / Category <span aria-hidden="true">*</span></label>
            <select id="fb-category" name="category" class="form-control" required data-autofocus>
              ${FEEDBACK_CATEGORIES.map(
                (c) =>
                  `<option value="${c.value}" ${c.value === defaultCategory ? "selected" : ""}>${escHtml(c.labelMs)} (${escHtml(c.labelEn)})</option>`
              ).join("")}
            </select>
          </div>

          <div class="form-field">
            <div class="form-label-row">
              <label for="fb-description" class="form-label">Penerangan / Description <span aria-hidden="true">*</span></label>
              <span id="fb-char-count" class="char-count">0 / 1000</span>
            </div>
            <textarea id="fb-description" name="description" class="form-control form-textarea"
              rows="4" maxlength="1000" required
              placeholder="Nyatakan nama mall/stesen, maklumat yang kurang tepat, atau cadangan anda..."></textarea>
          </div>

          <div class="form-field">
            <label for="fb-contact" class="form-label">Maklumat hubungan (Pilihan / Optional)</label>
            <input id="fb-contact" name="contact" type="text" maxlength="140" class="form-control"
              placeholder="E-mel atau nama pengguna (tidak wajib)" autocomplete="off" />
            <div class="form-hint">Tidak wajib diisi. Tidak akan dihantar ke Google Analytics.</div>
          </div>

          <!-- Honeypot anti-spam field (hidden from real users) -->
          <div class="hp-field" aria-hidden="true">
            <label for="fb-website">Website</label>
            <input id="fb-website" name="website" type="text" tabindex="-1" autocomplete="off" />
          </div>

          <div class="feedback-mechanism-note">
            ${
              hasEndpoint
                ? `Laporan akan dihantar terus ke saluran maklum balas pemilik laman.`
                : `<strong>Nota telus:</strong> Laman ini dihoskan secara statik di GitHub Pages (tiada pelayan pangkalan data). Klik butang utama untuk membuka borang <strong>GitHub Issue</strong> yang telah dipra-isi, atau klik <strong>Salin Laporan</strong> jika anda tiada akaun GitHub.`
            }
          </div>

          <div id="fb-status" class="fb-status hidden" role="status" aria-live="polite"></div>

          <div class="form-actions">
            <button type="submit" id="fb-submit-btn" class="btn-primary">
              ${hasEndpoint ? "Hantar Maklum Balas" : "Hantar melalui GitHub Issues ↗"}
            </button>
            <button type="button" id="fb-copy-btn" class="btn-secondary">
              Salin Laporan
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
    const hpEl = this.dialog.querySelector<HTMLInputElement>("#fb-website")!;
    const countEl = this.dialog.querySelector<HTMLElement>("#fb-char-count")!;
    const statusEl = this.dialog.querySelector<HTMLElement>("#fb-status")!;
    const submitBtn = this.dialog.querySelector<HTMLButtonElement>("#fb-submit-btn")!;
    const copyBtn = this.dialog.querySelector<HTMLButtonElement>("#fb-copy-btn")!;

    closeBtn?.addEventListener("click", () => this.close());

    descEl.addEventListener("input", () => {
      countEl.textContent = `${descEl.value.length} / 1000`;
    });

    const setStatus = (kind: "success" | "error" | "info", html: string) => {
      statusEl.className = `fb-status fb-status-${kind}`;
      statusEl.innerHTML = html;
      statusEl.classList.remove("hidden");
    };

    const getCategoryMeta = (val: string) =>
      FEEDBACK_CATEGORIES.find((c) => c.value === val) || FEEDBACK_CATEGORIES[FEEDBACK_CATEGORIES.length - 1];

    const buildPlainReport = (catVal: string, desc: string, contact: string): string => {
      const cat = getCategoryMeta(catVal);
      const lines = [
        `Category: ${cat.labelEn} (${cat.labelMs})`,
        ctx?.stationName ? `Station Context: ${ctx.stationName} (${ctx.stationId || ""})` : "",
        `Page: ${CANONICAL_URL}`,
        "",
        "Description:",
        desc,
        contact ? `\nOptional Contact: ${contact}` : "",
      ].filter((x) => x !== "");
      return lines.join("\n");
    };

    const buildGitHubIssueUrl = (catVal: string, desc: string, contact: string): string => {
      const cat = getCategoryMeta(catVal);
      const prefix = ctx?.stationName ? `[${ctx.stationName}] ` : "";
      const title = `${prefix}${cat.labelEn}: ${desc.slice(0, 65).replace(/\s+/g, " ")}${desc.length > 65 ? "…" : ""}`;
      const body = [
        `### Category`,
        `${cat.labelEn} (${cat.labelMs})`,
        ctx?.stationName ? `\n### Station Context\nStesen ${ctx.stationName} (\`${ctx.stationId || ""}\`)` : "",
        `\n### Description`,
        desc,
        contact ? `\n### Optional Contact\n${contact}` : "",
        `\n---`,
        `_Submitted via Klang Valley Malls Map feedback form (${CANONICAL_URL})_`,
      ]
        .filter(Boolean)
        .join("\n");

      const params = new URLSearchParams({
        title,
        body: body.slice(0, 3500),
        labels: cat.ghLabel,
      });
      return `${GITHUB_ISSUES_NEW_URL}?${params.toString()}`;
    };

    const validate = (): { category: string; description: string; contact: string } | null => {
      const category = catEl.value;
      const description = descEl.value.trim();
      const contact = contactEl.value.trim();

      if (description.length < 8) {
        setStatus(
          "error",
          "Sila masukkan penerangan ringkas sekurang-kurangnya 8 aksara. / Please provide at least 8 characters."
        );
        descEl.focus();
        return null;
      }
      return { category, description, contact };
    };

    copyBtn.addEventListener("click", async () => {
      const payload = validate();
      if (!payload) return;
      const report = buildPlainReport(payload.category, payload.description, payload.contact);
      const ok = await copyTextToClipboard(report);
      trackEvent("feedback_submit", {
        category: payload.category,
        method: "copy",
        outcome: ok ? "success" : "failed",
      });
      if (ok) {
        setStatus(
          "success",
          "Teks laporan telah disalin ke papan keratan. Anda boleh tampal dan hantar kepada pemilik laman atau di GitHub Issues."
        );
      } else {
        setStatus(
          "error",
          "Gagal menyalin secara automatik. Sila salin teks dari kotak penerangan secara manual."
        );
      }
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (this.submitting) return;

      const payload = validate();
      if (!payload) return;

      // Honeypot check: silently ignore bots filling hidden field
      if (hpEl.value.trim().length > 0) {
        setStatus("success", "Terima kasih atas maklum balas anda.");
        return;
      }

      // Prevent accidental duplicate submissions within 8 seconds for identical input
      const sig = `${payload.category}::${payload.description}`;
      const now = Date.now();
      if (sig === this.lastSubmitSignature && now - this.lastSubmitTime < 8000) {
        setStatus(
          "info",
          "Laporan yang sama baru sahaja dihantar. Sila tunggu beberapa saat sebelum menghantar semula."
        );
        return;
      }

      this.submitting = true;
      submitBtn.disabled = true;

      try {
        if (FEEDBACK_ENDPOINT) {
          const res = await fetch(FEEDBACK_ENDPOINT, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              category: payload.category,
              description: payload.description,
              contact: payload.contact || undefined,
              station_context: ctx?.stationName || undefined,
              page_url: CANONICAL_URL,
              submitted_at: new Date().toISOString(),
            }),
          });

          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }

          this.lastSubmitSignature = sig;
          this.lastSubmitTime = Date.now();
          trackEvent("feedback_submit", {
            category: payload.category,
            method: "endpoint",
            outcome: "success",
          });
          setStatus(
            "success",
            "Terima kasih! Maklum balas anda telah berjaya dihantar."
          );
          descEl.value = "";
          countEl.textContent = "0 / 1000";
          return;
        }

        // Default transparent mechanism: open pre-filled GitHub Issue
        const issueUrl = buildGitHubIssueUrl(payload.category, payload.description, payload.contact);
        const popup = window.open(issueUrl, "_blank", "noopener,noreferrer");
        this.lastSubmitSignature = sig;
        this.lastSubmitTime = Date.now();

        if (popup) {
          trackEvent("feedback_submit", {
            category: payload.category,
            method: "github_issue",
            outcome: "success",
          });
          setStatus(
            "success",
            `Borang GitHub Issue yang telah dipra-isi dibuka dalam tab baharu. Sila tekan <strong>Submit new issue</strong> di GitHub untuk melengkapkan penghantaran. <a href="${escHtml(issueUrl)}" target="_blank" rel="noopener noreferrer">Buka semula pautan ↗</a>`
          );
        } else {
          trackEvent("feedback_submit", {
            category: payload.category,
            method: "github_issue",
            outcome: "failed",
          });
          setStatus(
            "error",
            `Pelayar menyekat tetingkap pop-up. Sila klik pautan terus ini untuk membuka borang GitHub Issue: <a href="${escHtml(issueUrl)}" target="_blank" rel="noopener noreferrer">Buka GitHub Issue ↗</a> atau klik <strong>Salin Laporan</strong>.`
          );
        }
      } catch {
        const fallbackUrl = buildGitHubIssueUrl(payload.category, payload.description, payload.contact);
        trackEvent("feedback_submit", {
          category: payload.category,
          method: "endpoint",
          outcome: "failed",
        });
        setStatus(
          "error",
          `Penghantaran gagal disebabkan masalah sambungan. Anda boleh cuba semula, salin laporan, atau hantar melalui <a href="${escHtml(fallbackUrl)}" target="_blank" rel="noopener noreferrer">GitHub Issues ↗</a>.`
        );
      } finally {
        this.submitting = false;
        window.setTimeout(() => {
          submitBtn.disabled = false;
        }, 1200);
      }
    });
  }
}
