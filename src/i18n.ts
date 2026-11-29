export type Lang = "ms" | "en";

const LANG_STORAGE_KEY = "kv_malls_lang";
const listeners = new Set<(lang: Lang) => void>();

let currentLang: Lang = readSavedLang();

function readSavedLang(): Lang {
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "ms" || saved === "en") return saved;
  } catch {
    // Ignore storage errors
  }
  return "ms";
}

export function getLang(): Lang {
  return currentLang;
}

export function setLang(lang: Lang): void {
  if (currentLang === lang) return;
  currentLang = lang;
  document.documentElement.lang = lang;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors
  }
  for (const fn of listeners) {
    try {
      fn(lang);
    } catch {
      // Isolate listener errors
    }
  }
}

export function initLang(): Lang {
  currentLang = readSavedLang();
  document.documentElement.lang = currentLang;
  return currentLang;
}

export function onLangChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export interface Messages {
  searchPlaceholder: string;
  searchLabel: string;
  clearSearch: string;
  searchEmptyTitle: string;
  searchEmptyHintHtml: string;
  searchEmptyReset: string;
  groupStations: (n: number) => string;
  groupMalls: (n: number) => string;
  kindStation: string;
  kindMall: string;
  walkFilter: (m: number) => string;
  walkFilterTitle: (m: number) => string;
  nearMe: string;
  nearMeBusy: string;
  nearMeTitle: string;
  installApp: string;
  installAppTitle: string;
  offlineBadge: string;
  tabTransitMap: string;
  tabGpsMap: string;
  geoLoading: string;
  themeTitle: string;
  zoomIn: string;
  zoomOut: string;
  zoomReset: string;
  hintHtml: string;
  footerInfo: string;
  footerFeedback: string;
  footerShare: string;
  consentHtml: string;
  consentPolicyLink: string;
  consentReject: string;
  consentAccept: string;
  consentSavedAccept: string;
  consentSavedReject: string;
  walkGroupHeading: (m: number, n: number) => string;
  farGroupHeading: (m: number, n: number) => string;
  nearbyCount: (n: number) => string;
  formerly: (alias: string) => string;
  lineLabel: (codes: string) => string;
  walkOnlyEmpty: (m: number, total: number) => string;
  noDirectMallEmpty: string;
  popupDisclaimer: string;
  reportIssue: string;
  minimizePopup: string;
  expandPopup: string;
  closePopup: string;
  showMallsBtn: (n: number) => string;
  hopEnd: string;
  hopPrevTitle: (name: string) => string;
  hopNextTitle: (name: string) => string;
  gpsBadge: (dist: string) => string;
  dirLinkTitle: (station: string, mall: string) => string;
  tooltipSummary: (total: number, walk: number) => string;
  tooltipNoMalls: string;
  gpsUnsupported: string;
  gpsRequesting: string;
  gpsOutsideKv: (dist: string, station: string) => string;
  gpsFound: (station: string, dist: string) => string;
  gpsDenied: string;
  gpsTimeout: string;
  gpsUnavailable: string;
  geoOfflineWarn: string;
  geoLoadError: string;
  dataLoadError: string;
  reloadBtn: string;
  offlineToast: string;
  onlineToast: string;
  pwaUpdateToast: string;
  pwaUpdateBtn: string;
  shareTitle: string;
  shareText: string;
  shareSuccess: string;
  shareCopied: string;
  shareManual: (url: string) => string;
  walkBadge: (min: number) => string;
  walkSubNote: (extra: string) => string;
  walkOrBus: (bus: string) => string;
  walkMapLabel: (dist: string, min: number) => string;
  grabSubNote: (min: number) => string;
  grabOrWalkSubNote: (grabMin: number, walkMin: number) => string;
  busSubNote: (busMin: number, grabMin: number) => string;
  busWord: string;
  closeNotif: string;
}

