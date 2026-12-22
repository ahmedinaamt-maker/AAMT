import { database, ref, get } from '../lib/firebase';
import { onValue, update, set, remove } from 'firebase/database';

export interface FirebaseStaffItem {
  key: string;
  id: string;
  name: string;
  empCode: string;
  cleanName: string;
  designation: string;
  shift: string; // e.g. "Shift A" or "Shift B"
  team: 'Team A' | 'Team B';
  weeklyOff: string; // e.g. "Friday", "Saturday", "None"
  phone?: string;
  email?: string;
  status?: string;
}

export function parseStaffMember(key: string, data: any): FirebaseStaffItem {
  // Preserve exact mechanic name as stored in cloud database for accurate performance tracking
  const rawName = String(data?.name || key || '').trim();

  const designation = String(data?.designation || 'Mechanic').trim();
  const shift = String(data?.shift || (data?.team === 'Team B' ? 'Shift B' : 'Shift A')).trim();
  
  // Determine Team A vs Team B based on shift or team property
  const isTeamB = shift.toLowerCase().includes('shift b') || shift.toLowerCase().includes('team b') || data?.team === 'Team B';
  const team: 'Team A' | 'Team B' = isTeamB ? 'Team B' : 'Team A';

  const weeklyOff = String(data?.weeklyOff || data?.weekly_off || 'None').trim();
  const phone = data?.phone || '';
  const email = data?.email || '';

  return {
    key,
    id: key,
    name: rawName,
    empCode: '',
    cleanName: rawName,
    designation,
    shift: isTeamB ? 'Shift B' : 'Shift A',
    team,
    weeklyOff,
    phone,
    email,
    status: data?.status || 'On Duty',
  };
}

/**
 * Fetch staff list from Realtime Database node "staff"
 */
export async function fetchFirebaseStaff(): Promise<{ success: boolean; staff: FirebaseStaffItem[]; error?: string }> {
  try {
    const staffRef = ref(database, 'staff');
    const snapshot = await get(staffRef);
    if (!snapshot.exists()) {
      return { success: true, staff: [] };
    }

    const data = snapshot.val();
    const list: FirebaseStaffItem[] = [];

    if (typeof data === 'object' && data !== null) {
      Object.keys(data).forEach((key) => {
        const item = data[key];
        if (item && typeof item === 'object') {
          list.push(parseStaffMember(key, item));
        }
      });
    }

    // Sort alphabetically by clean name
    list.sort((a, b) => a.cleanName.localeCompare(b.cleanName));

    return { success: true, staff: list };
  } catch (err: any) {
    console.error('Error fetching staff from RTDB:', err);
    return { success: false, staff: [], error: err?.message || 'Failed to fetch staff from Firebase' };
  }
}

/**
 * Live subscription to Realtime Database node "staff"
 */
export function subscribeToFirebaseStaff(
  callback: (staff: FirebaseStaffItem[]) => void,
  onError?: (err: any) => void
): () => void {
  const staffRef = ref(database, 'staff');

  const unsubscribe = onValue(
    staffRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        callback([]);
        return;
      }

      const data = snapshot.val();
      const list: FirebaseStaffItem[] = [];

      if (typeof data === 'object' && data !== null) {
        Object.keys(data).forEach((key) => {
          const item = data[key];
          if (item && typeof item === 'object') {
            list.push(parseStaffMember(key, item));
          }
        });
      }

      list.sort((a, b) => a.cleanName.localeCompare(b.cleanName));
      callback(list);
    },
    (err) => {
      console.warn('Realtime staff listener error:', err);
      if (onError) onError(err);
    }
  );

  return () => {
    unsubscribe();
  };
}

/**
 * Update staff member team / shift in Realtime Database node "staff"
 */
export async function updateFirebaseStaffShift(key: string, newShift: 'Shift A' | 'Shift B'): Promise<void> {
  const staffMemberRef = ref(database, `staff/${key}`);
  await update(staffMemberRef, {
    shift: newShift,
    team: newShift === 'Shift A' ? 'Team A' : 'Team B',
  });
}

/**
 * Update staff member weekly day off in Realtime Database node "staff"
 */
export async function updateFirebaseStaffWeeklyOff(key: string, weeklyOff: string): Promise<void> {
  const staffMemberRef = ref(database, `staff/${key}`);
  await update(staffMemberRef, {
    weeklyOff: weeklyOff || 'None',
  });
}

/**
 * Add or update staff member in Realtime Database node "staff"
 */
