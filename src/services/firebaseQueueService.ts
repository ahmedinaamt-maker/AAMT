import { firestore } from '../lib/firebase';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  writeBatch,
  deleteField,
  Timestamp,
} from 'firebase/firestore';

export const FIRESTORE_ACTIVE_QUEUE_COLLECTION = 'active_queue';
export const FIRESTORE_IN_PROGRESS_COLLECTION = 'in_progress';
export const FIRESTORE_READY_FOR_PICKUP_COLLECTION = 'ready_for_pickup';
export const FIRESTORE_BIKE_VISIT_HISTORY_COLLECTION = 'bike_visit_history';
export const FIRESTORE_TV_ANNOUNCEMENTS_COLLECTION = 'tv_announcements';
export const FIRESTORE_TV_ANNOUNCEMENT_DOC_ID = '_latest_announcement';

export const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

export interface FirebaseInProgressBikeRecord {
  id: string;
  bikeNumber: string;
  arrivalTime: string;
  serviceStartTime: string;
  serviceStartTimeMillis?: number;
  date: string;
  entryTimeMillis: number;
  status: string; // "IN SERVICING"
  jobCardId?: string;
  notes?: string;
  pushedBack?: boolean;
  silent?: boolean;
}

export interface FirebaseActiveQueueRecord {
  id: string;
  bikeNumber: string;
  arrivalTime: string;
  date: string;
  entryTimeMillis: number;
  status: string; // e.g. "QUEUED", "Waiting", "In Service"
  jobCardId?: string;
  notes?: string;
  queueOrder?: number;
  originalArrivalTimestamp?: number;
}

export interface FirebaseReadyBikeRecord {
  id: string;
  bikeNumber: string;
  arrivalTime: string;
  completionTime: string;
  completionTimeMillis: number;
  readyTimeMillis?: number;
  date: string;
  entryTimeMillis: number;
  status: string; // "READY"
  lastAnnouncedMillis?: number;
  jobCardId?: string;
  notes?: string;
  serviceStartTime?: string;
  serviceStartTimeMillis?: number;
}

export interface TvAnnouncementRecord {
  id: string;
  bikeId?: string;
  bikeNumber: string;
  targetView: 'ready' | 'in_progress';
  arrivedTime?: string;
  readyTime?: string;
  serviceStartTime?: string;
  timestamp: number;
  triggerSource?: 'bell_click' | 'status_change' | 'manual';
}

export interface BikeHistoryVisitEntry {
  id: string;
  bikeNumber: string;
  arrivalTime: string;
  completionTime: string;
  pickupTime: string;
  date: string;
  durationMinutes: number;
  entryTimeMillis: number;
  completionTimeMillis: number;
  pickupTimeMillis: number;
  status: string;
  jobCardId?: string;
}

export interface QueueChildListenerHandlers<T> {
  onChildAdded?: (item: T) => void;
  onChildChanged?: (item: T) => void;
  onChildRemoved?: (id: string, bikeNumber?: string) => void;
  onListChange?: (items: T[]) => void;
  onConnected?: () => void;
}

/**
 * Convert numeric (ms or seconds), Date, Firestore Timestamp, or date string values to epoch milliseconds
 */
