/**
 * Service to fetch Visit History from Cloud Firestore
 * Collections: bike_visit_history/{bikeNumber}, active_queue, in_progress, ready_for_pickup
 */

import { firestore } from '../lib/firebase';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { normalizeBikeNumber } from './photoApiService';
import {
  ARRIVAL_TIME_KEYS,
  COMPLETION_MILLIS_KEYS,
  COMPLETION_TIME_KEYS,
  DATE_KEYS,
  ENTRY_MILLIS_KEYS,
  PICKUP_MILLIS_KEYS,
  PICKUP_TIME_KEYS,
  SERVICE_START_MILLIS_KEYS,
  SERVICE_START_TIME_KEYS,
  filterVisitsLast90Days,
  formatQueueDate,
  parseSingleActiveQueueRecord,
  parseSingleInProgressRecord,
  parseSingleReadyRecord,
  pickDateString,
  pickMillis,
  pickTimeString,
  toMillis,
} from './firebaseQueueService';

export interface BikeVisitHistoryRecord {
  id: string;
  bikeNumber: string;
  date: string;
  arrivalTime?: string;
  completionTime?: string;
  pickupTime?: string;
  status: string;
  durationMinutes?: number;
  entryTimeMillis?: number;
  completionTimeMillis?: number;
  readyTimeMillis?: number;
  pickupTimeMillis?: number;
  lastAnnouncedMillis?: number;
  [key: string]: any;
}

export interface UnifiedVisitRecord {
  id: string;
  source: 'firebase_firestore' | 'local_fallback';
  sourceLabel: string;
  isLiveQueue: boolean;
  jobCardOrInvoice: string;
  bikeNumber: string;
  model: string;
  customerName: string;
  customerPhone?: string;
  date: string;
  status: string;
  stage?: string;
  priority?: string;
  technician: string;
  bay?: string;
  serviceSummary: string;
  partsList: string[];
  amount: number;
  arrivalTime?: string;
  completionTime?: string;
  pickupTime?: string;
  durationMinutes?: number;
  entryTimeMillis?: number;
  serviceStartTimeMillis?: number;
  completionTimeMillis?: number;
  pickupTimeMillis?: number;
  serviceStartTime?: string;
  turnaroundText?: string;
  repairingMinutes?: number;
  repairingTimeText?: string;
  formattedArrivalTime?: string;
  formattedServiceStartTime?: string;
  formattedCompletionTime?: string;
  year?: number;
  raw: any;
}

export function formatVisitDateTime(dateStr?: string, timeStr?: string): string {
  if (!dateStr && !timeStr) return '-';
  if (!timeStr) return dateStr || '-';
  if (timeStr.includes('•') || timeStr.includes('In Service')) return timeStr;
  if (!dateStr) return timeStr;
  return `${dateStr} • ${timeStr}`;
}

export interface DateGroupedVisits {
  date: string;
  displayDate: string;
  visits: UnifiedVisitRecord[];
  count: number;
}

export interface FetchVisitHistoryResult {
  success: boolean;
  visits: UnifiedVisitRecord[];
  allVisits: UnifiedVisitRecord[];
  activeVisits: UnifiedVisitRecord[];
  archivedVisits: UnifiedVisitRecord[];
  groupedByDate: DateGroupedVisits[];
  source: 'firebase_firestore' | 'local_fallback' | 'partial';
  collection: string;
  error?: string;
  totalCount: number;
  matchedCount: number;
}

/**
 * Checks if a bike visit record matches the searched query
 */
export function visitMatchesBike(record: any, bikeQuery: string): boolean {
  if (!bikeQuery || !bikeQuery.trim()) return true;
  const { trimmed, sanitized, alphanumericOnly } = normalizeBikeNumber(bikeQuery);
  const rawTarget = String(record?.bikeNumber || record?.vehiclePlate || record?.bike_number || '').trim();
  if (!rawTarget) return false;

  const rawNorm = normalizeBikeNumber(rawTarget);

  if (rawTarget.toLowerCase() === trimmed.toLowerCase()) return true;
  if (rawNorm.sanitized.toLowerCase() === sanitized.toLowerCase()) return true;
  if (rawNorm.alphanumericOnly && alphanumericOnly && rawNorm.alphanumericOnly === alphanumericOnly) return true;

  if (alphanumericOnly && rawNorm.alphanumericOnly) {
    if (rawNorm.alphanumericOnly.includes(alphanumericOnly) || alphanumericOnly.includes(rawNorm.alphanumericOnly)) {
      return true;
    }
  }

  return false;
}

