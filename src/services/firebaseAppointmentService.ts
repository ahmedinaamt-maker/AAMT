import { database, firestore, firebaseConfig, ref, get } from '../lib/firebase';
import { update, push, set, onValue } from 'firebase/database';
import { doc, getDoc } from 'firebase/firestore';

export const RTDB_BASE_URL = 'https://advance-auto-motor-tradin-g-default-rtdb.asia-southeast1.firebasedatabase.app';

export interface FirestoreRiderData {
  riderId: string;
  name: string;
  currentBike: string;
  phone?: string;
  status?: string;
  bikeModel?: string;
  deployedTo?: string;
}

export interface FirebaseAppointmentRecord {
  id: string; // RTDB node key (e.g. appt_2026_1)
  appointmentNumber: string; // e.g. "1" -> Appt #1
  bikePlate: string; // e.g. "12665"
  bookingType: string; // e.g. "MANUAL"
  riderName: string; // e.g. "Jackson odhiambo juma Doha 0 SW"
  riderPhone: string; // e.g. "70693974"
  riderId: string; // e.g. "1051673"
  dateFormatted: string; // e.g. "26-10-2026"
  timeFormatted: string; // e.g. "11:00 AM"
  fullTimeDisplay: string; // e.g. "26-10-2026 @ 11:00 AM"
  serviceType: string; // e.g. "SERVICE_APPOINTMENT"
  status: 'CONFIRMED' | 'MISSED' | 'COMPLETED' | string;
  notes?: string;
  issues?: string;
  preferredDate?: number;
  raw?: any;
}