export function toMillis(val: any): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (val instanceof Date) {
    const ms = val.getTime();
    return !isNaN(ms) && ms >= 946684800000 ? ms : undefined;
  }
  if (typeof val === 'number' && !isNaN(val) && isFinite(val)) {
    if (val >= 1e12) return val;
    if (val >= 946684800 && val < 1e11) return val * 1000;
    return undefined;
  }
  if (typeof val === 'object') {
    if (typeof val.toMillis === 'function') {
      const ms = val.toMillis();
      return typeof ms === 'number' && !isNaN(ms) && ms >= 946684800000 ? ms : undefined;
    }
    const secs = typeof val.seconds === 'number' ? val.seconds : typeof val._seconds === 'number' ? val._seconds : undefined;
    if (secs !== undefined && secs >= 946684800) {
      const nanos = Number(val.nanoseconds ?? val._nanoseconds ?? 0) || 0;
      return secs * 1000 + Math.floor(nanos / 1e6);
    }
  }
  if (typeof val === 'string' && val.trim()) {
    const trimmed = val.trim();
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const asNum = Number(trimmed);
      if (asNum >= 1e12) return asNum;
      if (asNum >= 946684800 && asNum < 1e11) return asNum * 1000;
      return undefined;
    }
    const parsed = Date.parse(trimmed);
    if (!isNaN(parsed) && parsed >= 946684800000) return parsed;

    // Handle DD/MM/YYYY or DD-MM-YYYY formats (e.g. "15-11-2026" or "15/11/2026 04:25 PM")
    const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(.+))?$/);
    if (dmyMatch) {
      const [, dd, mm, yyyy, rest] = dmyMatch;
      const normalized = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}${rest ? ` ${rest}` : ''}`;
      const dmyParsed = Date.parse(normalized);
      if (!isNaN(dmyParsed) && dmyParsed >= 946684800000) return dmyParsed;
    }
  }
  return undefined;
}

/**
 * Pick the first valid epoch millisecond timestamp from a list of candidate keys,
 * with an optional fallback scan of unknown keys on the Firestore document.
 */
export function pickMillis(
  value: Record<string, any>,
  candidateKeys: string[],
  options?: { includePattern?: RegExp; excludePattern?: RegExp }
): number | undefined {
  for (const key of candidateKeys) {
    if (value[key] !== undefined && value[key] !== null && value[key] !== '') {
      const ms = toMillis(value[key]);
      if (ms !== undefined) return ms;
    }
  }

  // Fallback scan across document fields in case Android/Firestore uses a custom key name
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined || v === null || v === '') continue;
    if (options?.excludePattern && options.excludePattern.test(k)) continue;
    if (options?.includePattern && !options.includePattern.test(k)) continue;
    // Skip short non-ISO strings like bike numbers or status strings
    if (typeof v === 'string' && !/^\d{10,13}$/.test(v.trim()) && !/[T:-].*\d{2}/.test(v)) continue;
    const ms = toMillis(v);
    if (ms !== undefined) return ms;
  }

  return undefined;
}

/**
 * Pick a human-readable time string (e.g. "06:27 PM") from candidate keys (strings or Timestamps/epoch),
 * falling back to formatting fallbackMillis if provided.
 */
export function pickTimeString(
  value: Record<string, any>,
  candidateKeys: string[],
  fallbackMillis?: number
): string {
  for (const key of candidateKeys) {
    const raw = value[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      // If the string is an epoch number or ISO timestamp, format it as 12h time
      if (/^\d{10,13}$/.test(trimmed) || /^\d{4}-\d{2}-\d{2}[T\s]/.test(trimmed)) {
        const ms = toMillis(trimmed);
        if (ms !== undefined) return formatQueueTime(new Date(ms));
      }
      return trimmed;
    }
    const ms = toMillis(raw);
    if (ms !== undefined) {
      return formatQueueTime(new Date(ms));
    }
  }

  if (fallbackMillis !== undefined) {
    return formatQueueTime(new Date(fallbackMillis));
  }
  return formatQueueTime();
}

/**
 * Pick a human-readable date string (e.g. "Nov 12, 2026") from candidate keys (strings or Timestamps/epoch),
 * falling back to formatting fallbackMillis if provided.
 */
export function pickDateString(
  value: Record<string, any>,
  candidateKeys: string[],
  fallbackMillis?: number
): string {
  for (const key of candidateKeys) {
    const raw = value[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (/^\d{10,13}$/.test(trimmed) || /^\d{4}-\d{2}-\d{2}[T\s]/.test(trimmed)) {
        const ms = toMillis(trimmed);
        if (ms !== undefined) return formatQueueDate(new Date(ms));
      }
      return trimmed;
    }
    const ms = toMillis(raw);
    if (ms !== undefined) {
      return formatQueueDate(new Date(ms));
    }
  }

  if (fallbackMillis !== undefined) {
    return formatQueueDate(new Date(fallbackMillis));
  }
  return formatQueueDate();
}

export const ENTRY_MILLIS_KEYS = [
  'enteredAt',
  'entered_at',
  'enteredTimestamp',
  'entered_timestamp',
  'enteredTimeMillis',
  'entered_time_millis',
  'entryTimeMillis',
  'entry_time_millis',
  'entryTimestamp',
  'entry_timestamp',
  'queuedTimeMillis',
  'queued_time_millis',
  'queuedTimestamp',
  'queued_timestamp',
  'queuedAt',
  'queued_at',
  'arrivalTimestamp',
  'arrival_timestamp',
  'arrivalTimeMillis',
  'arrival_time_millis',
  'arrivedTimestamp',
  'arrived_timestamp',
  'arrivedTimeMillis',
  'arrived_time_millis',
  'arrivedAt',
  'arrived_at',
  'originalArrivalTimestamp',
  'addedTimestamp',
  'added_timestamp',
  'addedAt',
  'added_at',
  'createdTimestamp',
  'created_timestamp',
  'createdAt',
  'created_at',
  'createdTime',
  'created_time',
  'timestamp',
  'timeMillis',
  'timeInMillis',
  'millis',
  'ts',
  'entryTime',
  'entry_time',
  'arrivalTime',
  'arrival_time',
  'arrivedTime',
  'arrived_time',
  'queuedTime',
  'queued_time',
  'checkInTime',
  'checkInTimestamp',
];

export const ARRIVAL_TIME_KEYS = [
  'arrivalTime',
  'arrival_time',
  'arrivedTime',
  'arrived_time',
  'queuedTime',
  'queued_time',
  'queueTime',
  'queue_time',
  'queuedAt',
  'queued_at',
  'arrivedAt',
  'arrived_at',
  'entryTime',
  'entry_time',
  'addedTime',
  'added_time',
  'addedAt',
  'added_at',
  'checkInTime',
  'check_in_time',
  'createdTime',
  'created_time',
  'createdAt',
  'created_at',
  'time',
];

export const SERVICE_START_MILLIS_KEYS = [
  'serviceStartTimeMillis',
  'service_start_time_millis',
  'serviceStartTimestamp',
  'service_start_timestamp',
  'startTimeMillis',
  'start_time_millis',
  'startedTimestamp',
  'started_timestamp',
  'startedAt',
  'started_at',
  'serviceStartedAt',
  'service_started_at',
  'inProgressTimestamp',
  'in_progress_timestamp',
  'inProgressTimeMillis',
  'inProgressAt',
  'in_progress_at',
  'serviceStartTime',
  'service_start_time',
  'startTime',
  'start_time',
];

export const SERVICE_START_TIME_KEYS = [
  'serviceStartTime',
  'service_start_time',
  'startTime',
  'start_time',
  'startedTime',
  'started_time',
  'startedAt',
  'started_at',
  'serviceStartedAt',
  'service_started_at',
  'inProgressTime',
  'in_progress_time',
  'inProgressAt',
  'in_progress_at',
  'bayStartTime',
  'bay_start_time',
];

export const COMPLETION_MILLIS_KEYS = [
  'completionTimeMillis',
  'completion_time_millis',
  'readyTimeMillis',
  'ready_time_millis',
  'completionTimestamp',
  'completion_timestamp',
  'readyTimestamp',
  'ready_timestamp',
  'readyAt',
  'ready_at',
  'completedAt',
  'completed_at',
  'finishedAt',
  'finished_at',
  'completionTime',
  'completion_time',
  'readyTime',
  'ready_time',
];

export const COMPLETION_TIME_KEYS = [
  'completionTime',
  'completion_time',
  'readyTime',
  'ready_time',
  'readyAt',
  'ready_at',
  'completedAt',
  'completed_at',
  'finishedTime',
  'finished_time',
];

export const PICKUP_MILLIS_KEYS = [
  'pickupTimeMillis',
  'pickup_time_millis',
  'pickedUpAt',
  'picked_up_at',
  'pickedAt',
  'picked_at',
  'pickupTimestamp',
  'pickup_timestamp',
  'pickupTime',
  'pickup_time',
];

export const PICKUP_TIME_KEYS = [
  'pickupTime',
  'pickup_time',
  'pickedUpAt',
  'picked_up_at',
  'pickedAt',
  'picked_at',
  ...COMPLETION_TIME_KEYS,
];

export const DATE_KEYS = [
  'date',
  'dateStr',
  'date_str',
  'queueDate',
  'queue_date',
  'arrivalDate',
  'arrival_date',
  'serviceDate',
  'service_date',
  'createdDate',
  'created_date',
];

/**
 * Remove undefined properties before writing to Firestore
 */
function stripUndefined<T extends Record<string, any>>(obj: T): Record<string, any> {
  const clean: Record<string, any> = {};
  Object.entries(obj).forEach(([k, v]) => {
    if (v !== undefined) {
      clean[k] = v;
    }
  });
  return clean;
}

/**
 * Generate a standard RFC4122 UUID matching Firestore document key formatting
 */
export function generateQueueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Format current 12-hour time (e.g. "09:25 PM")
 */
export function formatQueueTime(date = new Date()): string {
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Format date matching workshop queue format (e.g. "Nov 02, 2026")
 */
export function formatQueueDate(date = new Date()): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

/**
 * Parse a single document from Firestore collection "active_queue"
 */
export function parseSingleActiveQueueRecord(key: string, value: any): FirebaseActiveQueueRecord | null {
  if (key.startsWith('_')) return null;
  if (!value || typeof value !== 'object') {
    return null;
  }
  const bikeNo = String(value.bikeNumber || value.bike_number || value.bikeNo || key).replace(/^#/, '').trim();
  if (!bikeNo) return null;

  let detectedEntryMillis = pickMillis(value, ENTRY_MILLIS_KEYS, {
    excludePattern: /ready|complet|pick|announc|start|progress|updat|modif|expir/i,
  });

  const arrival = pickTimeString(value, ARRIVAL_TIME_KEYS, detectedEntryMillis);
  const dateStr = pickDateString(value, DATE_KEYS, detectedEntryMillis);

  if (detectedEntryMillis === undefined) {
    const combined = toMillis(`${dateStr} ${arrival}`);
    if (combined !== undefined) {
      detectedEntryMillis = combined;
    }
  }

  const entryMillis = detectedEntryMillis ?? Date.now();
  const status = String(value.status || 'QUEUED');

  return {
    id: String(key),
    bikeNumber: bikeNo,
    arrivalTime: arrival,
    date: dateStr,
    entryTimeMillis: entryMillis,
    status,
    jobCardId: value.jobCardId || `JC-${bikeNo}`,
    notes: value.notes || '',
    queueOrder: value.queueOrder !== undefined && value.queueOrder !== null ? Number(value.queueOrder) : undefined,
    originalArrivalTimestamp: toMillis(value.originalArrivalTimestamp),
  };
}

/**
 * Sort and deduplicate active queue records in memory
 */
export function sortActiveQueue(items: FirebaseActiveQueueRecord[]): FirebaseActiveQueueRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    if (typeof a.queueOrder === 'number' && typeof b.queueOrder === 'number') {
      return a.queueOrder - b.queueOrder;
    }
    if (typeof a.queueOrder === 'number') return -1;
    if (typeof b.queueOrder === 'number') return 1;
    return a.entryTimeMillis - b.entryTimeMillis;
  });

  const seenNumbers = new Set<string>();
  return sorted.filter((item) => {
    if (seenNumbers.has(item.bikeNumber)) return false;
    seenNumbers.add(item.bikeNumber);
    return true;
  });
}

/**
 * Parse raw object map into sorted active queue records
 */
export function parseActiveQueueSnapshot(data: any): FirebaseActiveQueueRecord[] {
  if (!data || typeof data !== 'object') {
    return [];
  }

  const items: FirebaseActiveQueueRecord[] = [];
  Object.entries(data).forEach(([key, value]: [string, any]) => {
    const record = parseSingleActiveQueueRecord(key, value);
    if (record) {
      items.push(record);
    }
  });

  return sortActiveQueue(items);
}

/**
 * Granular incremental listener subscription to Firestore collection "active_queue".
 * Processes snapshot.docChanges() (added / modified / removed) without overwriting state.
 */
export function subscribeToActiveQueue(
  handlerOrCallback: ((items: FirebaseActiveQueueRecord[]) => void) | QueueChildListenerHandlers<FirebaseActiveQueueRecord>,
  onError?: (err: any) => void
): () => void {
  const isFunction = typeof handlerOrCallback === 'function';
  const handlers: QueueChildListenerHandlers<FirebaseActiveQueueRecord> = isFunction
    ? { onListChange: handlerOrCallback }
    : handlerOrCallback;

  const itemsMap = new Map<string, FirebaseActiveQueueRecord>();
  let unsub: (() => void) | null = null;
  let hasInitialSnapshot = false;

  const emitListChange = () => {
    if (handlers.onListChange) {
      handlers.onListChange(sortActiveQueue(Array.from(itemsMap.values())));
    }
  };

  try {
    const colRef = collection(firestore, FIRESTORE_ACTIVE_QUEUE_COLLECTION);
    unsub = onSnapshot(
      colRef,
      (snapshot) => {
        handlers.onConnected?.();
        let changed = false;
        snapshot.docChanges().forEach((change) => {
          const key = change.doc.id;
          if (!key || key.startsWith('_')) return;

          if (change.type === 'added') {
            const record = parseSingleActiveQueueRecord(key, change.doc.data({ serverTimestamps: 'estimate' }));
            if (!record) return;
            itemsMap.set(key, record);
            handlers.onChildAdded?.(record);
            changed = true;
          } else if (change.type === 'modified') {
            const record = parseSingleActiveQueueRecord(key, change.doc.data({ serverTimestamps: 'estimate' }));
            if (!record) return;
            itemsMap.set(key, record);
            handlers.onChildChanged?.(record);
            changed = true;
          } else if (change.type === 'removed') {
            const removedData = change.doc.data();
            const removed = itemsMap.get(key);
            itemsMap.delete(key);
            const bikeNo = String(
              removed?.bikeNumber || removedData?.bikeNumber || removedData?.bike_number || key
            )
              .replace(/^#/, '')
              .trim();
            for (const [k, v] of Array.from(itemsMap.entries())) {
              if (v.id === key || v.bikeNumber === bikeNo) {
                itemsMap.delete(k);
              }
            }
            handlers.onChildRemoved?.(key, bikeNo);
            changed = true;
          }
        });

        if (changed || !hasInitialSnapshot) {
          hasInitialSnapshot = true;
          emitListChange();
        }
      },
      (error) => {
        console.warn('Firestore onSnapshot error for active_queue:', error);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    console.error('Failed to attach Firestore listener for active_queue:', err);
    if (onError) onError(err);
  }

  return () => {
    if (unsub) {
      try {
        unsub();
      } catch (e) {
        // ignore
      }
    }
    itemsMap.clear();
  };
}

/**
 * One-off fetch from Firestore collection "active_queue"
 */
export async function fetchActiveQueue(): Promise<FirebaseActiveQueueRecord[]> {
  try {
    const colRef = collection(firestore, FIRESTORE_ACTIVE_QUEUE_COLLECTION);
    const snapshot = await getDocs(colRef);
    const items: FirebaseActiveQueueRecord[] = [];
    snapshot.forEach((docSnap) => {
      const record = parseSingleActiveQueueRecord(docSnap.id, docSnap.data());
      if (record) items.push(record);
    });
    return sortActiveQueue(items);
  } catch (err) {
    console.warn('Firestore fetch for active_queue failed:', err);
    return [];
  }
}

/**
 * Add a bike to the Firestore collection "active_queue"
 */
export async function addBikeToActiveQueue(
  bikeInput:
    | string
    | {
        id?: string;
        bikeNumber: string;
        arrivalTime?: string;
        date?: string;
        entryTimeMillis?: number;
        status?: string;
        jobCardId?: string;
        notes?: string;
        queueOrder?: number;
        originalArrivalTimestamp?: number;
      },
  customStatus: string = 'QUEUED'
): Promise<{ success: boolean; item?: FirebaseActiveQueueRecord; error?: string }> {
  const isObj = typeof bikeInput === 'object' && bikeInput !== null;
  const rawBikeNo = isObj ? bikeInput.bikeNumber : bikeInput;
  const cleanBikeNo = rawBikeNo.trim().replace(/^#/, '');
  if (!cleanBikeNo) {
    return { success: false, error: 'Invalid bike number' };
  }

  const id = (isObj && bikeInput.id) || generateQueueId();
  const now = Date.now();
  const entryTimeMillis = isObj && bikeInput.entryTimeMillis !== undefined ? bikeInput.entryTimeMillis : now;
  const arrivalTime = isObj && bikeInput.arrivalTime ? bikeInput.arrivalTime : formatQueueTime(new Date(entryTimeMillis));
  const dateStr = isObj && bikeInput.date ? bikeInput.date : formatQueueDate(new Date(entryTimeMillis));
  const statusStr = isObj && bikeInput.status ? bikeInput.status : customStatus;
  const jobCardId = isObj && bikeInput.jobCardId ? bikeInput.jobCardId : `JC-${cleanBikeNo}`;
  const queueOrder = isObj ? bikeInput.queueOrder : undefined;
  const originalArrivalTimestamp = isObj ? bikeInput.originalArrivalTimestamp : undefined;

  // Purge any existing records with the same bikeNumber in active_queue to prevent duplicates
  try {
    const dupQuery = query(
      collection(firestore, FIRESTORE_ACTIVE_QUEUE_COLLECTION),
      where('bikeNumber', 'in', [cleanBikeNo, `#${cleanBikeNo}`])
    );
    const dupSnap = await getDocs(dupQuery);
    for (const d of dupSnap.docs) {
      if (d.id !== id) {
        await deleteDoc(doc(firestore, FIRESTORE_ACTIVE_QUEUE_COLLECTION, d.id));
      }
    }
  } catch (e) {
    // continue
  }

  const newRecord: FirebaseActiveQueueRecord = {
    id,
    bikeNumber: cleanBikeNo,
    arrivalTime,
    date: dateStr,
    entryTimeMillis,
    status: statusStr,
    jobCardId,
    notes: (isObj && bikeInput.notes) || '',
    queueOrder,
    originalArrivalTimestamp,
  };

  try {
    const docRef = doc(firestore, FIRESTORE_ACTIVE_QUEUE_COLLECTION, id);
    await setDoc(docRef, stripUndefined(newRecord));
    return { success: true, item: newRecord };
  } catch (err: any) {
    console.warn('Firestore setDoc for active_queue failed:', err);
    return { success: false, error: err?.message || 'Failed to add bike to active queue in Firestore' };
  }
}

