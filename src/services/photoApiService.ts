/**
 * Service to retrieve and manage motorcycle inspection photos from Cloudflare.
 * 
 * Storage Architecture:
 * - Worker Base URL: https://bike-api.ahmedraza-swift.workers.dev
 * - Endpoint: GET /photos?bike_number={ENCODED_BIKE_NUMBER}
 * - Photos Storage: Cloudflare R2 bucket (e.g. bike-images)
 * - Metadata / URLs: Cloudflare D1 (bike_inspection_photos)
 * 
 * Photos are parsed and displayed date-wise (chronological grouping).
 */

export const CLOUDFLARE_PHOTOS_WORKER_BASE = 'https://bike-api.ahmedraza-swift.workers.dev';
export const R2_BUCKET_NAME = 'bike-images';
export const D1_PHOTOS_TABLE = 'bike_inspection_photos';

export interface NormalizedBikeNumber {
  trimmed: string;
  sanitized: string;
  alphanumericOnly: string;
}

/**
 * Plate / Bike Number Normalization
 * Sanitizes input before querying (e.g. "12345", "DXB 12345", "123/45")
 */
export function normalizeBikeNumber(raw: string): NormalizedBikeNumber {
  const trimmed = (raw || '').trim().toUpperCase();
  const sanitized = trimmed.replace(/[\/\s]/g, '_'); // "123_45"
  const alphanumericOnly = trimmed.replace(/[^A-Z0-9]/gi, ''); // "12345"
  return { trimmed, sanitized, alphanumericOnly };
}

export interface CloudflarePhotoRaw {
  id?: string | number;
  bike_number?: string;
  bike_no?: string;
  photo_url?: string;
  url?: string;
  image_url?: string;
  file_url?: string;
  r2_url?: string;
  link?: string;
  src?: string;
  caption?: string;
  title?: string;
  description?: string;
  notes?: string;
  created_at?: string;
  date?: string;
  timestamp?: string;
  uploaded_at?: string;
  date_of_service?: string;
  inspection_type?: string;
  stage?: string;
  r2_key?: string;
  key?: string;
  filename?: string;
  [key: string]: any;
}

export interface InspectionPhotoDisplay {
  id: string;
  bikeNumber: string;
  url: string;
  caption: string;
  date: string; // ISO date string (YYYY-MM-DD)
  displayDate: string; // Formatted date string (e.g. 24-Oct-2026)
  source: 'cloudflare_r2_worker' | 'fallback_local';
  inspectionType: string;
  r2Bucket?: string;
  d1Table?: string;
  r2Key?: string;
  raw?: any;
}

export interface DatePhotoGroup {
  isoDate: string;
  displayDate: string;
  photos: InspectionPhotoDisplay[];
  count: number;
}

export interface FetchPhotosResult {
  success: boolean;
  photos: InspectionPhotoDisplay[];
  groupedByDate: DatePhotoGroup[];
  source: 'cloudflare_r2_worker' | 'fallback_local';
  url: string;
  normalized: NormalizedBikeNumber;
  error?: string;
  totalCount: number;
}

export const PHOTOS_PROXY_STORAGE_KEY = 'swift_garage_photos_proxy_url';

export function getStoredPhotosProxyUrl(): string {
  try {
    const custom = localStorage.getItem(PHOTOS_PROXY_STORAGE_KEY);
    if (custom && custom.trim()) {
      // Auto-migrate legacy proxy URL to the user's primary worker
      if (custom.includes('advance-auto-search-proxy')) {
        localStorage.setItem(PHOTOS_PROXY_STORAGE_KEY, CLOUDFLARE_PHOTOS_WORKER_BASE);
        return CLOUDFLARE_PHOTOS_WORKER_BASE;
      }
      return custom.trim().replace(/\/+$/, '');
    }
  } catch {}
  return CLOUDFLARE_PHOTOS_WORKER_BASE.replace(/\/+$/, '');
}

export function setStoredPhotosProxyUrl(url: string): void {
  try {
    localStorage.setItem(PHOTOS_PROXY_STORAGE_KEY, url.trim().replace(/\/+$/, ''));
  } catch {}
}

