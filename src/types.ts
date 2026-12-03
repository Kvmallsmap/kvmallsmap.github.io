import { msg } from "./i18n";

export type AccessMode = "walk" | "feeder_bus" | "trunk_bus" | "shuttle" | "grab_drt";
export type MallCategory = "mall" | "hypermarket" | "attraction" | "hub";
export type AccessBucket = "walk" | "bus" | "grab";

/**
 * Walking-distance threshold (1000m / 1km estimated footpath distance, ~12–13 min walk).
 * All UI filters and group headings display this exact threshold (≤1km).
 */
export const WALK_THRESHOLD_M = 1000;

export interface TransitLine {
  id: string;
  code: string;
  name_ms: string;
  name_en: string;
  operator: string;
  color_hex: string;
  status: "operational" | "upcoming";
}

export interface Station {
  id: string;
  name: string;
  alias_2025: string | null;
  line_codes: string[];
  is_interchange: boolean;
  has_park_and_ride: boolean;
  is_airport: boolean;
  hd_xy: [number, number];
  plain_xy: [number, number];
  plain_norm: [number, number];
  lat: number;
  lng: number;
  geo_source?: string;
}

export interface Mall {
  id: string;
  name: string;
  brand_chain: string | null;
  category: MallCategory;
  district: string;
  hd_xy: [number, number];
  plain_xy: [number, number];
  plain_norm: [number, number];
  lat: number;
  lng: number;
  address?: string;
  geo_source?: string;
  google_maps_url?: string;
  google_maps_search: string;
}

export interface StationMallLink {
  id: string;
  station_id: string;
  station_name: string;
  mall_id: string;
  mall_name: string;
  access_mode: AccessMode;
  route_codes: string[];
  notes: string;
  est_distance_m?: number;
  walk_distance_m?: number | null;
  drive_distance_m?: number | null;
  est_walk_minutes?: number | null;
  est_grab_minutes?: number | null;
  est_bus_minutes?: number | null;
}

export interface TransitMallsDataset {
  meta: {
    title: string;
    last_updated?: string;
    hd_size: [number, number];
    plain_size: [number, number];
    counts: Record<string, unknown>;
    geocoding?: Record<string, number>;
    routing?: Record<string, unknown>;
    data_sources?: string[];
    accuracy_note?: string;
  };
  lines: TransitLine[];
  stations: Station[];
  malls: Mall[];
  station_mall_links: StationMallLink[];
}

export interface AppState {
  viewMode: "rapidkl" | "geo";
  theme: "light" | "dark";
  walkOnly: boolean;
  selectedStationId: string | null;
  activeLineCode: string | null;
  highlightMallId: string | null;
  popupMinimized: boolean;
  /** Actual GPS location from navigator.geolocation — never fabricated. */
  userLoc: { lat: number; lng: number } | null;
  /** Station matched via actual GPS lookup (distinguishes GPS vs manual selection). */
  gpsMatchedStationId: string | null;
  /** Estimated straight-line distance (m) from actual GPS location to gpsMatchedStationId. */
  gpsDistanceM: number | null;
}

export interface AccessClassification {
  bucket: AccessBucket;
  color: string;
  dash: string;
  shortBadge: string;
  subNote: string;
  mapLabel: string;
  displayDistM?: number;
  travelMode: "walking" | "transit" | "driving";
}

export const BUCKET_COLOR: Record<AccessBucket, string> = {
  walk: "#059669",
  bus: "#2563eb",
  grab: "#d97706",
};

