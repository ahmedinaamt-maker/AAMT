import { firestore } from '../lib/firebase';
import { doc, getDoc, runTransaction } from 'firebase/firestore';

export const FIRESTORE_DASHBOARD_STATS_COLLECTION = 'dashboard_stats';
export const TODAY_STATS_DOC_ID = 'today_stats';
export const ROLLING_30_DAYS_DOC_ID = 'rolling_30_days';
export const DASHBOARD_STATS_CACHE_KEY = 'dashboard_stats_cache';

const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000; // Fixed Qatar Standard Time (UTC+3)
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export interface BikeReadyTodayEntry {
  bikeNumber: string;
  readyAtMillis: number;
  enteredAtMillis: number;
}

export interface TodayServicedStats {
  date: string;
  completedCount: number;
  totalTurnaroundMs: number;
  bikesReadyToday: BikeReadyTodayEntry[];
}

export interface RollingDailyBucket {
  completedCount: number;
  totalTurnaroundMs: number;
}

export interface Rolling30DayAvgResult {
  avgTurnaroundMinutes: number | null;
  totalCompletedCount: number;
  formattedAvg: string;
  lastProcessedDate: string;
  fromCache: boolean;
}

interface DashboardStatsLocalCache {
  cachedDate: string; // Qatar yyyy-MM-dd
  avgTurnaroundMinutes: number | null;
  totalCompletedCount: number;
  lastProcessedDate: string;
}

/**
 * Fixed Qatar Standard Time (UTC+3) date key in "yyyy-MM-dd" format.
 */
export function getQatarDateKey(input: number | Date = Date.now()): string {
  const millis = input instanceof Date ? input.getTime() : input;
  const qatarShifted = new Date(millis + QATAR_UTC_OFFSET_MS);
  const year = qatarShifted.getUTCFullYear();
  const month = String(qatarShifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(qatarShifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Yesterday's date key in fixed Qatar Standard Time (UTC+3) ("yyyy-MM-dd").
 */
export function getQatarYesterdayKey(nowMillis: number = Date.now()): string {
  return getQatarDateKey(nowMillis - ONE_DAY_MS);
}

/**
 * Date key arithmetic helper on "yyyy-MM-dd" strings.
 */
export function addDaysToQatarDateKey(dateKey: string, deltaDays: number): string {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateKey;
  const [, yStr, mStr, dStr] = match;
  const utcMs = Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)) + deltaDays * ONE_DAY_MS;
  const shifted = new Date(utcMs);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Format an epoch millisecond timestamp as fixed Qatar Standard Time (UTC+3), e.g. "04:25 PM".
 */
export function formatQatarTimeFromMillis(millis?: number): string {
  if (!millis || !isFinite(millis) || millis <= 0) return '--';
  const qatarShifted = new Date(millis + QATAR_UTC_OFFSET_MS);
  const hours24 = qatarShifted.getUTCHours();
  const minutes = String(qatarShifted.getUTCMinutes()).padStart(2, '0');
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = String(hours24 % 12 || 12).padStart(2, '0');
  return `${hours12}:${minutes} ${period}`;
}

/**
 * Format average turnaround minutes for the AVG TURNAROUND card ("--", "42 mins", or "1h 15m").
 */
export function formatTurnaroundDuration(
  avgMinutes: number | null | undefined,
  totalCompletedCount: number
): string {
  if (!totalCompletedCount || totalCompletedCount <= 0 || avgMinutes === null || avgMinutes === undefined || isNaN(avgMinutes)) {
    return '--';
  }
  const rounded = Math.max(0, Math.round(avgMinutes));
  if (rounded < 60) {
    return rounded === 1 ? '1 min' : `${rounded} mins`;
  }
  const hrs = Math.floor(rounded / 60);
  const remMins = rounded % 60;
  return `${hrs}h ${remMins}m`;
}

function readLocalDashboardStatsCache(todayKey: string): Rolling30DayAvgResult | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(DASHBOARD_STATS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardStatsLocalCache;
    if (!parsed || parsed.cachedDate !== todayKey) return null;

    const totalCompletedCount = Number(parsed.totalCompletedCount) || 0;
    const avgTurnaroundMinutes =
      totalCompletedCount > 0 && typeof parsed.avgTurnaroundMinutes === 'number'
        ? parsed.avgTurnaroundMinutes
        : null;

    return {
      avgTurnaroundMinutes,
      totalCompletedCount,
      formattedAvg: formatTurnaroundDuration(avgTurnaroundMinutes, totalCompletedCount),
      lastProcessedDate: parsed.lastProcessedDate || '',
      fromCache: true,
    };
  } catch {
    return null;
  }
}

function writeLocalDashboardStatsCache(cache: DashboardStatsLocalCache): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(DASHBOARD_STATS_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore localStorage quota/availability errors
  }
}