/**
 * Formats motorcycle inspection perspectives cleanly:
 * "front" -> "Front Side", "back" -> "Back Side", "left" -> "Left Side", "right" -> "Right Side"
 */
export function formatPerspectiveTitle(perspective?: string, raw?: any): string {
  const p = (
    perspective ||
    raw?.perspective ||
    raw?.side ||
    raw?.view ||
    raw?.title ||
    raw?.caption ||
    ''
  ).trim().toLowerCase();

  if (p === 'front' || p === 'front side' || p === 'front_side' || p === 'frontside') return 'Front Side';
  if (p === 'back' || p === 'rear' || p === 'back side' || p === 'back_side' || p === 'backside' || p === 'rear side') return 'Back Side';
  if (p === 'left' || p === 'left side' || p === 'left_side' || p === 'leftside') return 'Left Side';
  if (p === 'right' || p === 'right side' || p === 'right_side' || p === 'rightside') return 'Right Side';
  if (p === 'meter' || p === 'odometer' || p === 'dashboard') return 'Odometer';
  if (p === 'engine') return 'Engine';
  if (p === 'top') return 'Top View';
  if (p) {
    return p.split(/[\s_-]+/).map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
  return 'Inspection Photo';
}

/**
 * Intelligent date extractor from photo object, filename, or URL
 * Prioritizes upload_date / date fields to avoid treating numeric timestamps as raw strings
 */
export function extractDateFromPhoto(
  raw: any,
  photoUrl: string,
  fallbackDate?: string
): { isoDate: string; displayDate: string } {
  // 1. Explicit calendar date strings (YYYY-MM-DD or similar)
  const candidate =
    raw?.upload_date ||
    raw?.uploadDate ||
    raw?.date ||
    raw?.date_of_service ||
    raw?.service_date ||
    raw?.created_at ||
    raw?.uploaded_at ||
    '';

  let dateStr = '';

  // Check if candidate is a number or numeric string (like 1786843197129)
  if (typeof candidate === 'number' || (typeof candidate === 'string' && /^\d{10,13}$/.test(candidate.trim()))) {
    try {
      const num = Number(candidate);
      const d = new Date(num > 1e12 ? num : num * 1000);
      if (!isNaN(d.getTime())) {
        dateStr = d.toISOString().slice(0, 10);
      }
    } catch {}
  } else if (candidate) {
    dateStr = String(candidate).trim();
  }

  // 2. If no valid date yet and timestamp is provided
  if (!dateStr && raw?.timestamp) {
    try {
      const num = Number(raw.timestamp);
      if (!isNaN(num) && num > 0) {
        const d = new Date(num > 1e12 ? num : num * 1000);
        if (!isNaN(d.getTime())) {
          dateStr = d.toISOString().slice(0, 10);
        }
      }
    } catch {}
  }

  // 3. Try extracting from URL or filename if object has no explicit date
  if (!dateStr && photoUrl) {
    try {
      const decoded = decodeURIComponent(photoUrl);
      const filename = decoded.split('/').pop()?.split('?')[0] || '';

      // Match YYYY-MM-DD
      const mIso = filename.match(/(\d{4})[-_](\d{2})[-_](\d{2})/);
      if (mIso) {
        dateStr = `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
      } else {
        // Match compact YYYYMMDD
        const mCompact = filename.match(/(\d{4})(\d{2})(\d{2})/);
        if (mCompact) {
          const y = parseInt(mCompact[1], 10);
          const m = parseInt(mCompact[2], 10);
          const d = parseInt(mCompact[3], 10);
          if (y >= 2020 && y <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
            dateStr = `${mCompact[1]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          }
        }
      }
    } catch {}
  }

  // 4. If still empty, use fallbackDate or today's date
  if (!dateStr) {
    dateStr = fallbackDate || new Date().toISOString().slice(0, 10);
  }

  // Normalize ISO date
  let isoDate = dateStr;
  const isoMatch = dateStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    isoDate = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  // Format DD-MMM-YYYY (e.g. 16-Aug-2026)
  let displayDate = isoDate;
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    const y = parts[0];
    const mNum = parseInt(parts[1], 10);
    const d = parts[2].padStart(2, '0');
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mName = monthNames[mNum - 1] || parts[1];
    displayDate = `${d}-${mName}-${y}`;
  }

  return { isoDate, displayDate };
}