/**
 * Remove a bike from Firestore collection "active_queue"
 */
export async function removeBikeFromActiveQueue(bikeId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await deleteDoc(doc(firestore, FIRESTORE_ACTIVE_QUEUE_COLLECTION, bikeId));
    return { success: true };
  } catch (err: any) {
    console.warn('Firestore deleteDoc for active_queue failed:', err);
    return { success: false, error: err?.message || 'Failed to remove bike from active queue in Firestore' };
  }
}

/**
 * Update bike status in Firestore collection "active_queue"
 */
export async function updateBikeStatusInActiveQueue(
  bikeId: string,
  newStatus: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await updateDoc(doc(firestore, FIRESTORE_ACTIVE_QUEUE_COLLECTION, bikeId), {
      status: newStatus,
    });
    return { success: true };
  } catch (err: any) {
    console.warn('Firestore updateDoc for active_queue failed:', err);
    return { success: false, error: err?.message || 'Failed to update bike status in Firestore' };
  }
}

function buildMatchingTimeValue(existingVal: any, newEntryTimeMillis: number, newArrivalTime: string): any {
  if (existingVal && typeof existingVal === 'object') {
    if (typeof existingVal.toMillis === 'function' || typeof existingVal.seconds === 'number' || typeof existingVal._seconds === 'number') {
      return Timestamp.fromMillis(newEntryTimeMillis);
    }
  }
  if (typeof existingVal === 'number') {
    return existingVal >= 1e11 ? newEntryTimeMillis : Math.floor(newEntryTimeMillis / 1000);
  }
  if (typeof existingVal === 'string') {
    const trimmed = existingVal.trim();
    if (/^\d{10}$/.test(trimmed)) return String(Math.floor(newEntryTimeMillis / 1000));
    if (/^\d{12,13}$/.test(trimmed)) return String(newEntryTimeMillis);
    if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return new Date(newEntryTimeMillis).toISOString();
    return newArrivalTime;
  }
  return newEntryTimeMillis;
}

function buildMatchingDateValue(existingVal: any, newEntryTimeMillis: number, newDate: string): any {
  if (existingVal && typeof existingVal === 'object') {
    if (typeof existingVal.toMillis === 'function' || typeof existingVal.seconds === 'number' || typeof existingVal._seconds === 'number') {
      return Timestamp.fromMillis(newEntryTimeMillis);
    }
  }
  if (typeof existingVal === 'number') {
    return existingVal >= 1e11 ? newEntryTimeMillis : Math.floor(newEntryTimeMillis / 1000);
  }
  if (typeof existingVal === 'string') {
    const trimmed = existingVal.trim();
    if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return new Date(newEntryTimeMillis).toISOString();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const d = new Date(newEntryTimeMillis);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    }
    return newDate;
  }
  return newDate;
}

