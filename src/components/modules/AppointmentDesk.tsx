import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Calendar, 
  Plus, 
  CheckCircle2, 
  Search, 
  SlidersHorizontal, 
  X,
  Power,
  Clock,
  Check,
  AlertTriangle,
  Minus,
  CalendarDays,
  UserCheck,
  User,
  Wrench,
  Car,
  Phone,
  ShieldAlert,
  Bike,
  RefreshCw,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Lock,
  ArrowDown,
  PauseCircle
} from 'lucide-react';
import { Appointment, AuthUser } from '../../types';
import { isAppointmentSubmodulePermitted } from '../../utils/permissionUtils';
import {
  fetchFirebaseAppointments,
  updateFirebaseAppointmentStatus,
  createFirebaseManualAppointment,
  subscribeToFirebaseAppointments,
  fetchRiderFromFirestore,
  subscribeToFirebaseAppointmentSettings,
  saveFirebaseAppointmentSettings,
  updateFirebaseDisableAppointments,
  computeQatarReleaseTarget,
  FirebaseAppointmentSettings,
  FirebaseAppointmentRecord,
  ReleasedSlotSnapshot,
} from '../../services/firebaseAppointmentService';
import {
  GarageTimingsData,
  loadCachedGarageTimings,
  subscribeToGarageTimings,
  computeOperatingHours,
} from '../../services/firebaseGarageService';

interface AppointmentDeskProps {
  user?: AuthUser | null;
  appointments: Appointment[];
  onAddAppointment: (appointment: Appointment) => void;
  onUpdateStatus?: (id: string, status: Appointment['status']) => void;
  onEditAppointment?: (appointment: Appointment) => void;
  onDeleteAppointment?: (id: string) => void;
}

type AppointmentDeskTab = 'confirmed' | 'manage' | 'released';

export interface AppointmentSlotSetting {
  id: number;
  hour: number;
  minute: number;
  period: 'AM' | 'PM';
  quantity: number;
}

const MIN_SLOT_QUANTITY = 1;
const MAX_SLOT_QUANTITY = 20;

function normalizeSlotQuantity(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < MIN_SLOT_QUANTITY) return 1;
  return Math.min(MAX_SLOT_QUANTITY, n);
}

const DEFAULT_SLOTS: AppointmentSlotSetting[] = [
  { id: 1, hour: 8, minute: 0, period: 'AM', quantity: 1 },
  { id: 2, hour: 9, minute: 0, period: 'AM', quantity: 1 },
  { id: 3, hour: 10, minute: 0, period: 'AM', quantity: 1 },
  { id: 4, hour: 11, minute: 0, period: 'AM', quantity: 1 },
  { id: 5, hour: 12, minute: 0, period: 'PM', quantity: 1 },
  { id: 6, hour: 1, minute: 0, period: 'PM', quantity: 1 },
  { id: 7, hour: 2, minute: 0, period: 'PM', quantity: 1 },
  { id: 8, hour: 3, minute: 0, period: 'PM', quantity: 1 },
  { id: 9, hour: 4, minute: 0, period: 'PM', quantity: 1 },
  { id: 10, hour: 5, minute: 0, period: 'PM', quantity: 1 },
  { id: 11, hour: 6, minute: 0, period: 'PM', quantity: 1 },
];

function parseSlotsFromTimes(
  slotTimes: Record<string, string> | undefined,
  capacity: number,
  slotQuantities?: Record<string, number>
): AppointmentSlotSetting[] {
  if (!slotTimes) return DEFAULT_SLOTS.slice(0, Math.max(3, capacity));

  const hasZeroIndexedSlots = Boolean(slotTimes['slot_0']);
  const result: AppointmentSlotSetting[] = [];
  const count = Math.max(3, capacity);
  for (let i = 1; i <= count; i++) {
    const key = `slot_${i - 1}`;
    const altKey = `slot_${i}`;
    const timeStr =
      slotTimes[key] ||
      (!hasZeroIndexedSlots ? slotTimes[altKey] : undefined) ||
      (i <= 12 ? `${String(i).padStart(2, '0')}:00 AM` : `${String(i - 12).padStart(2, '0')}:00 PM`);
    
    let h = i <= 12 ? i : i - 12;
    let m = 0;
    let p: 'AM' | 'PM' = i < 12 ? 'AM' : 'PM';

    const match = timeStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (match) {
      h = parseInt(match[1], 10);
      m = parseInt(match[2], 10);
      p = match[3].toUpperCase() as 'AM' | 'PM';
    }

    const rawQty =
      slotQuantities?.[key] !== undefined
        ? slotQuantities[key]
        : !hasZeroIndexedSlots
        ? slotQuantities?.[altKey]
        : undefined;

    result.push({
      id: i,
      hour: h,
      minute: m,
      period: p,
      quantity: normalizeSlotQuantity(rawQty),
    });
  }

  return result;
}

function getQatarNowFields() {
  // Qatar is UTC+3 year-round; using UTC getters on epoch + 3h avoids local browser DST/timezone distortion
  const q = new Date(Date.now() + 3 * 3600 * 1000);
  const year = q.getUTCFullYear();
  const monthIdx = q.getUTCMonth();
  const day = q.getUTCDate();
  const hour24 = q.getUTCHours();
  const minute = q.getUTCMinutes();
  const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][q.getUTCDay()];
  const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][monthIdx];
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  const formattedClock = `${String(hour12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${ampm}`;
  return {
    utcShiftedDate: q,
    year,
    monthIdx,
    day,
    hour24,
    minute,
    totalMinutes: hour24 * 60 + minute,
    weekday,
    monthShort,
    formattedClock,
  };
}

function slotTo24HourMinutes(slot: AppointmentSlotSetting): number {
  let h24 = slot.hour % 12;
  if (slot.period === 'PM') h24 += 12;
  return h24 * 60 + slot.minute;
}

const CONFIRMED_APPT_ACTIVE_GRACE_MS = 30 * 60 * 1000; // Active up to 30 min after appointment time
const CONFIRMED_APPT_EXPIRED_WINDOW_MS = 6 * 60 * 60 * 1000; // Shown as Expired for the next 6 hours, then removed

type ConfirmedApptLifecycleState = 'active' | 'expired' | 'removed';

function getAppointmentQatarTimestampMs(item: FirebaseAppointmentRecord): number | null {
  const dateParts = (item.dateFormatted || '').trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!dateParts) return null;
  const day = Number(dateParts[1]);
  const month = Number(dateParts[2]);
  const year = Number(dateParts[3]);

  const timeParts = (item.timeFormatted || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!timeParts) return null;
  let hour24 = Number(timeParts[1]) % 12;
  if (timeParts[3].toUpperCase() === 'PM') hour24 += 12;
  const minute = Number(timeParts[2]);

  // Qatar Time is UTC+3 with no DST
  return Date.UTC(year, month - 1, day, hour24 - 3, minute, 0, 0);
}

function getConfirmedAppointmentLifecycle(
  item: FirebaseAppointmentRecord,
  nowMs: number
): { state: ConfirmedApptLifecycleState; removeInMinutes: number } {
  const apptMs = getAppointmentQatarTimestampMs(item);
  if (apptMs === null) {
    return { state: 'active', removeInMinutes: 0 };
  }
  const expiresAtMs = apptMs + CONFIRMED_APPT_ACTIVE_GRACE_MS;
  const removeAtMs = expiresAtMs + CONFIRMED_APPT_EXPIRED_WINDOW_MS;

  if (nowMs <= expiresAtMs) {
    return { state: 'active', removeInMinutes: 0 };
  }
  if (nowMs <= removeAtMs) {
    return { state: 'expired', removeInMinutes: Math.max(1, Math.ceil((removeAtMs - nowMs) / 60000)) };
  }
  return { state: 'removed', removeInMinutes: 0 };
}

function formatRemovalCountdown(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

function parseTimeStringToMinutes24(timeStr: string): number | null {
  if (!timeStr) return null;
  const cleaned = timeStr.trim();
  const match12 = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let h = parseInt(match12[1], 10);
    const m = parseInt(match12[2], 10);
    const p = match12[3].toUpperCase();
    if (h < 1 || h > 12 || m < 0 || m > 59) return null;
    h = h % 12;
    if (p === 'PM') h += 12;
    return h * 60 + m;
  }
  const match24 = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const h = parseInt(match24[1], 10);
    const m = parseInt(match24[2], 10);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  }
  return null;
}