export async function saveFirebaseStaffMember(data: {
  key?: string;
  name: string;
  designation: string;
  shift: 'Shift A' | 'Shift B';
  weeklyOff: string;
  phone?: string;
  email?: string;
}): Promise<void> {
  const key = data.key || data.name.trim();
  const staffMemberRef = ref(database, `staff/${key}`);
  await set(staffMemberRef, {
    name: data.name.trim(),
    designation: data.designation.trim(),
    shift: data.shift,
    weeklyOff: data.weeklyOff || 'None',
    ...(data.phone ? { phone: data.phone } : {}),
    ...(data.email ? { email: data.email } : {}),
  });
}

/**
 * Permanently delete a staff member from Realtime Database node "staff"
 */
export async function deleteFirebaseStaffMember(key: string): Promise<void> {
  const staffMemberRef = ref(database, `staff/${key}`);
  await remove(staffMemberRef);
}

export interface FirebaseShiftTimings {
  shift_a_timing: string; // e.g. "08:00 am - 06:00 pm"
  shift_b_timing: string; // e.g. "03:00 am - 01:00 am"
  friday_prayer_note: string; // e.g. "We are closed during Friday prayer time."
  updated_at?: number;
}

/**
 * Fetch shift_timings from Firebase RTDB node "shift_timings"
 */
export async function fetchFirebaseShiftTimings(): Promise<{
  success: boolean;
  data: FirebaseShiftTimings;
  error?: string;
}> {
  try {
    const timingsRef = ref(database, 'shift_timings');
    const snapshot = await get(timingsRef);
    if (!snapshot.exists()) {
      return {
        success: true,
        data: {
          shift_a_timing: '08:00 am - 06:00 pm',
          shift_b_timing: '03:00 pm - 01:00 am',
          friday_prayer_note: 'We are closed during Friday prayer time.',
        },
      };
    }

    const val = snapshot.val();
    return {
      success: true,
      data: {
        shift_a_timing: val?.shift_a_timing || '08:00 am - 06:00 pm',
        shift_b_timing: val?.shift_b_timing || '03:00 pm - 01:00 am',
        friday_prayer_note: val?.friday_prayer_note || 'We are closed during Friday prayer time.',
        updated_at: val?.updated_at,
      },
    };
  } catch (err: any) {
    console.error('Error fetching shift_timings from RTDB:', err);
    return {
      success: false,
      data: {
        shift_a_timing: '08:00 am - 06:00 pm',
        shift_b_timing: '03:00 pm - 01:00 am',
        friday_prayer_note: 'We are closed during Friday prayer time.',
      },
      error: err?.message,
    };
  }
}

/**
 * Live subscription to Firebase RTDB node "shift_timings"
 */
export function subscribeToFirebaseShiftTimings(
  callback: (data: FirebaseShiftTimings) => void,
  onError?: (err: any) => void
): () => void {
  const timingsRef = ref(database, 'shift_timings');

  const unsubscribe = onValue(
    timingsRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        callback({
          shift_a_timing: '08:00 am - 06:00 pm',
          shift_b_timing: '03:00 pm - 01:00 am',
          friday_prayer_note: 'We are closed during Friday prayer time.',
        });
        return;
      }

      const val = snapshot.val();
      callback({
        shift_a_timing: val?.shift_a_timing || '08:00 am - 06:00 pm',
        shift_b_timing: val?.shift_b_timing || '03:00 pm - 01:00 am',
        friday_prayer_note: val?.friday_prayer_note || 'We are closed during Friday prayer time.',
        updated_at: val?.updated_at,
      });
    },
    (err) => {
      console.warn('Realtime shift_timings listener error:', err);
      if (onError) onError(err);
    }
  );

  return () => {
    unsubscribe();
  };
}

/**
 * Save shift_timings to Firebase RTDB node "shift_timings"
 */
export async function saveFirebaseShiftTimings(data: {
  shift_a_timing: string;
  shift_b_timing: string;
  friday_prayer_note: string;
}): Promise<void> {
  const timingsRef = ref(database, 'shift_timings');
  await set(timingsRef, {
    shift_a_timing: data.shift_a_timing.trim(),
    shift_b_timing: data.shift_b_timing.trim(),
    friday_prayer_note: data.friday_prayer_note.trim(),
    updated_at: Date.now(),
  });
}

/**
 * Update specifically the special rider notes (node: shift_timings/friday_prayer_note)
 */
export async function updateFirebaseFridayPrayerNote(note: string): Promise<void> {
  const noteRef = ref(database, 'shift_timings/friday_prayer_note');
  await set(noteRef, note.trim());
}