export function fmtDist(m?: number | null): string {
  if (m == null) return "";
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

function formatBusCodes(codes: string[]): string {
  const busWord = msg().busWord;
  if (!codes.length) return busWord;
  const shown = codes.slice(0, 2);
  const first = shown[0];
  const needsPrefix = !/^(GOKL|Free|Go |Shuttle|Bas |Bus |KLGCC)/i.test(first);
  const joined = shown.join(" / ") + (codes.length > 2 ? ` +${codes.length - 2}` : "");
  return needsPrefix ? `${busWord} ${joined}` : joined;
}

export function classifyLink(link: StationMallLink): AccessClassification {
  const t = msg();
  const walkDist = link.walk_distance_m ?? link.est_distance_m ?? 9999;
  const driveDist = link.drive_distance_m ?? link.est_distance_m ?? 9999;
  const carMin = link.est_grab_minutes ?? Math.max(3, Math.round(driveDist / 420));
  const busMin = link.est_bus_minutes ?? Math.max(carMin + 3, Math.round(carMin * 1.4 + 2));

  if (link.access_mode === "grab_drt") {
    const hasDrt = link.route_codes.some((c) => c.toUpperCase().includes("DRT"));
    const badge = hasDrt ? `${t.carWord} / DRT` : t.carWord;
    return {
      bucket: "grab",
      color: BUCKET_COLOR.grab,
      dash: "5,3",
      shortBadge: badge,
      subNote: t.carSubNote(carMin),
      mapLabel: `${badge} · ~${carMin} min`,
      displayDistM: driveDist,
      travelMode: "driving",
    };
  }

  if (walkDist <= WALK_THRESHOLD_M) {
    const walkMin = link.est_walk_minutes ?? Math.max(1, Math.round(walkDist / 78));
    const busExtra = link.route_codes.length ? t.walkOrBus(formatBusCodes(link.route_codes)) : "";
    return {
      bucket: "walk",
      color: BUCKET_COLOR.walk,
      dash: "",
      shortBadge: t.walkBadge(walkMin),
      subNote: t.walkSubNote(busExtra),
      mapLabel: t.walkMapLabel(fmtDist(walkDist), walkMin),
      displayDistM: walkDist,
      travelMode: "walking",
    };
  }

  if (
    link.access_mode === "shuttle" ||
    link.access_mode === "feeder_bus" ||
    link.access_mode === "trunk_bus" ||
    link.route_codes.length > 0
  ) {
    const isShuttle = link.access_mode === "shuttle";
    const badge = isShuttle
      ? link.route_codes.length
        ? link.route_codes.join(" / ")
        : "Shuttle"
      : formatBusCodes(link.route_codes);
    return {
      bucket: "bus",
      color: BUCKET_COLOR.bus,
      dash: "5,3",
      shortBadge: badge,
      subNote: t.busSubNote(busMin, carMin),
      mapLabel: `${badge} · ~${busMin} min`,
      displayDistM: driveDist,
      travelMode: "transit",
    };
  }

  const walkMin = link.est_walk_minutes ?? Math.max(10, Math.round(walkDist / 78));
  return {
    bucket: "grab",
    color: BUCKET_COLOR.grab,
    dash: "4,3",
    shortBadge: t.carWord,
    subNote: walkDist <= 1050 ? t.carOrWalkSubNote(carMin, walkMin) : t.carSubNote(carMin),
    mapLabel: `${t.carWord} · ~${carMin} min`,
    displayDistM: driveDist,
    travelMode: "driving",
  };
}

/** Ordered station names per transit line (complete 213-station RapidKL V2 network). */
export const LINE_SEQS: Record<string, string[]> = {
  "1": ["Batu Caves","Taman Wahyu","Kampung Batu","Batu Kentonmen","Sentul (KTM)","Putra","Bank Negara","Kuala Lumpur","KL Sentral","Mid Valley","Seputeh","Salak Selatan (KTM)","Bandar Tasik Selatan","Serdang","Kajang","Kajang 2","UKM","Bangi","Batang Benar","Nilai","Labu","Tiroi","Seremban","Senawang","Sungai Gadut","Rembau","Pulau Sebang"],
  "2": ["Tanjung Malim","Kuala Kubu Bharu","Rasa","Batang Kali","Serendah","Rawang","Kuang","Sungai Buloh","Kepong Sentral","Kepong","Segambut","Putra","Bank Negara","Kuala Lumpur","KL Sentral","Abdullah Hukum","Angkasapuri","Pantai Dalam","Petaling","Jalan Templer","Kampung Dato Harun","Seri Setia","Setia Jaya","Subang Jaya","Batu Tiga","Shah Alam","Padang Jawa","Bukit Badak","Klang","Teluk Pulai","Teluk Gadong","Kampung Raja Uda","Jalan Kastam","Pelabuhan Klang"],
  "3": ["Sentul Timur","Sentul","Titiwangsa","PWTC","Sultan Ismail","Bandaraya","Masjid Jamek","Plaza Rakyat","Hang Tuah","Pudu","Chan Sow Lin","Miharja","Maluri","Pandan Jaya","Pandan Indah","Cempaka","Cahaya","Ampang"],
  "4": ["Sentul Timur","Sentul","Titiwangsa","PWTC","Sultan Ismail","Bandaraya","Masjid Jamek","Plaza Rakyat","Hang Tuah","Pudu","Chan Sow Lin","Cheras","Salak Selatan","Bandar Tun Razak","Bandar Tasik Selatan","Sungai Besi","Bukit Jalil","Sri Petaling","Awan Besar","Muhibbah","Alam Sutera","Kinrara BK 5","IOI Puchong Jaya","Pusat Bandar Puchong","Taman Perindustrian Puchong","Bandar Puteri","Puchong Perdana","Puchong Prima","Putra Heights"],
  "5": ["Gombak","Taman Melati","Wangsa Maju","Sri Rampai","Setiawangsa","Jelatek","Dato' Keramat","Damai","Ampang Park","KLCC","Kampung Baru","Dang Wangi","Masjid Jamek","Pasar Seni","KL Sentral","Bangsar","Abdullah Hukum","Kerinchi","Universiti","Taman Jaya","Asia Jaya","Taman Paramount","Taman Bahagia","Kelana Jaya","Lembah Subang","Ara Damansara","Glenmarie","Subang Jaya","SS 15","SS 18","USJ 7","Taipan","Wawasan","USJ 21","Alam Megah","Subang Alam","Putra Heights"],
  "6": ["KL Sentral","KLIA T1","KLIA T2"],
  "7": ["KL Sentral","Bandar Tasik Selatan","Putrajaya Sentral","Salak Tinggi","KLIA T1","KLIA T2"],
  "8": ["KL Sentral","Tun Sambanthan","Maharajalela","Hang Tuah","Imbi","Bukit Bintang","Raja Chulan","Bukit Nanas","Medan Tuanku","Chow Kit","Titiwangsa"],
  "9": ["Kwasa Damansara","Kwasa Sentral","Kota Damansara","Surian","Mutiara Damansara","Bandar Utama","Taman Tun Dr Ismail","Phileo Damansara","Pusat Bandar Damansara","Semantan","Muzium Negara","Pasar Seni","Merdeka","Bukit Bintang","Tun Razak Exchange (TRX)","Cochrane","Maluri","Taman Pertama","Taman Midah","Taman Mutiara","Taman Connaught","Taman Suntex","Sri Raya","Bandar Tun Hussein Onn","Batu 11 Cheras","Bukit Dukung","Sungai Jernih","Stadium Kajang","Kajang"],
  "10": ["KL Sentral","Subang Jaya","Skypark Terminal"],
  "11": ["Bandar Utama","Kayu Ara","BU 11 (Bandar Utama 11)","Damansara Idaman","Subang","Glenmarie 2","Kerjaya","Stadium Shah Alam","Dato' Menteri","UiTM Shah Alam","Seksyen 7 Shah Alam","Bandar Baru Klang","Pasar Klang","Jalan Meru","Jambatan Kota","Taman Selatan","Seri Andalas","Klang Jaya","Bandar Bukit Tinggi","Johan Setia"],
  "12": ["Kwasa Damansara","Kampung Selamat","Sungai Buloh","Damansara Damai","Sri Damansara Barat","Sri Damansara Sentral","Sri Damansara Timur","Metro Prima","Kepong Baru","Jinjang","Sri Delima","Kampung Batu","Kentonmen","Jalan Ipoh","Sentul Barat","Titiwangsa","Hospital Kuala Lumpur","Raja Uda","Ampang Park","Persiaran KLCC","Conlay","Tun Razak Exchange (TRX)","Chan Sow Lin","Kuchai","Taman Naga Emas","Sungai Besi","Serdang Raya Utara","Serdang Raya Selatan","Serdang Jaya","UPM","Taman Equine","Putra Permai","16 Sierra","Cyberjaya Utara","Cyberjaya City Centre","Putrajaya Sentral"],
  "B1": ["Setia Jaya","Mentari","Sunway Lagoon","SunMed","SunU-Monash","South Quay - USJ 1","USJ 7"],
};