const MS: Messages = {
  searchPlaceholder: "Cari stesen atau mall (cth. AEON, Ombak KLCC, 1 Utama)...",
  searchLabel: "Cari stesen transit atau pusat beli-belah",
  clearSearch: "Padam carian",
  searchEmptyTitle: "Tiada stesen atau mall sepadan.",
  searchEmptyHintHtml:
    "Cuba cari <strong>KLCC</strong>, <strong>AEON</strong>, <strong>1 Utama</strong>, <strong>TRX</strong>, atau nama stesen LRT/MRT.",
  searchEmptyReset: "Padam carian",
  groupStations: (n) => `Stesen (${n})`,
  groupMalls: (n) => `Mall (${n})`,
  kindStation: "Stesen",
  kindMall: "Mall",
  walkFilter: (m) => `Jalan Kaki (≤${m}m)`,
  walkFilterTitle: (m) => `Serlahkan stesen dengan mall jarak jalan kaki ≤${m}m`,
  nearMe: "Stesen Terdekat",
  nearMeBusy: "Mencari GPS…",
  nearMeTitle: "Gunakan GPS peranti untuk cari stesen terdekat (koordinat kekal pada peranti)",
  installApp: "Pasang App",
  installAppTitle: "Pasang sebagai aplikasi ke skrin utama (boleh guna luar talian)",
  offlineBadge: "Luar talian · Peta Rasmi sedia",
  tabTransitMap: "Peta Rasmi",
  tabGpsMap: "Peta GPS",
  geoLoading: "Memuatkan Peta GPS…",
  themeTitle: "Tukar tema cerah / gelap",
  zoomIn: "Zum masuk",
  zoomOut: "Zum keluar",
  zoomReset: "Set semula paparan peta",
  hintHtml: "Tekan mana-mana <strong>stesen pada peta</strong> untuk lihat mall terdekat",
  footerInfo: "Info",
  footerFeedback: "Maklum Balas",
  footerShare: "Kongsi",
  consentHtml:
    "<strong>Analitik Privasi:</strong> Kami guna Google Analytics 4 (selepas persetujuan sahaja) untuk menambah baik peta. Koordinat GPS &amp; teks carian anda <strong>tidak</strong> dihantar.",
  consentPolicyLink: "Info &amp; Privasi",
  consentReject: "Tolak",
  consentAccept: "Terima Analitik",
  consentSavedAccept: "Pilihan analitik disimpan (Diterima).",
  consentSavedReject: "Analitik dimatikan. Laman berfungsi seperti biasa.",
  walkGroupHeading: (m, n) => `Jalan Kaki (anggaran ≤${m}m) · ${n}`,
  farGroupHeading: (m, n) => `Bas / Grab (> ${m}m) · ${n}`,
  nearbyCount: (n) => `${n} mall terdekat`,
  formerly: (alias) => `dulu ${alias}`,
  lineLabel: (codes) => `Laluan ${codes}`,
  walkOnlyEmpty: (m, total) =>
    `Tiada mall jarak jalan kaki (≤${m}m) di sini. Matikan penapis <strong>Jalan Kaki</strong> untuk melihat ${total} mall dengan bas/Grab.`,
  noDirectMallEmpty: "Tiada mall tersenarai terus di sini. Anggaran mall paling hampir mengikut GPS:",
  popupDisclaimer: "Anggaran jarak (OSM) · Akses pejalan kaki sebenar mungkin berbeza.",
  reportIssue: "Laporkan ralat",
  minimizePopup: "Kecilkan tetingkap untuk lihat peta penuh",
  expandPopup: "Buka senarai mall",
  closePopup: "Tutup",
  showMallsBtn: (n) => (n > 0 ? `Lihat ${n} mall ↑` : "Buka ↑"),
  hopEnd: "Tamat",
  hopPrevTitle: (name) => `Sebelum: ${name}`,
  hopNextTitle: (name) => `Seterusnya: ${name}`,
  gpsBadge: (dist) => `📍 Berhampiran GPS anda (~${dist})`,
  dirLinkTitle: (station, mall) => `Buka arah Google Maps dari ${station} ke ${mall}`,
  tooltipSummary: (total, walk) =>
    `${total} mall terdekat${walk > 0 ? ` (${walk} jalan kaki)` : ""}`,
  tooltipNoMalls: "Tiada mall tersenarai",
  gpsUnsupported:
    "Pelayar ini tidak menyokong GPS. Sila guna carian atau tekan mana-mana stesen pada peta.",
  gpsRequesting: "Meminta kebenaran lokasi untuk mencari stesen terdekat…",
  gpsOutsideKv: (dist, station) =>
    `Lokasi GPS anda di luar Lembah Klang (~${dist} dari ${station}).`,
  gpsFound: (station, dist) => `Stesen terdekat dari GPS anda: ${station} (~${dist}).`,
  gpsDenied: "Akses lokasi ditolak. Sila pilih stesen secara manual pada peta atau guna carian.",
  gpsTimeout: "Permintaan GPS tamat masa. Cuba semula atau pilih stesen secara manual.",
  gpsUnavailable: "Lokasi GPS tidak dapat dikesan buat masa ini. Sila pilih stesen secara manual.",
  geoOfflineWarn:
    "Anda sedang luar talian. Jubin jalan Peta GPS perlukan internet — Peta Rasmi boleh diguna luar talian.",
  geoLoadError:
    "Peta GPS tidak dapat dimuatkan (mungkin luar talian). Peta Rasmi masih berfungsi penuh.",
  dataLoadError: "Gagal memuatkan data peta. Sila semak sambungan internet dan muat semula.",
  reloadBtn: "Muat semula",
  offlineToast: "Tiada sambungan internet. Peta Rasmi & senarai mall masih berfungsi luar talian.",
  onlineToast: "Sambungan internet pulih semula.",
  pwaUpdateToast: "Versi baharu Klang Valley Malls Map tersedia.",
  pwaUpdateBtn: "Kemas kini",
  shareTitle: "Klang Valley Malls Map — Peta Mall Berhampiran Stesen Transit",
  shareText:
    "Cari pusat beli-belah berhampiran stesen LRT, MRT, KTM, ERL, Monorel & BRT di Lembah Klang beserta anggaran jarak jalan kaki.",
  shareSuccess: "Pautan peta berjaya dikongsi!",
  shareCopied: "Pautan disalin ke papan keratan!",
  shareManual: (url) => `Salin pautan ini secara manual: ${url}`,
  walkBadge: (min) => `~${min} min jalan`,
  walkSubNote: (extra) => `Jalan kaki${extra}`,
  walkOrBus: (bus) => ` · atau ${bus}`,
  walkMapLabel: (dist, min) => `Jalan ${dist} · ~${min} min`,
  grabSubNote: (min) => `~${min} min Grab`,
  grabOrWalkSubNote: (grabMin, walkMin) => `~${grabMin} min Grab · atau ~${walkMin} min jalan`,
  busSubNote: (busMin, grabMin) => `~${busMin} min bas · ~${grabMin} min Grab`,
  busWord: "Bas",
  closeNotif: "Tutup notifikasi",
};

