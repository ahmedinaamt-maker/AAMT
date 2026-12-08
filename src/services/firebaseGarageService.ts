import { database, ref, get } from '../lib/firebase';
import { onValue, set } from 'firebase/database';

export interface GarageDetailsData {
  garageName: string;
  garageBuilding: string;
  garageStreet: string;
  garageZone: string;
  garageArea: string;
}

export interface GarageTimingsData {
  shiftATiming: string;
  shiftBTiming: string;
  fridayNote: string;
}

export const DEFAULT_GARAGE_DETAILS: GarageDetailsData = {
  garageName: 'ADVANCE AUTO MOTOR TRADING',
  garageBuilding: '5G5F+363',
  garageStreet: 'Al Wukair',
  garageZone: 'Doha',
  garageArea: 'Qatar',
};

export const DEFAULT_GARAGE_TIMINGS: GarageTimingsData = {
  shiftATiming: '08:00 am - 06:00 pm',
  shiftBTiming: '03:00 pm - 01:00 am',
  fridayNote: 'We are closed during Friday prayer time.',
};

const STORAGE_KEY_GARAGE_DETAILS = 'aat_garage_details_v2';
const STORAGE_KEY_GARAGE_TIMINGS = 'aat_garage_timings_v2';

export function loadCachedGarageDetails(): GarageDetailsData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_GARAGE_DETAILS);
    if (!raw) return DEFAULT_GARAGE_DETAILS;
    return { ...DEFAULT_GARAGE_DETAILS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_GARAGE_DETAILS;
  }
}

export function loadCachedGarageTimings(): GarageTimingsData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_GARAGE_TIMINGS);
    if (!raw) return DEFAULT_GARAGE_TIMINGS;
    return { ...DEFAULT_GARAGE_TIMINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_GARAGE_TIMINGS;
  }
}

function parseGarageDetails(val: any): GarageDetailsData {
  if (!val || typeof val !== 'object') return DEFAULT_GARAGE_DETAILS;
  return {
    garageName: String(
      val.garageName || val.garage_name || val.name || DEFAULT_GARAGE_DETAILS.garageName
    ).trim(),
    garageBuilding: String(
      val.garageBuilding || val.building || val.garage_building || DEFAULT_GARAGE_DETAILS.garageBuilding
    ).trim(),
    garageStreet: String(
      val.garageStreet || val.street || val.garage_street || DEFAULT_GARAGE_DETAILS.garageStreet
    ).trim(),
    garageZone: String(
      val.garageZone || val.zone || val.garage_zone || DEFAULT_GARAGE_DETAILS.garageZone
    ).trim(),
    garageArea: String(
      val.garageArea || val.area || val.country || val.garage_area || DEFAULT_GARAGE_DETAILS.garageArea
    ).trim(),
  };
}

function parseGarageTimings(val: any): GarageTimingsData {
  if (!val || typeof val !== 'object') return DEFAULT_GARAGE_TIMINGS;
  return {
    shiftATiming: String(
      val.shift_a_timing || val.shiftATiming || DEFAULT_GARAGE_TIMINGS.shiftATiming
    ).trim(),
    shiftBTiming: String(
      val.shift_b_timing || val.shiftBTiming || DEFAULT_GARAGE_TIMINGS.shiftBTiming
    ).trim(),
    fridayNote: String(
      val.friday_prayer_note || val.fridayNote || val.note || DEFAULT_GARAGE_TIMINGS.fridayNote
    ).trim(),
  };
}

/**
 * Automatically computes openingTime (before "-" of Shift A) and closingTime (after "-" of Shift B)
 */
export function computeOperatingHours(
  shiftATiming: string,
  shiftBTiming: string
): { openingTime: string; closingTime: string; displayHours: string } {
  const partsA = String(shiftATiming || '').split(/[-–—]/);
  const partsB = String(shiftBTiming || '').split(/[-–—]/);

  const openingTime = (partsA[0] || '08:00 am').trim() || '08:00 am';
  const closingTime =
    (partsB.length > 1 ? partsB[partsB.length - 1] : partsB[0] || '01:00 am').trim() || '01:00 am';

  return {
    openingTime,
    closingTime,
    displayHours: `${openingTime} - ${closingTime}`,
  };
}

/**
 * Subscribe live to garage details from RTDB ("garage_details" with fallback to "settings/garage_details")
 */
export function subscribeToGarageDetails(
  callback: (data: GarageDetailsData) => void
): () => void {
  const primaryRef = ref(database, 'garage_details');
  const secondaryRef = ref(database, 'settings/garage_details');

  let hasPrimary = false;

  const unsubPrimary = onValue(
    primaryRef,
    (snapshot) => {
      if (snapshot.exists()) {
        hasPrimary = true;
        const parsed = parseGarageDetails(snapshot.val());
        try {
          localStorage.setItem(STORAGE_KEY_GARAGE_DETAILS, JSON.stringify(parsed));
        } catch {
          // ignore storage quota
        }
        callback(parsed);
      }
    },
    () => {
      // ignore permission/offline read errors and retain cache
    }
  );

  const unsubSecondary = onValue(
    secondaryRef,
    (snapshot) => {
      if (!hasPrimary && snapshot.exists()) {
        const parsed = parseGarageDetails(snapshot.val());
        try {
          localStorage.setItem(STORAGE_KEY_GARAGE_DETAILS, JSON.stringify(parsed));
        } catch {
          // ignore storage quota
        }
        callback(parsed);
      }
    },
    () => {
      // ignore read errors
    }
  );

  // Initial fallback check if primary doesn't exist yet
  get(primaryRef)
    .then((snap) => {
      if (!snap.exists()) {
        return get(secondaryRef).then((secSnap) => {
          if (secSnap.exists()) {
            const parsed = parseGarageDetails(secSnap.val());
            callback(parsed);
          }
        });
      }
      return undefined;
    })
    .catch(() => {});

  return () => {
    unsubPrimary();
    unsubSecondary();
  };
}