/**
 * Update bike arrival time & entry timestamp in Firestore collection "active_queue".
 * Updates canonical Web fields AND mirrors existing Android timestamp/time/date fields
 * on the document, plus keeps queueOrder synchronized chronologically so both Web and
 * linked Android clients display the updated time-ordered queue with zero code changes.
 */
export async function updateBikeArrivalTimeInActiveQueue(
  bikeId: string,
  newEntryTimeMillis: number,
  newArrivalTime: string,
  newDate?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const colRef = collection(firestore, FIRESTORE_ACTIVE_QUEUE_COLLECTION);
    const targetRef = doc(firestore, FIRESTORE_ACTIVE_QUEUE_COLLECTION, bikeId);
    const [targetSnap, allSnap] = await Promise.all([getDoc(targetRef), getDocs(colRef)]);

    const payload: Record<string, any> = {
      originalArrivalTimestamp: deleteField(),
    };
    let updatedAnyTimeField = false;

    if (targetSnap.exists()) {
      const existing = targetSnap.data() || {};
      const entryKeySet = new Set(ENTRY_MILLIS_KEYS);
      const arrivalKeySet = new Set(ARRIVAL_TIME_KEYS);
      const dateKeySet = new Set(DATE_KEYS);

      for (const [k, v] of Object.entries(existing)) {
        if (v === undefined || v === null) continue;
        if (k === 'originalArrivalTimestamp') continue;
        if (arrivalKeySet.has(k) || entryKeySet.has(k)) {
          payload[k] = buildMatchingTimeValue(v, newEntryTimeMillis, newArrivalTime);
          updatedAnyTimeField = true;
        } else if (newDate && dateKeySet.has(k)) {
          payload[k] = buildMatchingDateValue(v, newEntryTimeMillis, newDate);
        }
      }
    }

    if (!updatedAnyTimeField) {
      payload.enteredAt = Timestamp.fromMillis(newEntryTimeMillis);
    }

    // Keep queueOrder consistent across active_queue if any documents carry queueOrder
    const docsWithOrder = allSnap.docs.filter((d) => {
      if (d.id.startsWith('_')) return false;
      const q = d.data()?.queueOrder;
      return q !== undefined && q !== null && !Number.isNaN(Number(q));
    });
    const activeDocs = allSnap.docs.filter((d) => !d.id.startsWith('_'));

    const batch = writeBatch(firestore);

    if (activeDocs.length > 1 && docsWithOrder.length === activeDocs.length) {
      // Android or caller maintains sequential queueOrder on every document: recompute 1..N chronologically
      const sortedDocs = activeDocs
        .map((d) => {
          const parsed = parseSingleActiveQueueRecord(d.id, d.data());
          const effectiveMillis =
            d.id === bikeId ? newEntryTimeMillis : parsed?.entryTimeMillis ?? Date.now();
          return { docSnap: d, effectiveMillis };
        })
        .sort((a, b) => a.effectiveMillis - b.effectiveMillis);

      sortedDocs.forEach((entry, idx) => {
        const nextOrder = idx + 1;
        if (entry.docSnap.id === bikeId) {
          batch.update(entry.docSnap.ref, { ...payload, queueOrder: nextOrder });
        } else if (Number(entry.docSnap.data()?.queueOrder) !== nextOrder) {
          batch.update(entry.docSnap.ref, { queueOrder: nextOrder });
        }
      });
    } else {
      // Clear any manual queueOrder overrides so all clients sort strictly by entryTimeMillis
      payload.queueOrder = deleteField();
      batch.update(targetRef, payload);
      docsWithOrder.forEach((d) => {
        if (d.id !== bikeId) {
          batch.update(d.ref, { queueOrder: deleteField() });
        }
      });
    }

    await batch.commit();
    return { success: true };
  } catch (err: any) {
    console.warn('Firestore update (time) for active_queue failed:', err);
    return { success: false, error: err?.message || 'Failed to update bike arrival time in Firestore' };
  }
}

/**
 * Parse a single document from Firestore collection "ready_for_pickup"
 */
export function parseSingleReadyRecord(key: string, value: any): FirebaseReadyBikeRecord | null {
  if (key.startsWith('_')) return null;
  if (!value || typeof value !== 'object') return null;

  const bikeNo = String(value.bikeNumber || value.bike_number || value.bikeNo || key).replace(/^#/, '').trim();
  if (!bikeNo) return null;

  let detectedEntryMillis = pickMillis(value, ENTRY_MILLIS_KEYS, {
    excludePattern: /ready|complet|pick|announc|start|progress|updat|modif|expir/i,
  });
  let detectedCompMillis = pickMillis(value, COMPLETION_MILLIS_KEYS, {
    includePattern: /ready|complet|finish|done/i,
  });

  const arrival = pickTimeString(value, ARRIVAL_TIME_KEYS, detectedEntryMillis ?? detectedCompMillis);
  const completion = pickTimeString(value, COMPLETION_TIME_KEYS, detectedCompMillis ?? detectedEntryMillis);
  const dateStr = pickDateString(value, DATE_KEYS, detectedEntryMillis ?? detectedCompMillis);

  if (detectedEntryMillis === undefined) {
    const combinedArrival = toMillis(`${dateStr} ${arrival}`);
    if (combinedArrival !== undefined) {
      detectedEntryMillis = combinedArrival;
    }
  }
  if (detectedCompMillis === undefined) {
    const combinedComp = toMillis(`${dateStr} ${completion}`);
    if (combinedComp !== undefined) {
      detectedCompMillis = combinedComp;
    }
  }

  const entryMillis = detectedEntryMillis ?? detectedCompMillis ?? Date.now();
  const compMillis = detectedCompMillis ?? detectedEntryMillis ?? Date.now();
  const readyMillis = toMillis(value.readyTimeMillis) ?? compMillis;
  const status = String(value.status || 'READY');
  const serviceStartMillis = pickMillis(value, SERVICE_START_MILLIS_KEYS, {
    includePattern: /start|progress|bay/i,
  });
  const hasExplicitStartTime = SERVICE_START_TIME_KEYS.some(
    (k) => value[k] !== undefined && value[k] !== null && value[k] !== ''
  );
  const serviceStart =
    hasExplicitStartTime || serviceStartMillis !== undefined
      ? pickTimeString(value, SERVICE_START_TIME_KEYS, serviceStartMillis)
      : undefined;

  return {
    id: String(key),
    bikeNumber: bikeNo,
    arrivalTime: arrival,
    completionTime: completion,
    completionTimeMillis: compMillis,
    readyTimeMillis: readyMillis,
    date: dateStr,
    entryTimeMillis: entryMillis,
    status,
    lastAnnouncedMillis: toMillis(value.lastAnnouncedMillis),
    jobCardId: value.jobCardId || `JC-${bikeNo}`,
    notes: value.notes || '',
    serviceStartTime: serviceStart,
    serviceStartTimeMillis: serviceStartMillis,
  };
}

/**
 * Sort and deduplicate ready for pickup records in memory
 */
export function sortReadyForPickup(items: FirebaseReadyBikeRecord[]): FirebaseReadyBikeRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const diff = (a.readyTimeMillis || a.completionTimeMillis || 0) - (b.readyTimeMillis || b.completionTimeMillis || 0);
    if (diff !== 0) return diff;
    return (a.entryTimeMillis || 0) - (b.entryTimeMillis || 0);
  });

  const seenNumbers = new Set<string>();
  return sorted.filter((item) => {
    if (seenNumbers.has(item.bikeNumber)) return false;
    seenNumbers.add(item.bikeNumber);
    return true;
  });
}

/**
 * Parse raw object map into sorted ready_for_pickup records
 */
export function parseReadyForPickupSnapshot(data: any): FirebaseReadyBikeRecord[] {
  if (!data || typeof data !== 'object') {
    return [];
  }

  const items: FirebaseReadyBikeRecord[] = [];
  Object.entries(data).forEach(([key, value]: [string, any]) => {
    const record = parseSingleReadyRecord(key, value);
    if (record) {
      items.push(record);
    }
  });

  return sortReadyForPickup(items);
}

/**
 * Granular incremental listener subscription to Firestore collection "ready_for_pickup".
 */