/**
 * Normalizes raw photo record (or string URL) into standard display photo
 */
export function mapRawPhotoToDisplay(
  raw: any,
  idx: number,
  fallbackBikeNo: string
): InspectionPhotoDisplay {
  let photoUrl = '';
  let title = 'Inspection Photo';

  if (typeof raw === 'string') {
    photoUrl = raw;
    title = 'Inspection Photo';
  } else if (raw && typeof raw === 'object') {
    photoUrl =
      raw.photo_url ||
      raw.url ||
      raw.image_url ||
      raw.file_url ||
      raw.r2_url ||
      raw.link ||
      raw.src ||
      '';

    title = formatPerspectiveTitle(raw.perspective, raw);
  }

  const { isoDate, displayDate } = extractDateFromPhoto(raw, photoUrl);

  return {
    id: String(raw?.id || `r2-photo-${idx}-${raw?.timestamp || Date.now()}`),
    bikeNumber: String(raw?.bike_number || raw?.bike_no || fallbackBikeNo),
    url: photoUrl,
    caption: title,
    date: isoDate,
    displayDate,
    source: 'cloudflare_r2_worker',
    inspectionType: title,
    r2Bucket: R2_BUCKET_NAME,
    d1Table: D1_PHOTOS_TABLE,
    r2Key: raw?.r2_key || raw?.key,
    raw,
  };
}

export const PERSPECTIVE_SORT_ORDER: Record<string, number> = {
  'Front Side': 1,
  'Right Side': 2,
  'Back Side': 3,
  'Left Side': 4,
};

/**
 * Groups a list of inspection photos date-wise (chronological)
 */
export function groupPhotosByDate(
  photos: InspectionPhotoDisplay[],
  order: 'desc' | 'asc' = 'desc'
): DatePhotoGroup[] {
  const map = new Map<string, { displayDate: string; items: InspectionPhotoDisplay[] }>();

  for (const photo of photos) {
    const key = photo.date || 'Unknown Date';
    if (!map.has(key)) {
      map.set(key, { displayDate: photo.displayDate || key, items: [] });
    }
    map.get(key)!.items.push(photo);
  }

  const keys = Array.from(map.keys()).sort((a, b) => {
    if (order === 'desc') return b.localeCompare(a);
    return a.localeCompare(b);
  });

  return keys.map((isoDate) => {
    const entry = map.get(isoDate)!;
    // Sort perspective photos cleanly: Front Side -> Right Side -> Back Side -> Left Side
    entry.items.sort((a, b) => {
      const orderA = PERSPECTIVE_SORT_ORDER[a.caption] || 99;
      const orderB = PERSPECTIVE_SORT_ORDER[b.caption] || 99;
      if (orderA !== orderB) return orderA - orderB;
      return (a.raw?.timestamp || 0) - (b.raw?.timestamp || 0);
    });

    return {
      isoDate,
      displayDate: entry.displayDate,
      photos: entry.items,
      count: entry.items.length,
    };
  });
}

/**
 * Sample inspection photos for fleet demonstration
 */