function computeRollingWindowStats(
  buckets: Record<string, RollingDailyBucket>,
  todayKey: string
): {
  prunedBuckets: Record<string, RollingDailyBucket>;
  totalCompletedCount: number;
  totalTurnaroundMs: number;
  avgTurnaroundMinutes: number | null;
} {
  const cutoffDateKey = addDaysToQatarDateKey(todayKey, -30);
  const prunedBuckets: Record<string, RollingDailyBucket> = {};
  let totalCompletedCount = 0;
  let totalTurnaroundMs = 0;

  Object.entries(buckets || {}).forEach(([dateKey, rawBucket]) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
    if (dateKey < cutoffDateKey || dateKey >= todayKey) return;
    if (!rawBucket || typeof rawBucket !== 'object') return;

    const completedCount = Math.max(0, Number(rawBucket.completedCount) || 0);
    const bucketTurnaroundMs = Math.max(0, Number(rawBucket.totalTurnaroundMs) || 0);
    prunedBuckets[dateKey] = {
      completedCount,
      totalTurnaroundMs: bucketTurnaroundMs,
    };
    totalCompletedCount += completedCount;
    totalTurnaroundMs += bucketTurnaroundMs;
  });

  const avgTurnaroundMinutes =
    totalCompletedCount > 0 ? Math.round(totalTurnaroundMs / totalCompletedCount / 60000) : null;

  return {
    prunedBuckets,
    totalCompletedCount,
    totalTurnaroundMs,
    avgTurnaroundMinutes,
  };
}

/**
 * 1. Atomic Firestore transaction called whenever staff mark a bike Ready for pickup
 * (in_progress -> ready_for_pickup). Updates `dashboard_stats/today_stats`.
 */
