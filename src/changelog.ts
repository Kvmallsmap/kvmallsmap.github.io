export interface ChangelogRelease {
  version: string;
  date: string;
  titleMs: string;
  titleEn: string;
  itemsMs: string[];
  itemsEn: string[];
}

const SEEN_VERSION_KEY = "kv_malls_seen_version";

/**
 * Centralized bilingual release history shown in the "Terkini / What's New" modal.
 * Prepend each new release at index 0 so the unread indicator triggers automatically.
 */
export const CHANGELOG: ChangelogRelease[] = [
  {
    version: "4.2",
    date: "2026-12-03",
    titleMs: "Peta GPS Tepat, Tukar Stesen Licin & Terkini",
    titleEn: "Precision GPS Rail Tracks, Smooth Station Hop & What's New",
    itemsMs: [
      "Semua 13 laluan tren di Peta GPS dibina semula mengikut selekoh landasan sebenar (ketepatan 2–3m) dengan penyambung pertukaran kemas di Setia Jaya, Sungai Besi, Bandar Tasik Selatan, KL Sentral & semua stesen pertukaran lain.",
      "6 koordinat stesen dibetulkan (Seri Setia, Skypark Terminal, Salak Selatan LRT, KLIA T1/T2 & Sentul KTM) dan nama mall pada Peta GPS disusun automatik tanpa bertindih.",
      "Bug butang tukar stesen (← / →) dibaiki sepenuhnya — kamera kini bergerak tepat ke stesen seterusnya tanpa tersekat di belakang tetingkap popup, serta tiada lagi ralat 'Tamat' akibat cache lama.",
      "Label 'Grab' digantikan sepenuhnya dengan 'Kereta' (EN: 'Car').",
      "Skala jarak dan ikon sumber (i) OpenStreetMap dipindahkan kemas ke atas kanan di bawah bar carian (Mobile) supaya sudut butang zoom/refresh kekal bersih.",
      "Ciri baharu 'Terkini' (What's New) ditambah untuk rekod semua kemas kini akan datang.",
    ],
    itemsEn: [
      "Rebuilt all 13 GPS Map rail lines to follow exact real-world track curves (2–3m precision) with clean interchange connectors at Setia Jaya, Sungai Besi, Bandar Tasik Selatan, KL Sentral & other hubs.",
      "Fixed 6 station GPS locations (Seri Setia, Skypark Terminal, Salak Selatan LRT, KLIA T1/T2 & Sentul KTM) and prevented overlapping mall labels on the GPS Map.",
      "Fixed popup station-hop (← / →) camera tracking so every next station centers smoothly in view above the sheet, and eliminated stale-cache 'End' glitches.",
      "Replaced all 'Grab' references with 'Car' (BM: 'Kereta').",
      "Moved distance scale & compact OpenStreetMap source icon (i) to top-right below the search bar (Mobile) to keep zoom/refresh controls uncluttered.",
      "Added this 'What's New' changelog to track all future updates.",
    ],
  },
  {
    version: "4.0",
    date: "2026-12-02",
    titleMs: "213 Stesen Penuh, Tarik Popup & Tukar Laluan Pertukaran",
    titleEn: "All 213 Stations, Drag-to-Minimize Sheet & Interchange Switcher",
    itemsMs: [
      "Menambah 54 stesen tertinggal (kini 213 stesen penuh) — semua stesen termasuk tanpa mall boleh ditekan & dicari.",
      "Menggantikan butang anak panah kecilkan dengan garisan tarik di tengah popup (tarik bawah/atas atau ketik).",
      "Lencana nombor laluan pada stesen pertukaran kini boleh ditekan untuk menukar arah navigasi MRT/LRT/KTM.",
      "Menyatukan kedudukan butang Zoom (+ / −) & Refresh (⟲) di Peta Transit dan Peta GPS, membuang sorotan biru ketika menekan butang, dan menukar label ke 'Peta Transit'.",
    ],
    itemsEn: [
      "Added 54 remaining stations (213 stations total) — every station including 0-mall stops is clickable and searchable.",
      "Replaced the minimize arrow button with a centered drag handle bar (drag down/up or tap).",
      "Made interchange line badges interactive so you can switch Prev/Next navigation between MRT, LRT & KTM lines.",
      "Unified Zoom (+ / −) & Refresh (⟲) positions across Transit and GPS maps and removed tap highlight flashes.",
    ],
  },
  {
    version: "3.0",
    date: "2026-11-29",
    titleMs: "Penapis ≤1km, Had Jarak 20km & Animasi Ringan",
    titleEn: "≤1km Walk Filter, 20km Radius Filter & Micro-Animations",
    itemsMs: [
      "Menapis keluar mall melebihi 20km dari stesen transit dan mengemas kini jarak jalan kaki kepada ≤1km.",
      "Menambah animasi ringan dan gerakan zum/pan Peta Transit yang lebih licin.",
      "Mempermudah paparan Dasar Privasi tanpa sepanduk atau suis rumit.",
    ],
    itemsEn: [
      "Filtered out malls >20km from transit stations and updated walking distance threshold to ≤1km.",
      "Added lightweight GPU micro-animations and smooth Transit Map pan/zoom motion.",
      "Simplified the Privacy Policy experience without intrusive consent banners.",
    ],
  },
  {
    version: "2.0",
    date: "2026-11-29",
    titleMs: "Dwibahasa BM | EN & Maklum Balas Terus",
    titleEn: "Bilingual BM | EN & Direct Feedback",
    itemsMs: [
      "Sokongan penuh Bahasa Melayu & English dengan suis pantas BM | EN.",
      "Borang maklum balas terus dari laman web tanpa perlu akaun, serta penambahbaikan 6 stesen transit lebih dekat.",
    ],
    itemsEn: [
      "Full Bahasa Melayu & English support with instant BM | EN toggle.",
      "Direct web feedback form requiring no account, plus 6 closer transit station connections.",
    ],
  },
];

export const LATEST_CHANGELOG_VERSION = CHANGELOG[0]?.version ?? "4.2";

export function hasUnreadChangelog(): boolean {
  try {
    return window.localStorage.getItem(SEEN_VERSION_KEY) !== LATEST_CHANGELOG_VERSION;
  } catch {
    return false;
  }
}

export function markChangelogSeen(): void {
  try {
    window.localStorage.setItem(SEEN_VERSION_KEY, LATEST_CHANGELOG_VERSION);
  } catch {
    // Ignore storage errors
  }
}