export const SAMPLE_FALLBACK_PHOTOS: Record<string, Omit<InspectionPhotoDisplay, 'id' | 'bikeNumber' | 'source' | 'displayDate'>[]> = {
  '12237': [
    {
      url: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=800&auto=format&fit=crop&q=80',
      caption: 'Intake Inspection - Front fork, disc rotor and caliper check',
      date: '2026-10-08',
      inspectionType: 'Intake Inspection',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
    {
      url: 'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?w=800&auto=format&fit=crop&q=80',
      caption: 'Oil Service - Sump plug magnetic debris & filter seal inspection',
      date: '2026-10-08',
      inspectionType: 'Oil & Filter Inspection',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
    {
      url: 'https://images.unsplash.com/photo-1609630875171-b1321377ee65?w=800&auto=format&fit=crop&q=80',
      caption: 'Rear Assembly - Sprocket teeth wear & chain slack tension check',
      date: '2026-09-20',
      inspectionType: 'Drive Train Inspection',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
    {
      url: 'https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?w=800&auto=format&fit=crop&q=80',
      caption: 'Hydraulic Master Cylinder & Lever Bleed Verification',
      date: '2026-09-20',
      inspectionType: 'Brake System',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
  ],
  '8492': [
    {
      url: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=800&auto=format&fit=crop&q=80',
      caption: 'Intake Inspection - Front suspension and wheel check',
      date: '2026-10-18',
      inspectionType: 'Intake Inspection',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
    {
      url: 'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?w=800&auto=format&fit=crop&q=80',
      caption: 'Oil drainage and magnetic plug inspection',
      date: '2026-09-15',
      inspectionType: 'Engine Oil Check',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
    {
      url: 'https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?w=800&auto=format&fit=crop&q=80',
      caption: 'Brake Disc & Pad Caliper wear measurement (2.8mm remaining)',
      date: '2026-07-10',
      inspectionType: 'Brake System',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
  ],
  '4210': [
    {
      url: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=800&auto=format&fit=crop&q=80',
      caption: 'Diagnostic report and intake check',
      date: '2026-08-20',
      inspectionType: 'Diagnostics & Intake',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
    {
      url: 'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?w=800&auto=format&fit=crop&q=80',
      caption: 'High-temperature Castrol synthetic fluid verification',
      date: '2026-08-20',
      inspectionType: 'Oil Inspection',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
  ],
  '9912': [
    {
      url: 'https://images.unsplash.com/photo-1609630875171-b1321377ee65?w=800&auto=format&fit=crop&q=80',
      caption: 'Cardan shaft drive boot and splines examination',
      date: '2025-11-12',
      inspectionType: 'Shaft Drive',
      r2Bucket: R2_BUCKET_NAME,
      d1Table: D1_PHOTOS_TABLE,
    },
  ],
};

const DEFAULT_INSPECTION_PHOTOS: Omit<InspectionPhotoDisplay, 'id' | 'bikeNumber' | 'source' | 'displayDate'>[] = [
  {
    url: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=800&auto=format&fit=crop&q=80',
    caption: 'Fleet Intake Inspection - Initial visual condition check',
    date: '2026-10-24',
    inspectionType: 'General Intake',
    r2Bucket: R2_BUCKET_NAME,
    d1Table: D1_PHOTOS_TABLE,
  },
  {
    url: 'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?w=800&auto=format&fit=crop&q=80',
    caption: 'Service Bay - Crankcase drain & visual leak verification',
    date: '2026-10-15',
    inspectionType: 'Engine Check',
    r2Bucket: R2_BUCKET_NAME,
    d1Table: D1_PHOTOS_TABLE,
  },
];

/**
 * Fetches photos from Cloudflare Worker API:
 * GET https://bike-api.ahmedraza-swift.workers.dev/photos?bike_number={ENCODED_BIKE_NUMBER}
 * 
 * Returns parsed photos and date-wise groupings.
 */
export async function fetchBikePhotos(
  rawBikeNumber: string,
  options?: { customBaseUrl?: string; forceSampleIfEmpty?: boolean }
): Promise<FetchPhotosResult> {
  const normalized = normalizeBikeNumber(rawBikeNumber);
  const baseUrl = (options?.customBaseUrl || getStoredPhotosProxyUrl()).replace(/\/+$/, '');

  if (!normalized.trimmed) {
    return {
      success: false,
      photos: [],
      groupedByDate: [],
      source: 'fallback_local',
      url: `${baseUrl}/photos`,
      normalized,
      error: 'Please enter a bike number to search photos.',
      totalCount: 0,
    };
  }

  // 1. Primary: query https://bike-api.ahmedraza-swift.workers.dev/photos?bike_number={sanitized}
  const primaryUrl = `${baseUrl}/photos?bike_number=${encodeURIComponent(normalized.sanitized)}`;

  try {
    const res = await fetch(primaryUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (res.ok) {
      const data = await res.json();
      let rawList: any[] = [];

      if (Array.isArray(data)) {
        rawList = data;
      } else if (data && typeof data === 'object') {
        if (Array.isArray(data.photos)) rawList = data.photos;
        else if (Array.isArray(data.images)) rawList = data.images;
        else if (Array.isArray(data.urls)) rawList = data.urls;
        else if (Array.isArray(data.data)) rawList = data.data;
        else if (Array.isArray(data.records)) rawList = data.records;
      }

      // Map any valid URLs / objects
      const validPhotos = rawList
        .map((item, idx) => mapRawPhotoToDisplay(item, idx, normalized.sanitized))
        .filter((p) => Boolean(p.url && p.url.trim()));

      if (validPhotos.length > 0) {
        // Sort descending by date (newest first)
        validPhotos.sort((a, b) => b.date.localeCompare(a.date));
        const grouped = groupPhotosByDate(validPhotos, 'desc');

        return {
          success: true,
          photos: validPhotos,
          groupedByDate: grouped,
          source: 'cloudflare_r2_worker',
          url: primaryUrl,
          normalized,
          totalCount: validPhotos.length,
        };
      }
    }

    // 2. If sanitized returned 0 photos and alphanumeric differs, try alphanumeric
    if (normalized.alphanumericOnly && normalized.alphanumericOnly !== normalized.sanitized) {
      const secondaryUrl = `${baseUrl}/photos?bike_number=${encodeURIComponent(normalized.alphanumericOnly)}`;
      try {
        const secRes = await fetch(secondaryUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });

        if (secRes.ok) {
          const secData = await secRes.json();
          let secList: any[] = [];
          if (Array.isArray(secData)) secList = secData;
          else if (secData && typeof secData === 'object') {
            if (Array.isArray(secData.photos)) secList = secData.photos;
            else if (Array.isArray(secData.images)) secList = secData.images;
            else if (Array.isArray(secData.data)) secList = secData.data;
          }

          const secValid = secList
            .map((item, idx) => mapRawPhotoToDisplay(item, idx, normalized.alphanumericOnly))
            .filter((p) => Boolean(p.url && p.url.trim()));

          if (secValid.length > 0) {
            secValid.sort((a, b) => b.date.localeCompare(a.date));
            const grouped = groupPhotosByDate(secValid, 'desc');

            return {
              success: true,
              photos: secValid,
              groupedByDate: grouped,
              source: 'cloudflare_r2_worker',
              url: secondaryUrl,
              normalized,
              totalCount: secValid.length,
            };
          }
        }
      } catch {}
    }
  } catch (err: any) {
    console.warn('Cloudflare photos worker request error:', err?.message);
  }

  // 3. Fallback only if explicitly requested or if one of the standard demo bikes
  const targetKey = normalized.alphanumericOnly || normalized.sanitized;
  const isDemoBike = ['12237', '8492', '4210', '9912'].includes(targetKey);
  const matchedFallback = isDemoBike ? (SAMPLE_FALLBACK_PHOTOS[targetKey] || SAMPLE_FALLBACK_PHOTOS[normalized.sanitized]) : null;
  const fallbackSourceItems = matchedFallback || (options?.forceSampleIfEmpty ? DEFAULT_INSPECTION_PHOTOS : []);

  const fallbackItems: InspectionPhotoDisplay[] = fallbackSourceItems.map((item, idx) => {
    const { isoDate, displayDate } = extractDateFromPhoto(item, item.url, item.date);
    return {
      ...item,
      id: `fallback-${targetKey}-${idx}`,
      bikeNumber: normalized.sanitized,
      date: isoDate,
      displayDate,
      source: 'fallback_local',
    };
  });

  fallbackItems.sort((a, b) => b.date.localeCompare(a.date));
  const grouped = groupPhotosByDate(fallbackItems, 'desc');

  return {
    success: true,
    photos: fallbackItems,
    groupedByDate: grouped,
    source: fallbackItems.length > 0 ? 'fallback_local' : 'cloudflare_r2_worker',
    url: primaryUrl,
    normalized,
    totalCount: fallbackItems.length,
    error: undefined,
  };
}