export async function recordBikeReadyInTodayStats(params: {
  bikeNumber: string;
  readyAtMillis: number;
  enteredAtMillis: number;
}): Promise<void> {
  const cleanBikeNo = String(params.bikeNumber || '').replace(/^#/, '').trim();
  if (!cleanBikeNo) return;

  const readyAtMillis = Number(params.readyAtMillis) || Date.now();
  const enteredAtMillis = Number(params.enteredAtMillis) || readyAtMillis;
  const turnaroundMs = Math.max(0, readyAtMillis - enteredAtMillis);
  const today = getQatarDateKey(readyAtMillis);

  const todayStatsRef = doc(firestore, FIRESTORE_DASHBOARD_STATS_COLLECTION, TODAY_STATS_DOC_ID);

  await runTransaction(firestore, async (transaction) => {
    const snap = await transaction.get(todayStatsRef);
    const bikeEntry: BikeReadyTodayEntry = {
      bikeNumber: cleanBikeNo,
      readyAtMillis,
      enteredAtMillis,
    };

    if (snap.exists() && snap.data()?.date === today) {
      const data = snap.data();
      const prevCount = Math.max(0, Number(data.completedCount) || 0);
      const prevTurnaroundMs = Math.max(0, Number(data.totalTurnaroundMs) || 0);
      const prevBikes: BikeReadyTodayEntry[] = Array.isArray(data.bikesReadyToday)
        ? data.bikesReadyToday
        : [];

      transaction.set(todayStatsRef, {
        date: today,
        completedCount: prevCount + 1,
        totalTurnaroundMs: prevTurnaroundMs + turnaroundMs,
        bikesReadyToday: [...prevBikes, bikeEntry],
      });
    } else {
      transaction.set(todayStatsRef, {
        date: today,
        completedCount: 1,
        totalTurnaroundMs: turnaroundMs,
        bikesReadyToday: [bikeEntry],
      });
    }
  });
}

/**
 * 2. Click-to-load on-demand reader for SERVICED TODAY popup.
 * Performs exactly 1 single `.get()` (`getDoc`) read on `dashboard_stats/today_stats`.
 */
export async function fetchTodayServicedStatsOnDemand(): Promise<TodayServicedStats> {
  const today = getQatarDateKey(Date.now());
  const todayStatsRef = doc(firestore, FIRESTORE_DASHBOARD_STATS_COLLECTION, TODAY_STATS_DOC_ID);
  const snap = await getDoc(todayStatsRef);

  if (!snap.exists()) {
    return {
      date: today,
      completedCount: 0,
      totalTurnaroundMs: 0,
      bikesReadyToday: [],
    };
  }

  const data = snap.data();
  if (!data || data.date !== today) {
    return {
      date: today,
      completedCount: 0,
      totalTurnaroundMs: 0,
      bikesReadyToday: [],
    };
  }

  const rawBikes = Array.isArray(data.bikesReadyToday) ? data.bikesReadyToday : [];
  const parsedBikes: BikeReadyTodayEntry[] = rawBikes
    .filter((b: any) => b && typeof b === 'object')
    .map((b: any) => ({
      bikeNumber: String(b.bikeNumber || '').replace(/^#/, '').trim(),
      readyAtMillis: Number(b.readyAtMillis) || 0,
      enteredAtMillis: Number(b.enteredAtMillis) || 0,
    }))
    .filter((b) => Boolean(b.bikeNumber))
    .sort((a, b) => {
      const diff = (b.readyAtMillis || 0) - (a.readyAtMillis || 0);
      if (diff !== 0) return diff;
      return a.bikeNumber.localeCompare(b.bikeNumber);
    });

  return {
    date: today,
    completedCount: Math.max(0, Number(data.completedCount ?? parsedBikes.length) || 0),
    totalTurnaroundMs: Math.max(0, Number(data.totalTurnaroundMs) || 0),
    bikesReadyToday: parsedBikes,
  };
}

/**
 * 3. Daily-cached 30-day rolling average reader & midnight rollover manager.
 * - Reads local `dashboard_stats_cache` first (0 Firestore reads if cachedDate === today).
 * - Fetches `dashboard_stats/rolling_30_days` only once per Qatar day on first open.
 * - If `lastProcessedDate < yesterday` (UTC+3), executes a single `runTransaction`
 *   to archive `dashboard_stats/today_stats` into `dailyBuckets[statsDate]`, prune > 30 days,
 *   recalculate the rolling average, and persist back to `dashboard_stats/rolling_30_days`.
 */
export async function loadManagementRolling30DayAvgIfNeeded(): Promise<Rolling30DayAvgResult> {
  const nowMillis = Date.now();
  const today = getQatarDateKey(nowMillis);
  const yesterday = getQatarYesterdayKey(nowMillis);

  // Step 1: Check local device cache for today (0 Firestore reads)
  const cached = readLocalDashboardStatsCache(today);
  if (cached) {
    return cached;
  }

  // Step 2: Single `.get()` read on dashboard_stats/rolling_30_days
  const rollingRef = doc(firestore, FIRESTORE_DASHBOARD_STATS_COLLECTION, ROLLING_30_DAYS_DOC_ID);
  const todayStatsRef = doc(firestore, FIRESTORE_DASHBOARD_STATS_COLLECTION, TODAY_STATS_DOC_ID);

  const rollingSnap = await getDoc(rollingRef);
  const rollingData = rollingSnap.exists() ? rollingSnap.data() : null;
  const lastProcessedDate = typeof rollingData?.lastProcessedDate === 'string'
    ? rollingData.lastProcessedDate
    : '';

  // Step 3: Trigger Midnight Rollover Transaction if lastProcessedDate < yesterday (Qatar UTC+3)
  let rolloverAttemptedAndFailed = false;
  if (!lastProcessedDate || lastProcessedDate < yesterday) {
    try {
      const txResult = await runTransaction(firestore, async (transaction) => {
        const [txTodaySnap, txRollingSnap] = await Promise.all([
          transaction.get(todayStatsRef),
          transaction.get(rollingRef),
        ]);

        const txRollingData = txRollingSnap.exists() ? txRollingSnap.data() : {};
        const txLastProcessed = typeof txRollingData?.lastProcessedDate === 'string'
          ? txRollingData.lastProcessedDate
          : '';

        const rawBuckets: Record<string, RollingDailyBucket> =
          txRollingData?.dailyBuckets && typeof txRollingData.dailyBuckets === 'object'
            ? { ...txRollingData.dailyBuckets }
            : {};

        // Another client already rolled over up to yesterday
        if (txLastProcessed && txLastProcessed >= yesterday) {
          const computed = computeRollingWindowStats(rawBuckets, today);
          return {
            avgTurnaroundMinutes: computed.avgTurnaroundMinutes,
            totalCompletedCount: computed.totalCompletedCount,
            lastProcessedDate: txLastProcessed,
          };
        }

        // Archive prior day's stats from dashboard_stats/today_stats if it holds an earlier day
        if (txTodaySnap.exists()) {
          const statsData = txTodaySnap.data();
          const statsDate = typeof statsData?.date === 'string' ? statsData.date : '';
          if (statsDate && /^\d{4}-\d{2}-\d{2}$/.test(statsDate) && statsDate < today) {
            rawBuckets[statsDate] = {
              completedCount: Math.max(0, Number(statsData.completedCount) || 0),
              totalTurnaroundMs: Math.max(0, Number(statsData.totalTurnaroundMs) || 0),
            };
          }
        }

        // Prune buckets older than 30 days before today and recompute rolling 30-day average
        const {
          prunedBuckets,
          totalCompletedCount,
          avgTurnaroundMinutes,
        } = computeRollingWindowStats(rawBuckets, today);

        transaction.set(rollingRef, {
          avgTurnaroundMinutes: avgTurnaroundMinutes ?? 0,
          totalCompletedCount,
          dailyBuckets: prunedBuckets,
          lastProcessedDate: yesterday,
        });

        return {
          avgTurnaroundMinutes,
          totalCompletedCount,
          lastProcessedDate: yesterday,
        };
      });

      writeLocalDashboardStatsCache({
        cachedDate: today,
        avgTurnaroundMinutes: txResult.avgTurnaroundMinutes,
        totalCompletedCount: txResult.totalCompletedCount,
        lastProcessedDate: txResult.lastProcessedDate,
      });

      return {
        avgTurnaroundMinutes: txResult.avgTurnaroundMinutes,
        totalCompletedCount: txResult.totalCompletedCount,
        formattedAvg: formatTurnaroundDuration(txResult.avgTurnaroundMinutes, txResult.totalCompletedCount),
        lastProcessedDate: txResult.lastProcessedDate,
        fromCache: false,
      };
    } catch (txErr) {
      rolloverAttemptedAndFailed = true;
      console.warn('Rolling 30-day midnight rollover transaction failed:', txErr);
    }
  }

  // Fallback / already rolled over for today
  const rawBuckets: Record<string, RollingDailyBucket> =
    rollingData?.dailyBuckets && typeof rollingData.dailyBuckets === 'object'
      ? rollingData.dailyBuckets
      : {};

  let totalCompletedCount = 0;
  let avgTurnaroundMinutes: number | null = null;

  if (Object.keys(rawBuckets).length > 0) {
    const computed = computeRollingWindowStats(rawBuckets, today);
    totalCompletedCount = computed.totalCompletedCount;
    avgTurnaroundMinutes = computed.avgTurnaroundMinutes;
  } else if (rollingData) {
    totalCompletedCount = Math.max(0, Number(rollingData.totalCompletedCount) || 0);
    avgTurnaroundMinutes =
      totalCompletedCount > 0 && rollingData.avgTurnaroundMinutes !== undefined
        ? Math.round(Number(rollingData.avgTurnaroundMinutes) || 0)
        : null;
  }

  if (!rolloverAttemptedAndFailed) {
    writeLocalDashboardStatsCache({
      cachedDate: today,
      avgTurnaroundMinutes,
      totalCompletedCount,
      lastProcessedDate,
    });
  }

  return {
    avgTurnaroundMinutes,
    totalCompletedCount,
    formattedAvg: formatTurnaroundDuration(avgTurnaroundMinutes, totalCompletedCount),
    lastProcessedDate,
    fromCache: false,
  };
}

export const DashboardStatsManager = {
  recordBikeReadyInTodayStats,
  fetchTodayServicedStatsOnDemand,
  loadManagementRolling30DayAvgIfNeeded,
  getQatarDateKey,
  getQatarYesterdayKey,
  formatQatarTimeFromMillis,
  formatTurnaroundDuration,
};
