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

function fmtThreshold(m: number): string {
  return m >= 1000 && m % 1000 === 0 ? `${m / 1000}km` : `${m}m`;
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
  footerWhatsNew: string;
  footerFeedback: string;
  footerShare: string;
  whatsNewTitle: string;
  whatsNewSubtitle: string;
  whatsNewLatestBadge: string;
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
  miniCountLabel: (n: number) => string;
  switchLineAria: (lineName: string) => string;
  switchLineHint: string;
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
  carSubNote: (min: number) => string;
  carOrWalkSubNote: (carMin: number, walkMin: number) => string;
  busSubNote: (busMin: number, carMin: number) => string;
  busWord: string;
  carWord: string;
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
  walkFilter: (m) => `Jalan Kaki (≤${fmtThreshold(m)})`,
  walkFilterTitle: (m) => `Serlahkan stesen dengan mall jarak jalan kaki ≤${fmtThreshold(m)}`,
  nearMe: "Stesen Terdekat",
  nearMeBusy: "Mencari GPS…",
  nearMeTitle: "Gunakan GPS peranti untuk cari stesen terdekat (koordinat kekal pada peranti)",
  installApp: "Pasang App",
  installAppTitle: "Pasang sebagai aplikasi ke skrin utama (boleh guna luar talian)",
  offlineBadge: "Luar talian · Peta Transit sedia",
  tabTransitMap: "Peta Transit",
  tabGpsMap: "Peta GPS",
  geoLoading: "Memuatkan Peta GPS…",
  themeTitle: "Tukar tema cerah / gelap",
  zoomIn: "Zum masuk",
  zoomOut: "Zum keluar",
  zoomReset: "Set semula paparan peta",
  hintHtml: "Tekan mana-mana <strong>stesen pada peta</strong> untuk lihat mall terdekat",
  footerInfo: "Info",
  footerWhatsNew: "Terkini",
  footerFeedback: "Maklum Balas",
  footerShare: "Kongsi",
  whatsNewTitle: "Kemas Kini Terkini",
  whatsNewSubtitle: "Rekod penambahbaikan dan pembetulan terkini Klang Valley Malls Map.",
  whatsNewLatestBadge: "Terbaharu",
  walkGroupHeading: (m, n) => `Jalan Kaki (anggaran ≤${fmtThreshold(m)}) · ${n}`,
  farGroupHeading: (m, n) => `Bas / Kereta (> ${fmtThreshold(m)}) · ${n}`,
  nearbyCount: (n) => (n > 0 ? `${n} mall terdekat` : "Tiada mall berhampiran"),
  formerly: (alias) => `dulu ${alias}`,
  lineLabel: (codes) => `Laluan ${codes}`,
  walkOnlyEmpty: (m, total) =>
    `Tiada mall jarak jalan kaki (≤${fmtThreshold(m)}) di sini. Matikan penapis <strong>Jalan Kaki</strong> untuk melihat ${total} mall dengan bas/kereta.`,
  noDirectMallEmpty: "Tiada mall berhampiran dengan stesen ini.",
  popupDisclaimer: "Anggaran jarak (OSM) · Akses pejalan kaki sebenar mungkin berbeza.",
  reportIssue: "Laporkan ralat",
  minimizePopup: "Tarik ke bawah untuk kecilkan tetingkap",
  expandPopup: "Tarik ke atas untuk buka senarai mall",
  closePopup: "Tutup",
  miniCountLabel: (n) => (n > 0 ? `${n} mall` : "0 mall"),
  switchLineAria: (lineName) => `Tukar arah navigasi ke ${lineName}`,
  switchLineHint: "Tekan nombor laluan di atas untuk tukar arah tren",
  hopEnd: "Tamat",
  hopPrevTitle: (name) => `Sebelum: ${name}`,
  hopNextTitle: (name) => `Seterusnya: ${name}`,
  gpsBadge: (dist) => `📍 Berhampiran GPS anda (~${dist})`,
  dirLinkTitle: (station, mall) => `Buka arah Google Maps dari ${station} ke ${mall}`,
  tooltipSummary: (total, walk) =>
    `${total} mall terdekat${walk > 0 ? ` (${walk} jalan kaki)` : ""}`,
  tooltipNoMalls: "Tiada mall berhampiran",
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
    "Anda sedang luar talian. Jubin jalan Peta GPS perlukan internet — Peta Transit boleh diguna luar talian.",
  geoLoadError:
    "Peta GPS tidak dapat dimuatkan (mungkin luar talian). Peta Transit masih berfungsi penuh.",
  dataLoadError: "Gagal memuatkan data peta. Sila semak sambungan internet dan muat semula.",
  reloadBtn: "Muat semula",
  offlineToast: "Tiada sambungan internet. Peta Transit & senarai mall masih berfungsi luar talian.",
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
  carSubNote: (min) => `~${min} min kereta`,
  carOrWalkSubNote: (carMin, walkMin) => `~${carMin} min kereta · atau ~${walkMin} min jalan`,
  busSubNote: (busMin, carMin) => `~${busMin} min bas · ~${carMin} min kereta`,
  busWord: "Bas",
  carWord: "Kereta",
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
  walkFilter: (m) => `Walk (≤${fmtThreshold(m)})`,
  walkFilterTitle: (m) => `Highlight stations with malls within ~${fmtThreshold(m)} walking distance`,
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
  footerWhatsNew: "What's New",
  footerFeedback: "Feedback",
  footerShare: "Share",
  whatsNewTitle: "What's New",
  whatsNewSubtitle: "Recent improvements and bug fixes for Klang Valley Malls Map.",
  whatsNewLatestBadge: "Latest",
  walkGroupHeading: (m, n) => `Walking (est. ≤${fmtThreshold(m)}) · ${n}`,
  farGroupHeading: (m, n) => `Bus / Car (> ${fmtThreshold(m)}) · ${n}`,
  nearbyCount: (n) => (n > 0 ? `${n} nearby ${n === 1 ? "mall" : "malls"}` : "No nearby malls"),
  formerly: (alias) => `formerly ${alias}`,
  lineLabel: (codes) => `Line ${codes}`,
  walkOnlyEmpty: (m, total) =>
    `No malls within walking distance (≤${fmtThreshold(m)}) here. Turn off the <strong>Walk</strong> filter to view ${total} mall(s) via bus/car.`,
  noDirectMallEmpty: "No malls near this station.",
  popupDisclaimer: "Estimated distance (OSM) · Actual pedestrian access may vary.",
  reportIssue: "Report issue",
  minimizePopup: "Drag down to minimize popup",
  expandPopup: "Drag up to expand mall list",
  closePopup: "Close",
  miniCountLabel: (n) => (n > 0 ? `${n} ${n === 1 ? "mall" : "malls"}` : "0 malls"),
  switchLineAria: (lineName) => `Switch station navigation to ${lineName}`,
  switchLineHint: "Tap a line badge above to switch rail lines",
  hopEnd: "End",
  hopPrevTitle: (name) => `Previous: ${name}`,
  hopNextTitle: (name) => `Next: ${name}`,
  gpsBadge: (dist) => `📍 Near your GPS (~${dist})`,
  dirLinkTitle: (station, mall) => `Open Google Maps directions from ${station} to ${mall}`,
  tooltipSummary: (total, walk) =>
    `${total} nearby ${total === 1 ? "mall" : "malls"}${walk > 0 ? ` (${walk} walkable)` : ""}`,
  tooltipNoMalls: "No nearby malls",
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
  carSubNote: (min) => `~${min} min by car`,
  carOrWalkSubNote: (carMin, walkMin) => `~${carMin} min by car · or ~${walkMin} min walk`,
  busSubNote: (busMin, carMin) => `~${busMin} min bus · ~${carMin} min by car`,
  busWord: "Bus",
  carWord: "Car",
  closeNotif: "Close notification",
};

export const I18N: Record<Lang, Messages> = { ms: MS, en: EN };

export function msg(): Messages {
  return I18N[currentLang];
}