function formatMinutesTo12Hour(totalMin: number): string {
  const normalized = ((totalMin % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

interface SlotTimingWarningItem {
  slotId: number;
  timeStr: string;
  status: 'outside_hours' | 'closing_soon';
  minutesUntilClose: number;
}

interface PendingTimingConfirmation {
  mode: 'all';
  warnings: SlotTimingWarningItem[];
  openingLabel: string;
  closingLabel: string;
}

function evaluateSlotOperatingHours(
  slot: AppointmentSlotSetting,
  timings: GarageTimingsData
): {
  status: 'ok' | 'closing_soon' | 'outside_hours';
  openingLabel: string;
  closingLabel: string;
  timeStr: string;
  minutesUntilClose: number;
} {
  const { openingTime, closingTime } = computeOperatingHours(
    timings.shiftATiming,
    timings.shiftBTiming
  );
  const openMin = parseTimeStringToMinutes24(openingTime) ?? 8 * 60;
  const closeMin = parseTimeStringToMinutes24(closingTime) ?? 1 * 60;
  const slotMin = slotTo24HourMinutes(slot);
  const timeStr = `${String(slot.hour).padStart(2, '0')}:${String(slot.minute).padStart(2, '0')} ${slot.period}`;
  const openingLabel = formatMinutesTo12Hour(openMin);
  const closingLabel = formatMinutesTo12Hour(closeMin);

  if (openMin === closeMin) {
    return { status: 'ok', openingLabel, closingLabel, timeStr, minutesUntilClose: 1440 };
  }

  const openSpanMinutes = (closeMin - openMin + 1440) % 1440;
  const elapsedFromOpen = (slotMin - openMin + 1440) % 1440;
  const minutesUntilClose = (closeMin - slotMin + 1440) % 1440;

  if (elapsedFromOpen >= openSpanMinutes) {
    return {
      status: 'outside_hours',
      openingLabel,
      closingLabel,
      timeStr,
      minutesUntilClose,
    };
  }

  if (minutesUntilClose > 0 && minutesUntilClose <= 120) {
    return {
      status: 'closing_soon',
      openingLabel,
      closingLabel,
      timeStr,
      minutesUntilClose,
    };
  }

  return {
    status: 'ok',
    openingLabel,
    closingLabel,
    timeStr,
    minutesUntilClose,
  };
}

function serializeSettingsState(
  cooldown: number,
  capacity: number,
  hour: number,
  minute: number,
  period: 'AM' | 'PM',
  interval: number,
  slotList: AppointmentSlotSetting[]
): string {
  return JSON.stringify({
    cooldown,
    capacity,
    hour,
    minute,
    period,
    interval,
    slots: slotList
      .slice(0, capacity)
      .map((s) => `${s.id}:${s.hour}:${s.minute}:${s.period}:${normalizeSlotQuantity(s.quantity)}`),
  });
}

interface SavedSlotsTemplate {
  dailyCapacity: number;
  slots: AppointmentSlotSetting[];
  slotTimes: Record<string, string>;
  slotQuantities: Record<string, number>;
}

function parseDDMMYYYYToUtcMs(dateStr: string): number | null {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return null;
  const d = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const y = parseInt(parts[2], 10);
  if (isNaN(d) || isNaN(m) || isNaN(y)) return null;
  return Date.UTC(y, m - 1, d);
}

function formatUtcDateDDMMYYYY(d: Date): string {
  return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
}

function pruneOldSnapshots(
  snapshots: Record<string, ReleasedSlotSnapshot>,
  todayDDMMYYYY: string,
  maxAgeDays = 7
): Record<string, ReleasedSlotSnapshot> {
  const todayMs = parseDDMMYYYYToUtcMs(todayDDMMYYYY);
  if (todayMs === null) return { ...snapshots };
  const cutoffMs = todayMs - maxAgeDays * 86400 * 1000;
  const pruned: Record<string, ReleasedSlotSnapshot> = {};
  Object.entries(snapshots).forEach(([dateKey, snap]) => {
    const ms = parseDDMMYYYYToUtcMs(dateKey);
    if (ms === null || ms >= cutoffMs) {
      pruned[dateKey] = snap;
    }
  });
  return pruned;
}

function buildSnapshotFromTemplate(tpl: SavedSlotsTemplate): ReleasedSlotSnapshot {
  const slot_times: Record<string, string> = {};
  const slot_quantities: Record<string, number> = {};
  tpl.slots.slice(0, tpl.dailyCapacity).forEach((s, idx) => {
    const key = `slot_${idx}`;
    slot_times[key] = `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.period}`;
    slot_quantities[key] = normalizeSlotQuantity(s.quantity);
  });
  return {
    daily_capacity: tpl.dailyCapacity,
    slot_times,
    slot_quantities,
    locked_at: Date.now(),
  };
}

function buildTemplateFromRtdb(
  data: FirebaseAppointmentSettings,
  fallbackCapacity: number,
  fallbackSlots: AppointmentSlotSetting[]
): SavedSlotsTemplate {
  const cap = Math.max(
    1,
    Number(data.daily_booking_capacity ?? data.appointments_per_day ?? fallbackCapacity ?? 11)
  );
  const parsedSlots = data.slot_times
    ? parseSlotsFromTimes(data.slot_times, cap, data.slot_quantities)
    : fallbackSlots.slice(0, cap).map((s) => ({ ...s, quantity: normalizeSlotQuantity(s.quantity) }));
  const slotTimes: Record<string, string> = {};
  const slotQuantities: Record<string, number> = {};
  parsedSlots.slice(0, cap).forEach((s, idx) => {
    const key = `slot_${idx}`;
    slotTimes[key] = `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.period}`;
    slotQuantities[key] = normalizeSlotQuantity(s.quantity);
  });
  return {
    dailyCapacity: cap,
    slots: parsedSlots,
    slotTimes,
    slotQuantities,
  };
}

function snapshotSignature(
  dailyCapacity: number,
  slotsList: AppointmentSlotSetting[]
): string {
  return slotsList
    .slice(0, dailyCapacity)
    .map((s) => `${s.id}:${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')}:${s.period}:${normalizeSlotQuantity(s.quantity)}`)
    .join('|');
}

function getReleasedDateKeysForClock(
  rHour: number,
  rMin: number,
  rPer: 'AM' | 'PM',
  rIntervalDays: number
): { todayStr: string; releasedDateStrs: string[]; scheduledDateStr: string } {
  const qNow = getQatarNowFields();
  let releaseH24 = rHour % 12;
  if (rPer === 'PM') releaseH24 += 12;
  const isTodayReleasePassed =
    qNow.hour24 > releaseH24 || (qNow.hour24 === releaseH24 && qNow.minute >= rMin);

  const todayStr = `${String(qNow.day).padStart(2, '0')}-${String(qNow.monthIdx + 1).padStart(2, '0')}-${qNow.year}`;
  const releasedDateStrs: string[] = [todayStr];
  const releasedDaysCount = isTodayReleasePassed
    ? Math.max(1, rIntervalDays)
    : Math.max(0, rIntervalDays - 1);
  for (let offset = 1; offset <= releasedDaysCount; offset++) {
    const d = new Date(qNow.utcShiftedDate.getTime() + offset * 86400 * 1000);
    releasedDateStrs.push(formatUtcDateDDMMYYYY(d));
  }

  const scheduledOffset = isTodayReleasePassed
    ? Math.max(1, rIntervalDays) + 1
    : Math.max(1, rIntervalDays);
  const schedDate = new Date(qNow.utcShiftedDate.getTime() + scheduledOffset * 86400 * 1000);
  const scheduledDateStr = formatUtcDateDDMMYYYY(schedDate);

  return { todayStr, releasedDateStrs, scheduledDateStr };
}

export const AppointmentDesk: React.FC<AppointmentDeskProps> = ({
  user,
  appointments,
  onAddAppointment,
  onUpdateStatus,
}) => {
  const isConfirmedPermitted = isAppointmentSubmodulePermitted(user, 'confirmed');
  const isManagePermitted = isAppointmentSubmodulePermitted(user, 'manage');
  const isReleasedPermitted = isAppointmentSubmodulePermitted(user, 'released');

  // Two options: "Confirmed Appointments" and "Manage appointments"
  const [activeDeskOption, setActiveDeskOption] = useState<AppointmentDeskTab>(() => {
    if (user && !isConfirmedPermitted && isManagePermitted) return 'manage';
    if (user && !isConfirmedPermitted && !isManagePermitted && isReleasedPermitted) return 'released';
    return 'confirmed';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);

  // Auto-fallback if currently active option is not permitted
  useEffect(() => {
    if (!user) return;
    if (activeDeskOption === 'confirmed' && !isConfirmedPermitted) {
      if (isManagePermitted) setActiveDeskOption('manage');
      else if (isReleasedPermitted) setActiveDeskOption('released');
    } else if (activeDeskOption === 'manage' && !isManagePermitted) {
      if (isConfirmedPermitted) setActiveDeskOption('confirmed');
      else if (isReleasedPermitted) setActiveDeskOption('released');
    }
  }, [user, activeDeskOption, isConfirmedPermitted, isManagePermitted, isReleasedPermitted]);

  // Firebase RTDB node "appointments" state
  const [firebaseAppointments, setFirebaseAppointments] = useState<FirebaseAppointmentRecord[]>([]);
  const [firebaseLoading, setFirebaseLoading] = useState<boolean>(true);
  const [firebaseError, setFirebaseError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<Record<string, string>>({});

  // Manual fallback refresh
  const loadAppointmentsFromFirebase = async () => {
    setFirebaseLoading(true);
    setFirebaseError(null);
    try {
      const res = await fetchFirebaseAppointments();
      if (res.success) {
        setFirebaseAppointments(res.appointments);
      } else {
        setFirebaseError(res.error || 'Failed to load appointments from Firebase');
      }
    } catch (err: any) {
      setFirebaseError(err?.message || 'Error communicating with Firebase RTDB');
    } finally {
      setFirebaseLoading(false);
    }
  };

  // Live real-time subscription: updates appear automatically without clicking Sync RTDB
  useEffect(() => {
    setFirebaseLoading(true);
    const unsubscribe = subscribeToFirebaseAppointments(
      (items) => {
        setFirebaseAppointments(items);
        setFirebaseLoading(false);
        setFirebaseError(null);
      },
      (err) => {
        console.warn('Realtime subscription notification:', err);
        setFirebaseError(err?.message || 'Realtime subscription warning');
        setFirebaseLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, []);

  // When an appointment is marked Missed or Completed, remove it immediately from Confirmed view
  const handleUpdateFirebaseStatus = async (
    id: string,
    newStatus: 'MISSED' | 'COMPLETED'
  ) => {
    // 1. Immediately remove from current confirmed list (optimistic removal)
    setFirebaseAppointments((prev) => prev.filter((item) => item.id !== id));
    
    // 2. Persist status update to Firebase RTDB node "appointments"
    try {
      await updateFirebaseAppointmentStatus(id, newStatus);
    } catch (err) {
      console.error('Failed to update status in Firebase:', err);
    }
  };

  // Settings State (Synchronized with RTDB node "settings/appointment_settings")
  const rtdbSettingsRef = useRef<FirebaseAppointmentSettings | null>(null);
  const savedTemplateRef = useRef<SavedSlotsTemplate | null>(null);
  const hasUnsavedChangesRef = useRef(false);
  const autoSnapshotDatesRef = useRef<string>('');
  const saveApplyRef = useRef<HTMLDivElement | null>(null);
  const [highlightSaveApply, setHighlightSaveApply] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');
  const [releasedSnapshots, setReleasedSnapshots] = useState<Record<string, ReleasedSlotSnapshot>>({});
  const [savedTemplateConfig, setSavedTemplateConfig] = useState<SavedSlotsTemplate>(() => {
    const cap = Number(localStorage.getItem('aat_daily_capacity') || 11);
    let list = DEFAULT_SLOTS;
    const saved = localStorage.getItem('aat_appointment_slots');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          list = parsed.map((s) => ({ ...s, quantity: normalizeSlotQuantity(s?.quantity) }));
        }
      } catch {}
    }
    const slotTimes: Record<string, string> = {};
    const slotQuantities: Record<string, number> = {};
    list.slice(0, cap).forEach((s, idx) => {
      const key = `slot_${idx}`;
      slotTimes[key] = `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.period}`;
      slotQuantities[key] = normalizeSlotQuantity(s.quantity);
    });
    const initial: SavedSlotsTemplate = {
      dailyCapacity: cap,
      slots: list,
      slotTimes,
      slotQuantities,
    };
    return initial;
  });
  const [garageTimings, setGarageTimings] = useState<GarageTimingsData>(() =>
    loadCachedGarageTimings()
  );
  const [pendingTimingConfirm, setPendingTimingConfirm] =
    useState<PendingTimingConfirmation | null>(null);
  const [savedSlotTimes, setSavedSlotTimes] = useState<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    const saved = localStorage.getItem('aat_appointment_slots');
    let list = DEFAULT_SLOTS;
    if (saved) {
      try {
        list = JSON.parse(saved);
      } catch {}
    }
    list.forEach((s) => {
      map[s.id] = `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.period}`;
    });
    return map;
  });

  const [savedSlotQuantities, setSavedSlotQuantities] = useState<Record<number, number>>(() => {
    const map: Record<number, number> = {};
    const saved = localStorage.getItem('aat_appointment_slots');
    let list = DEFAULT_SLOTS;
    if (saved) {
      try {
        list = JSON.parse(saved);
      } catch {}
    }
    list.forEach((s) => {
      map[s.id] = normalizeSlotQuantity(s.quantity);
    });
    return map;
  });

  const [disableAppointments, setDisableAppointments] = useState<boolean>(() => {
    const saved = localStorage.getItem('aat_disable_appointments');
    return saved ? JSON.parse(saved) : false;
  });

  const [cooldownDays, setCooldownDays] = useState<number>(() => {
    const saved = localStorage.getItem('aat_cooldown_days');
    return saved ? Number(saved) : 7;
  });

  const [dailyCapacity, setDailyCapacity] = useState<number>(() => {
    const saved = localStorage.getItem('aat_daily_capacity');
    return saved ? Number(saved) : 11;
  });

  const [releaseHour, setReleaseHour] = useState<number>(() => {
    const saved = localStorage.getItem('aat_release_hour');
    return saved ? Number(saved) : 6;
  });

  const [releaseMinute, setReleaseMinute] = useState<number>(() => {
    const saved = localStorage.getItem('aat_release_minute');
    return saved ? Number(saved) : 30;
  });

  const [releasePeriod, setReleasePeriod] = useState<'AM' | 'PM'>(() => {
    const saved = localStorage.getItem('aat_release_period');
    return saved === 'AM' || saved === 'PM' ? saved : 'PM';
  });

  const [releaseIntervalDays, setReleaseIntervalDays] = useState<number>(() => {
    const saved = localStorage.getItem('aat_release_interval_days');
    if (saved !== null && !isNaN(Number(saved))) {
      const val = Number(saved);
      return Math.max(0, Math.min(7, val));
    }
    return 1;
  });

  const [slots, setSlots] = useState<AppointmentSlotSetting[]>(() => {
    const saved = localStorage.getItem('aat_appointment_slots');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((s) => ({
            ...s,
            quantity: normalizeSlotQuantity(s?.quantity),
          }));
        }
      } catch {
        // fallback
      }
    }
    return DEFAULT_SLOTS;
  });

  // Saved release schedule (used by the countdown card so it always matches persisted settings)
  const [savedReleaseSchedule, setSavedReleaseSchedule] = useState<{
    hour: number;
    minute: number;
    period: 'AM' | 'PM';
    intervalDays: number;
  }>(() => ({
    hour: releaseHour,
    minute: releaseMinute,
    period: releasePeriod,
    intervalDays: releaseIntervalDays,
  }));

  // Countdown timer for next release
  const [countdownSeconds, setCountdownSeconds] = useState(() => {
    const initialTarget = computeQatarReleaseTarget(releaseHour, releaseMinute, releasePeriod);
    return initialTarget.secondsRemaining;
  });

  // Subscribe to RTDB node "settings/appointment_settings" for real-time multi-user synchronization
  useEffect(() => {
    const unsubscribe = subscribeToFirebaseAppointmentSettings((data) => {
      if (!data) return;
      rtdbSettingsRef.current = data;

      const cd = Number(data.cooldown_period_days ?? data.cooldown_period ?? 7);
      const cap = Number(data.daily_booking_capacity ?? data.appointments_per_day ?? 11);
      const rHour = Number(data.release_hour ?? 6);
      const rMin = Number(data.release_minute ?? 30);
      const rPer: 'AM' | 'PM' = (data.release_am_pm === 'AM' || data.release_am_pm === 'PM') ? data.release_am_pm : 'PM';
      const rInt = Number(data.release_interval_window_days ?? data.release_interval_window ?? 1);

      const dbTemplate = buildTemplateFromRtdb(data, cap, DEFAULT_SLOTS);
      savedTemplateRef.current = dbTemplate;
      setSavedTemplateConfig(dbTemplate);

      const incomingSnapshots: Record<string, ReleasedSlotSnapshot> = {
        ...(data.released_slot_snapshots || {}),
      };

      // Freeze any currently released dates (Today + any already-released future days) once,
      // using the currently persisted RTDB template so future changes never alter released slots.
      const { todayStr, releasedDateStrs } = getReleasedDateKeysForClock(rHour, rMin, rPer, rInt);
      const prunedSnapshots = pruneOldSnapshots(incomingSnapshots, todayStr);
      const missingDates = releasedDateStrs.filter((dateKey) => !prunedSnapshots[dateKey]);
      if (missingDates.length > 0) {
        const missingSignature = missingDates.join(',');
        missingDates.forEach((dateKey) => {
          prunedSnapshots[dateKey] = buildSnapshotFromTemplate(dbTemplate);
        });
        if (autoSnapshotDatesRef.current !== missingSignature) {
          autoSnapshotDatesRef.current = missingSignature;
          void saveFirebaseAppointmentSettings({
            released_slot_snapshots: prunedSnapshots,
          });
        }
      }
      setReleasedSnapshots(prunedSnapshots);
      if (rtdbSettingsRef.current) {
        rtdbSettingsRef.current.released_slot_snapshots = prunedSnapshots;
      }

      // Always sync saved schedule and countdown from the persisted release time (Qatar Time UTC+3)
      setSavedReleaseSchedule({
        hour: rHour,
        minute: rMin,
        period: rPer,
        intervalDays: rInt,
      });
      const savedTarget = computeQatarReleaseTarget(rHour, rMin, rPer);
      setCountdownSeconds(savedTarget.secondsRemaining);

      // Keep disable toggle live-synced
      const isDis = Boolean(data.disabled || data.disable_appointments || data.status === 'DISABLED');
      setDisableAppointments(isDis);
      localStorage.setItem('aat_disable_appointments', JSON.stringify(isDis));

      // Do not clobber the user's unsaved slot edits during background sync/polling
      if (hasUnsavedChangesRef.current) {
        return;
      }

      setCooldownDays(cd);
      localStorage.setItem('aat_cooldown_days', String(cd));

      setDailyCapacity(cap);
      localStorage.setItem('aat_daily_capacity', String(cap));

      setReleaseHour(rHour);
      localStorage.setItem('aat_release_hour', String(rHour));

      setReleaseMinute(rMin);
      localStorage.setItem('aat_release_minute', String(rMin));

      setReleasePeriod(rPer);
      localStorage.setItem('aat_release_period', rPer);

      setReleaseIntervalDays(rInt);
      localStorage.setItem('aat_release_interval_days', String(rInt));

      const parsedSlots = dbTemplate.slots;
      const initialSavedTimes: Record<number, string> = {};
      const initialSavedQuantities: Record<number, number> = {};
      if (data.slot_times) {
        setSlots(parsedSlots);
        localStorage.setItem('aat_appointment_slots', JSON.stringify(parsedSlots));
        const hasZeroIndexedSlots = Boolean(data.slot_times['slot_0']);
        parsedSlots.forEach((s) => {
          const existsInDb = hasZeroIndexedSlots
            ? Boolean(data.slot_times![`slot_${s.id - 1}`])
            : Boolean(data.slot_times![`slot_${s.id}`] || data.slot_times![`slot_${s.id - 1}`]);
          if (existsInDb) {
            initialSavedTimes[s.id] = `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.period}`;
          }
          initialSavedQuantities[s.id] = normalizeSlotQuantity(s.quantity);
        });
      } else {
        DEFAULT_SLOTS.forEach((s) => {
          initialSavedTimes[s.id] = `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.period}`;
          initialSavedQuantities[s.id] = normalizeSlotQuantity(s.quantity);
        });
      }
      setSavedSlotTimes(initialSavedTimes);
      setSavedSlotQuantities(initialSavedQuantities);

      // Establish baseline snapshot so hasUnsavedChanges starts as false
      const baseline = serializeSettingsState(cd, cap, rHour, rMin, rPer, rInt, parsedSlots);
      setSavedSnapshot(baseline);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Subscribe live to garage operating hours (configured in Side Menu)
  useEffect(() => {
    const unsubscribe = subscribeToGarageTimings((data) => {
      setGarageTimings(data);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  // Interval timer ticks countdown down every second while releases are active
  useEffect(() => {
    if (disableAppointments) return;
    const timer = setInterval(() => {
      setCountdownSeconds((prev) => {
        if (prev > 1) return prev - 1;
        const nextTarget = computeQatarReleaseTarget(
          savedReleaseSchedule.hour,
          savedReleaseSchedule.minute,
          savedReleaseSchedule.period
        );
        return nextTarget.secondsRemaining;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [disableAppointments, savedReleaseSchedule.hour, savedReleaseSchedule.minute, savedReleaseSchedule.period]);

  const formatCountdown = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Compare current edited settings against the last saved baseline snapshot
  const currentSerialized = useMemo(() => {
    return serializeSettingsState(
      cooldownDays,
      dailyCapacity,
      releaseHour,
      releaseMinute,
      releasePeriod,
      releaseIntervalDays,
      slots
    );
  }, [cooldownDays, dailyCapacity, releaseHour, releaseMinute, releasePeriod, releaseIntervalDays, slots]);

  const hasUnsavedChanges = useMemo(() => {
    if (!savedSnapshot) return false;
    return currentSerialized !== savedSnapshot;
  }, [currentSerialized, savedSnapshot]);

  useEffect(() => {
    hasUnsavedChangesRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

  // Persist Settings Handlers
  const handleToggleDisable = async () => {
    const nextVal = !disableAppointments;
    setDisableAppointments(nextVal);
    localStorage.setItem('aat_disable_appointments', JSON.stringify(nextVal));

    try {
      if (!nextVal) {
        // Re-check saved settings from RTDB (or last saved state) and recompute countdown to the settled release time
        const saved = rtdbSettingsRef.current;
        const savedHour = Number(saved?.release_hour ?? savedReleaseSchedule.hour);
        const savedMin = Number(saved?.release_minute ?? savedReleaseSchedule.minute);
        const savedPer: 'AM' | 'PM' =
          saved?.release_am_pm === 'AM' || saved?.release_am_pm === 'PM'
            ? saved.release_am_pm
            : savedReleaseSchedule.period;
        const savedInt = Number(
          saved?.release_interval_window_days ??
            saved?.release_interval_window ??
            savedReleaseSchedule.intervalDays
        );

        const target = computeQatarReleaseTarget(savedHour, savedMin, savedPer);
        setSavedReleaseSchedule({
          hour: savedHour,
          minute: savedMin,
          period: savedPer,
          intervalDays: savedInt,
        });
        setCountdownSeconds(target.secondsRemaining);

        await saveFirebaseAppointmentSettings({
          disabled: false,
          disable_appointments: false,
          status: 'ACTIVE',
          countdown_target_ms: target.targetMs,
          countdown_target_formatted: target.targetFormatted,
          updated_at: Date.now(),
        });
        if (rtdbSettingsRef.current) {
          rtdbSettingsRef.current = {
            ...rtdbSettingsRef.current,
            disabled: false,
            disable_appointments: false,
            status: 'ACTIVE',
            countdown_target_ms: target.targetMs,
            countdown_target_formatted: target.targetFormatted,
          };
        }
      } else {
        await updateFirebaseDisableAppointments(true);
        if (rtdbSettingsRef.current) {
          rtdbSettingsRef.current = {
            ...rtdbSettingsRef.current,
            disabled: true,
            disable_appointments: true,
            status: 'DISABLED',
          };
        }
      }
    } catch (err) {
      console.error('Failed to sync disable appointments to RTDB:', err);
    }
  };

  const updateCooldownDays = (delta: number) => {
    setCooldownDays((prev) => {
      const next = Math.max(0, Math.min(30, prev + delta));
      localStorage.setItem('aat_cooldown_days', String(next));
      return next;
    });
  };

  const updateDailyCapacity = (delta: number) => {
    setDailyCapacity((prev) => {
      const next = Math.max(1, Math.min(24, prev + delta));
      localStorage.setItem('aat_daily_capacity', String(next));
      // Adjust slots array size if capacity changed
      setSlots((currentSlots) => {
        let newSlots = [...currentSlots];
        if (next > currentSlots.length) {
          for (let i = currentSlots.length + 1; i <= next; i++) {
            const h = i <= 12 ? i : i - 12;
            const p = i < 12 ? 'AM' : 'PM';
            newSlots.push({ id: i, hour: h, minute: 0, period: p, quantity: 1 });
          }
        } else if (next < currentSlots.length) {
          newSlots = newSlots.slice(0, next);
        }
        localStorage.setItem('aat_appointment_slots', JSON.stringify(newSlots));
        return newSlots;
      });
      return next;
    });
  };

  const updateReleaseHour = (delta: number) => {
    setReleaseHour((prev) => {
      let next = prev + delta;
      if (next > 12) next = 1;
      if (next < 1) next = 12;
      localStorage.setItem('aat_release_hour', String(next));
      return next;
    });
  };

  const updateReleaseMinute = (delta: number) => {
    setReleaseMinute((prev) => {
      let next = prev + delta;
      if (next >= 60) next = 0;
      if (next < 0) next = 55;
      localStorage.setItem('aat_release_minute', String(next));
      return next;
    });
  };

  const toggleReleasePeriod = (p: 'AM' | 'PM') => {
    setReleasePeriod(p);
    localStorage.setItem('aat_release_period', p);
  };

  const updateReleaseIntervalDays = (delta: number) => {
    setReleaseIntervalDays((prev) => {
      const next = Math.max(0, Math.min(7, prev + delta));
      localStorage.setItem('aat_release_interval_days', String(next));
      return next;
    });
  };

  const updateSlotHour = (slotId: number, delta: number) => {
    setSlots((prev) => {
      const next = prev.map((s) => {
        if (s.id === slotId) {
          let h = s.hour + delta;
          if (h > 12) h = 1;
          if (h < 1) h = 12;
          return { ...s, hour: h };
        }
        return s;
      });
      localStorage.setItem('aat_appointment_slots', JSON.stringify(next));
      return next;
    });
  };

  const updateSlotMinute = (slotId: number, delta: number) => {
    setSlots((prev) => {
      const next = prev.map((s) => {
        if (s.id === slotId) {
          let m = s.minute + delta;
          if (m >= 60) m = 0;
          if (m < 0) m = 45;
          return { ...s, minute: m };
        }
        return s;
      });
      localStorage.setItem('aat_appointment_slots', JSON.stringify(next));
      return next;
    });
  };

  const toggleSlotPeriod = (slotId: number, p: 'AM' | 'PM') => {
    setSlots((prev) => {
      const next = prev.map((s) => (s.id === slotId ? { ...s, period: p } : s));
      localStorage.setItem('aat_appointment_slots', JSON.stringify(next));
      return next;
    });
  };

  const updateSlotQuantity = (slotId: number, delta: number) => {
    setSlots((prev) => {
      const next = prev.map((s) => {
        if (s.id === slotId) {
          const current = normalizeSlotQuantity(s.quantity);
          const updated = Math.max(MIN_SLOT_QUANTITY, Math.min(MAX_SLOT_QUANTITY, current + delta));
          return { ...s, quantity: updated };
        }
        return s;
      });
      localStorage.setItem('aat_appointment_slots', JSON.stringify(next));
      return next;
    });
  };

  const scrollToSaveApply = () => {
    if (saveApplyRef.current) {
      saveApplyRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightSaveApply(true);
      window.setTimeout(() => setHighlightSaveApply(false), 1800);
    }
  };

  const executeSaveAndApplySettings = async () => {
    setIsSavingSettings(true);
    try {
      // 1. Freeze currently released dates (Today + any already-released dates) using the
      //    PRE-CHANGE persisted template so changes NEVER apply to slots already released.
      const prevTemplate =
        savedTemplateRef.current ||
        (rtdbSettingsRef.current
          ? buildTemplateFromRtdb(rtdbSettingsRef.current, savedTemplateConfig.dailyCapacity, savedTemplateConfig.slots)
          : savedTemplateConfig);

      const { todayStr, releasedDateStrs, scheduledDateStr } = getReleasedDateKeysForClock(
        Number(rtdbSettingsRef.current?.release_hour ?? releaseHour),
        Number(rtdbSettingsRef.current?.release_minute ?? releaseMinute),
        (rtdbSettingsRef.current?.release_am_pm === 'AM' || rtdbSettingsRef.current?.release_am_pm === 'PM'
          ? rtdbSettingsRef.current.release_am_pm
          : releasePeriod),
        Number(rtdbSettingsRef.current?.release_interval_window_days ?? rtdbSettingsRef.current?.release_interval_window ?? releaseIntervalDays)
      );

      const nextReleasedSnapshots = pruneOldSnapshots(
        {
          ...(rtdbSettingsRef.current?.released_slot_snapshots || {}),
          ...releasedSnapshots,
        },
        todayStr
      );

      releasedDateStrs.forEach((dateKey) => {
        if (!nextReleasedSnapshots[dateKey]) {
          nextReleasedSnapshots[dateKey] = buildSnapshotFromTemplate(prevTemplate);
        }
      });

      // 2. Calculate new countdown target according to new setting (Qatar Time UTC+3)
      const target = computeQatarReleaseTarget(releaseHour, releaseMinute, releasePeriod);
      setCountdownSeconds(target.secondsRemaining);

      // 3. Prepare next-release slot_times & slot_quantities for active slots up to dailyCapacity
      const currentSlotTimes: Record<string, string> = {};
      const currentSlotQuantities: Record<string, number> = {};
      const activeSlots = slots.slice(0, dailyCapacity);
      activeSlots.forEach((s, idx) => {
        const key = `slot_${idx}`;
        currentSlotTimes[key] = `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.period}`;
        currentSlotQuantities[key] = normalizeSlotQuantity(s.quantity);
      });

      const releaseTimeStr = `${String(releaseHour).padStart(2, '0')}:${String(releaseMinute).padStart(2, '0')} ${releasePeriod}`;

      const payload: Partial<FirebaseAppointmentSettings> = {
        disabled: disableAppointments,
        disable_appointments: disableAppointments,
        cooldown_period: cooldownDays,
        cooldown_period_days: cooldownDays,
        rebooking_interval_days: cooldownDays,
        daily_booking_capacity: dailyCapacity,
        appointments_per_day: dailyCapacity,
        release_hour: releaseHour,
        release_minute: releaseMinute,
        release_am_pm: releasePeriod,
        release_time: releaseTimeStr,
        release_slot_times: releaseTimeStr,
        release_interval_window: releaseIntervalDays,
        release_interval_window_days: releaseIntervalDays,
        release_days_offset: releaseIntervalDays,
        countdown_target_ms: target.targetMs,
        countdown_target_formatted: target.targetFormatted,
        slot_times: currentSlotTimes,
        slot_quantities: currentSlotQuantities,
        released_slot_snapshots: nextReleasedSnapshots,
        next_release_effective_date: scheduledDateStr,
        status: disableAppointments ? 'DISABLED' : 'ACTIVE',
      };

      // 4. Save to RTDB node settings/appointment_settings (single existing node, no new permissions)
      await saveFirebaseAppointmentSettings(payload);

      // 5. Update saved template, released snapshots, and local baseline state
      const newTemplate: SavedSlotsTemplate = {
        dailyCapacity,
        slots: slots.map((s) => ({ ...s, quantity: normalizeSlotQuantity(s.quantity) })),
        slotTimes: currentSlotTimes,
        slotQuantities: currentSlotQuantities,
      };
      savedTemplateRef.current = newTemplate;
      setSavedTemplateConfig(newTemplate);
      setReleasedSnapshots(nextReleasedSnapshots);
      setSavedReleaseSchedule({
        hour: releaseHour,
        minute: releaseMinute,
        period: releasePeriod,
        intervalDays: releaseIntervalDays,
      });

      if (rtdbSettingsRef.current) {
        rtdbSettingsRef.current = {
          ...rtdbSettingsRef.current,
          ...payload,
        };
      }

      const updatedSavedTimes: Record<number, string> = {};
      const updatedSavedQuantities: Record<number, number> = {};
      activeSlots.forEach((s) => {
        updatedSavedTimes[s.id] = `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')} ${s.period}`;
        updatedSavedQuantities[s.id] = normalizeSlotQuantity(s.quantity);
      });
      setSavedSlotTimes(updatedSavedTimes);
      setSavedSlotQuantities(updatedSavedQuantities);

      // 6. Mark clean state
      hasUnsavedChangesRef.current = false;
      setSavedSnapshot(currentSerialized);
    } catch (err) {
      console.error('Failed to save & apply settings:', err);
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleSaveAndApplySettings = () => {
    const activeSlots = slots.slice(0, dailyCapacity);
    const warnings: SlotTimingWarningItem[] = [];
    let openingLabel = '08:00 AM';
    let closingLabel = '01:00 AM';

    activeSlots.forEach((slot) => {
      const currentTimeStr = `${String(slot.hour).padStart(2, '0')}:${String(slot.minute).padStart(2, '0')} ${slot.period}`;
      const isDirty = !savedSlotTimes[slot.id] || savedSlotTimes[slot.id] !== currentTimeStr;
      if (!isDirty) return;

      const check = evaluateSlotOperatingHours(slot, garageTimings);
      openingLabel = check.openingLabel;
      closingLabel = check.closingLabel;
      if (check.status !== 'ok') {
        warnings.push({
          slotId: slot.id,
          timeStr: check.timeStr,
          status: check.status,
          minutesUntilClose: check.minutesUntilClose,
        });
      }
    });

    if (warnings.length > 0) {
      setPendingTimingConfirm({
        mode: 'all',
        openingLabel,
        closingLabel,
        warnings,
      });
      return;
    }

    void executeSaveAndApplySettings();
  };

  const handleConfirmPendingTimingSave = () => {
    const pending = pendingTimingConfirm;
    setPendingTimingConfirm(null);
    if (!pending) return;

    void executeSaveAndApplySettings();
  };

  // Manual Booking Form State matching image_8f0180fe.png & image_a6be7ea1.png
  const [manualRiderId, setManualRiderId] = useState('');
  const [manualRiderName, setManualRiderName] = useState('');
  const [manualBikeNumber, setManualBikeNumber] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  
  // Date state (supports today or any future date)
  const todayString = useMemo(() => {
    const d = new Date();
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return `${yr}-${mo}-${da}`;
  }, []);

  const [manualDate, setManualDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return `${yr}-${mo}-${da}`;
  });

  const [manualHour, setManualHour] = useState(9);
  const [manualMinute, setManualMinute] = useState(0);
  const [manualPeriod, setManualPeriod] = useState<'AM' | 'PM'>('AM');
  const [manualNotes, setManualNotes] = useState('');
  const [manualSubmitting, setManualSubmitting] = useState(false);

  // Firestore "riders" collection lookup state
  const [riderLookupLoading, setRiderLookupLoading] = useState(false);
  const lookupTimerRef = useRef<any>(null);

  // Interactive Calendar Popover State
  const [showCalendarPopover, setShowCalendarPopover] = useState(false);
  const [calViewDate, setCalViewDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const calendarRef = useRef<HTMLDivElement>(null);

  // Sync calendar month when manualDate changes
  useEffect(() => {
    if (manualDate) {
      const parts = manualDate.split('-');
      if (parts.length === 3) {
        setCalViewDate(new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, 1));
      }
    }
  }, [manualDate]);



  // Compute days for calendar month
  const calDaysData = useMemo(() => {
    const year = calViewDate.getFullYear();
    const month = calViewDate.getMonth();
    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 = Sun
    const totalDays = new Date(year, month + 1, 0).getDate();

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const days: { dayNumber: number; dateStr: string; isPast: boolean; isSelected: boolean }[] = [];
    for (let day = 1; day <= totalDays; day++) {
      const d = new Date(year, month, day);
      d.setHours(0, 0, 0, 0);
      const isPast = d < today;
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      days.push({
        dayNumber: day,
        dateStr,
        isPast,
        isSelected: dateStr === manualDate,
      });
    }

    return {
      year,
      month,
      monthName: calViewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      firstDayIndex,
      days,
    };
  }, [calViewDate, manualDate]);

  const handleSelectCalendarDate = (dateStr: string) => {
    setManualDate(dateStr);
    setShowCalendarPopover(false);
  };

  // Formatted date string for display (DD-MM-YYYY, e.g. 28-10-2026)
  const formattedManualDate = useMemo(() => {
    if (!manualDate) return '28-10-2026';
    const parts = manualDate.split('-');
    if (parts.length === 3) {
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
    return manualDate;
  }, [manualDate]);

  // Firestore "riders" collection lookup by Rider ID
  const performRiderLookup = async (idVal: string) => {
    const cleanId = idVal.trim();
    if (!cleanId) {
      setManualRiderName('');
      setManualBikeNumber('');
      return;
    }

    setRiderLookupLoading(true);

    try {
      const res = await fetchRiderFromFirestore(cleanId);
      if (res.success && res.rider) {
        setManualRiderName(res.rider.name || '');
        setManualBikeNumber(res.rider.currentBike || '');
        if (res.rider.phone && !manualPhone) {
          setManualPhone(res.rider.phone);
        }
      } else {
        setManualRiderName('');
        setManualBikeNumber('');
      }
    } catch (err: any) {
      setManualRiderName('');
      setManualBikeNumber('');
    } finally {
      setRiderLookupLoading(false);
    }
  };

  const handleRiderIdChange = (idVal: string) => {
    setManualRiderId(idVal);
    if (lookupTimerRef.current) clearTimeout(lookupTimerRef.current);
    if (!idVal.trim()) {
      setManualRiderName('');
      setManualBikeNumber('');
      return;
    }
    // Auto-trigger lookup after 350ms of typing
    lookupTimerRef.current = setTimeout(() => {
      performRiderLookup(idVal);
    }, 350);
  };

  const handleManualBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualBikeNumber.trim()) {
      alert('Bike Number is compulsory to book the appointment. Please enter a valid Rider ID with an assigned bike.');
      return;
    }
    if (!manualPhone.trim()) {
      alert('Phone number is required.');
      return;
    }

    setManualSubmitting(true);
    const timeFormatted = `${String(manualHour).padStart(2, '0')}:${String(manualMinute).padStart(2, '0')} ${manualPeriod}`;

    try {
      await createFirebaseManualAppointment({
        bikePlate: manualBikeNumber.trim(),
        riderName: manualRiderName.trim() || `Rider ${manualBikeNumber.trim()}`,
        riderPhone: manualPhone.trim(),
        riderId: manualRiderId.trim() || undefined,
        timeSlot: timeFormatted,
        dateStr: formattedManualDate,
        notes: manualNotes.trim() || undefined,
      });

      // Also register in parent appointments state
      const newApt: Appointment = {
        id: `apt-${Date.now()}`,
        customerName: manualRiderName.trim() || `Rider ${manualBikeNumber.trim()}`,
        customerPhone: manualPhone.trim(),
        vehiclePlate: manualBikeNumber.trim(),
        vehicleModel: 'Motorcycle',
        serviceType: 'Routine 10k Service',
        date: formattedManualDate,
        timeSlot: timeFormatted,
        assignedTechnician: 'Workshop Tech',
        bayNumber: 'Bay 1',
        status: 'Confirmed',
        notes: manualNotes.trim(),
      };
      onAddAppointment(newApt);

      // Reset form
      setManualRiderId('');
      setManualRiderName('');
      setManualBikeNumber('');
      setManualPhone('');
      setManualNotes('');
      setShowAddModal(false);
    } catch (err) {
      console.error('Failed to create manual appointment:', err);
    } finally {
      setManualSubmitting(false);
    }
  };

  const [qatarClockTick, setQatarClockTick] = useState<number>(() => Date.now());

  // Tick every 15 seconds so passed/expired/removed states update automatically as Qatar time advances
  useEffect(() => {
    const id = setInterval(() => {
      setQatarClockTick(Date.now());
    }, 15000);
    return () => clearInterval(id);
  }, []);

  // Confirmed appointments (standard & manual):
  // - Active up to 30 min after appointment time
  // - Expired for the next 6 hours (total 6h 30m after appointment time)
  // - Automatically removed from Confirmed Appointments after that
  const visibleConfirmedEntries = useMemo(() => {
    return firebaseAppointments
      .map((item) => ({
        item,
        lifecycle: getConfirmedAppointmentLifecycle(item, qatarClockTick),
      }))
      .filter((entry) => entry.lifecycle.state !== 'removed');
  }, [firebaseAppointments, qatarClockTick]);

  // Filtered Firebase Appointments from Realtime Database node "appointments"
  const filteredFirebaseAppointments = useMemo(() => {
    return visibleConfirmedEntries.filter(({ item }) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        item.riderName.toLowerCase().includes(q) ||
        item.riderPhone.toLowerCase().includes(q) ||
        item.bikePlate.toLowerCase().includes(q) ||
        item.riderId.toLowerCase().includes(q) ||
        item.appointmentNumber.toLowerCase().includes(q) ||
        item.fullTimeDisplay.toLowerCase().includes(q)
      );
    });
  }, [visibleConfirmedEntries, searchQuery]);

  const activeConfirmedCount = useMemo(
    () => filteredFirebaseAppointments.filter((entry) => entry.lifecycle.state === 'active').length,
    [filteredFirebaseAppointments]
  );
  const expiredConfirmedCount = useMemo(
    () => filteredFirebaseAppointments.filter((entry) => entry.lifecycle.state === 'expired').length,
    [filteredFirebaseAppointments]
  );

  const confirmedCount = visibleConfirmedEntries.length;
  const totalCount = appointments.length;

  // Helper date for dynamic release target text (Today, Tomorrow, or specific future date)
  const releaseTarget = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + releaseIntervalDays);
    const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
    const monthName = d.toLocaleDateString('en-US', { month: 'short' });
    const dayNum = d.getDate();
    const fullDateStr = `${dayName}, ${monthName} ${dayNum}`;

    if (releaseIntervalDays === 0) {
      return {
        fullLabel: `Releases for today, ${fullDateStr}`,
        cardLabel: `today, ${fullDateStr}`,
      };
    }
    if (releaseIntervalDays === 1) {
      return {
        fullLabel: `Releases for tomorrow, ${fullDateStr}`,
        cardLabel: `tomorrow, ${fullDateStr}`,
      };
    }
    return {
      fullLabel: `Releases for ${fullDateStr}`,
      cardLabel: fullDateStr,
    };
  }, [releaseIntervalDays]);

  // Helper date for the active countdown card based strictly on SAVED settings
  const savedReleaseTarget = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + savedReleaseSchedule.intervalDays);
    const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
    const monthName = d.toLocaleDateString('en-US', { month: 'short' });
    const dayNum = d.getDate();
    const fullDateStr = `${dayName}, ${monthName} ${dayNum}`;

    if (savedReleaseSchedule.intervalDays === 0) {
      return {
        fullLabel: `Releases for today, ${fullDateStr}`,
        cardLabel: `today, ${fullDateStr}`,
      };
    }
    if (savedReleaseSchedule.intervalDays === 1) {
      return {
        fullLabel: `Releases for tomorrow, ${fullDateStr}`,
        cardLabel: `tomorrow, ${fullDateStr}`,
      };
    }
    return {
      fullLabel: `Releases for ${fullDateStr}`,
      cardLabel: fullDateStr,
    };
  }, [savedReleaseSchedule.intervalDays]);

  // Release Date Buttons computation for Released Appointments tab
  // 1. Today's date (shows 0 available because last slot 06:00 PM has passed)
  // 2. Dates for which slots are released already (e.g. tomorrow, 30 Oct, released at 06:30 PM today)
  // 3. Date for which slots are scheduled to release (e.g. 31 Oct, with live countdown ticking to 06:30 PM Qatar time)
  const [selectedReleaseDateKey, setSelectedReleaseDateKey] = useState<string>('released-1');

  const qatarLive = useMemo(() => getQatarNowFields(), [qatarClockTick]);

  // Helper: resolve the slots & capacity for any date without letting unsaved or new edits mutate already-released dates
  const resolveSlotsForReleaseDate = useMemo(() => {
    return (
      type: 'today' | 'released' | 'scheduled',
      dateStrDDMMYYYY: string
    ): {
      slots: AppointmentSlotSetting[];
      capacity: number;
      isLockedSnapshot: boolean;
      differsFromNextRelease: boolean;
    } => {
      const nextTemplate = savedTemplateConfig;
      const nextSig = snapshotSignature(nextTemplate.dailyCapacity, nextTemplate.slots);

      if (type === 'today' || type === 'released') {
        const snap = releasedSnapshots[dateStrDDMMYYYY];
        if (snap && snap.slot_times) {
          const cap = Math.max(1, Number(snap.daily_capacity || nextTemplate.dailyCapacity));
          const parsed = parseSlotsFromTimes(snap.slot_times, cap, snap.slot_quantities);
          const snapSig = snapshotSignature(cap, parsed);
          return {
            slots: parsed.slice(0, cap),
            capacity: cap,
            isLockedSnapshot: true,
            differsFromNextRelease: snapSig !== nextSig,
          };
        }
      }

      return {
        slots: nextTemplate.slots.slice(0, nextTemplate.dailyCapacity),
        capacity: nextTemplate.dailyCapacity,
        isLockedSnapshot: false,
        differsFromNextRelease: false,
      };
    };
  }, [releasedSnapshots, savedTemplateConfig]);

  const releaseDateButtons = useMemo(() => {
    const list: {
      key: string;
      date: Date;
      dayOffset: number;
      dateStrDDMMYYYY: string;
      title: string;
      subtitle: string;
      fullDateDisplay: string;
      type: 'today' | 'released' | 'scheduled';
      statusText: string;
      hasCountdown: boolean;
      availableCount: number;
      totalCapacity: number;
      isLockedSnapshot: boolean;
      differsFromNextRelease: boolean;
      slotsForDate: AppointmentSlotSetting[];
      lastSlotString: string;
      infoNote: string;
    }[] = [];

    // Current Qatar Time (UTC+3) using DST-safe UTC fields
    const qatarNow = qatarLive.utcShiftedDate;

    // Convert release settings to Qatar 24h (use persisted RTDB settings so unsaved edits don't shift dates)
    const effReleaseHour = Number(rtdbSettingsRef.current?.release_hour ?? releaseHour);
    const effReleaseMin = Number(rtdbSettingsRef.current?.release_minute ?? releaseMinute);
    const effReleasePeriod: 'AM' | 'PM' =
      rtdbSettingsRef.current?.release_am_pm === 'AM' || rtdbSettingsRef.current?.release_am_pm === 'PM'
        ? rtdbSettingsRef.current.release_am_pm
        : releasePeriod;
    const effReleaseInterval = Number(
      rtdbSettingsRef.current?.release_interval_window_days ??
        rtdbSettingsRef.current?.release_interval_window ??
        releaseIntervalDays
    );

    let releaseH24 = effReleaseHour % 12;
    if (effReleasePeriod === 'PM') releaseH24 += 12;

    // Has today's auto-release time already passed in Qatar?
    const isTodayReleasePassed =
      qatarLive.hour24 > releaseH24 ||
      (qatarLive.hour24 === releaseH24 && qatarLive.minute >= effReleaseMin);

    const todayDayName = qatarLive.weekday;
    const todayMonth = qatarLive.monthShort;
    const todayDayNum = qatarLive.day;
    const todayYear = qatarLive.year;
    const todayDateStr = `${String(todayDayNum).padStart(2, '0')}-${String(qatarLive.monthIdx + 1).padStart(2, '0')}-${todayYear}`;

    const todayResolved = resolveSlotsForReleaseDate('today', todayDateStr);
    const todayLastSlotObj = todayResolved.slots[todayResolved.slots.length - 1];
    const todayLastSlotString = todayLastSlotObj
      ? `${String(todayLastSlotObj.hour).padStart(2, '0')}:${String(todayLastSlotObj.minute).padStart(2, '0')} ${todayLastSlotObj.period}`
      : '06:00 PM';

    // Count how many slots today are still ahead of current Qatar Time
    const todayOpenSlotsCount = todayResolved.slots.filter(
      (s) => slotTo24HourMinutes(s) > qatarLive.totalMinutes
    ).length;
    const isTodayLastSlotPassed = todayOpenSlotsCount === 0;

    // 1. TODAY'S DATE BUTTON — locked to today's released snapshot
    list.push({
      key: 'today',
      date: new Date(qatarNow),
      dayOffset: 0,
      dateStrDDMMYYYY: todayDateStr,
      title: 'Today',
      subtitle: `${todayDayName}, ${todayMonth} ${todayDayNum}`,
      fullDateDisplay: `Today (${todayDayName}, ${todayMonth} ${todayDayNum})`,
      type: 'today',
      statusText: isTodayLastSlotPassed ? 'No slots available' : `${todayOpenSlotsCount} Open Today`,
      hasCountdown: false,
      availableCount: todayOpenSlotsCount,
      totalCapacity: todayResolved.capacity,
      isLockedSnapshot: todayResolved.isLockedSnapshot,
      differsFromNextRelease: todayResolved.differsFromNextRelease,
      slotsForDate: todayResolved.slots,
      lastSlotString: todayLastSlotString,
      infoNote: isTodayLastSlotPassed
        ? `Last slot ${todayLastSlotString} passed • Booking closed for today`
        : `${todayOpenSlotsCount} upcoming slots open today (Qatar Time ${qatarLive.formattedClock})`,
    });

    // 2. DATES FOR WHICH SLOTS ARE RELEASED ALREADY
    const releasedDaysCount = isTodayReleasePassed ? Math.max(1, effReleaseInterval) : Math.max(0, effReleaseInterval - 1);

    for (let offset = 1; offset <= releasedDaysCount; offset++) {
      const d = new Date(qatarNow.getTime() + offset * 86400 * 1000);
      const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()];
      const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
      const dayNum = d.getUTCDate();
      const yr = d.getUTCFullYear();
      const dStr = `${String(dayNum).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${yr}`;

      const relResolved = resolveSlotsForReleaseDate('released', dStr);
      const relLastSlotObj = relResolved.slots[relResolved.slots.length - 1];
      const relLastSlotString = relLastSlotObj
        ? `${String(relLastSlotObj.hour).padStart(2, '0')}:${String(relLastSlotObj.minute).padStart(2, '0')} ${relLastSlotObj.period}`
        : '06:00 PM';

      list.push({
        key: `released-${offset}`,
        date: d,
        dayOffset: offset,
        dateStrDDMMYYYY: dStr,
        title: offset === 1 ? 'Tomorrow' : dayName,
        subtitle: `${dayName}, ${month} ${dayNum}`,
        fullDateDisplay: `${dayName}, ${month} ${dayNum}`,
        type: 'released',
        statusText: 'Slots Released',
        hasCountdown: false,
        availableCount: relResolved.capacity,
        totalCapacity: relResolved.capacity,
        isLockedSnapshot: relResolved.isLockedSnapshot,
        differsFromNextRelease: relResolved.differsFromNextRelease,
        slotsForDate: relResolved.slots,
        lastSlotString: relLastSlotString,
        infoNote: offset === 1
          ? `Released today at ${String(effReleaseHour).padStart(2, '0')}:${String(effReleaseMin).padStart(2, '0')} ${effReleasePeriod}`
          : 'Slots released & active',
      });
    }

    // 3. DATE FOR WHICH SLOTS ARE SCHEDULED TO RELEASE (uses applied template for next release onward)
    const scheduledOffset = isTodayReleasePassed ? (Math.max(1, effReleaseInterval) + 1) : Math.max(1, effReleaseInterval);
    const schedDate = new Date(qatarNow.getTime() + scheduledOffset * 86400 * 1000);

    const schedDayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][schedDate.getUTCDay()];
    const schedMonth = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][schedDate.getUTCMonth()];
    const schedDayNum = schedDate.getUTCDate();
    const schedYear = schedDate.getUTCFullYear();
    const schedDateStr = `${String(schedDayNum).padStart(2, '0')}-${String(schedDate.getUTCMonth() + 1).padStart(2, '0')}-${schedYear}`;

    const schedResolved = resolveSlotsForReleaseDate('scheduled', schedDateStr);
    const schedLastSlotObj = schedResolved.slots[schedResolved.slots.length - 1];
    const schedLastSlotString = schedLastSlotObj
      ? `${String(schedLastSlotObj.hour).padStart(2, '0')}:${String(schedLastSlotObj.minute).padStart(2, '0')} ${schedLastSlotObj.period}`
      : '06:00 PM';

    const todaySig = snapshotSignature(todayResolved.capacity, todayResolved.slots);
    const schedSig = snapshotSignature(schedResolved.capacity, schedResolved.slots);

    list.push({
      key: 'scheduled',
      date: schedDate,
      dayOffset: scheduledOffset,
      dateStrDDMMYYYY: schedDateStr,
      title: scheduledOffset === 1 ? 'Tomorrow' : schedDayName,
      subtitle: `${schedDayName}, ${schedMonth} ${schedDayNum}`,
      fullDateDisplay: `${schedDayName}, ${schedMonth} ${schedDayNum}`,
      type: 'scheduled',
      statusText: 'Scheduled Release',
      hasCountdown: true,
      availableCount: schedResolved.capacity,
      totalCapacity: schedResolved.capacity,
      isLockedSnapshot: false,
      differsFromNextRelease: todaySig !== schedSig,
      slotsForDate: schedResolved.slots,
      lastSlotString: schedLastSlotString,
      infoNote: isTodayReleasePassed
        ? `Releases tomorrow at ${String(effReleaseHour).padStart(2, '0')}:${String(effReleaseMin).padStart(2, '0')} ${effReleasePeriod} (Qatar Time)`
        : `Releases today at ${String(effReleaseHour).padStart(2, '0')}:${String(effReleaseMin).padStart(2, '0')} ${effReleasePeriod} (Qatar Time)`,
    });

    return list;
  }, [releaseIntervalDays, releaseHour, releaseMinute, releasePeriod, qatarLive, resolveSlotsForReleaseDate]);

  const activeReleaseDateObj = useMemo(() => {
    return releaseDateButtons.find((b) => b.key === selectedReleaseDateKey) || 
      releaseDateButtons.find((b) => b.type === 'released') || 
      releaseDateButtons[releaseDateButtons.length - 1] || 
      releaseDateButtons[0];
  }, [releaseDateButtons, selectedReleaseDateKey]);


  return (
    <div className="space-y-6">
      {/* 1. Header Box in Advance Auto Signature Green */}
      <div className="bg-gradient-to-r from-[#1ea74d] via-[#199443] to-[#147a37] border border-emerald-400/40 rounded-2xl p-4 sm:p-5 shadow-lg shadow-emerald-950/15 text-white space-y-3 sm:space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white shadow-inner shrink-0">
              <Calendar className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-md shadow-xs">
                  ADVANCE AUTO
                </span>
                <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">Appointment Desk</h2>
              </div>
              <p className="text-xs text-emerald-100/90 mt-1">
                Schedule intake bookings, road tests, customer check-ins, and workshop bay allocation
              </p>
            </div>
          </div>

          {/* Action button: Book Manual appointment */}
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            {!isManagePermitted ? (
              <div
                title="Access Restricted: Booking manual appointments requires Manager permission"
                className="w-full sm:w-auto justify-center px-4 py-2.5 bg-neutral-800/40 text-neutral-400 font-bold text-xs rounded-xl flex items-center gap-1.5 opacity-40 grayscale cursor-not-allowed border border-white/10 select-none"
              >
                <Lock className="w-4 h-4 text-neutral-400" />
                <span>Book Manual appointment</span>
              </div>
            ) : (
              <button
                onClick={() => setShowAddModal(true)}
                className="w-full sm:w-auto justify-center min-h-[44px] sm:min-h-0 px-4 py-2.5 bg-amber-400 hover:bg-amber-300 text-neutral-950 font-bold text-xs rounded-xl transition-all shadow-md shadow-black/10 flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Book Manual appointment</span>
              </button>
            )}
          </div>
        </div>

        {/* 2. THREE PRIMARY OPTIONS SWITCHER: "Confirmed Appointments", "Manage appointments", & "Released Appointments" */}
        <div className="pt-3 border-t border-emerald-400/30 flex items-center justify-start">
          <div className="flex items-center p-1 bg-emerald-950/60 backdrop-blur-xs rounded-xl border border-emerald-400/30 w-full sm:max-w-fit flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar gap-1">
            {/* Option 1: Confirmed Appointments */}
            {!isConfirmedPermitted ? (
              <div
                title="Access Restricted: Confirmed appointments not permitted by Manager"
                className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs font-bold opacity-35 grayscale text-neutral-400 bg-black/20 border border-white/5 cursor-not-allowed select-none whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5 text-neutral-400" />
                <span className="line-through decoration-neutral-500">Confirmed Appointments</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setActiveDeskOption('confirmed')}
                className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 min-h-[40px] sm:min-h-0 ${
                  activeDeskOption === 'confirmed'
                    ? 'bg-amber-400 text-neutral-950 shadow-md'
                    : 'text-emerald-100 hover:text-white hover:bg-white/10'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 stroke-[2.2]" />
                <span>Confirmed Appointments</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full font-bold ${
                    activeDeskOption === 'confirmed'
                      ? 'bg-neutral-950 text-amber-400'
                      : 'bg-emerald-900/80 text-emerald-200'
                  }`}
                >
                  {confirmedCount}
                </span>
              </button>
            )}

            {/* Option 2: Manage appointments */}
            {!isManagePermitted ? (
              <div
                title="Access Restricted: Manage appointments not permitted by Manager"
                className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs font-bold opacity-35 grayscale text-neutral-400 bg-black/20 border border-white/5 cursor-not-allowed select-none whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5 text-neutral-400" />
                <span className="line-through decoration-neutral-500">Manage appointments</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setActiveDeskOption('manage')}
                className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 min-h-[40px] sm:min-h-0 ${
                  activeDeskOption === 'manage'
                    ? 'bg-amber-400 text-neutral-950 shadow-md'
                    : 'text-emerald-100 hover:text-white hover:bg-white/10'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 stroke-[2.2]" />
                <span>Manage appointments</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full font-bold ${
                    activeDeskOption === 'manage'
                      ? 'bg-neutral-950 text-amber-400'
                      : 'bg-emerald-900/80 text-emerald-200'
                  }`}
                >
                  {totalCount}
                </span>
              </button>
            )}

            {/* Option 3: Released Appointments */}
            <button
              type="button"
              onClick={() => setActiveDeskOption('released')}
              className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 min-h-[40px] sm:min-h-0 ${
                activeDeskOption === 'released'
                  ? 'bg-amber-400 text-neutral-950 shadow-md'
                  : 'text-emerald-100 hover:text-white hover:bg-white/10'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 stroke-[2.2]" />
              <span>Released Appointments</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full font-bold ${
                  activeDeskOption === 'released'
                    ? 'bg-neutral-950 text-amber-400'
                    : 'bg-emerald-900/80 text-emerald-200'
                }`}
              >
                {dailyCapacity}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* MANAGE APPOINTMENTS CONTENT (When Manage appointments is selected)          */}
      {/* ========================================================================= */}
      {activeDeskOption === 'manage' && (
        <div
          className={
            disableAppointments
              ? 'space-y-6 max-w-2xl mx-auto sm:px-2'
              : 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6 items-start max-w-5xl mx-auto sm:px-2'
          }
        >
          <div className="space-y-6 min-w-0">
          
          {/* 1. DISABLE APPOINTMENTS CARD with Description & On/Off button */}
          <div className="bg-white border border-neutral-200 rounded-2xl p-5 shadow-xs transition-all hover:shadow-md">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-neutral-900 tracking-tight">
                    Disable Appointments
                  </h3>
                  {disableAppointments ? (
                    <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-50 text-rose-600 border border-rose-200 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                      Releases Stopped
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-50 text-[#1ea74d] border border-emerald-200 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#1ea74d]" />
                      Releases Active
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-500 font-medium">
                  Turn on to stop all new appointment releases.
                </p>
              </div>

              {/* On/Off Switch Button */}
              <div className="flex items-center gap-2 shrink-0">
                <span className={`text-xs font-bold uppercase tracking-wider ${
                  disableAppointments ? 'text-rose-600' : 'text-neutral-400'
                }`}>
                  {disableAppointments ? 'ON' : 'OFF'}
                </span>

                <button
                  type="button"
                  onClick={handleToggleDisable}
                  role="switch"
                  aria-checked={disableAppointments}
                  className={`w-14 h-8 rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer relative shadow-inner flex items-center ${
                    disableAppointments ? 'bg-rose-500' : 'bg-neutral-200 hover:bg-neutral-300'
                  }`}
                  title={disableAppointments ? 'Click to Enable Appointment Releases' : 'Click to Disable Appointment Releases'}
                >
                  <div
                    className={`w-6 h-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ease-in-out flex items-center justify-center text-[10px] font-bold ${
                      disableAppointments ? 'translate-x-6 text-rose-600' : 'translate-x-0 text-neutral-400'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5 stroke-[2.5]" />
                  </div>
                </button>
              </div>
            </div>

            {disableAppointments && (
              <div className="mt-3.5 p-3 rounded-xl bg-rose-50/80 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  <strong>Notice:</strong> Automatic release of daily slots is currently halted. Mobile riders will not see newly released time slots until this toggle is turned OFF.
                </span>
              </div>
            )}
          </div>

          {/* When toggle is ON: hide all appointment settings and show dull paused countdown box directly underneath */}
          {disableAppointments ? (
            <div className="bg-neutral-100/90 border border-neutral-300/90 rounded-2xl p-6 text-center space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-neutral-500 uppercase tracking-wider">
                <PauseCircle className="w-4 h-4 text-neutral-500" />
                <span>APPOINTMENT RELEASE PAUSED</span>
              </div>

              <div className="text-3xl sm:text-4xl font-black font-mono tracking-tight text-neutral-400 py-1 select-none">
                PAUSED
              </div>

              <p className="text-xs text-neutral-500 font-medium max-w-md mx-auto leading-relaxed">
                Appointment release is currently paused / suspended. Turn off the toggle above to keep releasing appointments.
              </p>

              <p className="text-[11px] text-neutral-400 font-medium">
                Saved schedule: {String(savedReleaseSchedule.hour).padStart(2, '0')}:{String(savedReleaseSchedule.minute).padStart(2, '0')} {savedReleaseSchedule.period} (Qatar Time) &bull; {savedReleaseTarget.fullLabel}
              </p>
            </div>
          ) : (
            /* ========================================================================= */
            /* MANAGE APPOINTMENT SETTINGS (Matching Android app screenshots)            */
            /* ========================================================================= */
            <div className="space-y-6">
            
            {/* 1. RIDER RE-BOOKING COOLDOWN (Image 1) */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#1ea74d] uppercase tracking-wider">
                1. RIDER RE-BOOKING COOLDOWN
              </h4>
              <p className="text-xs text-neutral-500">
                Minimum days required between successive rider appointments.
              </p>

              <div className="bg-white border border-neutral-200 rounded-2xl p-4 flex items-center justify-between shadow-2xs">
                {/* Stepper */}
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    disabled={cooldownDays <= 0}
                    onClick={() => updateCooldownDays(-1)}
                    className={`w-10 h-10 sm:w-8 sm:h-8 rounded-lg font-bold flex items-center justify-center transition-colors text-base active:scale-95 ${
                      cooldownDays <= 0
                        ? 'bg-neutral-50 text-neutral-300 cursor-not-allowed'
                        : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700 cursor-pointer'
                    }`}
                    title="Decrease cooldown days"
                  >
                    <Minus className="w-4 h-4 stroke-[2.5]" />
                  </button>

                  <div className="text-center min-w-14">
                    <span className="text-2xl font-black text-neutral-900 leading-none block">
                      {cooldownDays}
                    </span>
                    <span className="text-[10px] text-neutral-400 font-semibold uppercase tracking-wider block mt-0.5">
                      {cooldownDays === 1 ? 'Day' : 'Days'}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={cooldownDays >= 30}
                    onClick={() => updateCooldownDays(1)}
                    className={`w-10 h-10 sm:w-8 sm:h-8 rounded-lg font-bold flex items-center justify-center transition-colors text-base active:scale-95 ${
                      cooldownDays >= 30
                        ? 'bg-neutral-50 text-neutral-300 cursor-not-allowed'
                        : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700 cursor-pointer'
                    }`}
                    title="Increase cooldown days"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>

                {/* Right Label */}
                <span className="text-xs font-bold text-[#1ea74d]">
                  {cooldownDays === 0 ? 'No Cooldown' : 'Wait Cooldown'}
                </span>
              </div>
            </div>

            {/* 2. DAILY BOOKING CAPACITY */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#1ea74d] uppercase tracking-wider">
                2. DAILY BOOKING CAPACITY
              </h4>
              <p className="text-xs text-neutral-500">
                Maximum number of time slots allowed in a single calendar date.
              </p>

              <div className="bg-white border border-neutral-200 rounded-2xl p-4 flex items-center justify-between shadow-2xs">
                {/* Stepper */}
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => updateDailyCapacity(-1)}
                    className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-bold flex items-center justify-center transition-colors cursor-pointer text-base active:scale-95"
                    title="Decrease daily slots"
                  >
                    <Minus className="w-4 h-4 stroke-[2.5]" />
                  </button>

                  <div className="text-center min-w-14">
                    <span className="text-2xl font-black text-neutral-900 leading-none block">
                      {dailyCapacity}
                    </span>
                    <span className="text-[10px] text-neutral-400 font-semibold uppercase tracking-wider block mt-0.5">
                      {dailyCapacity === 1 ? 'Slot' : 'Slots'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => updateDailyCapacity(1)}
                    className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-bold flex items-center justify-center transition-colors cursor-pointer text-base active:scale-95"
                    title="Increase daily slots"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>

                {/* Right Label */}
                <span className="text-xs font-bold text-[#1ea74d]">
                  Daily Limit
                </span>
              </div>
            </div>

            {/* 3. RELEASE TIME & LIVE BROADCAST (Image 3) */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#1ea74d] uppercase tracking-wider">
                3. RELEASE TIME &amp; LIVE BROADCAST
              </h4>
              <p className="text-xs text-neutral-500">
                Configure custom release times. Slots are automatically published and notifications sent to riders daily.
              </p>

              <div className="bg-white border border-neutral-200 rounded-2xl p-5 shadow-2xs space-y-4">
                <span className="text-xs font-bold text-neutral-900 block">
                  Daily Automatic Release Time (Qatar Time)
                </span>

                <div className="flex items-center justify-between gap-3 flex-wrap">
                  {/* Hour */}
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest">
                      HOUR
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateReleaseHour(-1)}
                        className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center cursor-pointer font-bold text-sm"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-lg font-black font-mono text-neutral-900 min-w-7 text-center">
                        {String(releaseHour).padStart(2, '0')}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateReleaseHour(1)}
                        className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center cursor-pointer font-bold text-sm"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Minute */}
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest">
                      MINUTE
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateReleaseMinute(-5)}
                        className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center cursor-pointer font-bold text-sm"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-lg font-black font-mono text-neutral-900 min-w-7 text-center">
                        {String(releaseMinute).padStart(2, '0')}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateReleaseMinute(5)}
                        className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center cursor-pointer font-bold text-sm"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Period AM/PM */}
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest">
                      PERIOD
                    </span>
                    <div className="flex items-center p-0.5 bg-neutral-100 border border-neutral-200 rounded-xl">
                      <button
                        type="button"
                        onClick={() => toggleReleasePeriod('AM')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          releasePeriod === 'AM'
                            ? 'bg-[#1ea74d] text-white shadow-xs'
                            : 'text-neutral-600 hover:text-neutral-900'
                        }`}
                      >
                        AM
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleReleasePeriod('PM')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          releasePeriod === 'PM'
                            ? 'bg-[#1ea74d] text-white shadow-xs'
                            : 'text-neutral-600 hover:text-neutral-900'
                        }`}
                      >
                        PM
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. DAILY APPOINTMENT SLOTS (11 Total) (Images 4 & 5) */}
            <div className="space-y-2">
              <div>
                <h4 className="text-sm font-bold text-neutral-900">
                  Daily Appointment Slots ({dailyCapacity} Total)
                </h4>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Changes apply to the next scheduled release onward after clicking <strong className="text-neutral-700">Save &amp; Apply setting</strong>. Already-released dates stay unchanged.
                </p>
              </div>

              {/* Slot Cards List */}
              <div className="space-y-3 pt-1">
                {slots.slice(0, dailyCapacity).map((slot) => {
                  const currentTimeStr = `${String(slot.hour).padStart(2, '0')}:${String(slot.minute).padStart(2, '0')} ${slot.period}`;
                  const savedTimeStr = savedSlotTimes[slot.id];
                  const currentQty = normalizeSlotQuantity(slot.quantity);
                  const savedQty = savedSlotQuantities[slot.id] ?? 1;
                  const isTimeChanged = !savedTimeStr || currentTimeStr !== savedTimeStr;
                  const isQtyChanged = currentQty !== savedQty;
                  const isSlotChanged = isTimeChanged || isQtyChanged;

                  return (
                    <div
                      key={slot.id}
                      className={`bg-white border rounded-2xl p-4 shadow-2xs space-y-3 transition-all ${
                        isSlotChanged ? 'border-emerald-300 ring-1 ring-emerald-200/50' : 'border-neutral-200 hover:border-[#1ea74d]/50'
                      }`}
                    >
                      {/* Slot Header */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="px-2.5 py-1 rounded-lg bg-neutral-100 border border-neutral-200 text-xs font-bold text-neutral-800">
                          Slot {slot.id}
                        </span>

                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="text-neutral-400 font-medium">
                            {savedTimeStr ? 'Saved:' : 'Status:'}
                          </span>
                          <span
                            className={`font-bold font-mono ${
                              savedTimeStr ? 'text-neutral-900' : 'text-amber-600'
                            }`}
                          >
                            {savedTimeStr || 'Not saved'}
                          </span>
                          {savedTimeStr && (
                            <span className="text-[11px] font-bold font-mono px-1.5 py-0.5 rounded-md bg-neutral-100 border border-neutral-200 text-neutral-700">
                              Qty: {savedQty}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Time & Quantity Controls */}
                      <div className="flex items-center justify-center gap-3 sm:gap-5 py-1 flex-wrap">
                        {/* Hour */}
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest">
                            HOUR
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateSlotHour(slot.id, -1)}
                              className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center cursor-pointer font-bold text-sm active:scale-95"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-lg font-black font-mono text-neutral-900 min-w-7 text-center">
                              {String(slot.hour).padStart(2, '0')}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateSlotHour(slot.id, 1)}
                              className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center cursor-pointer font-bold text-sm active:scale-95"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Colon Separator */}
                        <span className="text-xl font-bold text-neutral-400 -mt-2">:</span>

                        {/* Minute */}
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest">
                            MINUTE
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateSlotMinute(slot.id, -15)}
                              className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center cursor-pointer font-bold text-sm active:scale-95"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-lg font-black font-mono text-neutral-900 min-w-7 text-center">
                              {String(slot.minute).padStart(2, '0')}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateSlotMinute(slot.id, 15)}
                              className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center cursor-pointer font-bold text-sm active:scale-95"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Period AM/PM */}
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest">
                            PERIOD
                          </span>
                          <div className="flex items-center p-0.5 bg-neutral-100 border border-neutral-200 rounded-xl">
                            <button
                              type="button"
                              onClick={() => toggleSlotPeriod(slot.id, 'AM')}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                slot.period === 'AM'
                                  ? 'bg-[#1ea74d] text-white shadow-xs'
                                  : 'text-neutral-600 hover:text-neutral-900'
                              }`}
                            >
                              AM
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSlotPeriod(slot.id, 'PM')}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                slot.period === 'PM'
                                  ? 'bg-[#1ea74d] text-white shadow-xs'
                                  : 'text-neutral-600 hover:text-neutral-900'
                              }`}
                            >
                              PM
                            </button>
                          </div>
                        </div>

                        {/* Divider */}
                        <div className="hidden sm:block w-px h-9 bg-neutral-200 mt-3" />

                        {/* Quantity (Max riders allowed for this slot) */}
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest">
                            QTY
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateSlotQuantity(slot.id, -1)}
                              disabled={currentQty <= MIN_SLOT_QUANTITY}
                              title="Decrease allowed bookings for this slot"
                              className={`w-9 h-9 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center font-bold text-sm transition-colors ${
                                currentQty <= MIN_SLOT_QUANTITY
                                  ? 'bg-neutral-50 text-neutral-300 cursor-not-allowed'
                                  : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700 cursor-pointer active:scale-95'
                              }`}
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span
                              className="text-lg font-black font-mono text-neutral-900 min-w-6 text-center"
                              title={`Up to ${currentQty} ${currentQty === 1 ? 'rider' : 'riders'} can book this slot`}
                            >
                              {currentQty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateSlotQuantity(slot.id, 1)}
                              disabled={currentQty >= MAX_SLOT_QUANTITY}
                              title="Increase allowed bookings for this slot"
                              className={`w-9 h-9 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center font-bold text-sm transition-colors ${
                                currentQty >= MAX_SLOT_QUANTITY
                                  ? 'bg-neutral-50 text-neutral-300 cursor-not-allowed'
                                  : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700 cursor-pointer active:scale-95'
                              }`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Saved Check or Pending indicator redirecting to Save & Apply setting */}
                      <div className="text-center pt-1 border-t border-neutral-100 flex items-center justify-center min-h-[30px]">
                        {isSlotChanged ? (
                          <button
                            type="button"
                            onClick={scrollToSaveApply}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-lg text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300/80 shadow-2xs cursor-pointer transition-all active:scale-95 animate-in fade-in"
                            title="Changes will apply to the next release onward after you click Save & Apply setting below"
                          >
                            <span>Pending for next release &bull; Save &amp; Apply</span>
                            <ArrowDown className="w-3.5 h-3.5 stroke-[2.5]" />
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-neutral-400 inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5 text-[#1ea74d]" />
                            <span>Saved</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 5. RELEASE INTERVAL WINDOW (Image 5) */}
            <div className="space-y-2 pt-2">
              <div>
                <h4 className="text-sm font-bold text-neutral-900">
                  Release Interval Window
                </h4>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Configure how many days in advance single-day slots are published.
                </p>
              </div>

              <div className="bg-white border border-neutral-200 rounded-2xl p-4 flex items-center justify-between shadow-2xs">
                {/* Stepper */}
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    disabled={releaseIntervalDays <= 0}
                    onClick={() => updateReleaseIntervalDays(-1)}
                    className={`w-8 h-8 rounded-lg font-bold flex items-center justify-center transition-colors text-base active:scale-95 ${
                      releaseIntervalDays <= 0
                        ? 'bg-neutral-50 text-neutral-300 cursor-not-allowed'
                        : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700 cursor-pointer'
                    }`}
                    title="Decrease days in advance"
                  >
                    <Minus className="w-4 h-4 stroke-[2.5]" />
                  </button>

                  <div className="text-center min-w-16">
                    <span className="text-2xl font-black text-neutral-900 leading-none block">
                      {releaseIntervalDays === 0 ? 'Today' : releaseIntervalDays}
                    </span>
                    <span className="text-[10px] text-neutral-400 font-semibold uppercase tracking-wider block mt-0.5">
                      {releaseIntervalDays === 0 ? '0 Days' : releaseIntervalDays === 1 ? 'Day' : 'Days'}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={releaseIntervalDays >= 7}
                    onClick={() => updateReleaseIntervalDays(1)}
                    className={`w-8 h-8 rounded-lg font-bold flex items-center justify-center transition-colors text-base active:scale-95 ${
                      releaseIntervalDays >= 7
                        ? 'bg-neutral-50 text-neutral-300 cursor-not-allowed'
                        : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700 cursor-pointer'
                    }`}
                    title="Increase days in advance"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>

                {/* Right Label */}
                <span className="text-xs font-bold text-[#1ea74d]">
                  {releaseTarget.fullLabel}
                </span>
              </div>

              {/* Save & Apply setting Button (Replaces Settings Saved when settings are modified) */}
              <div
                ref={saveApplyRef}
                className="text-center py-2 min-h-11 flex flex-col items-center justify-center gap-1.5"
              >
                {hasUnsavedChanges ? (
                  <>
                    <button
                      type="button"
                      onClick={handleSaveAndApplySettings}
                      disabled={isSavingSettings}
                      className={`inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl font-bold text-xs sm:text-sm text-white bg-[#1ea74d] hover:bg-[#188a3f] active:bg-[#157937] shadow-md shadow-emerald-950/20 cursor-pointer transition-all active:scale-95 animate-in fade-in zoom-in-95 duration-150 ${
                        highlightSaveApply ? 'ring-4 ring-amber-400/70 scale-105' : ''
                      }`}
                      title="Click to apply changes for the very next release onward without altering already-released slots"
                    >
                      {isSavingSettings ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Saving &amp; Applying setting...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4 stroke-[3]" />
                          <span>Save &amp; Apply setting</span>
                        </>
                      )}
                    </button>
                    <span className="text-[11px] font-medium text-amber-700">
                      Applies to the next scheduled release onward &bull; Already-released slots remain locked
                    </span>
                  </>
                ) : (
                  <span className="text-[11px] font-semibold text-neutral-400 inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5 text-[#1ea74d]" />
                    <span>Settings Saved</span>
                  </span>
                )}
              </div>
            </div>

            {/* 6. NEXT SCHEDULED SLOT RELEASE CARD (Image 5) */}
            <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-2xl p-6 text-center space-y-2 shadow-xs">
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-[#1ea74d] uppercase tracking-wider">
                <CalendarDays className="w-4 h-4" />
                <span>NEXT SCHEDULED SLOT RELEASE</span>
              </div>

              <div className="text-3xl sm:text-4xl font-black font-mono tracking-tight text-neutral-900 py-1">
                {formatCountdown(countdownSeconds)}
              </div>

              <p className="text-xs text-neutral-500 font-medium">
                Releases single-day slots for {savedReleaseTarget.cardLabel} at {String(savedReleaseSchedule.hour).padStart(2, '0')}:{String(savedReleaseSchedule.minute).padStart(2, '0')} {savedReleaseSchedule.period} (Qatar Time)
              </p>
            </div>

          </div>
          )}
          </div>

          {/* Right-side summary card: Total Appointments scheduled to release (sum of each active slot's set qty) */}
          {!disableAppointments && (() => {
            const activeSlotsForTotal = slots.slice(0, dailyCapacity);
            const totalScheduledAppointments = activeSlotsForTotal.reduce(
              (sum, slot) => sum + normalizeSlotQuantity(slot.quantity),
              0
            );
            const savedTotalAppointments = activeSlotsForTotal.reduce(
              (sum, slot) => sum + (savedSlotQuantities[slot.id] ?? 1),
              0
            );
            const totalDiffersFromSaved = totalScheduledAppointments !== savedTotalAppointments;

            return (
              <aside className="order-first lg:order-last lg:sticky lg:top-6 bg-white border border-neutral-200 rounded-2xl p-5 shadow-xs space-y-4">
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-[#1ea74d] uppercase tracking-wider block">
                    SCHEDULED TO RELEASE
                  </span>
                  <h4 className="text-sm font-bold text-neutral-900">
                    Total Appointments
                  </h4>
                </div>

                <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-2xl p-5 text-center">
                  <span className="text-4xl sm:text-5xl font-black text-neutral-900 font-mono leading-none tabular-nums block">
                    {totalScheduledAppointments}
                  </span>
                  <span className="text-[10px] font-bold text-[#1ea74d] uppercase tracking-widest block mt-2">
                    {totalScheduledAppointments === 1 ? 'Appointment' : 'Appointments'}
                  </span>
                </div>

                <div className="space-y-2 pt-1 text-xs">
                  <div className="flex items-center justify-between text-neutral-600">
                    <span>Active time slots</span>
                    <span className="font-bold text-neutral-900 tabular-nums">
                      {dailyCapacity}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-neutral-600">
                    <span>Saved total</span>
                    <span
                      className={`font-bold tabular-nums ${
                        totalDiffersFromSaved ? 'text-amber-600' : 'text-neutral-900'
                      }`}
                    >
                      {savedTotalAppointments}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-neutral-400 leading-relaxed border-t border-neutral-100 pt-3">
                  Sum of the set quantity across all {dailyCapacity} active {dailyCapacity === 1 ? 'slot' : 'slots'}.
                  {totalDiffersFromSaved && (
                    <span className="block text-amber-600 font-semibold mt-1">
                      Save &amp; Apply setting to update the next release.
                    </span>
                  )}
                </p>
              </aside>
            );
          })()}
        </div>
      )}

      {/* ========================================================================= */}
      {/* CONFIRMED APPOINTMENTS CONTENT (Live from Realtime Database node: appointments) */}
      {/* ========================================================================= */}
      {activeDeskOption === 'confirmed' && (
        <div className="space-y-4 max-w-4xl mx-auto">
          {/* Header Count */}
          <div className="flex items-center justify-between px-1 gap-2 flex-wrap">
            <span className="text-xs font-semibold text-neutral-500">
              {activeConfirmedCount} Active {activeConfirmedCount === 1 ? 'Booking' : 'Bookings'}
              {expiredConfirmedCount > 0 && (
                <span className="ml-2 text-rose-600">
                  &bull; {expiredConfirmedCount} Expired
                </span>
              )}
            </span>
          </div>

          {/* Loading State */}
          {firebaseLoading && firebaseAppointments.length === 0 ? (
            <div className="bg-white border border-neutral-200 rounded-2xl p-12 text-center space-y-3 shadow-2xs">
              <RefreshCw className="w-8 h-8 text-[#1ea74d] animate-spin mx-auto" />
              <h3 className="text-sm font-bold text-neutral-900">Connecting to Realtime Database...</h3>
              <p className="text-xs text-neutral-500">Listening to live updates from node &quot;appointments&quot;.</p>
            </div>
          ) : firebaseError && firebaseAppointments.length === 0 ? (
            <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-3 shadow-2xs">
              <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-neutral-900">Database Connection Notice</h3>
              <p className="text-xs text-neutral-500 max-w-md mx-auto">{firebaseError}</p>
              <button
                type="button"
                onClick={loadAppointmentsFromFirebase}
                className="px-4 py-2 bg-[#1ea74d] hover:bg-[#188a3f] text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Retry Connection
              </button>
            </div>
          ) : filteredFirebaseAppointments.length === 0 ? (
            <div className="bg-white border border-neutral-200 rounded-2xl p-12 text-center space-y-3 shadow-2xs">
              <div className="w-12 h-12 rounded-full bg-emerald-50 text-[#1ea74d] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-neutral-900">No Confirmed Bookings Found</h3>
              <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                {searchQuery
                  ? `No active appointments match "${searchQuery}".`
                  : 'All appointments have been handled or none are currently scheduled in node "appointments".'}
              </p>
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="px-4 py-2 bg-[#1ea74d] hover:bg-[#188a3f] text-white text-xs font-bold rounded-xl cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>Book Manual appointment</span>
              </button>
            </div>
          ) : (
            /* Cards Grid - Each matching reference image with full details and no dropdown */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredFirebaseAppointments.map(({ item, lifecycle }) => {
                const isExpired = lifecycle.state === 'expired';
                return (
                <div
                  key={item.id}
                  className={`border rounded-2xl p-4 sm:p-5 shadow-2xs transition-all hover:shadow-md space-y-3.5 flex flex-col justify-between ${
                    isExpired
                      ? 'bg-neutral-50/90 border-rose-200/90 hover:border-rose-300'
                      : 'bg-white border-neutral-200 hover:border-emerald-300'
                  }`}
                >
                  <div className="space-y-3">
                    {/* Top Row: Appt # badge (+ Expired status if past 30 min) & Booking Type badge */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border font-mono ${
                            isExpired
                              ? 'bg-neutral-100 text-neutral-500 border-neutral-200'
                              : 'bg-emerald-50 text-[#1ea74d] border-emerald-200/60'
                          }`}
                        >
                          Appt #{item.appointmentNumber}
                        </span>
                        {isExpired && (
                          <span className="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-600 text-[11px] font-bold border border-rose-200 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            <span>Expired</span>
                          </span>
                        )}
                      </div>

                      <span className="px-2.5 py-0.5 rounded-lg bg-purple-50 text-purple-600 text-[11px] font-bold border border-purple-200/70 uppercase tracking-wider">
                        {item.bookingType || 'MANUAL'}
                      </span>
                    </div>

                    {isExpired && (
                      <div className="px-2.5 py-1.5 rounded-xl bg-rose-50/70 border border-rose-200/70 text-[11px] font-medium text-rose-700 flex items-center justify-between gap-2">
                        <span>Past 30-min grace period</span>
                        <span className="font-bold whitespace-nowrap">
                          Removes in {formatRemovalCountdown(lifecycle.removeInMinutes)}
                        </span>
                      </div>
                    )}

                    {/* Row 2: Bike Number with green bike icon */}
                    <div className="flex items-center gap-2 text-sm font-bold text-neutral-900">
                      <Bike className={`w-4 h-4 stroke-[2.5] ${isExpired ? 'text-neutral-400' : 'text-[#1ea74d]'}`} />
                      <span>Bike: {item.bikePlate}</span>
                    </div>

                    {/* Row 3: Time with green calendar icon */}
                    <div className="flex items-center gap-2 text-xs">
                      <Calendar className={`w-4 h-4 stroke-[2.2] ${isExpired ? 'text-neutral-400' : 'text-[#1ea74d]'}`} />
                      <span className="text-neutral-500 font-medium">Time:</span>
                      <span className={`font-bold ${isExpired ? 'text-neutral-600' : 'text-neutral-900'}`}>{item.fullTimeDisplay}</span>
                    </div>

                    {/* Complete Details Grid - Always visible directly without dropdown */}
                    <div className="space-y-3 pt-2.5 border-t border-neutral-100">
                      {/* Details Row 1: Rider Name & Phone Number */}
                      <div className="grid grid-cols-2 gap-3 items-start">
                        <div>
                          <span className="text-[11px] text-neutral-400 font-medium block">
                            Rider Name
                          </span>
                          <span className="text-xs sm:text-sm font-bold text-neutral-900 leading-snug block mt-0.5 break-words">
                            {item.riderName}
                          </span>
                        </div>

                        <div className="text-right sm:text-left">
                          <span className="text-[11px] text-neutral-400 font-medium block">
                            Phone Number
                          </span>
                          <a
                            href={`tel:${item.riderPhone}`}
                            className="text-xs sm:text-sm font-bold font-mono text-neutral-900 hover:text-[#1ea74d] block mt-0.5"
                          >
                            {item.riderPhone}
                          </a>
                        </div>
                      </div>

                      {/* Details Row 2: Bike License Plate & Rider ID */}
                      <div className="grid grid-cols-2 gap-3 items-start">
                        <div>
                          <span className="text-[11px] text-neutral-400 font-medium block">
                            Bike License Plate
                          </span>
                          <span className="text-sm sm:text-base font-bold font-mono text-[#1ea74d] block mt-0.5">
                            {item.bikePlate}
                          </span>
                        </div>

                        <div className="text-right sm:text-left">
                          <span className="text-[11px] text-neutral-400 font-medium block">
                            Rider ID
                          </span>
                          <span className="text-xs sm:text-sm font-bold font-mono text-neutral-900 block mt-0.5">
                            {item.riderId}
                          </span>
                        </div>
                      </div>

                      {/* Optional Reported Issues / Service Notes (shown only if written during booking) */}
                      {item.issues && (
                        <div className="pt-2 border-t border-neutral-100">
                          <span className="text-[11px] text-neutral-400 font-medium flex items-center gap-1">
                            <Wrench className="w-3 h-3 text-amber-600" />
                            <span>Reported Issue</span>
                          </span>
                          <p className="mt-1 px-2.5 py-2 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs font-medium text-neutral-800 leading-relaxed whitespace-pre-wrap break-words">
                            {item.issues}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Action Buttons Row: ✕ Missed & ✓ Completed */}
                  <div className="pt-2 flex items-center gap-3">
                    {/* Missed button */}
                    <button
                      type="button"
                      onClick={() => handleUpdateFirebaseStatus(item.id, 'MISSED')}
                      className="flex-1 py-2 px-3 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 bg-white border border-red-300 text-red-500 hover:bg-red-50 shadow-2xs"
                      title="Mark appointment as Missed and remove from confirmed desk"
                    >
                      <X className="w-4 h-4 stroke-[2.5]" />
                      <span>Missed</span>
                    </button>

                    {/* Completed button */}
                    <button
                      type="button"
                      onClick={() => handleUpdateFirebaseStatus(item.id, 'COMPLETED')}
                      className="flex-1 py-2 px-3 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 shadow-xs bg-[#1ea74d] hover:bg-[#188a3f] text-white"
                      title="Mark appointment as Completed and remove from confirmed desk"
                    >
                      <Check className="w-4 h-4 stroke-[2.5]" />
                      <span>Completed</span>
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* RELEASED APPOINTMENTS CONTENT (Daily Published Slot Roster)               */}
      {/* ========================================================================= */}
      {activeDeskOption === 'released' && (
        <div className="space-y-6 max-w-4xl mx-auto">

          {/* Release Date Buttons Card */}
          <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3.5">
            <div className="flex items-center justify-between gap-3 pb-2 border-b border-neutral-100 flex-wrap">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1ea74d] flex items-center justify-center">
                  <Calendar className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-neutral-900">Appointment Release Dates</h3>
                  <p className="text-xs text-neutral-500">Select a date to view slot availability or scheduled release countdown</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveDeskOption('manage')}
                className="px-3 py-1.5 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 border border-neutral-200 text-xs font-bold rounded-xl shadow-2xs hover:border-[#1ea74d] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                title="Adjust release interval, hours, and daily capacity"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Adjust Timings</span>
              </button>
            </div>

            {/* Date Buttons Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {releaseDateButtons.map((btn) => {
                const isSelected = activeReleaseDateObj.key === btn.key;
                return (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => setSelectedReleaseDateKey(btn.key)}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'border-[#1ea74d] bg-emerald-50/40 ring-2 ring-[#1ea74d]/30 shadow-xs'
                        : 'border-neutral-200 bg-neutral-50/70 hover:bg-white hover:border-neutral-300 shadow-2xs'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className={`text-[11px] font-black uppercase tracking-wider block ${
                          isSelected ? 'text-[#1ea74d]' : 'text-neutral-500'
                        }`}>
                          {btn.title}
                        </span>
                        <span className="text-sm font-bold text-neutral-900 block mt-0.5">
                          {btn.subtitle}
                        </span>
                      </div>

                      {/* Status Tag */}
                      {btn.type === 'today' ? (
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                          btn.availableCount === 0
                            ? 'bg-neutral-200/80 text-neutral-700 border-neutral-300/80'
                            : 'bg-emerald-50 text-[#1ea74d] border-emerald-200'
                        }`}>
                          {btn.statusText}
                        </span>
                      ) : btn.type === 'released' ? (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-[#1ea74d] border border-emerald-200">
                          {btn.statusText}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          {btn.statusText}
                        </span>
                      )}
                    </div>

                    {/* Scheduled date displays live countdown directly inside the date button */}
                    {btn.hasCountdown ? (
                      <div className="pt-2 border-t border-neutral-200/70 flex items-center justify-between gap-2">
                        {disableAppointments ? (
                          <>
                            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider flex items-center gap-1">
                              <PauseCircle className="w-3 h-3 text-neutral-400" />
                              <span>Release:</span>
                            </span>
                            <span className="text-xs font-bold font-mono text-neutral-500 bg-neutral-100 px-2.5 py-0.5 rounded-lg border border-neutral-200">
                              Paused
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider flex items-center gap-1">
                              <Clock className="w-3 h-3 text-[#1ea74d]" />
                              <span>Release In:</span>
                            </span>
                            <span className="text-sm font-black font-mono text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-lg border border-emerald-300 shadow-2xs">
                              {formatCountdown(countdownSeconds)}
                            </span>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-neutral-200/70 flex items-center justify-between text-[11px] font-medium text-neutral-400">
                        <span>
                          {btn.type === 'today'
                            ? btn.availableCount === 0
                              ? 'Booking closed for today'
                              : `${btn.availableCount} slots open today`
                            : `${btn.totalCapacity} slots published`}
                        </span>
                        <span className="text-[10px] font-semibold text-neutral-400">
                          {isSelected ? 'Active' : 'Click to view'}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Slots Roster for Selected Date */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between px-1 gap-2">
              <div>
                <h3 className="text-sm font-bold text-neutral-900 flex items-center gap-2 flex-wrap">
                  <span>Daily Slots for {activeReleaseDateObj.fullDateDisplay}</span>
                  <span className="text-xs font-medium text-neutral-400">
                    ({activeReleaseDateObj.type === 'today'
                      ? activeReleaseDateObj.availableCount === 0
                        ? '0 Available'
                        : `${activeReleaseDateObj.availableCount} Open • ${Math.max(0, activeReleaseDateObj.totalCapacity - activeReleaseDateObj.availableCount)} Passed`
                      : `${activeReleaseDateObj.totalCapacity} Slots Allocated`})
                  </span>
                  {activeReleaseDateObj.type !== 'scheduled' && activeReleaseDateObj.differsFromNextRelease && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-neutral-100 border border-neutral-200 text-neutral-600 inline-flex items-center gap-1">
                      <Lock className="w-2.5 h-2.5" />
                      <span>Locked Snapshot</span>
                    </span>
                  )}
                  {activeReleaseDateObj.type === 'scheduled' && activeReleaseDateObj.differsFromNextRelease && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
                      Updated for Next Release
                    </span>
                  )}
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {activeReleaseDateObj.type === 'today'
                    ? activeReleaseDateObj.availableCount === 0
                      ? 'No slots available for today. All slot timings have passed for today.'
                      : activeReleaseDateObj.differsFromNextRelease
                      ? `${activeReleaseDateObj.availableCount} remaining slots stay locked as originally released. New changes will apply on the next release.`
                      : `${activeReleaseDateObj.availableCount} remaining slots ahead of current Qatar Time (${qatarLive.formattedClock}) are still open today.`
                    : activeReleaseDateObj.type === 'scheduled'
                    ? disableAppointments
                      ? 'Appointment release is paused / suspended. Turn off the Disable Appointments toggle to resume scheduled releases.'
                      : `Slots for this date will be published in ${formatCountdown(countdownSeconds)} at ${String(savedReleaseSchedule.hour).padStart(2, '0')}:${String(savedReleaseSchedule.minute).padStart(2, '0')} ${savedReleaseSchedule.period} (Qatar Time) with your latest saved settings.`
                    : activeReleaseDateObj.differsFromNextRelease
                    ? `Slots are locked as originally released for ${activeReleaseDateObj.fullDateDisplay}. New changes apply on the next release.`
                    : `Slots are published and active for booking on ${activeReleaseDateObj.fullDateDisplay}.`}
                </p>
              </div>

              <span className={`text-xs font-bold px-3 py-1 rounded-full border self-start sm:self-auto ${
                activeReleaseDateObj.type === 'today' && activeReleaseDateObj.availableCount === 0
                  ? 'bg-neutral-100 text-neutral-600 border-neutral-200'
                  : activeReleaseDateObj.type === 'scheduled' && disableAppointments
                  ? 'bg-neutral-100 text-neutral-500 border-neutral-300 flex items-center gap-1.5'
                  : activeReleaseDateObj.type === 'scheduled'
                  ? 'bg-amber-50 text-amber-800 border-amber-200 flex items-center gap-1.5'
                  : 'bg-emerald-50 text-[#1ea74d] border-emerald-200 flex items-center gap-1.5'
              }`}>
                {activeReleaseDateObj.type === 'today' && activeReleaseDateObj.availableCount === 0 ? (
                  <span>No slots available</span>
                ) : activeReleaseDateObj.type === 'today' ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1ea74d] animate-pulse" />
                    <span>{activeReleaseDateObj.availableCount} Slots Open Today</span>
                  </>
                ) : activeReleaseDateObj.type === 'scheduled' ? (
                  disableAppointments ? (
                    <>
                      <PauseCircle className="w-3 h-3 text-neutral-500" />
                      <span>Release Paused</span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-3 h-3 text-amber-700" />
                      <span>Releases in {formatCountdown(countdownSeconds)}</span>
                    </>
                  )
                ) : (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1ea74d] animate-pulse" />
                    <span>Slots Released &amp; Open</span>
                  </>
                )}
              </span>
            </div>

            {(() => {
              const slotEntries = activeReleaseDateObj.slotsForDate
                .map((slot) => {
                  const timeString = `${String(slot.hour).padStart(2, '0')}:${String(slot.minute).padStart(2, '0')} ${slot.period}`;
                  const isSlotPassed =
                    activeReleaseDateObj.type === 'today' &&
                    slotTo24HourMinutes(slot) <= qatarLive.totalMinutes;

                  // Check all STANDARD confirmed appointments booked at this time slot on this selected date
                  // (MANUAL bookings must not appear in or consume Released standard slots)
                  const slotQty = normalizeSlotQuantity(slot.quantity);
                  const normalizedSlotTime = timeString.trim().toUpperCase().replace(/^0(\d:)/, '$1');
                  const bookedAppts = firebaseAppointments.filter((appt) => {
                    const isManualBooking =
                      (appt.bookingType || '').toUpperCase() === 'MANUAL' ||
                      (typeof appt.notes === 'string' && /\[Manual:/i.test(appt.notes));
                    if (isManualBooking) return false;

                    const matchesDate = appt.dateFormatted === activeReleaseDateObj.dateStrDDMMYYYY ||
                      (appt.fullTimeDisplay && appt.fullTimeDisplay.includes(activeReleaseDateObj.dateStrDDMMYYYY));

                    const normalizedApptTime = (appt.timeFormatted || '').trim().toUpperCase().replace(/^0(\d:)/, '$1');
                    const matchesTime =
                      normalizedApptTime === normalizedSlotTime ||
                      (appt.fullTimeDisplay || '').toUpperCase().includes(timeString.toUpperCase());

                    return matchesDate && matchesTime;
                  });
                  const bookedCount = bookedAppts.length;
                  const remainingQty = Math.max(0, slotQty - bookedCount);
                  const isSlotFull = bookedCount >= slotQty;

                  return {
                    slot,
                    timeString,
                    isSlotPassed,
                    slotQty,
                    bookedAppts,
                    bookedCount,
                    remainingQty,
                    isSlotFull,
                  };
                })
                .filter((entry) => !entry.isSlotPassed);

              if (slotEntries.length === 0) {
                return (
                  <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center space-y-2.5 shadow-2xs">
                    <div className="w-12 h-12 rounded-2xl bg-neutral-100 text-neutral-400 flex items-center justify-center mx-auto">
                      <CalendarDays className="w-6 h-6" />
                    </div>
                    <h4 className="text-base font-bold text-neutral-800">
                      No appointments available
                    </h4>
                    <p className="text-xs text-neutral-500 max-w-sm mx-auto leading-relaxed">
                      {activeReleaseDateObj.type === 'today'
                        ? "All of today's appointment times have passed. Please select the next released date to see available slots."
                        : 'There are currently no appointments available to pick for this date.'}
                    </p>
                  </div>
                );
              }

              return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {slotEntries.map(({ slot, timeString, slotQty, bookedAppts, bookedCount, remainingQty, isSlotFull }) => (
                    <div
                      key={slot.id}
                      className={`bg-white border rounded-2xl p-4 shadow-2xs transition-all space-y-3 flex flex-col justify-between ${
                        activeReleaseDateObj.type === 'scheduled'
                          ? 'border-neutral-200 hover:border-amber-300'
                          : 'border-neutral-200 hover:border-emerald-300'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <span className="px-2.5 py-1 rounded-lg bg-neutral-100 text-neutral-700 text-xs font-bold font-mono">
                              Slot #{slot.id}
                            </span>
                            <span className="px-2 py-1 rounded-lg bg-neutral-100 border border-neutral-200 text-neutral-600 text-[10px] font-bold font-mono">
                              Qty: {slotQty}
                            </span>
                          </div>

                          {isSlotFull ? (
                            <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 text-[11px] font-bold border border-purple-200/80">
                              Full ({bookedCount}/{slotQty})
                            </span>
                          ) : bookedCount > 0 ? (
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-[#1ea74d] text-[11px] font-bold border border-emerald-200/80">
                              {bookedCount}/{slotQty} Booked • {remainingQty} Left
                            </span>
                          ) : activeReleaseDateObj.type === 'scheduled' ? (
                            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 text-[11px] font-bold border border-amber-200/80 flex items-center gap-1.5">
                              <Clock className="w-3 h-3 text-amber-700" />
                              <span>Scheduled</span>
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-[#1ea74d] text-[11px] font-bold border border-emerald-200/80 flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#1ea74d] animate-pulse" />
                              <span>Released &amp; Open</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <Clock className="w-4 h-4 text-[#1ea74d]" />
                          <span className="text-lg font-black font-mono text-neutral-900">
                            {timeString}
                          </span>
                          <span className="text-xs text-neutral-400 font-medium">
                            (Qatar Time)
                          </span>
                        </div>

                        {bookedAppts.length > 0 ? (
                          <div className="space-y-1.5">
                            {bookedAppts.map((bookedAppt) => (
                              <div key={bookedAppt.id} className="bg-neutral-50 rounded-xl p-2.5 text-xs space-y-1 border border-neutral-200/60">
                                <div className="flex items-center justify-between text-neutral-600 font-medium">
                                  <span>Rider: <strong className="text-neutral-900">{bookedAppt.riderName || 'Assigned'}</strong></span>
                                  <span className="font-mono text-neutral-500">Appt #{bookedAppt.appointmentNumber}</span>
                                </div>
                                <div className="flex items-center justify-between text-neutral-600 font-medium">
                                  <span>Bike: <strong className="text-emerald-700">{bookedAppt.bikePlate}</strong></span>
                                  <span className="text-neutral-500">{bookedAppt.riderPhone}</span>
                                </div>
                                {bookedAppt.issues && (
                                  <div className="pt-1 mt-1 border-t border-neutral-200/60 flex items-start gap-1.5 text-[11px] text-neutral-700">
                                    <Wrench className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />
                                    <span className="break-words">{bookedAppt.issues}</span>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : activeReleaseDateObj.type === 'scheduled' ? (
                          <p className="text-xs text-neutral-500">
                            {disableAppointments
                              ? `Release paused until Disable Appointments is turned off (${slotQty} ${slotQty === 1 ? 'spot' : 'spots'}).`
                              : `Scheduled to be released in ${formatCountdown(countdownSeconds)} (${slotQty} ${slotQty === 1 ? 'spot' : 'spots'}).`}
                          </p>
                        ) : (
                          <p className="text-xs text-neutral-500">
                            Slot is published and open for up to {slotQty} {slotQty === 1 ? 'rider' : 'riders'}.
                          </p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-neutral-100 flex items-center justify-end">
                        {isSlotFull ? (
                          <span className="text-[11px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md">
                            Slot Full ({bookedCount}/{slotQty})
                          </span>
                        ) : activeReleaseDateObj.type === 'scheduled' ? (
                          <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md">
                            Scheduled ({slotQty} {slotQty === 1 ? 'spot' : 'spots'})
                          </span>
                        ) : (
                          <span className="text-[11px] font-bold text-[#1ea74d] bg-emerald-50 px-2 py-0.5 rounded-md">
                            {remainingQty} of {slotQty} Available
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Book Manual Appointment Modal matching image_8f0180fe.png */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 shadow-2xl relative border border-neutral-200/90 space-y-4 my-auto animate-in fade-in zoom-in-95 duration-150">
            {/* Top Close Button */}
            <button
              type="button"
              onClick={() => setShowAddModal(false)}
              className="absolute top-4 right-4 p-1.5 text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 rounded-full cursor-pointer transition-colors z-10"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <form onSubmit={handleManualBookingSubmit} className="space-y-4 pt-1">
              {/* 2x2 Grid of 4 Fields matching image_8f0180fe.png & image_a6be7ea1.png */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* 1. RIDER ID */}
                <div className="bg-white border border-neutral-200 rounded-2xl p-3.5 space-y-2 shadow-2xs hover:border-emerald-300 transition-colors">
                  <div className="flex items-center gap-2">
                    <svg
                      className="w-4 h-4 text-[#1ea74d]"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect width="18" height="14" x="3" y="5" rx="2" />
                      <path d="M7 15h4M15 15h2M7 11h2M7 7h10" />
                    </svg>
                    <span className="text-xs font-bold text-[#1ea74d] uppercase tracking-wide">
                      RIDER ID
                    </span>
                  </div>

                  <input
                    type="text"
                    required
                    value={manualRiderId}
                    onChange={(e) => handleRiderIdChange(e.target.value)}
                    placeholder="e.g. 1051630"
                    className="w-full px-3 py-2 bg-white border border-neutral-200 rounded-xl text-xs sm:text-sm font-semibold text-neutral-900 placeholder:text-neutral-400 placeholder:italic focus:outline-none focus:border-[#1ea74d] transition-colors"
                  />
                </div>

                {/* 2. RIDER NAME (Auto-linked, cannot type) */}
                <div className="bg-white border border-neutral-200 rounded-2xl p-3.5 space-y-2 shadow-2xs hover:border-emerald-300 transition-colors">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-[#1ea74d] stroke-[2.2]" />
                      <span className="text-xs font-bold text-[#1ea74d] uppercase tracking-wide">
                        RIDER NAME
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold text-neutral-400">Auto</span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={manualRiderName}
                    placeholder="Auto-retrieved"
                    className="w-full px-3 py-2 bg-neutral-100/70 border border-neutral-200 rounded-xl text-xs sm:text-sm font-semibold text-neutral-800 placeholder:text-neutral-400 placeholder:italic focus:outline-none cursor-not-allowed select-none transition-colors"
                  />
                </div>

                {/* 3. BIKE NUMBER (Auto-linked from Firestore, cannot type, compulsory) */}
                <div className="bg-white border border-neutral-200 rounded-2xl p-3.5 space-y-2 shadow-2xs hover:border-emerald-300 transition-colors">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Bike className="w-4 h-4 text-[#1ea74d] stroke-[2.5]" />
                      <span className="text-xs font-bold text-[#1ea74d] uppercase tracking-wide">
                        BIKE NUMBER
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold text-neutral-400">Auto</span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={manualBikeNumber}
                    placeholder="Auto-retrieved"
                    className={`w-full px-3 py-2 border rounded-xl text-xs sm:text-sm font-mono font-bold transition-colors cursor-not-allowed select-none ${
                      manualBikeNumber
                        ? 'bg-emerald-50/60 border-emerald-300 text-[#1ea74d]'
                        : 'bg-neutral-100/70 border-neutral-200 text-neutral-800 placeholder:text-neutral-400 placeholder:italic'
                    }`}
                  />
                </div>

                {/* 4. PHONE (*Req) */}
                <div className="bg-white border border-neutral-200 rounded-2xl p-3.5 space-y-2 shadow-2xs hover:border-emerald-300 transition-colors">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Phone className="w-4 h-4 text-[#1ea74d] stroke-[2.2]" />
                      <span className="text-xs font-bold text-[#1ea74d] uppercase tracking-wide">
                        PHONE
                      </span>
                    </div>
                    <span className="text-[10px] font-bold text-rose-500">*Req</span>
                  </div>
                  <input
                    type="text"
                    required
                    value={manualPhone}
                    onChange={(e) => setManualPhone(e.target.value)}
                    placeholder="e.g. +974..."
                    className="w-full px-3 py-2 bg-white border border-neutral-200 rounded-xl text-xs sm:text-sm font-semibold text-neutral-900 placeholder:text-neutral-400 placeholder:italic focus:outline-none focus:border-[#1ea74d] font-mono transition-colors"
                  />
                </div>
              </div>

              {/* Big Bottom Card: CUSTOM DATE & TIME */}
              <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xs">
                {/* Header: Title on Left & Interactive Calendar Button on Right */}
                <div className="flex items-center justify-between">
                  <h4 className="text-xs sm:text-sm font-bold text-[#1ea74d] uppercase tracking-wide">
                    CUSTOM DATE &amp; TIME
                  </h4>

                  {/* Clickable Calendar Pill (Opens interactive Calendar) */}
                  <button
                    type="button"
                    onClick={() => setShowCalendarPopover((prev) => !prev)}
                    className={`flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer transition-all border shadow-2xs active:scale-95 ${
                      showCalendarPopover
                        ? 'bg-[#1ea74d] text-white border-[#1ea74d]'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-[#1ea74d] border-emerald-200'
                    }`}
                    title="Click to select appointment date"
                  >
                    <Calendar className={`w-3.5 h-3.5 ${showCalendarPopover ? 'text-white' : 'text-[#1ea74d]'}`} />
                    <span>{formattedManualDate}</span>
                    {showCalendarPopover ? (
                      <ChevronUp className="w-3.5 h-3.5 stroke-[2.5]" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 stroke-[2.5]" />
                    )}
                  </button>
                </div>

                {/* Inline Interactive Calendar (Expands smoothly right inside card, immune to iframe clipping) */}
                {showCalendarPopover && (
                  <div className="bg-neutral-50/90 border border-emerald-200 rounded-2xl p-3.5 sm:p-4 space-y-3 animate-in fade-in duration-150">
                    {/* Month & Year Navigation */}
                    <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
                      <button
                        type="button"
                        onClick={() =>
                          setCalViewDate(
                            (d) => new Date(d.getFullYear(), d.getMonth() - 1, 1)
                          )
                        }
                        className="p-1.5 hover:bg-white text-neutral-700 hover:text-neutral-900 rounded-lg cursor-pointer transition-colors shadow-2xs"
                        title="Previous Month"
                      >
                        <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                      </button>

                      <div className="text-center">
                        <span className="text-xs sm:text-sm font-bold text-neutral-900 block">
                          {calDaysData.monthName}
                        </span>
                        <span className="text-[10px] text-neutral-500 font-medium">
                          Select today or any future date
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setCalViewDate(
                            (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)
                          )
                        }
                        className="p-1.5 hover:bg-white text-neutral-700 hover:text-neutral-900 rounded-lg cursor-pointer transition-colors shadow-2xs"
                        title="Next Month"
                      >
                        <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                      </button>
                    </div>

                    {/* Day of Week Headers */}
                    <div className="grid grid-cols-7 gap-1 text-center text-[10px] sm:text-[11px] font-bold text-neutral-500">
                      {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
                        <span key={day}>{day}</span>
                      ))}
                    </div>

                    {/* Calendar Days Grid */}
                    <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-xs">
                      {/* Empty offset cells for starting day */}
                      {Array.from({ length: calDaysData.firstDayIndex }).map((_, i) => (
                        <div key={`empty-${i}`} className="h-7 w-7 sm:h-8 sm:w-8" />
                      ))}

                      {/* Day cells */}
                      {calDaysData.days.map((item) => (
                        <button
                          key={item.dateStr}
                          type="button"
                          disabled={item.isPast}
                          onClick={() => handleSelectCalendarDate(item.dateStr)}
                          className={`h-7 w-7 sm:h-8 sm:w-8 mx-auto rounded-lg sm:rounded-xl text-xs font-bold flex items-center justify-center transition-all ${
                            item.isSelected
                              ? 'bg-[#1ea74d] text-white shadow-xs ring-2 ring-emerald-300 scale-105'
                              : item.isPast
                              ? 'text-neutral-300 cursor-not-allowed bg-transparent'
                              : 'text-neutral-800 bg-white hover:bg-emerald-50 hover:text-[#1ea74d] hover:border-emerald-300 border border-neutral-200 cursor-pointer shadow-2xs'
                          }`}
                          title={item.isPast ? 'Past date cannot be booked' : `Book for ${item.dateStr}`}
                        >
                          {item.dayNumber}
                        </button>
                      ))}
                    </div>

                    {/* Quick Selection Shortcuts */}
                    <div className="flex items-center justify-between pt-2 border-t border-neutral-200 text-xs">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date();
                            const yr = d.getFullYear();
                            const mo = String(d.getMonth() + 1).padStart(2, '0');
                            const da = String(d.getDate()).padStart(2, '0');
                            handleSelectCalendarDate(`${yr}-${mo}-${da}`);
                          }}
                          className="px-2.5 py-1 text-neutral-700 bg-white hover:bg-emerald-50 hover:text-[#1ea74d] border border-neutral-200 font-semibold rounded-lg cursor-pointer transition-colors shadow-2xs"
                        >
                          Today
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date();
                            d.setDate(d.getDate() + 1);
                            const yr = d.getFullYear();
                            const mo = String(d.getMonth() + 1).padStart(2, '0');
                            const da = String(d.getDate()).padStart(2, '0');
                            handleSelectCalendarDate(`${yr}-${mo}-${da}`);
                          }}
                          className="px-2.5 py-1 text-neutral-700 bg-white hover:bg-emerald-50 hover:text-[#1ea74d] border border-neutral-200 font-semibold rounded-lg cursor-pointer transition-colors shadow-2xs"
                        >
                          Tomorrow
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowCalendarPopover(false)}
                        className="px-3 py-1 bg-neutral-200/80 hover:bg-neutral-300 text-neutral-800 font-bold rounded-lg cursor-pointer transition-colors"
                      >
                        Done ✓
                      </button>
                    </div>
                  </div>
                )}

                {/* Set Appointment Time */}
                <div className="space-y-2 pt-1">
                  <span className="text-xs font-semibold text-neutral-600 block">
                    Set Appointment Time:
                  </span>

                  <div className="flex items-center justify-center gap-3 sm:gap-6 py-2">
                    {/* Hour Stepper */}
                    <div className="flex flex-col items-center gap-1">
                      <span className="text-[10px] font-semibold text-neutral-400 uppercase">
                        Hour
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setManualHour((h) => (h === 1 ? 12 : h - 1))}
                          className="w-7 h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center font-bold text-sm cursor-pointer active:scale-95 transition-colors"
                          title="Decrease Hour"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xl sm:text-2xl font-black font-mono text-neutral-900 min-w-7 text-center">
                          {String(manualHour).padStart(2, '0')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setManualHour((h) => (h === 12 ? 1 : h + 1))}
                          className="w-7 h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center font-bold text-sm cursor-pointer active:scale-95 transition-colors"
                          title="Increase Hour"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Colon Separator */}
                    <span className="text-2xl font-black text-neutral-400 pt-4">:</span>

                    {/* Minute Stepper */}
                    <div className="flex flex-col items-center gap-1">
                      <span className="text-[10px] font-semibold text-neutral-400 uppercase">
                        Minute
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setManualMinute((m) => (m === 0 ? 45 : (m - 15 + 60) % 60))}
                          className="w-7 h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center font-bold text-sm cursor-pointer active:scale-95 transition-colors"
                          title="Decrease Minute"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xl sm:text-2xl font-black font-mono text-neutral-900 min-w-7 text-center">
                          {String(manualMinute).padStart(2, '0')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setManualMinute((m) => (m + 15) % 60)}
                          className="w-7 h-7 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center font-bold text-sm cursor-pointer active:scale-95 transition-colors"
                          title="Increase Minute"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* AM / PM Toggle */}
                    <div className="flex items-center p-1 bg-neutral-100 rounded-xl border border-neutral-200 self-end mb-0.5">
                      <button
                        type="button"
                        onClick={() => setManualPeriod('AM')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                          manualPeriod === 'AM'
                            ? 'bg-[#1ea74d] text-white shadow-xs'
                            : 'text-neutral-600 hover:text-neutral-900'
                        }`}
                      >
                        AM
                      </button>
                      <button
                        type="button"
                        onClick={() => setManualPeriod('PM')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                          manualPeriod === 'PM'
                            ? 'bg-[#1ea74d] text-white shadow-xs'
                            : 'text-neutral-600 hover:text-neutral-900'
                        }`}
                      >
                        PM
                      </button>
                    </div>
                  </div>
                </div>

                {/* Service Details / Notes (Optional) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-700 block">
                    Service Details / Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={manualNotes}
                    onChange={(e) => setManualNotes(e.target.value)}
                    placeholder="Write bike issues / requests (e.g. oil change, brake check)"
                    className="w-full px-3 py-2 bg-white border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-[#1ea74d] resize-none transition-colors"
                  />
                </div>

                {/* Validation Notice if Bike is missing */}
                {!manualBikeNumber && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>A bike number is compulsory to book. Enter a valid Rider ID with an assigned bike.</span>
                  </div>
                )}

                {/* Set & Confirm Manual Slot Button */}
                <button
                  type="submit"
                  disabled={manualSubmitting || !manualBikeNumber.trim() || !manualPhone.trim()}
                  className={`w-full py-3 text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-md flex items-center justify-center gap-2 ${
                    manualSubmitting || !manualBikeNumber.trim() || !manualPhone.trim()
                      ? 'bg-neutral-300 text-neutral-500 cursor-not-allowed shadow-none'
                      : 'bg-[#1ea74d] hover:bg-[#188a3f] active:bg-[#157937] cursor-pointer shadow-emerald-950/15 active:scale-[0.99]'
                  }`}
                  title={
                    !manualBikeNumber.trim()
                      ? 'A bike number is compulsory from Firestore to book'
                      : 'Confirm and book this slot'
                  }
                >
                  {manualSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Allotting &amp; Confirming Slot...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 stroke-[2.8]" />
                      <span>Set &amp; Confirm Manual Slot</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Garage Operational Hours Confirmation Modal */}
      {pendingTimingConfirm && (() => {
        const hasOutsideHours = pendingTimingConfirm.warnings.some(
          (w) => w.status === 'outside_hours'
        );
        const isSingle = pendingTimingConfirm.warnings.length === 1;
        const single = pendingTimingConfirm.warnings[0];

        return (
          <div className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    hasOutsideHours
                      ? 'bg-rose-500/15 text-rose-500 border border-rose-500/30'
                      : 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="space-y-1 flex-1 min-w-0">
                  <h3 className="text-base font-bold text-neutral-900 leading-snug">
                    {hasOutsideHours ? 'Outside Operational Hours' : 'Closing Time Is Near'}
                  </h3>
                  <p className="text-xs text-neutral-500">
                    Garage hours: <span className="font-semibold font-mono text-neutral-900">{pendingTimingConfirm.openingLabel} – {pendingTimingConfirm.closingLabel}</span>
                  </p>
                </div>
              </div>

              {isSingle ? (
                <div
                  className={`rounded-xl p-3.5 text-xs leading-relaxed border ${
                    single.status === 'outside_hours'
                      ? 'bg-rose-500/10 border-rose-500/30 text-neutral-800'
                      : 'bg-amber-500/10 border-amber-500/30 text-neutral-800'
                  }`}
                >
                  {single.status === 'outside_hours' ? (
                    <p>
                      <strong className="font-bold">Slot {single.slotId}</strong> ({single.timeStr}) is{' '}
                      <strong className="text-rose-500">outside the garage operational hours</strong>{' '}
                      ({pendingTimingConfirm.closingLabel} to {pendingTimingConfirm.openingLabel}).
                    </p>
                  ) : (
                    <p>
                      <strong className="font-bold">Slot {single.slotId}</strong> ({single.timeStr}) is{' '}
                      <strong className="text-amber-500">near closing time</strong> (within 2 hours of{' '}
                      {pendingTimingConfirm.closingLabel}).
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 space-y-2 max-h-44 overflow-y-auto">
                  {pendingTimingConfirm.warnings.map((w) => (
                    <div
                      key={w.slotId}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-bold text-neutral-900">
                        Slot {w.slotId} <span className="font-mono text-neutral-500">({w.timeStr})</span>
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          w.status === 'outside_hours'
                            ? 'bg-rose-500/15 text-rose-500'
                            : 'bg-amber-500/15 text-amber-500'
                        }`}
                      >
                        {w.status === 'outside_hours' ? 'Outside hours' : 'Closing time near'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-xs font-semibold text-neutral-700">
                Are you sure you want to do this?
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingTimingConfirm(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPendingTimingSave}
                  className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all active:scale-95 shadow-xs ${
                    hasOutsideHours
                      ? 'bg-rose-600 hover:bg-rose-500 text-white'
                      : 'bg-amber-500 hover:bg-amber-400 text-neutral-950'
                  }`}
                >
                  Yes, Save Anyway
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