export function subscribeToReadyForPickup(
  handlerOrCallback: ((items: FirebaseReadyBikeRecord[]) => void) | QueueChildListenerHandlers<FirebaseReadyBikeRecord>,
  onError?: (err: any) => void
): () => void {
  const isFunction = typeof handlerOrCallback === 'function';
  const handlers: QueueChildListenerHandlers<FirebaseReadyBikeRecord> = isFunction
    ? { onListChange: handlerOrCallback }
    : handlerOrCallback;

  const itemsMap = new Map<string, FirebaseReadyBikeRecord>();
  let unsub: (() => void) | null = null;
  let hasInitialSnapshot = false;

  const emitListChange = () => {
    if (handlers.onListChange) {
      handlers.onListChange(sortReadyForPickup(Array.from(itemsMap.values())));
    }
  };

  try {
    const colRef = collection(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION);
    unsub = onSnapshot(
      colRef,
      (snapshot) => {
        handlers.onConnected?.();
        let changed = false;
        snapshot.docChanges().forEach((change) => {
          const key = change.doc.id;
          if (!key || key.startsWith('_')) return;

          if (change.type === 'added') {
            const record = parseSingleReadyRecord(key, change.doc.data({ serverTimestamps: 'estimate' }));
            if (!record) return;
            itemsMap.set(key, record);
            handlers.onChildAdded?.(record);
            changed = true;
          } else if (change.type === 'modified') {
            const record = parseSingleReadyRecord(key, change.doc.data({ serverTimestamps: 'estimate' }));
            if (!record) return;
            itemsMap.set(key, record);
            handlers.onChildChanged?.(record);
            changed = true;
          } else if (change.type === 'removed') {
            const removedData = change.doc.data();
            const removed = itemsMap.get(key);
            itemsMap.delete(key);
            const bikeNo = String(
              removed?.bikeNumber || removedData?.bikeNumber || removedData?.bike_number || key
            )
              .replace(/^#/, '')
              .trim();
            for (const [k, v] of Array.from(itemsMap.entries())) {
              if (v.id === key || v.bikeNumber === bikeNo) {
                itemsMap.delete(k);
              }
            }
            handlers.onChildRemoved?.(key, bikeNo);
            changed = true;
          }
        });

        if (changed || !hasInitialSnapshot) {
          hasInitialSnapshot = true;
          emitListChange();
        }
      },
      (error) => {
        console.warn('Firestore onSnapshot error for ready_for_pickup:', error);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    console.error('Failed to attach Firestore listener for ready_for_pickup:', err);
    if (onError) onError(err);
  }

  return () => {
    if (unsub) {
      try {
        unsub();
      } catch (e) {
        // ignore
      }
    }
    itemsMap.clear();
  };
}

/**
 * One-off fetch from Firestore collection "ready_for_pickup"
 */
export async function fetchReadyForPickup(): Promise<FirebaseReadyBikeRecord[]> {
  try {
    const colRef = collection(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION);
    const snapshot = await getDocs(colRef);
    const items: FirebaseReadyBikeRecord[] = [];
    snapshot.forEach((docSnap) => {
      if (docSnap.id.startsWith('_')) return;
      const record = parseSingleReadyRecord(docSnap.id, docSnap.data());
      if (record) items.push(record);
    });
    return sortReadyForPickup(items);
  } catch (err) {
    console.warn('Firestore fetch for ready_for_pickup failed:', err);
    return [];
  }
}

/**
 * Add a bike to the Firestore collection "ready_for_pickup"
 */
export async function addBikeToReadyForPickup(bikeData: {
  id?: string;
  bikeNumber: string;
  arrivalTime?: string;
  completionTime?: string;
  date?: string;
  entryTimeMillis?: number;
  completionTimeMillis?: number;
  readyTimeMillis?: number;
  status?: string;
  jobCardId?: string;
  serviceStartTime?: string;
  serviceStartTimeMillis?: number;
}): Promise<{ success: boolean; item?: FirebaseReadyBikeRecord; error?: string }> {
  const cleanBikeNo = bikeData.bikeNumber.trim().replace(/^#/, '');
  if (!cleanBikeNo) {
    return { success: false, error: 'Invalid bike number' };
  }

  const id = bikeData.id || generateQueueId();
  const now = Date.now();
  const entryTimeMillis = bikeData.entryTimeMillis || now;
  const arrivalTime = bikeData.arrivalTime || formatQueueTime(new Date(entryTimeMillis));
  const completionTime = bikeData.completionTime || formatQueueTime(new Date(now));
  const dateStr = bikeData.date || formatQueueDate(new Date(entryTimeMillis));
  const completionTimeMillis = bikeData.completionTimeMillis || now;
  const readyTimeMillis = bikeData.readyTimeMillis || completionTimeMillis;

  // Purge any existing records with the same bikeNumber in ready_for_pickup
  try {
    const dupQuery = query(
      collection(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION),
      where('bikeNumber', 'in', [cleanBikeNo, `#${cleanBikeNo}`])
    );
    const dupSnap = await getDocs(dupQuery);
    for (const d of dupSnap.docs) {
      if (d.id !== id && !d.id.startsWith('_')) {
        await deleteDoc(doc(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION, d.id));
      }
    }
  } catch (e) {
    // continue
  }

  const newRecord: FirebaseReadyBikeRecord = {
    id,
    bikeNumber: cleanBikeNo,
    arrivalTime,
    completionTime,
    completionTimeMillis,
    readyTimeMillis,
    date: dateStr,
    entryTimeMillis,
    lastAnnouncedMillis: now,
    status: bikeData.status || 'READY',
    jobCardId: bikeData.jobCardId || `JC-${cleanBikeNo}`,
    serviceStartTime: bikeData.serviceStartTime,
    serviceStartTimeMillis: bikeData.serviceStartTimeMillis,
  };

  try {
    const docRef = doc(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION, id);
    await setDoc(docRef, stripUndefined(newRecord));
    return { success: true, item: newRecord };
  } catch (err: any) {
    console.warn('Firestore setDoc for ready_for_pickup failed:', err);
    return { success: false, error: err?.message || 'Failed to add bike to ready_for_pickup in Firestore' };
  }
}

/**
 * Remove a bike from the Firestore collection "ready_for_pickup"
 */
export async function removeBikeFromReadyForPickup(bikeId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await deleteDoc(doc(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION, bikeId));
    return { success: true };
  } catch (err: any) {
    console.warn('Firestore deleteDoc for ready_for_pickup failed:', err);
    return { success: false, error: err?.message || 'Failed to remove bike from ready_for_pickup in Firestore' };
  }
}

/**
 * Clear all bike documents from Firestore collection "ready_for_pickup"
 */
export async function clearAllReadyForPickup(): Promise<{ success: boolean; error?: string }> {
  try {
    const colRef = collection(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION);
    const snapshot = await getDocs(colRef);
    const batch = writeBatch(firestore);
    let count = 0;
    snapshot.docs.forEach((docSnap) => {
      if (!docSnap.id.startsWith('_')) {
        batch.delete(docSnap.ref);
        count++;
      }
    });
    if (count > 0) {
      await batch.commit();
    }
    return { success: true };
  } catch (err: any) {
    console.warn('Firestore batch clear ready_for_pickup failed:', err);
    return { success: false, error: err?.message || 'Failed to clear ready_for_pickup in Firestore' };
  }
}

/**
 * Parse a single document from Firestore collection "in_progress"
 */
export function parseSingleInProgressRecord(key: string, value: any): FirebaseInProgressBikeRecord | null {
  if (key.startsWith('_')) return null;
  if (!value || typeof value !== 'object') return null;

  const bikeNo = String(value.bikeNumber || value.bike_number || value.bikeNo || key).replace(/^#/, '').trim();
  if (!bikeNo) return null;

  let detectedEntryMillis = pickMillis(value, ENTRY_MILLIS_KEYS, {
    excludePattern: /ready|complet|pick|announc|start|progress|updat|modif|expir/i,
  });
  let detectedServiceStartMillis = pickMillis(value, SERVICE_START_MILLIS_KEYS, {
    includePattern: /start|progress|bay/i,
  });

  // If no explicit entry timestamp was found, fall back to service start timestamp before Date.now()
  const baseMillisForArrival = detectedEntryMillis ?? detectedServiceStartMillis;
  const baseMillisForStart = detectedServiceStartMillis ?? detectedEntryMillis;

  const arrival = pickTimeString(value, ARRIVAL_TIME_KEYS, baseMillisForArrival);
  const hasExplicitStartTime = SERVICE_START_TIME_KEYS.some(
    (k) => value[k] !== undefined && value[k] !== null && value[k] !== ''
  );
  const serviceStart =
    hasExplicitStartTime || detectedServiceStartMillis !== undefined
      ? pickTimeString(value, SERVICE_START_TIME_KEYS, baseMillisForStart)
      : arrival;
  const dateStr = pickDateString(value, DATE_KEYS, baseMillisForArrival);

  if (detectedEntryMillis === undefined) {
    const combinedArrival = toMillis(`${dateStr} ${arrival}`);
    if (combinedArrival !== undefined) {
      detectedEntryMillis = combinedArrival;
    }
  }
  if (detectedServiceStartMillis === undefined) {
    let combinedStart = toMillis(`${dateStr} ${serviceStart}`);
    if (combinedStart !== undefined) {
      // Handle midnight crossover (e.g., queued at 10:55 PM, started at 12:34 AM next morning)
      if (detectedEntryMillis !== undefined && combinedStart < detectedEntryMillis - 6 * 3600 * 1000) {
        combinedStart += 24 * 60 * 60 * 1000;
      }
      detectedServiceStartMillis = combinedStart;
    }
  }

  const entryMillis = detectedEntryMillis ?? detectedServiceStartMillis ?? Date.now();
  const serviceStartMillis = detectedServiceStartMillis ?? entryMillis;
  const status = String(value.status || 'IN SERVICING');

  return {
    id: String(key),
    bikeNumber: bikeNo,
    arrivalTime: arrival,
    serviceStartTime: serviceStart,
    serviceStartTimeMillis: serviceStartMillis,
    date: dateStr,
    entryTimeMillis: entryMillis,
    status,
    jobCardId: value.jobCardId || `JC-${bikeNo}`,
    notes: value.notes || '',
    pushedBack: Boolean(value.pushedBack || value.isPushBack || value.restoredFromReady),
    silent: Boolean(value.silent),
  };
}

/**
 * Sort and deduplicate in_progress records in memory (oldest started first, newcomers after)
 */
export function sortInProgressQueue(items: FirebaseInProgressBikeRecord[]): FirebaseInProgressBikeRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const startDiff = (a.serviceStartTimeMillis || a.entryTimeMillis || 0) - (b.serviceStartTimeMillis || b.entryTimeMillis || 0);
    if (startDiff !== 0) return startDiff;
    return (a.entryTimeMillis || 0) - (b.entryTimeMillis || 0);
  });

  const seenNumbers = new Set<string>();
  return sorted.filter((item) => {
    if (seenNumbers.has(item.bikeNumber)) return false;
    seenNumbers.add(item.bikeNumber);
    return true;
  });
}

/**
 * Parse raw object map into sorted in_progress records
 */
export function parseInProgressSnapshot(data: any): FirebaseInProgressBikeRecord[] {
  if (!data || typeof data !== 'object') {
    return [];
  }

  const items: FirebaseInProgressBikeRecord[] = [];
  Object.entries(data).forEach(([key, value]: [string, any]) => {
    const record = parseSingleInProgressRecord(key, value);
    if (record) {
      items.push(record);
    }
  });

  return sortInProgressQueue(items);
}

/**
 * Granular incremental listener subscription to Firestore collection "in_progress".
 */
export function subscribeToInProgress(
  handlerOrCallback: ((items: FirebaseInProgressBikeRecord[]) => void) | QueueChildListenerHandlers<FirebaseInProgressBikeRecord>,
  onError?: (err: any) => void
): () => void {
  const isFunction = typeof handlerOrCallback === 'function';
  const handlers: QueueChildListenerHandlers<FirebaseInProgressBikeRecord> = isFunction
    ? { onListChange: handlerOrCallback }
    : handlerOrCallback;

  const itemsMap = new Map<string, FirebaseInProgressBikeRecord>();
  let unsub: (() => void) | null = null;
  let hasInitialSnapshot = false;

  const emitListChange = () => {
    if (handlers.onListChange) {
      handlers.onListChange(sortInProgressQueue(Array.from(itemsMap.values())));
    }
  };

  try {
    const colRef = collection(firestore, FIRESTORE_IN_PROGRESS_COLLECTION);
    unsub = onSnapshot(
      colRef,
      (snapshot) => {
        handlers.onConnected?.();
        let changed = false;
        snapshot.docChanges().forEach((change) => {
          const key = change.doc.id;
          if (!key || key.startsWith('_')) return;

          if (change.type === 'added') {
            const record = parseSingleInProgressRecord(key, change.doc.data({ serverTimestamps: 'estimate' }));
            if (!record) return;
            itemsMap.set(key, record);
            handlers.onChildAdded?.(record);
            changed = true;
          } else if (change.type === 'modified') {
            const record = parseSingleInProgressRecord(key, change.doc.data({ serverTimestamps: 'estimate' }));
            if (!record) return;
            itemsMap.set(key, record);
            handlers.onChildChanged?.(record);
            changed = true;
          } else if (change.type === 'removed') {
            const removedData = change.doc.data();
            const removed = itemsMap.get(key);
            itemsMap.delete(key);
            const bikeNo = String(
              removed?.bikeNumber || removedData?.bikeNumber || removedData?.bike_number || key
            )
              .replace(/^#/, '')
              .trim();
            for (const [k, v] of Array.from(itemsMap.entries())) {
              if (v.id === key || v.bikeNumber === bikeNo) {
                itemsMap.delete(k);
              }
            }
            handlers.onChildRemoved?.(key, bikeNo);
            changed = true;
          }
        });

        if (changed || !hasInitialSnapshot) {
          hasInitialSnapshot = true;
          emitListChange();
        }
      },
      (error) => {
        console.warn('Firestore onSnapshot error for in_progress:', error);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    console.error('Failed to attach Firestore listener for in_progress:', err);
    if (onError) onError(err);
  }

  return () => {
    if (unsub) {
      try {
        unsub();
      } catch (e) {
        // ignore
      }
    }
    itemsMap.clear();
  };
}

/**
 * One-off fetch from Firestore collection "in_progress"
 */
export async function fetchInProgressQueue(): Promise<FirebaseInProgressBikeRecord[]> {
  try {
    const colRef = collection(firestore, FIRESTORE_IN_PROGRESS_COLLECTION);
    const snapshot = await getDocs(colRef);
    const items: FirebaseInProgressBikeRecord[] = [];
    snapshot.forEach((docSnap) => {
      if (docSnap.id.startsWith('_')) return;
      const record = parseSingleInProgressRecord(docSnap.id, docSnap.data());
      if (record) items.push(record);
    });
    return sortInProgressQueue(items);
  } catch (err) {
    console.warn('Firestore fetch for in_progress failed:', err);
    return [];
  }
}

/**
 * Add a bike to the Firestore collection "in_progress"
 */
export async function addBikeToInProgress(bikeData: {
  id?: string;
  bikeNumber: string;
  arrivalTime?: string;
  serviceStartTime?: string;
  date?: string;
  entryTimeMillis?: number;
  serviceStartTimeMillis?: number;
  status?: string;
  jobCardId?: string;
  notes?: string;
  pushedBack?: boolean;
  silent?: boolean;
}): Promise<{ success: boolean; item?: FirebaseInProgressBikeRecord; error?: string }> {
  const cleanBikeNo = bikeData.bikeNumber.trim().replace(/^#/, '');
  if (!cleanBikeNo) {
    return { success: false, error: 'Invalid bike number' };
  }

  const id = bikeData.id || generateQueueId();
  const now = Date.now();
  const entryTimeMillis = bikeData.entryTimeMillis || now;
  const arrivalTime = bikeData.arrivalTime || formatQueueTime(new Date(entryTimeMillis));
  const serviceStartTime = bikeData.serviceStartTime || arrivalTime;
  const dateStr = bikeData.date || formatQueueDate(new Date(entryTimeMillis));
  const serviceStartTimeMillis = bikeData.serviceStartTimeMillis || entryTimeMillis;

  // Purge any existing records with the same bikeNumber in in_progress
  try {
    const dupQuery = query(
      collection(firestore, FIRESTORE_IN_PROGRESS_COLLECTION),
      where('bikeNumber', 'in', [cleanBikeNo, `#${cleanBikeNo}`])
    );
    const dupSnap = await getDocs(dupQuery);
    for (const d of dupSnap.docs) {
      if (d.id !== id && !d.id.startsWith('_')) {
        await deleteDoc(doc(firestore, FIRESTORE_IN_PROGRESS_COLLECTION, d.id));
      }
    }
  } catch (e) {
    // continue
  }

  const newRecord: FirebaseInProgressBikeRecord = {
    id,
    bikeNumber: cleanBikeNo,
    arrivalTime,
    serviceStartTime,
    serviceStartTimeMillis,
    date: dateStr,
    entryTimeMillis,
    status: bikeData.status || 'IN SERVICING',
    jobCardId: bikeData.jobCardId || `JC-${cleanBikeNo}`,
    notes: bikeData.notes || '',
    pushedBack: bikeData.pushedBack ?? false,
    silent: bikeData.silent ?? false,
  };

  try {
    const docRef = doc(firestore, FIRESTORE_IN_PROGRESS_COLLECTION, id);
    await setDoc(docRef, stripUndefined(newRecord));
    return { success: true, item: newRecord };
  } catch (err: any) {
    console.warn('Firestore setDoc for in_progress failed:', err);
    return { success: false, error: err?.message || 'Failed to add bike to in_progress in Firestore' };
  }
}

/**
 * Remove a bike from the Firestore collection "in_progress"
 */
export async function removeBikeFromInProgress(bikeId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await deleteDoc(doc(firestore, FIRESTORE_IN_PROGRESS_COLLECTION, bikeId));
    return { success: true };
  } catch (err: any) {
    console.warn('Firestore deleteDoc for in_progress failed:', err);
    return { success: false, error: err?.message || 'Failed to remove bike from in_progress in Firestore' };
  }
}

/**
 * Clear all bike documents from Firestore collection "in_progress"
 */
export async function clearAllInProgress(): Promise<{ success: boolean; error?: string }> {
  try {
    const colRef = collection(firestore, FIRESTORE_IN_PROGRESS_COLLECTION);
    const snapshot = await getDocs(colRef);
    const batch = writeBatch(firestore);
    let count = 0;
    snapshot.docs.forEach((docSnap) => {
      if (!docSnap.id.startsWith('_')) {
        batch.delete(docSnap.ref);
        count++;
      }
    });
    if (count > 0) {
      await batch.commit();
    }
    return { success: true };
  } catch (err: any) {
    console.warn('Firestore batch clear in_progress failed:', err);
    return { success: false, error: err?.message || 'Failed to clear in_progress in Firestore' };
  }
}

/**
 * Broadcast a voice & visual announcement to all TV displays via Firestore
 * and local browser broadcast channels for instant zero-latency sync.
 */
export async function broadcastTvAnnouncement(data: {
  bikeId?: string;
  bikeNumber: string;
  targetView?: 'ready' | 'in_progress';
  arrivedTime?: string;
  readyTime?: string;
  serviceStartTime?: string;
  triggerSource?: 'bell_click' | 'status_change' | 'manual';
}): Promise<{ success: boolean; item?: TvAnnouncementRecord; error?: string }> {
  const cleanBikeNo = String(data.bikeNumber || '').replace(/^#/, '').trim();
  if (!cleanBikeNo) {
    return { success: false, error: 'Invalid bike number for announcement' };
  }

  const id = generateQueueId();
  const now = Date.now();
  const record: TvAnnouncementRecord = {
    id,
    bikeId: data.bikeId,
    bikeNumber: cleanBikeNo,
    targetView: data.targetView || 'ready',
    arrivedTime: data.arrivedTime || formatQueueTime(),
    readyTime: data.readyTime || formatQueueTime(),
    serviceStartTime: data.serviceStartTime || '',
    timestamp: now,
    triggerSource: data.triggerSource || 'bell_click',
  };

  // 1. Instant local trigger across window & browser tabs
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aat-tv-announcement', { detail: record }));
      if ('BroadcastChannel' in window) {
        const bc = new BroadcastChannel('aat_tv_announcements');
        bc.postMessage(record);
        bc.close();
      }
    }
  } catch (e) {
    // Non-fatal local dispatch error
  }

  // 2. Firestore broadcast across all standard announcement channels
  const writeTasks: Array<Promise<any>> = [];

  // 2a. Latest announcement doc inside ready_for_pickup
  const annDocRef = doc(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION, FIRESTORE_TV_ANNOUNCEMENT_DOC_ID);
  writeTasks.push(setDoc(annDocRef, stripUndefined(record)));

  // 2b. Dedicated tv_announcements collection document (matches RTDB node name)
  const tvAnnDocRef = doc(firestore, FIRESTORE_TV_ANNOUNCEMENTS_COLLECTION, id);
  writeTasks.push(setDoc(tvAnnDocRef, stripUndefined(record)));

  // 2c. Update lastAnnouncedMillis on the ready_for_pickup bike document itself
  const updateReadyBikeAnnouncement = async () => {
    let targetBikeId = data.bikeId;
    if (!targetBikeId) {
      const q = query(
        collection(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION),
        where('bikeNumber', 'in', [cleanBikeNo, `#${cleanBikeNo}`])
      );
      const snap = await getDocs(q);
      const match = snap.docs.find((d) => !d.id.startsWith('_'));
      targetBikeId = match?.id;
    }

    if (targetBikeId && !targetBikeId.startsWith('_')) {
      const bikeDocRef = doc(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION, targetBikeId);
      await updateDoc(bikeDocRef, {
        lastAnnouncedMillis: now,
        lastAnnouncedId: id,
        announcementTrigger: record.triggerSource,
      });
    } else {
      throw new Error('Ready bike document not found for lastAnnouncedMillis update');
    }
  };
  writeTasks.push(updateReadyBikeAnnouncement());

  const results = await Promise.allSettled(writeTasks);
  const succeeded = results.some((r) => r.status === 'fulfilled');

  if (!succeeded) {
    const firstErr = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    const message = firstErr?.reason?.message || 'Failed to broadcast announcement to Firestore';
    console.warn('Firestore broadcastTvAnnouncement failed:', firstErr?.reason);
    return { success: false, error: message };
  }

  return { success: true, item: record };
}

/**
 * Subscribe to live TV announcements from Firestore and local BroadcastChannel.
 */
export function subscribeToTvAnnouncements(
  callback: (announcement: TvAnnouncementRecord) => void,
  onError?: (err: any) => void
): () => void {
  const processedIds = new Set<string>();
  const mountedAt = Date.now();

  const handleIncomingRecord = (record: any, isInitialSnapshot = false) => {
    if (!record || typeof record !== 'object') return;
    const bikeNo = String(record.bikeNumber || '').replace(/^#/, '').trim();
    if (!bikeNo) return;

    const ts = toMillis(record.timestamp) || 0;
    const recId = String(record.id || `${bikeNo}-${ts}`);

    if (processedIds.has(recId)) return;
    processedIds.add(recId);

    // Keep bounded memory
    if (processedIds.size > 200) {
      const first = processedIds.values().next().value;
      if (first) processedIds.delete(first);
    }

    // On initial subscription hydration, ignore stale announcements older than 5 seconds
    if (isInitialSnapshot && ts > 0 && mountedAt - ts > 5000) {
      return;
    }

    callback({
      id: recId,
      bikeId: record.bikeId ? String(record.bikeId) : undefined,
      bikeNumber: bikeNo,
      targetView: record.targetView === 'in_progress' ? 'in_progress' : 'ready',
      arrivedTime: record.arrivedTime || formatQueueTime(),
      readyTime: record.readyTime || formatQueueTime(),
      serviceStartTime: record.serviceStartTime,
      timestamp: ts || Date.now(),
      triggerSource: record.triggerSource || 'bell_click',
    });
  };

  // 1. Local window CustomEvent listener
  const customEventListener = (evt: Event) => {
    const customEvt = evt as CustomEvent;
    if (customEvt && customEvt.detail) {
      handleIncomingRecord(customEvt.detail, false);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('aat-tv-announcement', customEventListener);
  }

  // 2. Local BroadcastChannel listener
  let bc: BroadcastChannel | null = null;
  try {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      bc = new BroadcastChannel('aat_tv_announcements');
      bc.onmessage = (event) => {
        if (event && event.data) {
          handleIncomingRecord(event.data, false);
        }
      };
    }
  } catch (e) {
    // Ignore BroadcastChannel errors
  }

  // 3a. Firestore onSnapshot listener on ready_for_pickup/_latest_announcement
  let unsubscribeReadyAnnDoc: (() => void) | null = null;
  let isInitialReadyAnnSnapshot = true;
  try {
    const annDocRef = doc(firestore, FIRESTORE_READY_FOR_PICKUP_COLLECTION, FIRESTORE_TV_ANNOUNCEMENT_DOC_ID);
    unsubscribeReadyAnnDoc = onSnapshot(
      annDocRef,
      (snapshot) => {
        const isFirst = isInitialReadyAnnSnapshot;
        isInitialReadyAnnSnapshot = false;
        if (snapshot.exists()) {
          handleIncomingRecord(snapshot.data({ serverTimestamps: 'estimate' }), isFirst);
        }
      },
      (error) => {
        console.warn('Firestore onSnapshot error for ready_for_pickup/_latest_announcement:', error);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    console.error('Failed to attach Firestore listener for ready_for_pickup/_latest_announcement:', err);
  }

  // 3b. Firestore onSnapshot listener on tv_announcements collection
  let unsubscribeTvAnnCol: (() => void) | null = null;
  let isInitialTvColSnapshot = true;
  try {
    const tvColRef = collection(firestore, FIRESTORE_TV_ANNOUNCEMENTS_COLLECTION);
    unsubscribeTvAnnCol = onSnapshot(
      tvColRef,
      (snapshot) => {
        const isFirst = isInitialTvColSnapshot;
        isInitialTvColSnapshot = false;
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added' || change.type === 'modified') {
            handleIncomingRecord(change.doc.data({ serverTimestamps: 'estimate' }), isFirst);
          }
        });
      },
      (error) => {
        console.warn('Firestore onSnapshot error for tv_announcements:', error);
      }
    );
  } catch (err) {
    console.error('Failed to attach Firestore listener for tv_announcements:', err);
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('aat-tv-announcement', customEventListener);
    }
    if (bc) {
      try {
        bc.close();
      } catch (e) {}
    }
    if (unsubscribeReadyAnnDoc) {
      try {
        unsubscribeReadyAnnDoc();
      } catch (e) {}
    }
    if (unsubscribeTvAnnCol) {
      try {
        unsubscribeTvAnnCol();
      } catch (e) {}
    }
  };
}

/**
 * Determine epoch timestamp for a visit history item for 90-day filtering/pruning.
 */
export function getVisitTimestampMillis(visit: any): number | null {
  if (!visit || typeof visit !== 'object') return null;
  const direct =
    toMillis(visit.pickupTimeMillis) ??
    toMillis(visit.completionTimeMillis) ??
    toMillis(visit.readyTimeMillis) ??
    toMillis(visit.entryTimeMillis) ??
    toMillis(visit.timestamp);
  if (direct !== undefined) return direct;

  if (typeof visit.date === 'string' && visit.date.trim()) {
    const parsed = Date.parse(visit.date);
    if (!isNaN(parsed)) return parsed;
  }
  return null;
}

/**
 * Filter a list of visits on the client side to keep only visits from the last 90 days.
 */
export function filterVisitsLast90Days<T extends Record<string, any>>(visits: T[], now = Date.now()): T[] {
  const cutoff = now - NINETY_DAYS_MS;
  return visits.filter((v) => {
    const ts = getVisitTimestampMillis(v);
    return ts === null || ts >= cutoff;
  });
}

/**
 * Append a completed visit to Firestore document `bike_visit_history/{bikeNumber}`,
 * pruning any visits older than 90 days before saving.
 */
export async function appendVisitToBikeHistory(
  visit: BikeHistoryVisitEntry
): Promise<{ success: boolean; error?: string }> {
  const cleanBikeNo = String(visit.bikeNumber || '').replace(/^#/, '').trim();
  if (!cleanBikeNo) {
    return { success: false, error: 'Invalid bike number' };
  }

  try {
    const now = Date.now();
    const histDocRef = doc(firestore, FIRESTORE_BIKE_VISIT_HISTORY_COLLECTION, cleanBikeNo);
    const snap = await getDoc(histDocRef);

    let existingVisits: any[] = [];
    if (snap.exists()) {
      const data = snap.data();
      if (Array.isArray(data?.visits)) {
        existingVisits = data.visits;
      } else if (data && typeof data === 'object' && (data.bikeNumber || data.entryTimeMillis || data.date)) {
        existingVisits = [{ id: data.id || snap.id, ...data }];
      }
    }

    const prunedExisting = filterVisitsLast90Days(existingVisits, now).filter((v) => v?.id !== visit.id);
    const cleanVisit = stripUndefined({ ...visit, bikeNumber: cleanBikeNo });
    const nextVisits = [cleanVisit, ...prunedExisting];

    await setDoc(
      histDocRef,
      {
        bikeNumber: cleanBikeNo,
        visits: nextVisits,
        updatedAt: now,
      },
      { merge: true }
    );

    return { success: true };
  } catch (err: any) {
    console.warn('Firestore appendVisitToBikeHistory failed:', err);
    return { success: false, error: err?.message || 'Failed to persist visit history to Firestore' };
  }
}

/**
 * Subscribe to all documents in Firestore collection "bike_visit_history"
 * (flattens each bike document's visits array and legacy flat visit docs, filtered to last 90 days).
 */
export function subscribeToAllBikeVisitHistory(
  callback: (visits: BikeHistoryVisitEntry[]) => void,
  onError?: (err: any) => void
): () => void {
  let unsub: (() => void) | null = null;

  try {
    const colRef = collection(firestore, FIRESTORE_BIKE_VISIT_HISTORY_COLLECTION);
    unsub = onSnapshot(
      colRef,
      (snapshot) => {
        const now = Date.now();
        const collected: BikeHistoryVisitEntry[] = [];

        snapshot.forEach((docSnap) => {
          if (docSnap.id.startsWith('_')) return;
          const data = docSnap.data();
          if (!data || typeof data !== 'object') return;

          const parseRawHistoryEntry = (rawVisit: any, fallbackId: string, fallbackBike?: string): BikeHistoryVisitEntry | null => {
            if (!rawVisit || typeof rawVisit !== 'object') return null;
            const bikeNo = String(rawVisit.bikeNumber || rawVisit.bike_number || fallbackBike || docSnap.id)
              .replace(/^#/, '')
              .trim();
            if (!bikeNo) return null;

            const detectedEntry = pickMillis(rawVisit, ENTRY_MILLIS_KEYS, {
              excludePattern: /ready|complet|pick|announc|start|progress|updat|modif|expir/i,
            });
            const detectedComp = pickMillis(rawVisit, COMPLETION_MILLIS_KEYS, {
              includePattern: /ready|complet|finish|done/i,
            });
            const detectedPickup = pickMillis(rawVisit, PICKUP_MILLIS_KEYS, {
              includePattern: /pick/i,
            });

            const entryMillis = detectedEntry ?? detectedComp ?? detectedPickup ?? now;
            const compMillis = detectedComp ?? detectedPickup ?? entryMillis;
            const pickupMillis = detectedPickup ?? compMillis;

            return {
              id: String(rawVisit.id || fallbackId),
              bikeNumber: bikeNo,
              arrivalTime: pickTimeString(rawVisit, ARRIVAL_TIME_KEYS, entryMillis),
              completionTime: pickTimeString(rawVisit, COMPLETION_TIME_KEYS, compMillis),
              pickupTime: pickTimeString(rawVisit, PICKUP_TIME_KEYS, pickupMillis),
              date: pickDateString(rawVisit, DATE_KEYS, pickupMillis),
              durationMinutes:
                Number(rawVisit.durationMinutes) || Math.max(1, Math.round((pickupMillis - entryMillis) / 60000)),
              entryTimeMillis: entryMillis,
              completionTimeMillis: compMillis,
              pickupTimeMillis: pickupMillis,
              status: String(rawVisit.status || 'PICKED'),
              jobCardId: rawVisit.jobCardId,
            };
          };

          if (Array.isArray(data.visits)) {
            data.visits.forEach((rawVisit: any, idx: number) => {
              const parsed = parseRawHistoryEntry(rawVisit, `${docSnap.id}-${idx}`, data.bikeNumber);
              if (parsed) collected.push(parsed);
            });
          } else {
            // Fallback for any flat visit document inside bike_visit_history
            const parsed = parseRawHistoryEntry(data, docSnap.id);
            if (parsed) collected.push(parsed);
          }
        });

        const recent = filterVisitsLast90Days(collected, now);
        recent.sort((a, b) => (b.pickupTimeMillis || b.entryTimeMillis) - (a.pickupTimeMillis || a.entryTimeMillis));
        callback(recent);
      },
      (error) => {
        console.warn('Firestore onSnapshot error for bike_visit_history:', error);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    console.error('Failed to attach Firestore listener for bike_visit_history:', err);
    if (onError) onError(err);
  }

  return () => {
    if (unsub) {
      try {
        unsub();
      } catch (e) {
        // ignore
      }
    }
  };
}