/**
 * Formats duration in minutes into a human-readable string (e.g. "3 mins", "1h 15m", "113h 49m")
 */
export function formatDuration(durationMinutes?: number): string {
  if (durationMinutes === undefined || durationMinutes === null) return '-';
  const mins = Math.round(Number(durationMinutes));
  if (isNaN(mins) || mins < 0) return '-';
  if (mins === 0) return '< 1 min';
  if (mins < 60) return `${mins} ${mins === 1 ? 'min' : 'mins'}`;
  const hours = Math.floor(mins / 60);
  const remainingMins = mins % 60;
  return remainingMins > 0 ? `${hours}h ${remainingMins}m` : `${hours}h`;
}

/**
 * Maps raw bike_visit_history record from Firestore to UnifiedVisitRecord
 */
export function mapBikeVisitToUnified(raw: any, idKey: string): UnifiedVisitRecord {
  const visitId = raw.id || idKey;
  const bikeNo = String(raw.bikeNumber || raw.bike_no || raw.vehiclePlate || 'Unknown').replace(/^#/, '');
  const entryMillis = pickMillis(raw, ENTRY_MILLIS_KEYS, {
    excludePattern: /ready|complet|pick|announc|start|progress|updat|modif|expir/i,
  });
  const pickupMillis = pickMillis(raw, PICKUP_MILLIS_KEYS, {
    includePattern: /pick/i,
  });
  const compMillis =
    pickMillis(raw, COMPLETION_MILLIS_KEYS, {
      includePattern: /ready|complet|finish|done/i,
    }) ?? pickupMillis;
  const dateStr = pickDateString(raw, DATE_KEYS, entryMillis ?? compMillis ?? pickupMillis);
  const statusStr = raw.status || 'PICKED';
  const isPicked = statusStr.toUpperCase() === 'PICKED';

  return {
    id: visitId,
    source: 'firebase_firestore',
    sourceLabel: 'Cloud Firestore (bike_visit_history)',
    isLiveQueue: !isPicked,
    jobCardOrInvoice: visitId.length > 8 ? `VISIT-${visitId.slice(0, 8).toUpperCase()}` : visitId,
    bikeNumber: bikeNo,
    model: `Bike #${bikeNo}`,
    customerName: 'Fleet Service Client',
    customerPhone: '',
    date: dateStr,
    status: statusStr,
    stage: isPicked ? 'completed' : 'in_bay',
    priority: 'Normal',
    technician: 'Workshop Team',
    bay: 'Service Bay',
    serviceSummary: `Visit on ${dateStr} - Status: ${statusStr}`,
    partsList: [],
    amount: 0,
    arrivalTime: entryMillis !== undefined || ARRIVAL_TIME_KEYS.some((k) => raw[k])
      ? pickTimeString(raw, ARRIVAL_TIME_KEYS, entryMillis)
      : undefined,
    completionTime: compMillis !== undefined || COMPLETION_TIME_KEYS.some((k) => raw[k])
      ? pickTimeString(raw, COMPLETION_TIME_KEYS, compMillis)
      : undefined,
    pickupTime: pickupMillis !== undefined || PICKUP_TIME_KEYS.some((k) => raw[k])
      ? pickTimeString(raw, PICKUP_TIME_KEYS, pickupMillis)
      : undefined,
    durationMinutes: raw.durationMinutes,
    entryTimeMillis: entryMillis,
    completionTimeMillis: compMillis,
    pickupTimeMillis: pickupMillis,
    raw,
  };
}

/**
 * Groups visits date-wise (chronological descending)
 */
export function groupVisitsByDate(visits: UnifiedVisitRecord[]): DateGroupedVisits[] {
  const map = new Map<string, UnifiedVisitRecord[]>();

  for (const v of visits) {
    const key = v.date || 'Unknown Date';
    if (!map.has(key)) {
      map.set(key, []);
    }
    map.get(key)!.push(v);
  }

  return Array.from(map.entries()).map(([date, items]) => {
    items.sort((a, b) => {
      const timeA = a.entryTimeMillis || toMillis(a.raw?.entryTimeMillis) || 0;
      const timeB = b.entryTimeMillis || toMillis(b.raw?.entryTimeMillis) || 0;
      return timeB - timeA;
    });

    return {
      date,
      displayDate: date,
      visits: items,
      count: items.length,
    };
  });
}

/**
 * Test Firestore connectivity for Visit History settings
 */
export async function testFirestoreVisitConnection(): Promise<{ ok: boolean; message: string }> {
  try {
    await getDoc(doc(firestore, 'bike_visit_history', '_connection_check'));
    return { ok: true, message: 'Connected! Cloud Firestore is reachable.' };
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Unable to reach Cloud Firestore.' };
  }
}

/**
 * Fetch visits for a specific bikeNumber from Cloud Firestore:
 * 1. Performs a single document lookup: getDoc(doc(firestore, 'bike_visit_history', cleanBikeNo))
 *    and filters the `visits` array on the client side to the last 90 days.
 * 2. Queries live collections (`active_queue`, `in_progress`, `ready_for_pickup`) for matching bikeNumber.
 */
export async function fetchCombinedVisitHistory(
  bikeNumber: string,
  _options?: {
    localQueueItems?: any[];
    year?: number;
  }
): Promise<FetchVisitHistoryResult> {
  const cleanBikeNo = bikeNumber.trim().replace(/^#/, '');
  const allRecords: UnifiedVisitRecord[] = [];
  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();
  let fetchError: string | undefined;

  if (!cleanBikeNo) {
    return {
      success: true,
      visits: [],
      allVisits: [],
      activeVisits: [],
      archivedVisits: [],
      groupedByDate: [],
      source: 'firebase_firestore',
      collection: 'bike_visit_history',
      totalCount: 0,
      matchedCount: 0,
    };
  }

  const candidateBikeNumbers = Array.from(new Set([cleanBikeNo, `#${cleanBikeNo}`]));

  const queryLiveCollection = async (colName: string): Promise<Array<{ id: string; data: any }>> => {
    try {
      const q = query(
        collection(firestore, colName),
        where('bikeNumber', 'in', candidateBikeNumbers)
      );
      const snap = await getDocs(q);
      return snap.docs
        .filter((d) => !d.id.startsWith('_'))
        .map((d) => ({ id: d.id, data: d.data() }));
    } catch (err: any) {
      console.warn(`Firestore query error on ${colName}:`, err?.message);
      return [];
    }
  };

  // Fetch single bike_visit_history doc + live collection matches concurrently
  const [historySnap, readyDocs, progressDocs, queueDocs] = await Promise.all([
    getDoc(doc(firestore, 'bike_visit_history', cleanBikeNo)).catch((err: any) => {
      fetchError = err?.message || 'Failed to read bike_visit_history from Firestore';
      return null;
    }),
    queryLiveCollection('ready_for_pickup'),
    queryLiveCollection('in_progress'),
    queryLiveCollection('active_queue'),
  ]);

  // 1. Process active_queue docs (QUEUED)
  for (const { id: key, data: val } of queueDocs) {
    const parsed = parseSingleActiveQueueRecord(key, val);
    if (!parsed) continue;
    const id = String(val?.id || parsed.id);
    const bikeNo = parsed.bikeNumber;
    const entryMillis = parsed.entryTimeMillis;
    const dateStr = parsed.date;
    const arrivalTime = parsed.arrivalTime;
    const fingerprint = `${bikeNo}_${entryMillis}_QUEUED`;

    if (!seenIds.has(id) && !seenFingerprints.has(fingerprint)) {
      seenIds.add(id);
      seenFingerprints.add(fingerprint);
      allRecords.push({
        id,
        source: 'firebase_firestore',
        sourceLabel: 'Cloud Firestore (active_queue)',
        isLiveQueue: true,
        jobCardOrInvoice: parsed.jobCardId || `JC-${bikeNo}`,
        bikeNumber: bikeNo,
        model: `Bike #${bikeNo}`,
        customerName: 'Fleet Service Client',
        date: dateStr,
        status: 'QUEUED',
        technician: 'Workshop Team',
        serviceSummary: 'In Queue for Servicing',
        partsList: [],
        amount: 0,
        arrivalTime,
        completionTime: 'In Service (Active)',
        formattedArrivalTime: formatVisitDateTime(dateStr, arrivalTime),
        formattedCompletionTime: 'In Service (Active)',
        entryTimeMillis: entryMillis,
        raw: val,
      });
    }
  }

  // 2. Process in_progress docs (IN_PROGRESS)
  for (const { id: key, data: val } of progressDocs) {
    const parsed = parseSingleInProgressRecord(key, val);
    if (!parsed) continue;
    const id = String(val?.id || parsed.id);
    const bikeNo = parsed.bikeNumber;
    const entryMillis = parsed.entryTimeMillis;
    const dateStr = parsed.date;
    const arrivalTime = parsed.arrivalTime;
    const nowMillis = Date.now();
    const durationMins =
      val?.durationMinutes !== undefined
        ? Number(val.durationMinutes)
        : Math.max(1, Math.round((nowMillis - entryMillis) / 60000));
    const fingerprint = `${bikeNo}_${entryMillis}_IN_PROGRESS`;

    if (!seenIds.has(id) && !seenFingerprints.has(fingerprint)) {
      seenIds.add(id);
      seenFingerprints.add(fingerprint);
      allRecords.push({
        id,
        source: 'firebase_firestore',
        sourceLabel: 'Cloud Firestore (in_progress)',
        isLiveQueue: true,
        jobCardOrInvoice: parsed.jobCardId || `JC-${bikeNo}`,
        bikeNumber: bikeNo,
        model: `Bike #${bikeNo}`,
        customerName: 'Fleet Service Client',
        date: dateStr,
        status: 'IN_PROGRESS',
        technician: 'Workshop Team',
        serviceSummary: 'Active Servicing on Bay',
        partsList: [],
        amount: 0,
        arrivalTime,
        serviceStartTime: parsed.serviceStartTime,
        completionTime: undefined,
        formattedArrivalTime: formatVisitDateTime(dateStr, arrivalTime),
        formattedServiceStartTime: parsed.serviceStartTime
          ? formatVisitDateTime(
              parsed.serviceStartTimeMillis
                ? formatQueueDate(new Date(parsed.serviceStartTimeMillis))
                : dateStr,
              parsed.serviceStartTime
            )
          : undefined,
        formattedCompletionTime: undefined,
        durationMinutes: durationMins,
        turnaroundText: formatDuration(durationMins),
        entryTimeMillis: entryMillis,
        serviceStartTimeMillis: parsed.serviceStartTimeMillis,
        raw: val,
      });
    }
  }

  // 3. Process ready_for_pickup docs (READY)
  for (const { id: key, data: val } of readyDocs) {
    const parsed = parseSingleReadyRecord(key, val);
    if (!parsed) continue;
    const id = String(val?.id || parsed.id);
    const bikeNo = parsed.bikeNumber;
    const entryMillis = parsed.entryTimeMillis;
    const compMillis = parsed.readyTimeMillis || parsed.completionTimeMillis;
    const dateStr = parsed.date;
    const arrivalTime = parsed.arrivalTime;
    const completionTime = parsed.completionTime;
    const durationMins =
      val?.durationMinutes !== undefined
        ? Number(val.durationMinutes)
        : Math.max(1, Math.round((compMillis - entryMillis) / 60000));
    const repairingMins =
      parsed.serviceStartTimeMillis && compMillis && compMillis >= parsed.serviceStartTimeMillis
        ? Math.max(0, Math.round((compMillis - parsed.serviceStartTimeMillis) / 60000))
        : undefined;
    const fingerprint = `${bikeNo}_${entryMillis}_READY`;

    if (!seenIds.has(id) && !seenFingerprints.has(fingerprint)) {
      seenIds.add(id);
      seenFingerprints.add(fingerprint);
      allRecords.push({
        id,
        source: 'firebase_firestore',
        sourceLabel: 'Cloud Firestore (ready_for_pickup)',
        isLiveQueue: false,
        jobCardOrInvoice: parsed.jobCardId || `JC-${bikeNo}`,
        bikeNumber: bikeNo,
        model: `Bike #${bikeNo}`,
        customerName: 'Fleet Service Client',
        date: dateStr,
        status: 'READY',
        technician: 'Workshop Team',
        serviceSummary: 'Ready for Rider Pickup',
        partsList: [],
        amount: 0,
        arrivalTime,
        serviceStartTime: parsed.serviceStartTime,
        completionTime,
        formattedArrivalTime: formatVisitDateTime(dateStr, arrivalTime),
        formattedServiceStartTime: parsed.serviceStartTime
          ? formatVisitDateTime(
              parsed.serviceStartTimeMillis
                ? formatQueueDate(new Date(parsed.serviceStartTimeMillis))
                : dateStr,
              parsed.serviceStartTime
            )
          : undefined,
        formattedCompletionTime: formatVisitDateTime(
          compMillis ? formatQueueDate(new Date(compMillis)) : dateStr,
          completionTime
        ),
        durationMinutes: durationMins,
        turnaroundText: formatDuration(durationMins),
        repairingMinutes: repairingMins,
        repairingTimeText: repairingMins !== undefined ? formatDuration(repairingMins) : undefined,
        entryTimeMillis: entryMillis,
        serviceStartTimeMillis: parsed.serviceStartTimeMillis,
        completionTimeMillis: compMillis,
        raw: val,
      });
    }
  }

  // 4. Process single bike_visit_history/{bikeNumber} document with client-side 90-day filter
  if (historySnap && historySnap.exists()) {
    const docData = historySnap.data();
    let rawVisits: any[] = [];

    if (Array.isArray(docData?.visits)) {
      rawVisits = docData.visits;
    } else if (docData && typeof docData === 'object' && (docData.bikeNumber || docData.entryTimeMillis || docData.date)) {
      rawVisits = [{ id: docData.id || historySnap.id, ...docData }];
    }

    const last90DaysVisits = filterVisitsLast90Days(rawVisits);

    last90DaysVisits.forEach((val, idx) => {
      if (!val || typeof val !== 'object') return;
      const id = String(val.id || `${historySnap.id}-${idx}`);
      const bikeNo = String(val.bikeNumber || val.bike_number || docData?.bikeNumber || cleanBikeNo).replace(/^#/, '');
      const detectedEntry = pickMillis(val, ENTRY_MILLIS_KEYS, {
        excludePattern: /ready|complet|pick|announc|start|progress|updat|modif|expir/i,
      });
      const detectedPickup = pickMillis(val, PICKUP_MILLIS_KEYS, {
        includePattern: /pick/i,
      });
      const detectedComp =
        pickMillis(val, COMPLETION_MILLIS_KEYS, {
          includePattern: /ready|complet|finish|done/i,
        }) ?? detectedPickup;

      const entryMillis = detectedEntry ?? detectedComp ?? Date.now();
      const compMillis = detectedComp ?? entryMillis;
      const dateStr = pickDateString(val, DATE_KEYS, entryMillis);
      const arrivalTime = pickTimeString(val, ARRIVAL_TIME_KEYS, entryMillis);
      const completionTime = pickTimeString(val, COMPLETION_TIME_KEYS, compMillis);
      const durationMins =
        val.durationMinutes !== undefined
          ? Number(val.durationMinutes)
          : Math.max(1, Math.round((compMillis - entryMillis) / 60000));
      const fingerprint = `${bikeNo}_${entryMillis}`;

      const detectedServiceStart = pickMillis(val, SERVICE_START_MILLIS_KEYS, {
        excludePattern: /ready|complet|pick|announc|updat|modif|expir/i,
      });
      const repairingMins =
        detectedServiceStart && detectedComp && detectedComp >= detectedServiceStart
          ? Math.max(0, Math.round((detectedComp - detectedServiceStart) / 60000))
          : undefined;
      const hasExplicitServiceStart = SERVICE_START_TIME_KEYS.some((k) => Boolean(val[k]));
      const serviceStartTime =
        detectedServiceStart !== undefined || hasExplicitServiceStart
          ? pickTimeString(val, SERVICE_START_TIME_KEYS, detectedServiceStart)
          : undefined;
      const arrivalDateStr = detectedEntry ? formatQueueDate(new Date(detectedEntry)) : dateStr;
      const serviceStartDateStr = detectedServiceStart
        ? formatQueueDate(new Date(detectedServiceStart))
        : arrivalDateStr;
      const completionDateStr = detectedComp ? formatQueueDate(new Date(detectedComp)) : dateStr;

      if (!seenIds.has(id) && !seenFingerprints.has(fingerprint)) {
        seenIds.add(id);
        seenFingerprints.add(fingerprint);
        allRecords.push({
          id,
          source: 'firebase_firestore',
          sourceLabel: 'Cloud Firestore (bike_visit_history)',
          isLiveQueue: false,
          jobCardOrInvoice: val.jobCardId || `VISIT-${id.slice(0, 8).toUpperCase()}`,
          bikeNumber: bikeNo,
          model: `Bike #${bikeNo}`,
          customerName: 'Fleet Service Client',
          date: dateStr,
          status: val.status || 'PICKED',
          technician: val.technician || 'Workshop Team',
          serviceSummary: val.serviceSummary || `Visit on ${dateStr}`,
          partsList: [],
          amount: 0,
          arrivalTime,
          serviceStartTime,
          completionTime,
          pickupTime: pickTimeString(val, PICKUP_TIME_KEYS, detectedPickup ?? compMillis),
          formattedArrivalTime: formatVisitDateTime(arrivalDateStr, arrivalTime),
          formattedServiceStartTime: serviceStartTime
            ? formatVisitDateTime(serviceStartDateStr, serviceStartTime)
            : undefined,
          formattedCompletionTime: formatVisitDateTime(completionDateStr, completionTime),
          durationMinutes: durationMins,
          turnaroundText: formatDuration(durationMins),
          repairingMinutes: repairingMins,
          repairingTimeText: repairingMins !== undefined ? formatDuration(repairingMins) : undefined,
          entryTimeMillis: entryMillis,
          serviceStartTimeMillis: detectedServiceStart,
          completionTimeMillis: compMillis,
          pickupTimeMillis: detectedPickup,
          raw: val,
        });
      }
    });
  }

  // Sort newest first based on entryTimeMillis or date string
  allRecords.sort((a, b) => {
    const timeA = a.entryTimeMillis || toMillis(a.raw?.entryTimeMillis) || 0;
    const timeB = b.entryTimeMillis || toMillis(b.raw?.entryTimeMillis) || 0;
    if (timeA && timeB && timeA !== timeB) return timeB - timeA;
    return (b.date || '').localeCompare(a.date || '');
  });

  const grouped = groupVisitsByDate(allRecords);
  const activeVisits = allRecords.filter((v) => v.isLiveQueue);
  const archivedVisits = allRecords.filter((v) => !v.isLiveQueue);

  return {
    success: allRecords.length > 0 || !fetchError,
    visits: allRecords,
    allVisits: allRecords,
    activeVisits,
    archivedVisits,
    groupedByDate: grouped,
    source: 'firebase_firestore',
    collection: 'bike_visit_history',
    error: allRecords.length === 0 ? fetchError : undefined,
    totalCount: allRecords.length,
    matchedCount: allRecords.length,
  };
}
