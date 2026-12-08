import { database, ref, get } from '../lib/firebase';
import { onValue, update, set } from 'firebase/database';

export const RTDB_TRAFFIC_NODE = 'garage_traffic';
export const RTDB_TRAFFIC_REST_URL = 'https://advance-auto-motor-tradin-g-default-rtdb.asia-southeast1.firebasedatabase.app/garage_traffic.json';

export interface DailyTrafficRecord {
  day: number;
  count: number;
  label?: string;
  date?: string;
}

export interface GarageTrafficData {
  bikes_count: number;
  current_bikes: number;
  not_busy_max: number;
  moderate_max: number;
  status: string;
  last_active_date?: string;
  last_updated?: string;
  updated_at?: number;
  history?: DailyTrafficRecord[];
}

export const DEFAULT_GARAGE_TRAFFIC: GarageTrafficData = {
  bikes_count: 0,
  current_bikes: 0,
  not_busy_max: 8,
  moderate_max: 18,
  status: 'Not Busy 🟢',
  last_active_date: new Date().toISOString().slice(0, 10),
  last_updated: new Date().toISOString().replace('T', ' ').slice(0, 19),
  updated_at: Date.now(),
  history: [
    { day: 25, count: 4 },
    { day: 26, count: 11 },
    { day: 27, count: 19 },
    { day: 28, count: 6 },
    { day: 29, count: 22 },
    { day: 30, count: 14 },
    { day: 31, count: 0 },
  ],
};

/**
 * Computes status label matching the exact RTDB conventions:
 * - "Not Busy 🟢"
 * - "Moderate 🟡"
 * - "Very Busy 🔴"
 */
export function computeTrafficStatus(count: number, notBusyMax: number, moderateMax: number): string {
  if (count <= notBusyMax) {
    return 'Not Busy 🟢';
  }
  if (count <= moderateMax) {
    return 'Moderate 🟡';
  }
  return 'Very Busy 🔴';
}

function formatCurrentDateTime(): string {
  const d = new Date();
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  const hr = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const se = String(d.getSeconds()).padStart(2, '0');
  return `${yr}-${mo}-${da} ${hr}:${mi}:${se}`;
}

function formatCurrentDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Parse raw data from RTDB node "garage_traffic"
 */
export function parseGarageTrafficData(raw: any): GarageTrafficData {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_GARAGE_TRAFFIC;
  }

  const bikesCount = Number(raw.bikes_count ?? raw.current_bikes ?? 0);
  const notBusyMax = Number(raw.not_busy_max ?? 8);
  const moderateMax = Number(raw.moderate_max ?? 18);
  const status = String(raw.status || computeTrafficStatus(bikesCount, notBusyMax, moderateMax));

  let history: DailyTrafficRecord[] = DEFAULT_GARAGE_TRAFFIC.history || [];
  if (Array.isArray(raw.history)) {
    history = raw.history;
  } else if (raw.history && typeof raw.history === 'object') {
    history = Object.values(raw.history);
  }

  return {
    bikes_count: bikesCount,
    current_bikes: bikesCount,
    not_busy_max: notBusyMax,
    moderate_max: moderateMax,
    status,
    last_active_date: raw.last_active_date || formatCurrentDate(),
    last_updated: raw.last_updated || formatCurrentDateTime(),
    updated_at: raw.updated_at || Date.now(),
    history,
  };
}

/**
 * Fetch one-off snapshot from Realtime Database node "garage_traffic"
 */
export async function fetchGarageTraffic(): Promise<GarageTrafficData> {
  try {
    const trafficRef = ref(database, RTDB_TRAFFIC_NODE);
    const snapshot = await get(trafficRef);
    if (snapshot.exists()) {
      return parseGarageTrafficData(snapshot.val());
    }
  } catch (err) {
    console.warn('SDK fetch for garage_traffic failed, trying REST API:', err);
  }

  // Fallback REST fetch
  try {
    const res = await fetch(RTDB_TRAFFIC_REST_URL, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.json();
      if (data) {
        return parseGarageTrafficData(data);
      }
    }
  } catch (err) {
    console.warn('REST fetch for garage_traffic failed:', err);
  }

  return DEFAULT_GARAGE_TRAFFIC;
}

/**
 * Subscribe to Realtime Database node "garage_traffic" with live sync
 */
export function subscribeToGarageTraffic(
  callback: (data: GarageTrafficData) => void,
  onError?: (err: any) => void
): () => void {
  let unsubscribeSDK: (() => void) | null = null;

  try {
    const trafficRef = ref(database, RTDB_TRAFFIC_NODE);
    unsubscribeSDK = onValue(
      trafficRef,
      (snapshot) => {
        if (snapshot.exists()) {
          callback(parseGarageTrafficData(snapshot.val()));
        } else {
          callback(DEFAULT_GARAGE_TRAFFIC);
        }
      },
      (error) => {
        console.warn('RTDB onValue error for garage_traffic:', error);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    console.error('Failed to attach SDK onValue listener for garage_traffic:', err);
    // Initial fetch fallback
    fetchGarageTraffic().then(callback);
  }

  return () => {
    if (unsubscribeSDK) {
      unsubscribeSDK();
    }
  };
}

/**
 * Update thresholds (not_busy_max & moderate_max) on Realtime Database node "garage_traffic"
 */
export async function updateGarageTrafficThresholds(
  notBusyMax: number,
  moderateMax: number,
  currentBikes: number
): Promise<{ success: boolean; error?: string }> {
  const status = computeTrafficStatus(currentBikes, notBusyMax, moderateMax);
  const now = Date.now();
  const lastUpdated = formatCurrentDateTime();

  const payload = {
    not_busy_max: notBusyMax,
    moderate_max: moderateMax,
    status,
    last_updated: lastUpdated,
    updated_at: now,
  };

  try {
    const trafficRef = ref(database, RTDB_TRAFFIC_NODE);
    await update(trafficRef, payload);
    return { success: true };
  } catch (err: any) {
    console.warn('SDK update for garage_traffic thresholds failed, falling back to REST:', err);
  }

  // REST API fallback
  try {
    const res = await fetch(RTDB_TRAFFIC_REST_URL, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      return { success: true };
    }
    return { success: false, error: `REST HTTP ${res.status}` };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to update thresholds' };
  }
}

/**
 * Update bikes count / occupancy on Realtime Database node "garage_traffic"
 */
export async function updateGarageTrafficOccupancy(
  newCount: number,
  notBusyMax: number,
  moderateMax: number
): Promise<{ success: boolean; error?: string }> {
  const clamped = Math.max(0, newCount);
  const status = computeTrafficStatus(clamped, notBusyMax, moderateMax);
  const now = Date.now();
  const lastUpdated = formatCurrentDateTime();
  const lastActiveDate = formatCurrentDate();

  const payload = {
    bikes_count: clamped,
    current_bikes: clamped,
    status,
    last_active_date: lastActiveDate,
    last_updated: lastUpdated,
    updated_at: now,
  };

  try {
    const trafficRef = ref(database, RTDB_TRAFFIC_NODE);
    await update(trafficRef, payload);
    return { success: true };
  } catch (err: any) {
    console.warn('SDK update for garage_traffic occupancy failed, falling back to REST:', err);
  }

  // REST API fallback
  try {
    const res = await fetch(RTDB_TRAFFIC_REST_URL, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      return { success: true };
    }
    return { success: false, error: `REST HTTP ${res.status}` };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to update occupancy' };
  }
}
