/**
 * Service to connect directly to Cloudflare Worker API for motorcycle records.
 * Base URL: https://bike-api.ahmedraza-swift.workers.dev
 */

export const CLOUDFLARE_API_BASE = 'https://bike-api.ahmedraza-swift.workers.dev';

export interface CloudflareHistoryRecord {
  id?: string | number;
  bike_number?: string;
  service_year?: number | string;
  date_of_service?: string;
  kilometer?: number | string;
  next_service?: number | string;
  remarks?: string;
  sheet_row?: number;
  date?: string;
  odometer?: number | string;
  km?: number | string;
  oil_brand?: string;
  oilBrand?: string;
  brand?: string;
  oil_filter?: string;
  filter?: string;
  mechanic?: string;
  technician?: string;
  cost?: number | string;
  price?: number | string;
  charge?: number | string;
  notes?: string;
  description?: string;
  invoice_no?: string;
  status?: string;
  created_at?: string;
  [key: string]: any;
}

export interface BikeApiResponse {
  history: CloudflareHistoryRecord[];
  error?: string;
  bike_number?: string;
  year?: string | number;
  category?: string;
}

/**
 * Fetch service history for a bike number from the Cloudflare Worker API.
 * 
 * @param bikeNumber The bike registration/plate/id number
 * @param year The service year (e.g. 2025 or 2026)
 * @param tabId Current service tab (e.g. 'oil_change', 'without_parts', etc.)
 */
import { normalizeBikeNumber } from './photoApiService';
export { normalizeBikeNumber };

export async function fetchBikeHistory(
  bikeNumber: string,
  year: number,
  tabId: string = 'oil_change'
): Promise<{
  success: boolean;
  history: CloudflareHistoryRecord[];
  categoryQueried: string;
  error?: string;
  url: string;
}> {
  const { sanitized, trimmed } = normalizeBikeNumber(bikeNumber);
  const cleanNumber = sanitized || trimmed;
  if (!cleanNumber) {
    return {
      success: false,
      history: [],
      categoryQueried: '',
      error: 'Please enter a bike number to search.',
      url: CLOUDFLARE_API_BASE,
    };
  }

  // Map service type tabs to Cloudflare categories as instructed:
  // - Oil Change -> engine_oil
  // - Without Parts -> bikes_visit
  // - With Parts -> exported_reports
  // - Tyre -> tire_change_record
  let categoryParam = 'engine_oil';
  if (tabId === 'oil_change') {
    categoryParam = 'engine_oil';
  } else if (tabId === 'without_parts') {
    categoryParam = 'bikes_visit';
  } else if (tabId === 'with_parts') {
    categoryParam = 'exported_reports';
  } else if (tabId === 'tyre') {
    categoryParam = 'tire_change_record';
  } else if (tabId === 'visit_history') {
    categoryParam = 'bikes_visit';
  } else {
    categoryParam = tabId;
  }

  const queryParams = new URLSearchParams({
    bike_number: cleanNumber,
    category: categoryParam,
    year: year.toString(),
    service_year: year.toString(),
  });

  const fullUrl = `${CLOUDFLARE_API_BASE}?${queryParams.toString()}`;

  try {
    const res = await fetch(fullUrl, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!res.ok) {
      const errText = await res.text();
      return {
        success: false,
        history: [],
        categoryQueried: categoryParam,
        error: `Cloudflare API error (${res.status}): ${errText || res.statusText}`,
        url: fullUrl,
      };
    }

    const data = (await res.json()) as BikeApiResponse;

    if (data.error) {
      return {
        success: false,
        history: [],
        categoryQueried: categoryParam,
        error: data.error,
        url: fullUrl,
      };
    }

    return {
      success: true,
      history: Array.isArray(data.history) ? data.history : [],
      categoryQueried: categoryParam,
      url: fullUrl,
    };
  } catch (err: any) {
    return {
      success: false,
      history: [],
      categoryQueried: categoryParam,
      error: err?.message || 'Network error communicating with Cloudflare API',
      url: fullUrl,
    };
  }
}