export function parseAppointmentDateTime(item: any): {
  dateFormatted: string;
  timeFormatted: string;
  fullDisplay: string;
} {
  // Match [Manual: 11:00 AM], [Time: 08:00 AM], [Slot: 08:00 AM], [Slot 1: 08:00 AM], [Slot #1: 08:00 AM]
  const notesStr = typeof item.notes === 'string' ? item.notes : '';
  const tagTimeMatch = notesStr.match(/\[(?:Manual|Time|Slot(?:\s*#?\d+)?):\s*([^\]]+)\]/i);
  let timeStr = '';
  if (tagTimeMatch) {
    const rawTagVal = tagTimeMatch[1].trim();
    const clockMatch = rawTagVal.match(/(\d{1,2}:\d{2}\s*(?:AM|PM))/i);
    timeStr = clockMatch ? clockMatch[1].toUpperCase().replace(/\s+/, ' ') : rawTagVal;
  }

  // Also check explicit slot/time fields before trusting preferredDate's clock (which is often 12:00 PM noon)
  if (!timeStr) {
    const explicitTime = item.slotTime || item.slot_time || item.timeSlot || item.time;
    if (typeof explicitTime === 'string' && explicitTime.trim()) {
      const clockMatch = explicitTime.match(/(\d{1,2}:\d{2}\s*(?:AM|PM))/i);
      timeStr = clockMatch ? clockMatch[1].toUpperCase().replace(/\s+/, ' ') : explicitTime.trim();
    }
  }

  let dateStr = '';
  if (item.preferredDate) {
    const d = new Date(Number(item.preferredDate));
    if (!isNaN(d.getTime())) {
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      dateStr = `${day}-${month}-${year}`;
      if (!timeStr) {
        timeStr = d.toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });
      }
    }
  } else if (item.date) {
    dateStr = String(item.date);
  }

  if (!dateStr) dateStr = '-';
  if (!timeStr) timeStr = item.timeSlot || item.time || '-';

  return {
    dateFormatted: dateStr,
    timeFormatted: timeStr,
    fullDisplay: `${dateStr} @ ${timeStr}`,
  };
}

export function extractRiderId(item: any): string {
  if (item.riderId) return String(item.riderId);
  if (item.rider_id) return String(item.rider_id);
  if (typeof item.notes === 'string') {
    const idMatch = item.notes.match(/\[ID:\s*([^\]]+)\]/i);
    if (idMatch) return idMatch[1].trim();
  }
  return '-';
}

export function extractBikePlate(item: any): string {
  const value =
    item.bikePlate ??
    item.bike_plate ??
    item.bikeNumber ??
    item.bike_number ??
    item.bikeNo ??
    item.bike_no ??
    item.plateNumber ??
    item.plate_number ??
    item.currentBike ??
    item.current_bike ??
    item.vehicleNumber ??
    item.vehicle_number ??
    item.vehicleNo ??
    item.registrationNumber ??
    item.registration_number ??
    item.bikeRegistration ??
    item.plate ??
    item.bike;

  if (value === undefined || value === null) return '-';
  const trimmed = String(value).trim();
  return trimmed || '-';
}

/**
 * Extract clean user-written bike issues/requests from either explicit issue fields
 * or the notes string (stripping metadata tags like [Manual: ...], [ID: ...], [Time: ...]).
 */
export function extractAppointmentIssues(item: any): string {
  if (!item || typeof item !== 'object') return '';

  const parts: string[] = [];

  const candidateFields = [
    item.issues,
    item.issue,
    item.serviceNotes,
    item.service_notes,
    item.problem,
    item.complaint,
    item.remarks,
    item.description,
    item.notes,
  ];

  for (const raw of candidateFields) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw
      .replace(/\[(?:Manual|Time|ID|Type|Ref|Booking|Slot(?:\s*#?\d+)?):\s*[^\]]*\]/gi, '')
      .replace(/\s+/g, ' ')
      .replace(/^[|\s•\-:;,]+|[|\s•\-:;,]+$/g, '')
      .trim();
    if (cleaned && !parts.some((p) => p.toLowerCase() === cleaned.toLowerCase())) {
      parts.push(cleaned);
    }
  }

  return parts.join(' • ');
}

/**
 * Filter and parse appointments from Realtime Database node "appointments".
 * Any appointments marked MISSED or COMPLETED are excluded from Confirmed view.
 */
export function parseAppointmentsObject(data: any, filterConfirmedOnly: boolean = true): FirebaseAppointmentRecord[] {
  if (!data) return [];
  const list: FirebaseAppointmentRecord[] = [];

  if (typeof data === 'object') {
    Object.entries(data).forEach(([key, val]: [string, any]) => {
      if (!val || typeof val !== 'object') return;

      const rawStatus = String(val.status || 'CONFIRMED').toUpperCase();
      // If filtering for confirmed appointments only, skip MISSED and COMPLETED
      if (filterConfirmedOnly && (rawStatus === 'MISSED' || rawStatus === 'COMPLETED' || rawStatus === 'CANCELLED')) {
        return;
      }

      const { dateFormatted, timeFormatted, fullDisplay } = parseAppointmentDateTime(val);
      const riderId = extractRiderId(val);
      const bikePlate = extractBikePlate(val);

      const rawRiderName =
        val.riderName || val.rider_name || val.customerName || val.customer_name || val.name;
      const rawRiderPhone =
        val.riderPhone || val.rider_phone || val.customerPhone || val.customer_phone || val.phone;

      const record: FirebaseAppointmentRecord = {
        id: key,
        appointmentNumber: String(val.appointmentNumber || key.replace(/^appt_\d+_/, '') || '-'),
        bikePlate,
        bookingType: String(val.bookingType || val.booking_type || 'MANUAL').toUpperCase(),
        riderName: rawRiderName ? String(rawRiderName).trim() : '-',
        riderPhone: rawRiderPhone ? String(rawRiderPhone).trim() : '-',
        riderId,
        dateFormatted,
        timeFormatted,
        fullTimeDisplay: fullDisplay,
        serviceType: String(val.serviceType || 'SERVICE_APPOINTMENT'),
        status: rawStatus,
        notes: val.notes || '',
        issues: extractAppointmentIssues(val),
        preferredDate: val.preferredDate,
        raw: val,
      };

      list.push(record);
    });
  }

  // Sort by appointment number or key descending
  return list.sort((a, b) => {
    const numA = parseInt(a.appointmentNumber, 10);
    const numB = parseInt(b.appointmentNumber, 10);
    if (!isNaN(numA) && !isNaN(numB)) {
      return numA - numB;
    }
    return a.id.localeCompare(b.id);
  });
}

/**
 * Fetch all active confirmed appointments from Firebase Realtime Database node "appointments"
 */
export async function fetchFirebaseAppointments(): Promise<{
  success: boolean;
  appointments: FirebaseAppointmentRecord[];
  error?: string;
}> {
  try {
    // 1. Try Firebase SDK
    if (database) {
      try {
        const apptRef = ref(database, 'appointments');
        const snapshot = await get(apptRef);
        if (snapshot.exists()) {
          const val = snapshot.val();
          const list = parseAppointmentsObject(val, true);
          return { success: true, appointments: list };
        }
      } catch (sdkErr) {
        console.warn('Firebase SDK appointments fetch error, trying REST fallback', sdkErr);
      }
    }

    // 2. REST Fallback
    const res = await fetch(`${RTDB_BASE_URL}/appointments.json`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    const json = await res.json();
    if (!json) {
      return { success: true, appointments: [] };
    }

    const list = parseAppointmentsObject(json, true);
    return { success: true, appointments: list };
  } catch (err: any) {
    console.error('Failed to fetch appointments from Firebase RTDB:', err);
    return {
      success: false,
      appointments: [],
      error: err?.message || 'Error connecting to Firebase RTDB node appointments',
    };
  }
}

/**
 * Real-time subscription to Firebase RTDB node "appointments".
 * Automatically pushes new appointments or status changes in real-time.
 */
export function subscribeToFirebaseAppointments(
  onData: (appointments: FirebaseAppointmentRecord[]) => void,
  onError?: (error: any) => void
): () => void {
  let isSubscribed = true;
  let rtdbUnsubscribe: (() => void) | null = null;

  // 1. Firebase SDK Realtime WebSocket Listener (triggers instantaneously on any change)
  if (database) {
    try {
      const apptRef = ref(database, 'appointments');
      rtdbUnsubscribe = onValue(
        apptRef,
        (snapshot) => {
          if (!isSubscribed) return;
          if (snapshot.exists()) {
            const list = parseAppointmentsObject(snapshot.val(), true);
            onData(list);
          } else {
            onData([]);
          }
        },
        (error) => {
          console.warn('Firebase RTDB onValue warning:', error);
          if (onError) onError(error);
        }
      );
    } catch (e) {
      console.warn('Could not register RTDB onValue listener:', e);
    }
  }

  // 2. Automatic fast polling safety net (every 3 seconds)
  // Ensures any external client (like Android app writing via REST or different connection) is instantly reflected
  const intervalId = setInterval(async () => {
    if (!isSubscribed) return;
    try {
      const res = await fetch(`${RTDB_BASE_URL}/appointments.json`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (res.ok && isSubscribed) {
        const json = await res.json();
        const list = parseAppointmentsObject(json, true);
        onData(list);
      }
    } catch {
      // Quietly ignore background poll network hiccups
    }
  }, 3000);

  // Return unsubscribe handler
  return () => {
    isSubscribed = false;
    clearInterval(intervalId);
    if (rtdbUnsubscribe) {
      try {
        rtdbUnsubscribe();
      } catch (err) {
        console.warn('Error detaching RTDB listener:', err);
      }
    }
  };
}

/**
 * Update appointment status in Firebase RTDB
 */
export async function updateFirebaseAppointmentStatus(
  appointmentId: string,
  newStatus: 'CONFIRMED' | 'MISSED' | 'COMPLETED'
): Promise<{ success: boolean; error?: string }> {
  try {
    // 1. Try Firebase SDK
    if (database) {
      try {
        const itemRef = ref(database, `appointments/${appointmentId}`);
        await update(itemRef, { status: newStatus });
        return { success: true };
      } catch (sdkErr) {
        console.warn('Firebase SDK update error, trying REST fallback', sdkErr);
      }
    }

    // 2. REST Fallback
    const res = await fetch(`${RTDB_BASE_URL}/appointments/${appointmentId}.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus }),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    return { success: true };
  } catch (err: any) {
    console.error(`Failed to update appointment ${appointmentId} to ${newStatus}:`, err);
    return { success: false, error: err?.message || 'Failed to update status' };
  }
}

/**
 * Fetch rider data from Firestore "riders" collection by Rider ID.
 * Retrieves rider name, current bike number, phone, and metadata.
 */
export async function fetchRiderFromFirestore(riderId: string): Promise<{
  success: boolean;
  rider?: FirestoreRiderData;
  error?: string;
}> {
  const cleanId = riderId.trim();
  if (!cleanId) {
    return { success: false, error: 'Please enter a valid Rider ID' };
  }

  // 1. Try Firestore SDK getDoc
  try {
    if (firestore) {
      const docRef = doc(firestore, 'riders', cleanId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const d = snap.data();
        const name = String(d.name || d.riderName || d.fullName || '');
        const currentBike = String(d.currentBike || d.bikeNumber || d.bikePlate || '');
        const phone = String(d.phone || d.phoneNumber || d.contact || d.mobile || '');
        if (name || currentBike) {
          return {
            success: true,
            rider: {
              riderId: cleanId,
              name,
              currentBike,
              phone,
              status: d.status || '',
              bikeModel: d.bikeModel || '',
              deployedTo: d.deployedTo || '',
            },
          };
        }
      }
    }
  } catch (sdkErr) {
    console.warn('Firestore SDK getDoc warning, trying REST fallback:', sdkErr);
  }

  // 2. Direct REST endpoint fallback with project API Key
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/riders/${encodeURIComponent(cleanId)}?key=${firebaseConfig.apiKey}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const json = await res.json();
      const fields = json.fields || {};
      const name = fields.name?.stringValue || fields.riderName?.stringValue || fields.fullName?.stringValue || '';
      const currentBike = fields.currentBike?.stringValue || fields.bikeNumber?.stringValue || fields.bikePlate?.stringValue || '';
      const phone = fields.phone?.stringValue || fields.phoneNumber?.stringValue || fields.contact?.stringValue || '';

      if (name || currentBike) {
        return {
          success: true,
          rider: {
            riderId: cleanId,
            name,
            currentBike,
            phone,
            status: fields.status?.stringValue || '',
            bikeModel: fields.bikeModel?.stringValue || '',
            deployedTo: fields.deployedTo?.stringValue || '',
          },
        };
      }
    } else if (res.status === 404) {
      return { success: false, error: `Rider ID "${cleanId}" not found in Firestore riders collection.` };
    }
  } catch (restErr: any) {
    console.error('Firestore REST fetch error:', restErr);
  }

  return { success: false, error: `Rider ID "${cleanId}" not found in Firestore riders.` };
}

/**
 * Create a new manual appointment in Firebase RTDB node "appointments".
 * Follows the respective sequential pattern appt_{year}_{appointmentNumber}.
 */
export async function createFirebaseManualAppointment(data: {
  bikePlate: string;
  riderName: string;
  riderPhone: string;
  riderId?: string;
  timeSlot: string;
  dateStr?: string; // e.g. "28-10-2026" or "2026-10-28"
  notes?: string;
}): Promise<{ success: boolean; id?: string; error?: string }> {
  try {
    // 1. Determine next sequential appointment number by checking existing RTDB appointments
    let nextAppointmentNumber = 1;
    const year = new Date().getFullYear();

    try {
      const res = await fetch(`${RTDB_BASE_URL}/appointments.json`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const allAppointments = await res.json();
        if (allAppointments && typeof allAppointments === 'object') {
          const numbers: number[] = [];
          Object.keys(allAppointments).forEach((key) => {
            const match = key.match(/^appt_\d+_(\d+)$/);
            if (match) {
              const num = parseInt(match[1], 10);
              if (!isNaN(num)) numbers.push(num);
            }
            const record = allAppointments[key];
            if (record && record.appointmentNumber) {
              const num = parseInt(String(record.appointmentNumber), 10);
              if (!isNaN(num)) numbers.push(num);
            }
          });
          if (numbers.length > 0) {
            nextAppointmentNumber = Math.max(...numbers) + 1;
          }
        }
      }
    } catch (countErr) {
      console.warn('Could not fetch existing appointment numbers, using timestamp fallback:', countErr);
      nextAppointmentNumber = Math.floor(Date.now() % 10000);
    }

    const apptKey = `appt_${year}_${nextAppointmentNumber}`;
    const appointmentNumberStr = String(nextAppointmentNumber);

    // 2. Calculate preferredDate timestamp for the selected date and time
    let preferredDate = Date.now();
    if (data.dateStr) {
      let yr = year, mo = 10, dy = 28;
      if (data.dateStr.includes('-')) {
        const parts = data.dateStr.split('-');
        if (parts[0].length === 4) {
          // YYYY-MM-DD
          yr = parseInt(parts[0], 10);
          mo = parseInt(parts[1], 10);
          dy = parseInt(parts[2], 10);
        } else {
          // DD-MM-YYYY
          dy = parseInt(parts[0], 10);
          mo = parseInt(parts[1], 10);
          yr = parseInt(parts[2], 10);
        }
      }

      let hour = 9, min = 0;
      const timeMatch = data.timeSlot.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (timeMatch) {
        hour = parseInt(timeMatch[1], 10);
        min = parseInt(timeMatch[2], 10);
        const period = timeMatch[3].toUpperCase();
        if (period === 'PM' && hour < 12) hour += 12;
        if (period === 'AM' && hour === 12) hour = 0;
      }

      const targetDate = new Date(yr, mo - 1, dy, hour, min, 0, 0);
      if (!isNaN(targetDate.getTime())) {
        preferredDate = targetDate.getTime();
      }
    }

    // 3. Format notes to match the database pattern: [Manual: 11:00 AM] [ID: 1051673]
    const idTag = data.riderId ? ` [ID: ${data.riderId}]` : '';
    const extraNotes = data.notes?.trim() ? ` ${data.notes.trim()}` : '';
    const notesStr = `[Manual: ${data.timeSlot}]${idTag}${extraNotes}`;

    // 4. Build standard appointment object
    const newRecord = {
      appointmentNumber: appointmentNumberStr,
      bikePlate: data.bikePlate,
      bookingType: 'MANUAL',
      cooldownDaysSnapshot: 7,
      notes: notesStr,
      preferredDate,
      riderName: data.riderName,
      riderPhone: data.riderPhone,
      serviceType: 'SERVICE_APPOINTMENT',
      status: 'CONFIRMED',
    };

    // 5. Save to Firebase RTDB
    if (database) {
      try {
        const itemRef = ref(database, `appointments/${apptKey}`);
        await set(itemRef, newRecord);
        return { success: true, id: apptKey };
      } catch (sdkErr) {
        console.warn('SDK set error, using REST fallback', sdkErr);
      }
    }

    const res = await fetch(`${RTDB_BASE_URL}/appointments/${apptKey}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newRecord),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    return { success: true, id: apptKey };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to create manual appointment' };
  }
}

export interface ReleasedSlotSnapshot {
  daily_capacity: number;
  slot_times: Record<string, string>;
  slot_quantities: Record<string, number>;
  locked_at: number;
}

export interface FirebaseAppointmentSettings {
  appointments_per_day?: number;
  authorized_management_view?: boolean;
  cooldown_period?: number;
  cooldown_period_days?: number;
  countdown_target_formatted?: string;
  countdown_target_ms?: number;
  daily_booking_capacity?: number;
  disable_appointments?: boolean;
  disabled?: boolean;
  next_release_effective_date?: string;
  rebooking_interval_days?: number;
  release_am_pm?: 'AM' | 'PM';
  release_days_offset?: number;
  release_hour?: number;
  release_interval_window?: number;
  release_interval_window_days?: number;
  release_minute?: number;
  release_slot_times?: string;
  release_time?: string;
  released_slot_snapshots?: Record<string, ReleasedSlotSnapshot>;
  slot_times?: Record<string, string>;
  slot_quantities?: Record<string, number>;
  status?: string;
  suppressed_release_date?: string;
  updated_at?: number;
}

/**
 * Calculate the countdown target timestamp in Qatar Time (UTC+3)
 */
export function computeQatarReleaseTarget(
  releaseHour: number,
  releaseMinute: number,
  releasePeriod: 'AM' | 'PM'
): {
  targetMs: number;
  targetFormatted: string;
  secondsRemaining: number;
} {
  let hour24 = releaseHour % 12;
  if (releasePeriod === 'PM') hour24 += 12;

  const now = new Date();
  // UTC ms
  const utcMs = now.getTime() + (now.getTimezoneOffset() * 60 * 1000);
  // Qatar is UTC+3 (Arabian Standard Time)
  const qatarMs = utcMs + (3 * 3600 * 1000);
  const qatarDate = new Date(qatarMs);

  const targetQatar = new Date(qatarDate);
  targetQatar.setHours(hour24, releaseMinute, 0, 0);

  // If the target time today has already passed in Qatar, schedule for tomorrow
  if (targetQatar.getTime() <= qatarDate.getTime()) {
    targetQatar.setDate(targetQatar.getDate() + 1);
  }

  const diffMs = targetQatar.getTime() - qatarDate.getTime();
  const secondsRemaining = Math.max(0, Math.floor(diffMs / 1000));

  const yr = targetQatar.getFullYear();
  const mo = String(targetQatar.getMonth() + 1).padStart(2, '0');
  const da = String(targetQatar.getDate()).padStart(2, '0');
  const hr = String(targetQatar.getHours()).padStart(2, '0');
  const mi = String(targetQatar.getMinutes()).padStart(2, '0');
  const sc = String(targetQatar.getSeconds()).padStart(2, '0');
  const targetFormatted = `${yr}-${mo}-${da} ${hr}:${mi}:${sc}`;

  return {
    targetMs: targetQatar.getTime(),
    targetFormatted,
    secondsRemaining,
  };
}

/**
 * Fetch settings from RTDB node "settings/appointment_settings"
 */
export async function fetchFirebaseAppointmentSettings(): Promise<FirebaseAppointmentSettings | null> {
  try {
    const res = await fetch(`${RTDB_BASE_URL}/settings/appointment_settings.json`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.json();
      return data;
    }
  } catch (err) {
    console.error('Error fetching appointment settings from RTDB:', err);
  }
  return null;
}

/**
 * Subscribe to realtime updates for "settings/appointment_settings"
 */
export function subscribeToFirebaseAppointmentSettings(
  callback: (settings: FirebaseAppointmentSettings) => void
): () => void {
  // First do immediate REST fetch
  fetchFirebaseAppointmentSettings().then((data) => {
    if (data) callback(data);
  });

  if (database) {
    try {
      const settingsRef = ref(database, 'settings/appointment_settings');
      const unsubscribe = onValue(settingsRef, (snapshot) => {
        if (snapshot.exists()) {
          const val = snapshot.val();
          if (val && typeof val === 'object') {
            callback(val);
          }
        }
      });
      return unsubscribe;
    } catch (err) {
      console.warn('SDK onValue failed for settings, falling back to interval poll', err);
    }
  }

  // Fallback poll every 8 seconds for multi-user sync if SDK socket is unavailable
  const interval = setInterval(async () => {
    const data = await fetchFirebaseAppointmentSettings();
    if (data) callback(data);
  }, 8000);

  return () => clearInterval(interval);
}

/**
 * Save settings to RTDB node "settings/appointment_settings"
 */
export async function saveFirebaseAppointmentSettings(
  settings: Partial<FirebaseAppointmentSettings>
): Promise<{ success: boolean; error?: string }> {
  try {
    const payload = {
      ...settings,
      updated_at: Date.now(),
    };

    if (database) {
      try {
        const settingsRef = ref(database, 'settings/appointment_settings');
        await update(settingsRef, payload);
        return { success: true };
      } catch (sdkErr) {
        console.warn('SDK update settings error, using REST fallback', sdkErr);
      }
    }

    const res = await fetch(`${RTDB_BASE_URL}/settings/appointment_settings.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    return { success: true };
  } catch (err: any) {
    console.error('Failed to save appointment settings:', err);
    return { success: false, error: err?.message || 'Failed to save settings' };
  }
}

/**
 * Update disable appointments toggle in RTDB node "settings/appointment_settings"
 */
export async function updateFirebaseDisableAppointments(
  disabled: boolean
): Promise<{ success: boolean; error?: string }> {
  const payload = {
    disabled,
    disable_appointments: disabled,
    status: disabled ? 'DISABLED' : 'ACTIVE',
    updated_at: Date.now(),
  };

  return saveFirebaseAppointmentSettings(payload);
}