const EN: Messages = {
  searchPlaceholder: "Search station or mall (e.g. AEON, Ombak KLCC, 1 Utama)...",
  searchLabel: "Search transit stations or shopping malls",
  clearSearch: "Clear search",
  searchEmptyTitle: "No matching station or mall found.",
  searchEmptyHintHtml:
    "Try searching <strong>KLCC</strong>, <strong>AEON</strong>, <strong>1 Utama</strong>, <strong>TRX</strong>, or an LRT/MRT station name.",
  searchEmptyReset: "Clear search",
  groupStations: (n) => `Stations (${n})`,
  groupMalls: (n) => `Malls (${n})`,
  kindStation: "Station",
  kindMall: "Mall",
  walkFilter: (m) => `Walk (≤${m}m)`,
  walkFilterTitle: (m) => `Highlight stations with malls within ~${m}m walking distance`,
  nearMe: "Nearest Station",
  nearMeBusy: "Locating…",
  nearMeTitle: "Use device GPS to find your nearest station (coordinates stay on your device)",
  installApp: "Install App",
  installAppTitle: "Install as an app to your home screen (Transit Map works offline)",
  offlineBadge: "Offline · Transit Map ready",
  tabTransitMap: "Transit Map",
  tabGpsMap: "GPS Map",
  geoLoading: "Loading GPS Map…",
  themeTitle: "Toggle light / dark theme",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  zoomReset: "Reset map view",
  hintHtml: "Tap any <strong>station on the map</strong> to view nearby malls",
  footerInfo: "Info",
  footerFeedback: "Feedback",
  footerShare: "Share",
  consentHtml:
    "<strong>Privacy Analytics:</strong> We use Google Analytics 4 (only with your consent) to improve the map. Your GPS coordinates &amp; search text are <strong>never</strong> sent.",
  consentPolicyLink: "Info &amp; Privacy",
  consentReject: "Reject",
  consentAccept: "Accept Analytics",
  consentSavedAccept: "Analytics preference saved (Accepted).",
  consentSavedReject: "Analytics disabled. The site works normally.",
  walkGroupHeading: (m, n) => `Walking (est. ≤${m}m) · ${n}`,
  farGroupHeading: (m, n) => `Bus / Grab (> ${m}m) · ${n}`,
  nearbyCount: (n) => `${n} nearby ${n === 1 ? "mall" : "malls"}`,
  formerly: (alias) => `formerly ${alias}`,
  lineLabel: (codes) => `Line ${codes}`,
  walkOnlyEmpty: (m, total) =>
    `No malls within walking distance (≤${m}m) here. Turn off the <strong>Walk</strong> filter to view ${total} mall(s) via bus/Grab.`,
  noDirectMallEmpty: "No directly listed malls here. Closest malls by GPS estimate:",
  popupDisclaimer: "Estimated distance (OSM) · Actual pedestrian access may vary.",
  reportIssue: "Report issue",
  minimizePopup: "Minimize popup to view full map",
  expandPopup: "Expand mall list",
  closePopup: "Close",
  showMallsBtn: (n) => (n > 0 ? `Show ${n} ${n === 1 ? "mall" : "malls"} ↑` : "Expand ↑"),
  hopEnd: "End",
  hopPrevTitle: (name) => `Previous: ${name}`,
  hopNextTitle: (name) => `Next: ${name}`,
  gpsBadge: (dist) => `📍 Near your GPS (~${dist})`,
  dirLinkTitle: (station, mall) => `Open Google Maps directions from ${station} to ${mall}`,
  tooltipSummary: (total, walk) =>
    `${total} nearby ${total === 1 ? "mall" : "malls"}${walk > 0 ? ` (${walk} walkable)` : ""}`,
  tooltipNoMalls: "No malls listed",
  gpsUnsupported:
    "This browser does not support GPS. Please use search or tap any station on the map.",
  gpsRequesting: "Requesting location permission to find your nearest station…",
  gpsOutsideKv: (dist, station) =>
    `Your GPS location is outside Klang Valley (~${dist} from ${station}).`,
  gpsFound: (station, dist) => `Nearest station to your GPS: ${station} (~${dist}).`,
  gpsDenied: "Location access denied. Please pick a station manually on the map or use search.",
  gpsTimeout: "GPS request timed out. Please try again or pick a station manually.",
  gpsUnavailable: "GPS location is currently unavailable. Please pick a station manually.",
  geoOfflineWarn:
    "You are offline. GPS Map street tiles require internet — Transit Map works fully offline.",
  geoLoadError:
    "Could not load GPS Map (possibly offline). Transit Map remains fully available.",
  dataLoadError: "Failed to load transit data. Please check your connection and reload.",
  reloadBtn: "Reload",
  offlineToast: "No internet connection. Transit Map & mall lists remain available offline.",
  onlineToast: "Back online.",
  pwaUpdateToast: "A new version of Klang Valley Malls Map is available.",
  pwaUpdateBtn: "Update",
  shareTitle: "Klang Valley Malls Map — Shopping Malls Near Public Transport",
  shareText:
    "Discover shopping malls near LRT, MRT, KTM, ERL, Monorail & BRT stations across Klang Valley with estimated walking distances.",
  shareSuccess: "Map link shared!",
  shareCopied: "Link copied to clipboard!",
  shareManual: (url) => `Copy this link manually: ${url}`,
  walkBadge: (min) => `~${min} min walk`,
  walkSubNote: (extra) => `Walk${extra}`,
  walkOrBus: (bus) => ` · or ${bus}`,
  walkMapLabel: (dist, min) => `Walk ${dist} · ~${min} min`,
  grabSubNote: (min) => `~${min} min Grab`,
  grabOrWalkSubNote: (grabMin, walkMin) => `~${grabMin} min Grab · or ~${walkMin} min walk`,
  busSubNote: (busMin, grabMin) => `~${busMin} min bus · ~${grabMin} min Grab`,
  busWord: "Bus",
  closeNotif: "Close notification",
};

export const I18N: Record<Lang, Messages> = { ms: MS, en: EN };

export function msg(): Messages {
  return I18N[currentLang];
}