/**
 * Save garage location details to BOTH "garage_details" and "settings/garage_details" in RTDB
 */
export async function saveGarageDetailsToFirebase(data: GarageDetailsData): Promise<void> {
  const payload = {
    garageName: data.garageName.trim() || DEFAULT_GARAGE_DETAILS.garageName,
    garageBuilding: data.garageBuilding.trim() || DEFAULT_GARAGE_DETAILS.garageBuilding,
    garageStreet: data.garageStreet.trim() || DEFAULT_GARAGE_DETAILS.garageStreet,
    garageZone: data.garageZone.trim() || DEFAULT_GARAGE_DETAILS.garageZone,
    garageArea: data.garageArea.trim() || DEFAULT_GARAGE_DETAILS.garageArea,
    updated_at: Date.now(),
  };

  try {
    localStorage.setItem(STORAGE_KEY_GARAGE_DETAILS, JSON.stringify({
      garageName: payload.garageName,
      garageBuilding: payload.garageBuilding,
      garageStreet: payload.garageStreet,
      garageZone: payload.garageZone,
      garageArea: payload.garageArea,
    }));
  } catch {
    // ignore storage errors
  }

  await Promise.all([
    set(ref(database, 'garage_details'), payload),
    set(ref(database, 'settings/garage_details'), payload),
  ]);
}

/**
 * Subscribe live to shift_timings / garage_timings in Firebase RTDB
 */
export function subscribeToGarageTimings(
  callback: (data: GarageTimingsData) => void
): () => void {
  const shiftTimingsRef = ref(database, 'shift_timings');
  const garageTimingsRef = ref(database, 'garage_timings');

  let hasShiftTimings = false;

  const unsubPrimary = onValue(
    shiftTimingsRef,
    (snapshot) => {
      if (snapshot.exists()) {
        hasShiftTimings = true;
        const parsed = parseGarageTimings(snapshot.val());
        try {
          localStorage.setItem(STORAGE_KEY_GARAGE_TIMINGS, JSON.stringify(parsed));
        } catch {
          // ignore
        }
        callback(parsed);
      }
    },
    () => {
      // ignore
    }
  );

  const unsubSecondary = onValue(
    garageTimingsRef,
    (snapshot) => {
      if (!hasShiftTimings && snapshot.exists()) {
        const parsed = parseGarageTimings(snapshot.val());
        try {
          localStorage.setItem(STORAGE_KEY_GARAGE_TIMINGS, JSON.stringify(parsed));
        } catch {
          // ignore
        }
        callback(parsed);
      }
    },
    () => {
      // ignore
    }
  );

  return () => {
    unsubPrimary();
    unsubSecondary();
  };
}

/**
 * Save timings & Friday note to ALL 4 Firebase RTDB paths so Management and Riders stay live-synced:
 * - shift_timings
 * - garage_timings
 * - settings/shifts
 * - settings/garage_timings
 */
export async function saveGarageTimingsToFirebase(data: GarageTimingsData): Promise<void> {
  const shiftATiming = data.shiftATiming.trim() || DEFAULT_GARAGE_TIMINGS.shiftATiming;
  const shiftBTiming = data.shiftBTiming.trim() || DEFAULT_GARAGE_TIMINGS.shiftBTiming;
  const fridayNote = data.fridayNote.trim() || DEFAULT_GARAGE_TIMINGS.fridayNote;

  const { openingTime, closingTime, displayHours } = computeOperatingHours(
    shiftATiming,
    shiftBTiming
  );
  const now = Date.now();

  try {
    localStorage.setItem(
      STORAGE_KEY_GARAGE_TIMINGS,
      JSON.stringify({ shiftATiming, shiftBTiming, fridayNote })
    );
  } catch {
    // ignore storage errors
  }

  const shiftTimingsPayload = {
    shift_a_timing: shiftATiming,
    shift_b_timing: shiftBTiming,
    friday_prayer_note: fridayNote,
    updated_at: now,
  };

  const garageTimingsPayload = {
    opening_time: openingTime,
    closing_time: closingTime,
    all_days_hours: displayHours,
    shift_a_timing: shiftATiming,
    shift_b_timing: shiftBTiming,
    friday_prayer_note: fridayNote,
    fridayNote,
    updated_at: now,
  };

  const settingsShiftsPayload = {
    shift_a_timing: shiftATiming,
    shift_b_timing: shiftBTiming,
    shiftATiming,
    shiftBTiming,
    updated_at: now,
  };

  await Promise.all([
    set(ref(database, 'shift_timings'), shiftTimingsPayload),
    set(ref(database, 'garage_timings'), garageTimingsPayload),
    set(ref(database, 'settings/shifts'), settingsShiftsPayload),
    set(ref(database, 'settings/garage_timings'), garageTimingsPayload),
  ]);
}
