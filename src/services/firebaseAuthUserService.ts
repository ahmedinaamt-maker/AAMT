import { 
  collection, 
  doc, 
  getDocs, 
  getDocsFromServer,
  getDoc, 
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  onSnapshot, 
  serverTimestamp,
  getFirestore,
  Firestore
} from 'firebase/firestore';
import { 
  signInWithEmailAndPassword, 
  signInAnonymously,
  signOut, 
  onAuthStateChanged, 
  sendPasswordResetEmail, 
  createUserWithEmailAndPassword,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  Auth,
  initializeAuth,
  setPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  User 
} from 'firebase/auth';
import { initializeApp, deleteApp } from 'firebase/app';
import { update as rtdbUpdate } from 'firebase/database';
import { httpsCallable } from 'firebase/functions';
import { firestore, auth, database, functions, ref, get, firebaseConfig } from '../lib/firebase';


export interface GranularSearchAccess {
  oilChangeHistory: boolean;
  servicesWithoutParts: boolean;
  servicesWithParts: boolean;
  tyreChangeHistory: boolean;
  photosInspections: boolean;
  completeVisitHistory: boolean;
}

export interface GranularAppointmentAccess {
  confirmedAppointments: boolean;
  manageAppointments: boolean;
}

export interface MemberModuleAccess {
  searchPortal: {
    enabled: boolean;
    granular: GranularSearchAccess;
  };
  appointmentDesk: {
    enabled: boolean;
    granular: GranularAppointmentAccess;
  };
  serviceQueueManager: boolean;
  garageTrafficStatus: boolean;
  performanceInsights: boolean;
  staffManagement: boolean;
  accessControlSettings: boolean;
}

export interface FirestoreUser {
  id: string;
  username: string;
  email: string;
  name?: string;
  displayName?: string;
  description?: string;
  badge?: string;
  role?: string;
  status: 'Active' | 'Revoked' | 'Pending';
  modules: MemberModuleAccess;
  createdAt?: string;
  lastLogin?: string;
  permissions?: string[];
  notes?: string;
  hasLegacyPassword?: boolean;
}

const COLLECTION_NAME = 'users';

function extractDocUsername(data: any, fallbackId: string): string {
  const candidate =
    data?.username ??
    data?.userName ??
    data?.user_name ??
    data?.login ??
    data?.loginId ??
    data?.userId ??
    data?.name ??
    data?.displayName ??
    data?.fullName ??
    data?.full_name ??
    (typeof data?.email === 'string' ? data.email.split('@')[0] : undefined) ??
    fallbackId;
  return String(candidate || fallbackId || '').trim();
}

function extractDocEmail(data: any): string {
  const candidate =
    data?.email ??
    data?.userEmail ??
    data?.user_email ??
    data?.mail ??
    '';
  return String(candidate || '').trim().toLowerCase();
}

function extractDocLegacyCredential(data: any): string | null {
  if (!data || typeof data !== 'object') return null;
  const candidate =
    data.password ??
    data.pass ??
    data.passcode ??
    data.pin ??
    data.pwd ??
    data.userPassword ??
    data.user_password ??
    data.loginPassword ??
    data.accessCode;
  if (candidate === undefined || candidate === null) return null;
  const str = String(candidate);
  return str.length > 0 ? str : null;
}

function synthesizeDocEmail(docId: string, rawUsername: string, explicitEmail: string): string {
  if (explicitEmail) return explicitEmail;
  if (docId.includes('@')) return docId.toLowerCase();
  const docIdLower = docId.toLowerCase();
  if (docIdLower === 'ahmed') return 'ahmedraza.swift@gmail.com';
  if (docIdLower === 'admin') return 'admin@advanceauto.com';
  if (docIdLower === 'tv_display') return 'tv-display@advanceauto.com';
  const sanitizedLocalPart = rawUsername.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9._-]/g, '');
  return `${sanitizedLocalPart || docIdLower.replace(/[^a-z0-9._-]/g, '')}@advanceauto.com`;
}

export interface DirectoryEntryInput {
  id?: string;
  username?: string;
  name?: string;
  displayName?: string;
  emailPrefix?: string;
  email: string;
  status?: string;
}

function getEmailPrefix(email: string): string {
  const clean = (email || '').trim().toLowerCase();
  if (!clean.includes('@')) return '';
  return clean.split('@')[0].trim();
}

function shouldPublishDocEmailToDirectory(docId: string, explicitEmail: string): boolean {
  if (explicitEmail && isValidEmailFormat(explicitEmail)) return true;
  if (docId.includes('@') && isValidEmailFormat(docId)) return true;
  const low = docId.toLowerCase().trim();
  return low === 'admin' || low === 'tv_display';
}

async function computeLookupHash(rawKey: string): Promise<string> {
  const clean = rawKey.toLowerCase().trim();
  if (!clean) return '';
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
      const encoded = new TextEncoder().encode(`aat-login-dir:${clean}`);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fallback below
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function upsertLocalDirectoryEntries(entries: DirectoryEntryInput[]): void {
  if (!entries || entries.length === 0) return;
  try {
    const existingRaw = localStorage.getItem('aat_user_directory_map');
    const existing: DirectoryEntryInput[] = existingRaw ? JSON.parse(existingRaw) : [];
    const byEmail = new Map<string, DirectoryEntryInput>();

    for (const item of existing) {
      const e = (item?.email || '').trim().toLowerCase();
      if (e && e.includes('@')) byEmail.set(e, item);
    }

    for (const entry of entries) {
      const e = (entry?.email || '').trim().toLowerCase();
      if (!e || !e.includes('@')) continue;
      const prefix = entry.emailPrefix || getEmailPrefix(e);
      const prev = byEmail.get(e);
      byEmail.set(e, {
        id: entry.id || prev?.id || '',
        username: entry.username || prev?.username || '',
        name: entry.name || prev?.name || '',
        displayName: entry.displayName || prev?.displayName || '',
        emailPrefix: prefix || prev?.emailPrefix || '',
        email: e,
        status: entry.status || prev?.status || 'Active',
      });
    }

    localStorage.setItem('aat_user_directory_map', JSON.stringify(Array.from(byEmail.values())));
  } catch {
    // ignore storage errors
  }
}

export async function publishDirectoryEntriesToRtdb(entries: DirectoryEntryInput[]): Promise<void> {
  if (!entries || entries.length === 0) return;
  try {
    const updates: Record<string, any> = {};
    for (const entry of entries) {
      const email = (entry.email || '').trim().toLowerCase();
      if (!isValidEmailFormat(email)) continue;

      const emailPrefix = entry.emailPrefix || getEmailPrefix(email);
      const rawKeys = [entry.id, entry.username, entry.name, entry.displayName, emailPrefix]
        .filter((v): v is string => Boolean(v && v.trim()))
        .map((v) => v.toLowerCase().trim());

      const allKeys = new Set<string>();
      for (const k of rawKeys) {
        allKeys.add(k);
        const norm = k.replace(/[\s_-]+/g, '');
        if (norm) allKeys.add(norm);
      }

      for (const k of allKeys) {
        const hash = await computeLookupHash(k);
        if (hash) {
          updates[hash] = {
            email,
            updatedAt: Date.now(),
          };
        }
      }
    }

    if (Object.keys(updates).length > 0) {
      await rtdbUpdate(ref(database, 'login_directory'), updates);
    }
  } catch {
    // Silently ignore if RTDB rules restrict writes
  }
}

export function recordUserDirectoryMapping(entry: DirectoryEntryInput): void {
  upsertLocalDirectoryEntries([entry]);
  publishDirectoryEntriesToRtdb([entry]).catch(() => {});
}

export const DEFAULT_ALL_MODULES_ACCESS: MemberModuleAccess = {
  searchPortal: {
    enabled: true,
    granular: {
      oilChangeHistory: true,
      servicesWithoutParts: true,
      servicesWithParts: true,
      tyreChangeHistory: true,
      photosInspections: true,
      completeVisitHistory: true,
    },
  },
  appointmentDesk: {
    enabled: true,
    granular: {
      confirmedAppointments: true,
      manageAppointments: true,
    },
  },
  serviceQueueManager: true,
  garageTrafficStatus: true,
  performanceInsights: true,
  staffManagement: true,
  accessControlSettings: true,
};

export const DEFAULT_STAFF_MODULES_ACCESS: MemberModuleAccess = {
  searchPortal: {
    enabled: true,
    granular: {
      oilChangeHistory: true,
      servicesWithoutParts: true,
      servicesWithParts: true,
      tyreChangeHistory: true,
      photosInspections: true,
      completeVisitHistory: true,
    },
  },
  appointmentDesk: {
    enabled: false,
    granular: {
      confirmedAppointments: false,
      manageAppointments: false,
    },
  },
  serviceQueueManager: false,
  garageTrafficStatus: false,
  performanceInsights: false,
  staffManagement: false,
  accessControlSettings: false,
};

export const DEFAULT_TV_MODULES_ACCESS: MemberModuleAccess = {
  searchPortal: {
    enabled: false,
    granular: {
      oilChangeHistory: false,
      servicesWithoutParts: false,
      servicesWithParts: false,
      tyreChangeHistory: false,
      photosInspections: false,
      completeVisitHistory: false,
    },
  },
  appointmentDesk: {
    enabled: false,
    granular: {
      confirmedAppointments: false,
      manageAppointments: false,
    },
  },
  serviceQueueManager: true,
  garageTrafficStatus: true,
  performanceInsights: false,
  staffManagement: false,
  accessControlSettings: false,
};

/**
 * Safely parse a raw value into a boolean.
 */
function parseRawBool(val: any): boolean | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const s = val.toLowerCase().trim();
    if (s === 'true' || s === '1' || s === 'yes' || s === 'on') return true;
    if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
  }
  if (typeof val === 'number') return val !== 0;
  return Boolean(val);
}

/**
 * Safely parse a boolean from unknown data field with support for case-insensitivity,
 * punctuation variations, string/boolean/number types, and nested maps (like data.permissions).
 */
function getBool(data: any, ...keys: string[]): boolean | undefined {
  if (!data || typeof data !== 'object') return undefined;

  // Check all potential container locations: root data, data.permissions, data.permission, data.modules, etc.
  const sources = [
    data,
    data.permissions,
    data.permission,
    data.modules,
    data.module_permissions,
    data.access,
  ].filter((s) => s && typeof s === 'object');

  for (const src of sources) {
    // 1. Direct key lookup
    for (const k of keys) {
      if (src[k] !== undefined && src[k] !== null) {
        return parseRawBool(src[k]);
      }
    }

    // 2. Case-insensitive & normalized check (strips underscores, hyphens, and whitespace)
    const normalizedTargets = keys.map((k) => k.toLowerCase().replace(/[\s\-_]/g, ''));
    for (const [rawKey, val] of Object.entries(src)) {
      if (val === undefined || val === null) continue;
      const cleanKey = rawKey.toLowerCase().replace(/[\s\-_]/g, '');
      if (normalizedTargets.includes(cleanKey)) {
        return parseRawBool(val);
      }
    }
  }

  return undefined;
}

/**
 * Universal Firestore Module Permissions Parser.
 * Strictly derives all module permissions from whatever is saved in Firestore.
 * Supports:
 *  1. Flat uppercase schema (e.g. SEARCH_PORTAL, APPOINTMENTS, SERVICE_QUEUE, etc.)
 *  2. Nested permissions map (e.g. data.permissions.APPOINTMENTS, data.permissions.SERVICE_QUEUE)
 *  3. Flat lowercase/camelCase schema (e.g. search_portal, appointments, serviceQueueManager, etc.)
 *  4. Nested modules map (data.modules)
 * Fields set directly in Firestore (at root or inside permissions map) take absolute precedence.
 */
export function parseFirestoreUserModules(
  data: any,
  fallbackDefault?: MemberModuleAccess
): MemberModuleAccess {
  if (!data || typeof data !== 'object') {
    return fallbackDefault || DEFAULT_STAFF_MODULES_ACCESS;
  }

  // 1. Detect if this Firestore document has explicit permission fields stored
  const hasFlatPermissionFields =
    getBool(data, 'SEARCH_PORTAL', 'search_portal', 'searchPortal') !== undefined ||
    getBool(data, 'APPOINTMENTS', 'appointments', 'appointmentDesk', 'appointment_desk') !== undefined ||
    getBool(data, 'SERVICE_QUEUE', 'service_queue', 'serviceQueue', 'serviceQueueManager') !== undefined ||
    getBool(data, 'GARAGE_TRAFFIC', 'garage_traffic', 'garageTraffic', 'garageTrafficStatus') !== undefined ||
    getBool(data, 'MONTHLY_PERFORMANCE', 'monthly_performance', 'performance', 'performanceInsights') !== undefined ||
    getBool(data, 'STAFF_MANAGEMENT', 'staff_management', 'staff', 'staffManagement') !== undefined ||
    getBool(data, 'ACCESS_CONTROL', 'ACCESS_CONTROL_SETTINGS', 'access_control', 'accessControl', 'accessControlSettings') !== undefined;

  const hasNestedModules = data.modules && typeof data.modules === 'object';
  const hasNestedPermissions = data.permissions && typeof data.permissions === 'object';

  // If neither flat fields nor nested permissions/modules exist at all, use fallback template
  if (!hasFlatPermissionFields && !hasNestedModules && !hasNestedPermissions) {
    return fallbackDefault || DEFAULT_STAFF_MODULES_ACCESS;
  }

  // 2. Parse Search Portal (Flat fields in Firestore take precedence)
  const searchEnabled = getBool(
    data,
    'SEARCH_PORTAL',
    'search_portal',
    'searchPortal'
  ) ?? (data.modules?.searchPortal?.enabled !== undefined ? Boolean(data.modules.searchPortal.enabled) : false);

  const searchGran = data.modules?.searchPortal?.granular || {};
  const oilChange = getBool(data, 'SEARCH_PORTAL_OIL', 'search_portal_oil', 'oilChangeHistory') ?? 
    (searchGran.oilChangeHistory !== undefined ? Boolean(searchGran.oilChangeHistory) : searchEnabled);
  const withoutParts = getBool(data, 'SEARCH_PORTAL_WITHOUT_PARTS', 'search_portal_without_parts', 'servicesWithoutParts') ?? 
    (searchGran.servicesWithoutParts !== undefined ? Boolean(searchGran.servicesWithoutParts) : searchEnabled);
  const withParts = getBool(data, 'SEARCH_PORTAL_WITH_PARTS', 'search_portal_with_parts', 'servicesWithParts') ?? 
    (searchGran.servicesWithParts !== undefined ? Boolean(searchGran.servicesWithParts) : searchEnabled);
  const tyre = getBool(data, 'SEARCH_PORTAL_TYRE', 'search_portal_tyre', 'tyreChangeHistory') ?? 
    (searchGran.tyreChangeHistory !== undefined ? Boolean(searchGran.tyreChangeHistory) : searchEnabled);
  const photos = getBool(data, 'SEARCH_PORTAL_PHOTOS', 'search_portal_photos', 'photosInspections') ?? 
    (searchGran.photosInspections !== undefined ? Boolean(searchGran.photosInspections) : searchEnabled);
  const visitHistory = getBool(data, 'SEARCH_PORTAL_VISIT_HISTORY', 'search_portal_visit_history', 'completeVisitHistory') ?? 
    (searchGran.completeVisitHistory !== undefined ? Boolean(searchGran.completeVisitHistory) : searchEnabled);

  // 3. Parse Appointment Desk (Flat fields in Firestore take precedence)
  const apptEnabled = getBool(
    data,
    'APPOINTMENTS',
    'appointments',
    'appointmentDesk',
    'appointment_desk'
  ) ?? (data.modules?.appointmentDesk?.enabled !== undefined ? Boolean(data.modules.appointmentDesk.enabled) : false);

  const apptGran = data.modules?.appointmentDesk?.granular || {};
  const confirmedAppts = getBool(data, 'APPOINTMENTS_CONFIRMED', 'appointments_confirmed', 'confirmedAppointments') ?? 
    (apptGran.confirmedAppointments !== undefined ? Boolean(apptGran.confirmedAppointments) : apptEnabled);
  const manageAppts = getBool(data, 'APPOINTMENTS_MANAGE', 'appointments_manage', 'manageAppointments') ?? 
    (apptGran.manageAppointments !== undefined ? Boolean(apptGran.manageAppointments) : apptEnabled);

  // 4. Parse Core Operational Modules (Flat fields in Firestore take precedence)
  const serviceQueue = getBool(
    data,
    'SERVICE_QUEUE',
    'service_queue',
    'serviceQueue',
    'serviceQueueManager'
  ) ?? (data.modules?.serviceQueueManager !== undefined ? Boolean(data.modules.serviceQueueManager) : false);

  const garageTraffic = getBool(
    data,
    'GARAGE_TRAFFIC',
    'garage_traffic',
    'garageTraffic',
    'garageTrafficStatus'
  ) ?? (data.modules?.garageTrafficStatus !== undefined ? Boolean(data.modules.garageTrafficStatus) : false);

  const perfInsights = getBool(
    data,
    'MONTHLY_PERFORMANCE',
    'monthly_performance',
    'performance',
    'performanceInsights'
  ) ?? (data.modules?.performanceInsights !== undefined ? Boolean(data.modules.performanceInsights) : false);

  const staffMgmt = getBool(
    data,
    'STAFF_MANAGEMENT',
    'staff_management',
    'staff',
    'staffManagement'
  ) ?? (data.modules?.staffManagement !== undefined ? Boolean(data.modules.staffManagement) : false);

  const accessCtrl = getBool(
    data,
    'ACCESS_CONTROL',
    'ACCESS_CONTROL_SETTINGS',
    'access_control',
    'accessControl',
    'accessControlSettings'
  ) ?? (data.modules?.accessControlSettings !== undefined ? Boolean(data.modules.accessControlSettings) : false);

  return {
    searchPortal: {
      enabled: searchEnabled,
      granular: {
        oilChangeHistory: oilChange,
        servicesWithoutParts: withoutParts,
        servicesWithParts: withParts,
        tyreChangeHistory: tyre,
        photosInspections: photos,
        completeVisitHistory: visitHistory,
      },
    },
    appointmentDesk: {
      enabled: apptEnabled,
      granular: {
        confirmedAppointments: confirmedAppts,
        manageAppointments: manageAppts,
      },
    },
    serviceQueueManager: serviceQueue,
    garageTrafficStatus: garageTraffic,
    performanceInsights: perfInsights,
    staffManagement: staffMgmt,
    accessControlSettings: accessCtrl,
  };
}

function normalizeModuleAccess(modules: MemberModuleAccess): MemberModuleAccess {
  const search = modules?.searchPortal || { enabled: false, granular: {} as any };
  const appt = modules?.appointmentDesk || { enabled: false, granular: {} as any };
  const searchGran = search.granular || ({} as any);
  const apptGran = appt.granular || ({} as any);

  return {
    searchPortal: {
      enabled: Boolean(search.enabled),
      granular: {
        oilChangeHistory: Boolean(searchGran.oilChangeHistory),
        servicesWithoutParts: Boolean(searchGran.servicesWithoutParts),
        servicesWithParts: Boolean(searchGran.servicesWithParts),
        tyreChangeHistory: Boolean(searchGran.tyreChangeHistory),
        photosInspections: Boolean(searchGran.photosInspections),
        completeVisitHistory: Boolean(searchGran.completeVisitHistory),
      },
    },
    appointmentDesk: {
      enabled: Boolean(appt.enabled),
      granular: {
        confirmedAppointments: Boolean(apptGran.confirmedAppointments),
        manageAppointments: Boolean(apptGran.manageAppointments),
      },
    },
    serviceQueueManager: Boolean(modules?.serviceQueueManager),
    garageTrafficStatus: Boolean(modules?.garageTrafficStatus),
    performanceInsights: Boolean(modules?.performanceInsights),
    staffManagement: Boolean(modules?.staffManagement),
    accessControlSettings: Boolean(modules?.accessControlSettings),
  };
}

function buildNormalizedPermissionLookup(normalized: MemberModuleAccess): Record<string, boolean> {
  const s = normalized.searchPortal.enabled;
  const sg = normalized.searchPortal.granular;
  const a = normalized.appointmentDesk.enabled;
  const ag = normalized.appointmentDesk.granular;

  return {
    searchportal: s,
    searchportaloil: sg.oilChangeHistory,
    oilchangehistory: sg.oilChangeHistory,
    searchportalwithoutparts: sg.servicesWithoutParts,
    serviceswithoutparts: sg.servicesWithoutParts,
    searchportalwithparts: sg.servicesWithParts,
    serviceswithparts: sg.servicesWithParts,
    searchportaltyre: sg.tyreChangeHistory,
    tyrechangehistory: sg.tyreChangeHistory,
    searchportalphotos: sg.photosInspections,
    photosinspections: sg.photosInspections,
    searchportalvisithistory: sg.completeVisitHistory,
    completevisithistory: sg.completeVisitHistory,

    appointments: a,
    appointmentdesk: a,
    appointmentsconfirmed: ag.confirmedAppointments,
    confirmedappointments: ag.confirmedAppointments,
    appointmentsmanage: ag.manageAppointments,
    manageappointments: ag.manageAppointments,

    servicequeue: normalized.serviceQueueManager,
    servicequeuemanager: normalized.serviceQueueManager,
    garagetraffic: normalized.garageTrafficStatus,
    garagetrafficstatus: normalized.garageTrafficStatus,
    monthlyperformance: normalized.performanceInsights,
    performance: normalized.performanceInsights,
    performanceinsights: normalized.performanceInsights,
    staffmanagement: normalized.staffManagement,
    staff: normalized.staffManagement,
    accesscontrol: normalized.accessControlSettings,
    accesscontrolsettings: normalized.accessControlSettings,
  };
}

function syncExistingPermissionContainer(
  existing: any,
  lookup: Record<string, boolean>,
  baseMap?: Record<string, boolean>
): Record<string, any> {
  const next: Record<string, any> =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? { ...existing }
      : {};

  for (const key of Object.keys(next)) {
    const clean = key.toLowerCase().replace(/[\s\-_]/g, '');
    if (clean in lookup) {
      next[key] = lookup[clean];
    }
  }

  if (baseMap) {
    Object.assign(next, baseMap);
  }
  return next;
}

/**
 * Converts internal MemberModuleAccess into canonical uppercase + snake_case Firestore fields
 * (SEARCH_PORTAL, search_portal, permissions, modules, etc.) and synchronizes any legacy
 * permission containers already stored on the Firestore user document.
 */
export function convertModulesToFirestoreFlatFields(
  modules: MemberModuleAccess,
  existingData?: Record<string, any>
): Record<string, any> {
  const normalized = normalizeModuleAccess(modules);
  const search = normalized.searchPortal;
  const appt = normalized.appointmentDesk;
  const searchGran = search.granular;
  const apptGran = appt.granular;

  const upperFlat: Record<string, boolean> = {
    SEARCH_PORTAL: search.enabled,
    SEARCH_PORTAL_OIL: searchGran.oilChangeHistory,
    SEARCH_PORTAL_WITHOUT_PARTS: searchGran.servicesWithoutParts,
    SEARCH_PORTAL_WITH_PARTS: searchGran.servicesWithParts,
    SEARCH_PORTAL_TYRE: searchGran.tyreChangeHistory,
    SEARCH_PORTAL_PHOTOS: searchGran.photosInspections,
    SEARCH_PORTAL_VISIT_HISTORY: searchGran.completeVisitHistory,

    APPOINTMENTS: appt.enabled,
    APPOINTMENTS_CONFIRMED: apptGran.confirmedAppointments,
    APPOINTMENTS_MANAGE: apptGran.manageAppointments,

    SERVICE_QUEUE: normalized.serviceQueueManager,
    GARAGE_TRAFFIC: normalized.garageTrafficStatus,
    MONTHLY_PERFORMANCE: normalized.performanceInsights,
    STAFF_MANAGEMENT: normalized.staffManagement,
    ACCESS_CONTROL: normalized.accessControlSettings,
    ACCESS_CONTROL_SETTINGS: normalized.accessControlSettings,
  };

  const snakeFlat: Record<string, boolean> = {
    search_portal: search.enabled,
    search_portal_oil: searchGran.oilChangeHistory,
    search_portal_without_parts: searchGran.servicesWithoutParts,
    search_portal_with_parts: searchGran.servicesWithParts,
    search_portal_tyre: searchGran.tyreChangeHistory,
    search_portal_photos: searchGran.photosInspections,
    search_portal_visit_history: searchGran.completeVisitHistory,

    appointments: appt.enabled,
    appointments_confirmed: apptGran.confirmedAppointments,
    appointments_manage: apptGran.manageAppointments,

    service_queue: normalized.serviceQueueManager,
    garage_traffic: normalized.garageTrafficStatus,
    monthly_performance: normalized.performanceInsights,
    staff_management: normalized.staffManagement,
    access_control: normalized.accessControlSettings,
  };

  const lookup = buildNormalizedPermissionLookup(normalized);

  // Sync any existing alternative root alias keys on the existing Firestore document
  const existingRootAliases: Record<string, boolean> = {};
  if (existingData && typeof existingData === 'object') {
    for (const key of Object.keys(existingData)) {
      const clean = key.toLowerCase().replace(/[\s\-_]/g, '');
      if (clean in lookup) {
        existingRootAliases[key] = lookup[clean];
      }
    }
  }

  const permissionsMap = syncExistingPermissionContainer(existingData?.permissions, lookup, {
    ...upperFlat,
    ...snakeFlat,
  });

  const result: Record<string, any> = {
    ...existingRootAliases,
    ...upperFlat,
    ...snakeFlat,
    permissions: permissionsMap,
    modules: normalized,
  };

  if (existingData?.permission && typeof existingData.permission === 'object') {
    result.permission = syncExistingPermissionContainer(existingData.permission, lookup);
  }
  if (existingData?.module_permissions && typeof existingData.module_permissions === 'object') {
    result.module_permissions = syncExistingPermissionContainer(existingData.module_permissions, lookup);
  }
  if (existingData?.access && typeof existingData.access === 'object') {
    result.access = syncExistingPermissionContainer(existingData.access, lookup);
  }

  return result;
}

/**
 * Exact default accounts matching the user's uploaded screenshot
 */
export const DEFAULT_INITIAL_TEAM_MEMBERS: Omit<FirestoreUser, 'id'>[] = [
  {
    username: 'admin',
    email: 'admin@advanceauto.com',
    name: 'Admin',
    displayName: 'Administrator',
    role: 'Administrator',
    description: 'Master administrator account with unrestricted access to all garage management modules, permissions, and security settings.',
    badge: 'MANAGER',
    status: 'Active',
    modules: DEFAULT_ALL_MODULES_ACCESS,
    createdAt: new Date().toISOString(),
  },
  {
    username: 'Waiting Area TV Display',
    email: 'tv-display@advanceauto.com',
    name: 'Waiting Area TV Display',
    displayName: 'Waiting Area TV Display',
    role: 'TV Display',
    description: 'Dedicated display screen account for customer waiting area live queue screen with restricted settings.',
    badge: 'TV ONLY',
    status: 'Active',
    modules: DEFAULT_TV_MODULES_ACCESS,
    createdAt: new Date().toISOString(),
  },
];

/**
 * Subscribe in real-time to Firestore collection "users"
 */
export function subscribeToFirestoreUsers(
  onUpdate: (users: FirestoreUser[]) => void,
  onError?: (err: Error) => void
): () => void {
  try {
    const usersCol = collection(firestore, COLLECTION_NAME);
    return onSnapshot(
      usersCol,
      (snapshot) => {
        const users: FirestoreUser[] = [];
        let seenAdmin = false;
        let seenTv = false;

        const directoryIndex: DirectoryEntryInput[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          const docId = d.id;
          const rawUsername = extractDocUsername(data, docId);
          const explicitEmail = extractDocEmail(data);
          const rawEmail = synthesizeDocEmail(docId, rawUsername, explicitEmail);

          if (shouldPublishDocEmailToDirectory(docId, explicitEmail)) {
            directoryIndex.push({
              id: docId,
              username: rawUsername,
              name: data.name || data.fullName || '',
              displayName: data.displayName || '',
              emailPrefix: getEmailPrefix(rawEmail),
              email: rawEmail,
              status: data.status === 'Revoked' ? 'Revoked' : 'Active',
            });
          }

          const isAdmin = docId.toLowerCase() === 'admin' || rawUsername.toLowerCase() === 'admin' || rawEmail === 'admin@advanceauto.com';
          const docLow = docId.toLowerCase().trim();
          const userLow = rawUsername.toLowerCase().trim();
          const isTv =
            docLow === 'tv_display' ||
            docLow === 'tv-display' ||
            docLow === 'tv' ||
            userLow.includes('waiting area') ||
            userLow.includes('tv display') ||
            rawEmail === 'tv-display@advanceauto.com';

          // 2. Prevent duplicate admin profiles - delete duplicates from Firestore
          if (isAdmin) {
            if (seenAdmin) {
              deleteDoc(doc(firestore, COLLECTION_NAME, d.id)).catch(() => {});
              return;
            }
            seenAdmin = true;

            // Heal admin profile if it was marked as revoked or staff
            if (data.status === 'Revoked' || data.badge !== 'MANAGER') {
              updateDoc(doc(firestore, COLLECTION_NAME, d.id), {
                status: 'Active',
                badge: 'MANAGER',
                role: 'Administrator',
                description: 'Master administrator account with unrestricted access to all garage management modules, permissions, and security settings.',
              }).catch(() => {});
            }

            const adminModules = parseFirestoreUserModules(data, DEFAULT_ALL_MODULES_ACCESS);

            users.push({
              id: d.id,
              username: rawUsername || 'admin',
              email: rawEmail || 'admin@advanceauto.com',
              name: data.name || 'Admin',
              displayName: data.displayName || 'Administrator',
              description: data.description || 'Master administrator account with unrestricted access to all garage management modules, permissions, and security settings.',
              badge: 'MANAGER',
              role: 'Administrator',
              status: 'Active',
              modules: adminModules,
              createdAt: data.createdAt,
              lastLogin: data.lastLogin,
              notes: data.notes || '',
            });
            return;
          }

          // 3. Prevent duplicate TV display profiles
          if (isTv) {
            if (seenTv) {
              deleteDoc(doc(firestore, COLLECTION_NAME, d.id)).catch(() => {});
              return;
            }
            seenTv = true;

            const tvModules = parseFirestoreUserModules(data, DEFAULT_TV_MODULES_ACCESS);

            users.push({
              id: d.id,
              username: rawUsername || 'Waiting Area TV Display',
              email: rawEmail || 'tv-display@advanceauto.com',
              name: data.name || 'Waiting Area TV Display',
              displayName: data.displayName || 'Waiting Area TV Display',
              description: data.description || 'Dedicated display screen account for customer waiting area live queue screen with restricted settings.',
              badge: 'TV ONLY',
              role: 'TV Display',
              status: 'Active',
              modules: tvModules,
              createdAt: data.createdAt,
              lastLogin: data.lastLogin,
              notes: data.notes || '',
            });
            return;
          }

          // 4. Team members - strictly parse permissions directly from Firestore
          const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
          const modules: MemberModuleAccess = parseFirestoreUserModules(
            data,
            badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS
          );

          const newMember: FirestoreUser = {
            id: d.id,
            username: rawUsername || 'Team Member',
            email: rawEmail,
            name: data.name || data.fullName || rawUsername,
            displayName: data.displayName || data.fullName || rawUsername,
            description: data.description || 'Team member account with custom garage management module access.',
            badge,
            role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Staff Member'),
            status: data.status === 'Revoked' ? 'Revoked' : 'Active',
            modules,
            createdAt: data.createdAt,
            lastLogin: data.lastLogin,
            notes: data.notes || '',
            hasLegacyPassword: Boolean(extractDocLegacyCredential(data)),
          };

          // Keep all distinct documents from Firestore collection
          users.push(newMember);
        });

        if (directoryIndex.length > 0) {
          upsertLocalDirectoryEntries(directoryIndex);
          publishDirectoryEntriesToRtdb(directoryIndex).catch(() => {});
        }

        if (users.length === 0) {
          onUpdate(DEFAULT_INITIAL_TEAM_MEMBERS.map((u, i) => ({ ...u, id: `seed-${i}` })));
        } else {
          onUpdate(users);
        }
      },
      (error) => {
        console.warn('Firestore "users" onSnapshot warning:', error);
        if (onError) onError(error);
      }
    );
  } catch (err: any) {
    console.error('Error establishing Firestore "users" listener:', err);
    if (onError) onError(err);
    return () => {};
  }
}

/**
 * Get candidate document IDs for a given username or email identifier.
 * Ensures that identifiers like 'ahmedraza.swift@gmail.com' resolve to 'ahmed'.
 */
export function getCandidateDocIds(identifier: string): string[] {
  if (!identifier || !identifier.trim()) return [];
  const trimmed = identifier.trim();
  const clean = trimmed.toLowerCase();
  const candidates: string[] = [
    trimmed,
    clean,
    clean.replace(/\s+/g, '_'),
    clean.replace(/\s+/g, ''),
  ];

  if (clean.includes('@')) {
    const prefix = clean.split('@')[0];
    candidates.push(prefix);
    if (prefix.includes('.')) {
      candidates.push(prefix.split('.')[0]);
    }
  }

  if (clean === 'ahmed' || clean.includes('ahmed')) {
    candidates.push('ahmed');
  }
  if (clean === 'admin' || clean.includes('admin')) {
    candidates.push('admin');
  }
  if (clean.includes('tv')) {
    candidates.push('tv_display');
  }

  return Array.from(new Set(candidates.filter(Boolean)));
}

/**
 * Real-time listener for a specific logged-in user's document in Firestore.
 * Provides instant live updates when permissions or fields are updated directly in Firestore.
 */
export function subscribeToUserDocument(
  identifier: string,
  onUpdate: (user: FirestoreUser) => void,
  onError?: (err: Error) => void
): () => void {
  if (!identifier || !identifier.trim()) return () => {};
  const candidates = getCandidateDocIds(identifier);

  const unsubs: (() => void)[] = [];

  for (const cand of candidates) {
    try {
      const userDocRef = doc(firestore, COLLECTION_NAME, cand);
      const unsub = onSnapshot(
        userDocRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            const rawUsername = extractDocUsername(data, docSnap.id);
            const explicitEmail = extractDocEmail(data);
            const email = synthesizeDocEmail(docSnap.id, rawUsername, explicitEmail);
            const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
            const modules = parseFirestoreUserModules(
              data,
              badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS
            );

            const builtUser: FirestoreUser = {
              id: docSnap.id,
              username: rawUsername,
              email,
              name: data.name || data.displayName || data.fullName || rawUsername,
              displayName: data.displayName || data.name || data.fullName || rawUsername,
              description: data.description || 'Team member account with custom garage management module access.',
              badge,
              role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Staff Member'),
              status: data.status === 'Revoked' ? 'Revoked' : 'Active',
              modules,
              createdAt: data.createdAt,
              lastLogin: data.lastLogin,
              notes: data.notes || '',
            };
            if (shouldPublishDocEmailToDirectory(docSnap.id, explicitEmail)) {
              recordUserDirectoryMapping({
                id: builtUser.id,
                username: builtUser.username,
                name: builtUser.name,
                displayName: builtUser.displayName,
                emailPrefix: getEmailPrefix(builtUser.email),
                email: builtUser.email,
                status: builtUser.status,
              });
            }
            onUpdate(builtUser);
          }
        },
        (err) => {
          console.warn(`Direct user doc onSnapshot notice for "${cand}":`, err);
          if (onError) onError(err);
        }
      );
      unsubs.push(unsub);
    } catch (err: any) {
      console.error(`Error establishing user doc snapshot for "${cand}":`, err);
      if (onError) onError(err);
    }
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

/**
 * Seed initial authorized users into Firestore collection "users"
 */
export async function seedInitialUsers(): Promise<FirestoreUser[]> {
  try {
    const usersCol = collection(firestore, COLLECTION_NAME);
    const existingSnap = await getDocs(usersCol);
    if (!existingSnap.empty) {
      return existingSnap.docs.map(d => ({ id: d.id, ...d.data() } as FirestoreUser));
    }

    const created: FirestoreUser[] = [];
    for (const item of DEFAULT_INITIAL_TEAM_MEMBERS) {
      const docRef = await addDoc(usersCol, {
        ...item,
        createdAtTimestamp: serverTimestamp(),
      });
      created.push({ ...item, id: docRef.id });
    }
    return created;
  } catch (e) {
    console.warn('Auto-seed to Firestore "users" not permitted or network offline:', e);
    return [];
  }
}

/**
 * Check if a user/email is authorized in Firestore collection "users".
 * Prioritizes direct document lookup (e.g. doc id "ahmed") before scanning.
 */
export async function checkFirestoreUserAuthorization(
  identifier: string
): Promise<{ authorized: boolean; user?: FirestoreUser; reason?: string }> {
  if (!identifier || !identifier.trim()) {
    return { authorized: false, reason: 'Email or username is required.' };
  }

  const clean = identifier.trim().toLowerCase();

  try {
    // 1. Direct document checks using candidate IDs (e.g. 'ahmed', 'admin', 'tv_display')
    const candidates = getCandidateDocIds(clean);
    for (const cand of candidates) {
      const directDocRef = doc(firestore, COLLECTION_NAME, cand);
      const directSnap = await getDoc(directDocRef);
      if (directSnap.exists()) {
        const data = directSnap.data();
        const rawUsername = extractDocUsername(data, directSnap.id);
        const email = synthesizeDocEmail(directSnap.id, rawUsername, extractDocEmail(data));
        const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
        const directUser: FirestoreUser = {
          id: directSnap.id,
          username: rawUsername,
          email,
          name: data.name || data.displayName || data.fullName || rawUsername,
          displayName: data.displayName || data.name || data.fullName || rawUsername,
          description: data.description || 'Team member account with custom garage management module access.',
          badge,
          role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Team Member'),
          status: data.status === 'Revoked' ? 'Revoked' : 'Active',
          modules: parseFirestoreUserModules(data, badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS),
          createdAt: data.createdAt,
          lastLogin: data.lastLogin,
          notes: data.notes,
        };

        if (directUser.status === 'Revoked') {
          return {
            authorized: false,
            user: directUser,
            reason: `User "${identifier}" authorization has been REVOKED by workshop administrator.`,
          };
        }
        return { authorized: true, user: directUser };
      }
    }

    // 2. Targeted query on email/username (works even when Firestore rules restrict collection-wide list)
    const usersCol = collection(firestore, COLLECTION_NAME);
    if (clean.includes('@')) {
      try {
        const emailQuery = query(usersCol, where('email', '==', clean));
        const emailSnap = await getDocs(emailQuery);
        if (!emailSnap.empty) {
          const d = emailSnap.docs[0];
          const data = d.data();
          const rawUsername = extractDocUsername(data, d.id);
          const explicitEmail = extractDocEmail(data);
          const email = synthesizeDocEmail(d.id, rawUsername, explicitEmail);
          const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
          const matchedByEmail: FirestoreUser = {
            id: d.id,
            username: rawUsername,
            email,
            name: data.name || data.displayName || data.fullName || rawUsername,
            displayName: data.displayName || data.name || data.fullName || rawUsername,
            description: data.description || 'Team member account with custom garage management module access.',
            badge,
            role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Team Member'),
            status: data.status === 'Revoked' ? 'Revoked' : 'Active',
            modules: parseFirestoreUserModules(data, badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS),
            createdAt: data.createdAt,
            lastLogin: data.lastLogin,
            notes: data.notes,
          };
          if (matchedByEmail.status === 'Revoked') {
            return {
              authorized: false,
              user: matchedByEmail,
              reason: `User "${identifier}" authorization has been REVOKED by workshop administrator.`,
            };
          }
          if (shouldPublishDocEmailToDirectory(d.id, explicitEmail)) {
            recordUserDirectoryMapping({
              id: matchedByEmail.id,
              username: matchedByEmail.username,
              name: matchedByEmail.name,
              displayName: matchedByEmail.displayName,
              emailPrefix: getEmailPrefix(matchedByEmail.email),
              email: matchedByEmail.email,
              status: matchedByEmail.status,
            });
          }
          return { authorized: true, user: matchedByEmail };
        }
      } catch {
        // Fallback to collection scan below
      }
    }

    // 3. Scan collection with strict precedence: exact ID match > exact username/name/emailPrefix match > email match
    const snapshot = await getDocs(usersCol);
    const cleanNormalized = clean.replace(/[\s_-]+/g, '');
    
    let exactIdMatch: FirestoreUser | null = null;
    let exactUserMatch: FirestoreUser | null = null;
    let emailMatch: FirestoreUser | null = null;
    let normalizedMatch: FirestoreUser | null = null;
    let matchedHadExplicitEmail = false;

    for (const d of snapshot.docs) {
      const data = d.data();
      const docId = d.id;
      const rawUsername = extractDocUsername(data, docId);
      const explicitEmail = extractDocEmail(data);
      const email = synthesizeDocEmail(docId, rawUsername, explicitEmail);
      const explicitPrefix = getEmailPrefix(explicitEmail);
      const uname = rawUsername.toLowerCase().trim();
      const altUsernames = [
        data.username,
        data.userName,
        data.user_name,
        data.login,
        data.loginId,
        data.userId,
        data.name,
        data.displayName,
        data.fullName,
        data.full_name,
        explicitPrefix,
      ]
        .filter(Boolean)
        .map((v: any) => String(v).toLowerCase().trim());
      const docIdClean = docId.toLowerCase().trim();
      const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');

      const candidate: FirestoreUser = {
        id: d.id,
        username: rawUsername,
        email,
        name: data.name || data.displayName || data.fullName || rawUsername,
        displayName: data.displayName || data.name || data.fullName || rawUsername,
        description: data.description || 'Team member account with custom garage management module access.',
        badge,
        role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Team Member'),
        status: data.status === 'Revoked' ? 'Revoked' : 'Active',
        modules: parseFirestoreUserModules(data, badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS),
        createdAt: data.createdAt,
        lastLogin: data.lastLogin,
        notes: data.notes,
      };

      if (docIdClean === clean) {
        exactIdMatch = candidate;
        matchedHadExplicitEmail = shouldPublishDocEmailToDirectory(docId, explicitEmail);
      } else if (uname === clean || altUsernames.includes(clean)) {
        exactUserMatch = candidate;
        matchedHadExplicitEmail = shouldPublishDocEmailToDirectory(docId, explicitEmail);
      } else if (email === clean || explicitEmail === clean) {
        emailMatch = candidate;
        matchedHadExplicitEmail = shouldPublishDocEmailToDirectory(docId, explicitEmail);
      } else if (
        cleanNormalized &&
        (uname.replace(/[\s_-]+/g, '') === cleanNormalized ||
          docIdClean.replace(/[\s_-]+/g, '') === cleanNormalized ||
          altUsernames.some((v) => v.replace(/[\s_-]+/g, '') === cleanNormalized))
      ) {
        normalizedMatch = candidate;
        matchedHadExplicitEmail = shouldPublishDocEmailToDirectory(docId, explicitEmail);
      }
    }

    const matchedUser: FirestoreUser | null = exactIdMatch || exactUserMatch || emailMatch || normalizedMatch;

    // Fallback for default admin/superadmin accounts
    if (!matchedUser) {
      const matchDefault = DEFAULT_INITIAL_TEAM_MEMBERS.find(
        u => u.email.toLowerCase() === clean || u.username.toLowerCase() === clean
      );
      if (matchDefault) {
        return {
          authorized: true,
          user: { ...matchDefault, id: 'default-authorized' },
        };
      }
      if (clean === 'admin' || clean === 'advance2026') {
        return {
          authorized: true,
          user: { ...DEFAULT_INITIAL_TEAM_MEMBERS[0], id: 'admin-authorized' },
        };
      }
    }

    if (!matchedUser) {
      return { 
        authorized: false, 
        reason: `User "${identifier}" is not found in Firestore "users" collection.` 
      };
    }

    if (matchedUser.status === 'Revoked') {
      return { 
        authorized: false, 
        user: matchedUser, 
        reason: `User "${identifier}" authorization has been REVOKED by workshop administrator.` 
      };
    }

    if (matchedHadExplicitEmail) {
      recordUserDirectoryMapping({
        id: matchedUser.id,
        username: matchedUser.username,
        name: matchedUser.name,
        displayName: matchedUser.displayName,
        emailPrefix: getEmailPrefix(matchedUser.email),
        email: matchedUser.email,
        status: matchedUser.status,
      });
    }

    return { authorized: true, user: matchedUser };
  } catch (err: any) {
    if (err?.code === 'permission-denied' || !auth.currentUser) {
      console.warn('Firestore "users" verification skipped until authenticated:', err?.message || err);
    } else {
      console.error('Error verifying user authorization in Firestore:', err);
    }
    const matchDefault = DEFAULT_INITIAL_TEAM_MEMBERS.find(
      u => u.email.toLowerCase() === clean || u.username.toLowerCase() === clean || clean === 'admin'
    );
    if (matchDefault) {
      return { authorized: true, user: { ...matchDefault, id: 'offline-auth' } };
    }
    return { 
      authorized: false, 
      reason: `Could not verify authorization with Firestore "users" collection: ${err.message || 'Network error'}` 
    };
  }
}

function buildUserDocId(username: string, email: string): string {
  const fromUsername = (username || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^\.+|\.+$/g, '');
  if (fromUsername && fromUsername !== '.' && fromUsername !== '..') {
    return fromUsername;
  }
  const fromEmail = (email || '')
    .split('@')[0]
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^\.+|\.+$/g, '');
  return fromEmail || `user_${Date.now()}`;
}

/**
 * Add a new team member to Firestore collection "users" using their normalized username as the doc ID
 */
export async function addFirestoreAuthorizedUser(
  user: Omit<FirestoreUser, 'id'>
): Promise<string> {
  const now = new Date().toISOString();
  const flatFields = user.modules ? convertModulesToFirestoreFlatFields(user.modules) : {};

  const cleanEmail = user.email.trim().toLowerCase();
  const cleanUsername = user.username.trim();
  const payload = {
    ...user,
    ...flatFields,
    email: cleanEmail,
    username: cleanUsername,
    status: user.status || 'Active',
    createdAt: now,
    createdAtTimestamp: serverTimestamp(),
  };

  const baseDocId = buildUserDocId(cleanUsername, cleanEmail);
  let targetDocId = baseDocId;
  let suffix = 2;

  while (true) {
    const candidateRef = doc(firestore, COLLECTION_NAME, targetDocId);
    const existingSnap = await getDoc(candidateRef);
    if (!existingSnap.exists()) {
      await setDoc(candidateRef, payload);
      break;
    }
    targetDocId = `${baseDocId}_${suffix}`;
    suffix += 1;
  }

  recordUserDirectoryMapping({
    id: targetDocId,
    username: cleanUsername,
    name: user.name || cleanUsername,
    displayName: user.displayName || cleanUsername,
    emailPrefix: getEmailPrefix(cleanEmail),
    email: cleanEmail,
    status: user.status || 'Active',
  });
  return targetDocId;
}

const checkedAutoUserDocIds = new Set<string>();

/**
 * Safely migrates any Firestore `users` documents that were previously created with a random
 * 20-character auto-ID (e.g. `5MTRi1F7jSuNEkllyzd4`) to their normalized lowercase username
 * document ID (e.g. `hamza`), preserving every field and keeping Firebase Auth credentials intact.
 */
export async function migrateAutoGeneratedUserDocIds(
  usersList: FirestoreUser[]
): Promise<string[]> {
  if (!auth.currentUser || !usersList || usersList.length === 0) return [];
  const migrated: string[] = [];

  for (const u of usersList) {
    if (!u.id || checkedAutoUserDocIds.has(u.id)) continue;
    // Match classic Firestore auto-generated 20-char alphanumeric IDs only
    if (!/^[A-Za-z0-9]{20}$/.test(u.id)) continue;

    checkedAutoUserDocIds.add(u.id);

    const targetId = buildUserDocId(u.username || u.displayName || u.name || '', u.email || '');
    if (!targetId || targetId === u.id || targetId === 'admin' || targetId === 'tv_display') continue;

    try {
      const oldRef = doc(firestore, COLLECTION_NAME, u.id);
      const oldSnap = await getDoc(oldRef);
      if (!oldSnap.exists()) continue;

      const rawData = oldSnap.data();
      const targetRef = doc(firestore, COLLECTION_NAME, targetId);
      const existingTarget = await getDoc(targetRef);
      if (existingTarget.exists()) continue;

      const resolvedUsername =
        String(rawData.username || u.username || u.displayName || targetId).trim();
      const resolvedEmail = (extractDocEmail(rawData) || u.email || '').toLowerCase().trim();

      await setDoc(targetRef, {
        ...rawData,
        username: resolvedUsername,
        updatedAt: new Date().toISOString(),
        updatedAtTimestamp: serverTimestamp(),
      });

      const verifySnap = await getDoc(targetRef);
      if (verifySnap.exists()) {
        await deleteDoc(oldRef);
        migrated.push(targetId);
        if (resolvedEmail && isValidEmailFormat(resolvedEmail)) {
          recordUserDirectoryMapping({
            id: targetId,
            username: resolvedUsername,
            name: rawData.name || u.name || resolvedUsername,
            displayName: rawData.displayName || u.displayName || resolvedUsername,
            emailPrefix: getEmailPrefix(resolvedEmail),
            email: resolvedEmail,
            status: rawData.status || u.status || 'Active',
          });
        }
      }
    } catch {
      // Allow retry if transient or ignore if restricted by rules
    }
  }

  return migrated;
}

function mapSnapshotToFirestoreUsers(docs: any[]): FirestoreUser[] {
  const users: FirestoreUser[] = [];
  let seenAdmin = false;
  let seenTv = false;

  for (const d of docs) {
    const data = d.data();
    const docId = d.id;
    const rawUsername = extractDocUsername(data, docId);
    const explicitEmail = extractDocEmail(data);
    const rawEmail = synthesizeDocEmail(docId, rawUsername, explicitEmail);

    const isAdmin =
      docId.toLowerCase() === 'admin' ||
      rawUsername.toLowerCase() === 'admin' ||
      rawEmail === 'admin@advanceauto.com';
    const docLow = docId.toLowerCase().trim();
    const userLow = rawUsername.toLowerCase().trim();
    const isTv =
      docLow === 'tv_display' ||
      docLow === 'tv-display' ||
      docLow === 'tv' ||
      userLow.includes('waiting area') ||
      userLow.includes('tv display') ||
      rawEmail === 'tv-display@advanceauto.com';

    if (isAdmin) {
      if (seenAdmin) continue;
      seenAdmin = true;
      users.push({
        id: d.id,
        username: rawUsername || 'admin',
        email: rawEmail || 'admin@advanceauto.com',
        name: data.name || 'Admin',
        displayName: data.displayName || 'Administrator',
        description:
          data.description ||
          'Master administrator account with unrestricted access to all garage management modules, permissions, and security settings.',
        badge: 'MANAGER',
        role: 'Administrator',
        status: 'Active',
        modules: parseFirestoreUserModules(data, DEFAULT_ALL_MODULES_ACCESS),
        createdAt: data.createdAt,
        lastLogin: data.lastLogin,
        notes: data.notes || '',
      });
      continue;
    }

    if (isTv) {
      if (seenTv) continue;
      seenTv = true;
      users.push({
        id: d.id,
        username: rawUsername || 'Waiting Area TV Display',
        email: rawEmail || 'tv-display@advanceauto.com',
        name: data.name || 'Waiting Area TV Display',
        displayName: data.displayName || 'Waiting Area TV Display',
        description:
          data.description ||
          'Dedicated display screen account for customer waiting area live queue screen with restricted settings.',
        badge: 'TV ONLY',
        role: 'TV Display',
        status: 'Active',
        modules: parseFirestoreUserModules(data, DEFAULT_TV_MODULES_ACCESS),
        createdAt: data.createdAt,
        lastLogin: data.lastLogin,
        notes: data.notes || '',
      });
      continue;
    }

    const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
    users.push({
      id: d.id,
      username: rawUsername || 'Team Member',
      email: rawEmail,
      name: data.name || data.fullName || rawUsername,
      displayName: data.displayName || data.fullName || rawUsername,
      description: data.description || 'Team member account with custom garage management module access.',
      badge,
      role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Staff Member'),
      status: data.status === 'Revoked' ? 'Revoked' : 'Active',
      modules: parseFirestoreUserModules(
        data,
        badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS
      ),
      createdAt: data.createdAt,
      lastLogin: data.lastLogin,
      notes: data.notes || '',
      hasLegacyPassword: Boolean(extractDocLegacyCredential(data)),
    });
  }

  return users;
}

/**
 * Fetch the latest user documents directly from Firestore server "users" collection
 */
export async function fetchFirestoreUsers(): Promise<FirestoreUser[]> {
  const usersCol = collection(firestore, COLLECTION_NAME);
  let snap;
  try {
    snap = await getDocsFromServer(usersCol);
  } catch {
    snap = await getDocs(usersCol);
  }
  const parsed = mapSnapshotToFirestoreUsers(snap.docs);
  if (parsed.length === 0) {
    return DEFAULT_INITIAL_TEAM_MEMBERS.map((u, i) => ({ ...u, id: `seed-${i}` }));
  }
  return parsed;
}

/**
 * Finds the primary Firestore doc and any sibling docs in "users" that represent the same account
 * (e.g. an Android-created UID/email doc alongside a username doc) so changes stay 100% synced.
 */
async function resolveUserDocTargets(
  userId: string,
  hintEmail?: string,
  hintUsername?: string
): Promise<{
  primaryRef: ReturnType<typeof doc>;
  primaryExists: boolean;
  primaryData: Record<string, any> | undefined;
  siblingDocs: { ref: ReturnType<typeof doc>; data: Record<string, any> }[];
}> {
  const directRef = doc(firestore, COLLECTION_NAME, userId);
  const directSnap = await getDoc(directRef);
  let primaryRef = directRef;
  let primaryExists = directSnap.exists();
  let primaryData: Record<string, any> | undefined = primaryExists ? directSnap.data() : undefined;

  const targetEmail = (extractDocEmail(primaryData) || hintEmail || '').trim().toLowerCase();
  const targetUid = String(primaryData?.uid || '').trim();
  const targetUsername = (
    (primaryData ? extractDocUsername(primaryData, userId) : '') ||
    hintUsername ||
    ''
  )
    .trim()
    .toLowerCase();

  const siblingDocs: { ref: ReturnType<typeof doc>; data: Record<string, any> }[] = [];

  try {
    const usersSnap = await getDocs(collection(firestore, COLLECTION_NAME));
    for (const d of usersSnap.docs) {
      const dData = d.data();
      const dEmail = extractDocEmail(dData);
      const dUid = String(dData?.uid || '').trim();
      const dUsername = extractDocUsername(dData, d.id).toLowerCase();

      const matchesEmail = Boolean(targetEmail && dEmail && dEmail === targetEmail);
      const matchesUid = Boolean(targetUid && (d.id === targetUid || dUid === targetUid));
      const matchesUsername = Boolean(!primaryExists && targetUsername && dUsername === targetUsername);

      if (!primaryExists && (matchesEmail || matchesUsername || matchesUid)) {
        primaryRef = doc(firestore, COLLECTION_NAME, d.id);
        primaryExists = true;
        primaryData = dData;
        continue;
      }

      if (d.id !== primaryRef.id && (matchesEmail || matchesUid)) {
        siblingDocs.push({
          ref: doc(firestore, COLLECTION_NAME, d.id),
          data: dData,
        });
      }
    }
  } catch {
    // Fallback cleanly to primaryRef if collection-wide scan isn't available
  }

  return { primaryRef, primaryExists, primaryData, siblingDocs };
}

async function syncExistingRtdbUserIfPresent(docId: string, payload: Record<string, any>): Promise<void> {
  try {
    const rtdbRef = ref(database, `${COLLECTION_NAME}/${docId}`);
    const snap = await get(rtdbRef);
    if (!snap.exists()) return;
    const existing = snap.val();
    if (!existing || typeof existing !== 'object') return;

    const rtdbPayload: Record<string, any> = { ...payload };
    delete rtdbPayload.updatedAtTimestamp;
    delete rtdbPayload.createdAtTimestamp;
    delete rtdbPayload.password_set_at;
    await rtdbUpdate(rtdbRef, rtdbPayload);
  } catch {
    // Ignore if RTDB rules disallow writes or node does not exist
  }
}

/**
 * Toggle user active/revoked status across primary and sibling Firestore "users" docs
 */
export async function updateFirestoreUserStatus(
  userId: string,
  status: 'Active' | 'Revoked' | 'Pending',
  hint?: { email?: string; username?: string }
): Promise<void> {
  const { primaryRef, primaryExists, primaryData, siblingDocs } = await resolveUserDocTargets(
    userId,
    hint?.email,
    hint?.username
  );

  const buildStatusPayload = (docData?: Record<string, any>) => {
    const payload: Record<string, any> = {
      status,
      updatedAt: new Date().toISOString(),
      updatedAtTimestamp: serverTimestamp(),
    };
    if (docData && 'isActive' in docData) {
      payload.isActive = status === 'Active';
    }
    if (docData && 'active' in docData) {
      payload.active = status === 'Active';
    }
    return payload;
  };

  if (primaryExists) {
    await updateDoc(primaryRef, buildStatusPayload(primaryData));
  } else {
    await setDoc(primaryRef, buildStatusPayload(primaryData), { merge: true });
  }

  if (siblingDocs.length > 0) {
    await Promise.allSettled(
      siblingDocs.map((s) => updateDoc(s.ref, buildStatusPayload(s.data)))
    );
  }

  syncExistingRtdbUserIfPresent(primaryRef.id, {
    status,
    updatedAt: new Date().toISOString(),
  }).catch(() => {});
}

/**
 * Update user doc in Firestore "users" collection (and keep all schema variants + sibling docs in sync
 * so the linked Android app immediately sees every permission or profile change).
 */
export async function updateFirestoreUser(
  userId: string,
  data: Partial<FirestoreUser> | Record<string, any>
): Promise<void> {
  const { primaryRef, primaryExists, primaryData, siblingDocs } = await resolveUserDocTargets(
    userId,
    typeof data.email === 'string' ? data.email : undefined,
    typeof data.username === 'string' ? data.username : undefined
  );

  const buildUpdatePayload = (existingDocData?: Record<string, any>) => {
    const cleanData: Record<string, any> = { ...data };
    Object.keys(cleanData).forEach((k) => {
      if (cleanData[k] === undefined) {
        delete cleanData[k];
      }
    });

    let flatFields: Record<string, any> = {};
    if (data.modules) {
      flatFields = convertModulesToFirestoreFlatFields(
        data.modules as MemberModuleAccess,
        existingDocData
      );
    }

    return {
      ...cleanData,
      ...flatFields,
      updatedAt: new Date().toISOString(),
      updatedAtTimestamp: serverTimestamp(),
    };
  };

  const primaryPayload = buildUpdatePayload(primaryData);
  if (primaryExists) {
    await updateDoc(primaryRef, primaryPayload);
  } else {
    await setDoc(primaryRef, primaryPayload, { merge: true });
  }

  if (siblingDocs.length > 0) {
    await Promise.allSettled(
      siblingDocs.map((s) => updateDoc(s.ref, buildUpdatePayload(s.data)))
    );
  }

  syncExistingRtdbUserIfPresent(primaryRef.id, primaryPayload).catch(() => {});

  const resolvedEmail = String(data.email || extractDocEmail(primaryData) || '').toLowerCase().trim();
  const resolvedUsername = String(
    data.username || (primaryData ? extractDocUsername(primaryData, primaryRef.id) : '') || ''
  ).trim();
  if (resolvedEmail && resolvedUsername) {
    recordUserDirectoryMapping({
      id: primaryRef.id,
      username: resolvedUsername,
      name: data.name || primaryData?.name,
      displayName: data.displayName || primaryData?.displayName,
      email: resolvedEmail,
      status: data.status || primaryData?.status,
    });
  }
}

/**
 * Delete a user from Firestore collection "users"
 */
export async function deleteFirestoreUser(userId: string, username?: string, email?: string): Promise<void> {
  // 1. Direct deletion by document ID
  try {
    const userRef = doc(firestore, COLLECTION_NAME, userId);
    await deleteDoc(userRef);
  } catch (err) {
    console.warn(`Direct deleteDoc for id "${userId}" notice:`, err);
  }

  // 2. Also search and delete any matching document by username or email in Firestore
  try {
    const usersCol = collection(firestore, COLLECTION_NAME);
    const snap = await getDocs(usersCol);
    const uClean = (username || userId || '').toLowerCase().trim();
    const eClean = (email || '').toLowerCase().trim();

    const deletePromises: Promise<any>[] = [];
    snap.forEach((d) => {
      const data = d.data();
      const dId = d.id.toLowerCase().trim();
      const dUser = (data.username || data.name || '').toLowerCase().trim();
      const dEmail = (data.email || '').toLowerCase().trim();

      if (
        d.id === userId ||
        dId === uClean ||
        (uClean && dUser === uClean) ||
        (eClean && dEmail === eClean)
      ) {
        deletePromises.push(deleteDoc(doc(firestore, COLLECTION_NAME, d.id)));
      }
    });

    if (deletePromises.length > 0) {
      await Promise.allSettled(deletePromises);
    }
  } catch (lookupErr) {
    console.warn('Secondary deletion scan notice:', lookupErr);
  }
}

export interface LoginResolutionResult {
  candidateEmails: string[];
  matchedUser: FirestoreUser | null;
  matchedRawDoc: Record<string, any> | null;
}

const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmailFormat(value: string): boolean {
  return VALID_EMAIL_REGEX.test((value || '').trim());
}

/**
 * Scans a Firestore instance's `users` collection for an identifier across all known
 * web and Android user schema fields.
 */
async function scanUsersFromFirestoreInstance(
  dbInstance: Firestore,
  identifier: string,
  pushValidEmail: (email?: string | null) => void
): Promise<{ matchedUser: FirestoreUser | null; matchedRawDoc: Record<string, any> | null }> {
  const trimmed = identifier.trim();
  const clean = trimmed.toLowerCase();
  const cleanNormalized = clean.replace(/[\s_-]+/g, '');

  const candidates = getCandidateDocIds(trimmed);
  for (const cand of candidates) {
    const directSnap = await getDoc(doc(dbInstance, COLLECTION_NAME, cand));
    if (directSnap.exists()) {
      const data = directSnap.data();
      const rawUsername = extractDocUsername(data, directSnap.id);
      const explicitEmail = extractDocEmail(data);
      const resolvedEmail = synthesizeDocEmail(directSnap.id, rawUsername, explicitEmail);
      const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
      const userObj: FirestoreUser = {
        id: directSnap.id,
        username: rawUsername,
        email: resolvedEmail,
        name: data.name || data.displayName || data.fullName || rawUsername,
        displayName: data.displayName || data.name || data.fullName || rawUsername,
        description: data.description || '',
        badge,
        role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Team Member'),
        status: data.status === 'Revoked' ? 'Revoked' : 'Active',
        modules: parseFirestoreUserModules(data, badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS),
      };
      pushValidEmail(explicitEmail);
      pushValidEmail(resolvedEmail);
      if (directSnap.id.includes('@')) pushValidEmail(directSnap.id);
      return { matchedUser: userObj, matchedRawDoc: data };
    }
  }

  const snap = await getDocs(collection(dbInstance, COLLECTION_NAME));
  let exactMatch: { user: FirestoreUser; raw: Record<string, any> } | null = null;
  let normMatch: { user: FirestoreUser; raw: Record<string, any> } | null = null;

  for (const d of snap.docs) {
    const data = d.data();
    const docId = d.id.toLowerCase().trim();
    const rawUsername = extractDocUsername(data, d.id);
    const explicitEmail = extractDocEmail(data);
    const explicitPrefix = getEmailPrefix(explicitEmail);
    const resolvedEmail = synthesizeDocEmail(d.id, rawUsername, explicitEmail);

    const candidateKeys = [
      docId,
      rawUsername.toLowerCase().trim(),
      explicitEmail,
      explicitPrefix,
      data.username,
      data.userName,
      data.user_name,
      data.login,
      data.loginId,
      data.userId,
      data.name,
      data.displayName,
      data.fullName,
      data.full_name,
    ]
      .filter(Boolean)
      .map((v: any) => String(v).toLowerCase().trim());

    const isExactMatch = candidateKeys.includes(clean);
    const isNormMatch =
      !isExactMatch &&
      Boolean(cleanNormalized) &&
      candidateKeys.some((k) => k.replace(/[\s_-]+/g, '') === cleanNormalized);

    if (isExactMatch || isNormMatch) {
      const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
      const built: FirestoreUser = {
        id: d.id,
        username: rawUsername,
        email: resolvedEmail,
        name: data.name || data.displayName || data.fullName || rawUsername,
        displayName: data.displayName || data.name || data.fullName || rawUsername,
        description: data.description || '',
        badge,
        role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Team Member'),
        status: data.status === 'Revoked' ? 'Revoked' : 'Active',
        modules: parseFirestoreUserModules(data, badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS),
      };
      if (isExactMatch) {
        if (!exactMatch) exactMatch = { user: built, raw: data };
        pushValidEmail(explicitEmail);
        pushValidEmail(resolvedEmail);
        if (d.id.includes('@')) pushValidEmail(d.id);
      } else if (!normMatch) {
        normMatch = { user: built, raw: data };
      }
    }
  }

  const chosen = exactMatch || normMatch;
  if (chosen) {
    pushValidEmail(chosen.user.email);
    return { matchedUser: chosen.user, matchedRawDoc: chosen.raw };
  }
  return { matchedUser: null, matchedRawDoc: null };
}

/**
 * Resolve all valid candidate Firebase Auth emails for an input identifier (username, displayName, docId, or email).
 * Uses primary Firestore, short-lived secondary anonymous auth Firestore (if rules require auth),
 * RTDB users/staff nodes, cached local directory mappings, and compact domain fallbacks.
 */
export async function resolveLoginContext(identifier: string): Promise<LoginResolutionResult> {
  const trimmed = (identifier || '').trim();
  const clean = trimmed.toLowerCase();
  const cleanNormalized = clean.replace(/[\s_-]+/g, '');
  const candidateEmails: string[] = [];

  const pushValidEmail = (email?: string | null) => {
    if (!email) return;
    const e = email.trim().toLowerCase();
    if (isValidEmailFormat(e) && !candidateEmails.includes(e)) {
      candidateEmails.push(e);
    }
  };

  if (clean.includes('@')) {
    pushValidEmail(clean);
  }

  let matchedUser: FirestoreUser | null = null;
  let matchedRawDoc: Record<string, any> | null = null;

  // 1. Try resolving directly from primary Firestore "users" collection
  try {
    const res = await scanUsersFromFirestoreInstance(firestore, trimmed, pushValidEmail);
    matchedUser = res.matchedUser;
    matchedRawDoc = res.matchedRawDoc;
  } catch {
    // Unauthenticated Firestore read may be disallowed by security rules
  }

  // 2. If primary Firestore didn't match (e.g. rules require request.auth != null), try short-lived
  // secondary app anonymous auth lookup so main `auth` state is never disturbed
  if (!matchedUser) {
    let tempApp: any = null;
    try {
      const tempAppName = `login-lookup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      tempApp = initializeApp(firebaseConfig, tempAppName);
      const tempAuth = initializeAuth(tempApp, { persistence: inMemoryPersistence });
      await signInAnonymously(tempAuth);
      const tempDb = getFirestore(tempApp);
      const res = await scanUsersFromFirestoreInstance(tempDb, trimmed, pushValidEmail);
      matchedUser = res.matchedUser;
      matchedRawDoc = res.matchedRawDoc;
      await signOut(tempAuth).catch(() => {});
    } catch {
      // Anonymous Auth may be disabled in Firebase Console; fall through cleanly
    } finally {
      if (tempApp) {
        try {
          await deleteApp(tempApp);
        } catch {}
      }
    }
  }

  // 3. Check RTDB keyed login directory (`login_directory/<sha256>`) and RTDB `users` & `staff` nodes
  if (!clean.includes('@')) {
    try {
      const lookupKeys = Array.from(new Set([clean, cleanNormalized].filter(Boolean)));
      for (const key of lookupKeys) {
        const hash = await computeLookupHash(key);
        if (!hash) continue;
        const dirSnap = await get(ref(database, `login_directory/${hash}`));
        if (dirSnap.exists() && dirSnap.val()?.email) {
          pushValidEmail(String(dirSnap.val().email));
        }
      }
    } catch {
      // ignore RTDB read restrictions
    }
  }

  if (!matchedUser) {
    try {
      const rtdbUsersSnap = await get(ref(database, 'users'));
      if (rtdbUsersSnap.exists() && typeof rtdbUsersSnap.val() === 'object') {
        const usersObj = rtdbUsersSnap.val() as Record<string, any>;
        for (const [key, data] of Object.entries(usersObj)) {
          if (!data || typeof data !== 'object') continue;
          const rawUsername = extractDocUsername(data, key);
          const explicitEmail = extractDocEmail(data);
          const keysToMatch = [
            key,
            rawUsername,
            explicitEmail,
            data.username,
            data.userName,
            data.user_name,
            data.name,
            data.displayName,
            data.fullName,
          ]
            .filter(Boolean)
            .map((v: any) => String(v).toLowerCase().trim());

          const isMatch =
            keysToMatch.includes(clean) ||
            (Boolean(cleanNormalized) && keysToMatch.some((k) => k.replace(/[\s_-]+/g, '') === cleanNormalized));

          if (isMatch) {
            const resolvedEmail = synthesizeDocEmail(key, rawUsername, explicitEmail);
            const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
            matchedRawDoc = data;
            matchedUser = {
              id: key,
              username: rawUsername,
              email: resolvedEmail,
              name: data.name || data.displayName || rawUsername,
              displayName: data.displayName || data.name || rawUsername,
              description: data.description || '',
              badge,
              role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Team Member'),
              status: data.status === 'Revoked' ? 'Revoked' : 'Active',
              modules: parseFirestoreUserModules(data, badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS),
            };
            pushValidEmail(explicitEmail);
            pushValidEmail(resolvedEmail);
            break;
          }
        }
      }
    } catch {
      // ignore RTDB read restrictions
    }

    try {
      const rtdbStaffSnap = await get(ref(database, 'staff'));
      if (rtdbStaffSnap.exists() && typeof rtdbStaffSnap.val() === 'object') {
        const staffObj = rtdbStaffSnap.val() as Record<string, any>;
        for (const [key, data] of Object.entries(staffObj)) {
          if (!data || typeof data !== 'object') continue;
          const name = String(data.name || key || '').toLowerCase().trim();
          const email = extractDocEmail(data);
          if (
            email &&
            (key.toLowerCase().trim() === clean ||
              name === clean ||
              email === clean ||
              (Boolean(cleanNormalized) &&
                (name.replace(/[\s_-]+/g, '') === cleanNormalized ||
                  key.toLowerCase().replace(/[\s_-]+/g, '') === cleanNormalized)))
          ) {
            pushValidEmail(email);
          }
        }
      }
    } catch {
      // ignore RTDB read errors
    }
  }

  // 4. Check non-sensitive local username -> email directory cache populated while authenticated
  try {
    const cachedRaw = localStorage.getItem('aat_user_directory_map');
    if (cachedRaw) {
      const dir: DirectoryEntryInput[] = JSON.parse(cachedRaw);
      for (const entry of dir) {
        const eId = (entry.id || '').toLowerCase().trim();
        const eUname = (entry.username || '').toLowerCase().trim();
        const eName = (entry.name || '').toLowerCase().trim();
        const eDisplay = (entry.displayName || '').toLowerCase().trim();
        const eEmail = (entry.email || '').toLowerCase().trim();
        const ePrefix = (entry.emailPrefix || getEmailPrefix(eEmail)).toLowerCase().trim();

        const exact =
          eId === clean ||
          eUname === clean ||
          eName === clean ||
          eDisplay === clean ||
          ePrefix === clean ||
          eEmail === clean;
        const norm =
          !exact &&
          Boolean(cleanNormalized) &&
          (eId.replace(/[\s_-]+/g, '') === cleanNormalized ||
            eUname.replace(/[\s_-]+/g, '') === cleanNormalized ||
            eName.replace(/[\s_-]+/g, '') === cleanNormalized ||
            eDisplay.replace(/[\s_-]+/g, '') === cleanNormalized ||
            ePrefix.replace(/[\s_-]+/g, '') === cleanNormalized);

        if (exact || norm) {
          pushValidEmail(eEmail);
        }
      }
    }
  } catch {
    // ignore cache parse errors
  }

  // 5. Built-in aliases & compact domain fallbacks (strictly valid email formats only)
  if (!clean.includes('@')) {
    if (clean === 'admin') {
      pushValidEmail('admin@advanceauto.com');
    } else if (clean === 'ahmed' || clean.includes('ahmed')) {
      pushValidEmail('ahmedraza.swift@gmail.com');
      pushValidEmail('ahmedinaamt@gmail.com');
    } else if (clean === 'tv_display' || clean === 'tv' || clean.includes('tv display') || clean.includes('waiting area')) {
      pushValidEmail('tv-display@advanceauto.com');
      pushValidEmail('tv_display@advanceauto.com');
      pushValidEmail('tv@advanceauto.com');
    }

    const noSpaces = clean.replace(/\s+/g, '').replace(/[^a-z0-9._-]/g, '');
    const withUnderscores = clean.replace(/\s+/g, '_').replace(/[^a-z0-9._-]/g, '');
    const withHyphens = clean.replace(/\s+/g, '-').replace(/[^a-z0-9._-]/g, '');
    const withDots = clean.replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '');

    if (noSpaces) {
      pushValidEmail(`${noSpaces}@advanceauto.com`);
      pushValidEmail(`${noSpaces}@advancedauto.com`);
      pushValidEmail(`${noSpaces}@aamt.com`);
    }
    if (withUnderscores && withUnderscores !== noSpaces) pushValidEmail(`${withUnderscores}@advanceauto.com`);
    if (withHyphens && withHyphens !== noSpaces) pushValidEmail(`${withHyphens}@advanceauto.com`);
    if (withDots && withDots !== noSpaces) pushValidEmail(`${withDots}@advanceauto.com`);
  }

  return {
    candidateEmails,
    matchedUser,
    matchedRawDoc,
  };
}

/**
 * One-time migration helper for legacy/Android Firestore or RTDB `users` documents that carry a stored
 * credential field and do not yet exist in Firebase Authentication.
 * Never bypasses Firebase Authentication: if an Auth account already exists for that email,
 * createUserWithEmailAndPassword fails with `auth/email-already-in-use` and sign-in stays rejected.
 */
export async function tryProvisionLegacyFirestoreUserInAuth(
  matchedUser: FirestoreUser | null,
  matchedRawDoc: Record<string, any> | null,
  candidateEmails: string[],
  enteredPassword: string
): Promise<{ user: User | null; errorCode?: string }> {
  if (!matchedRawDoc || !enteredPassword) return { user: null };

  const legacyCredential = extractDocLegacyCredential(matchedRawDoc);
  if (legacyCredential === null) return { user: null };
  if (legacyCredential !== enteredPassword) return { user: null };

  if (enteredPassword.length < 6) {
    return { user: null, errorCode: 'auth/weak-password' };
  }

  const targetEmail =
    (matchedUser?.email && isValidEmailFormat(matchedUser.email) ? matchedUser.email : '') ||
    candidateEmails.find((e) => isValidEmailFormat(e)) ||
    '';

  if (!targetEmail) return { user: null };

  try {
    const credential = await createUserWithEmailAndPassword(auth, targetEmail, enteredPassword);
    return { user: credential.user };
  } catch (err: any) {
    return { user: null, errorCode: err?.code };
  }
}

/**
 * Allows an authenticated manager in Access Control to provision a Firebase Authentication account
 * for a legacy/Android Firestore user doc that carries an existing credential field.
 */
export async function syncLegacyFirestoreUserToAuth(
  userId: string,
  fallbackEmail: string
): Promise<{ success: boolean; message: string }> {
  try {
    const snap = await getDoc(doc(firestore, COLLECTION_NAME, userId));
    if (!snap.exists()) {
      return { success: false, message: 'User document was not found in Firestore.' };
    }
    const data = snap.data();
    const rawUsername = extractDocUsername(data, snap.id);
    const targetEmail = synthesizeDocEmail(snap.id, rawUsername, extractDocEmail(data) || fallbackEmail);
    const legacyCredential = extractDocLegacyCredential(data);

    if (!legacyCredential) {
      return {
        success: false,
        message: 'No legacy password field is stored on this Firestore document. Use "Resend Email" instead.',
      };
    }
    if (legacyCredential.length < 6) {
      return {
        success: false,
        message: 'Stored password is under 6 characters, which Firebase Auth does not allow. Update the account with a real email and send a reset link.',
      };
    }

    const res = await provisionFirebaseAuthUserAccount(targetEmail, legacyCredential);
    return { success: res.success, message: res.message };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to sync account to Firebase Authentication.' };
  }
}

/**
 * Firebase Authentication utilities
 */
export async function signInWithFirebaseAuth(email: string, pass: string): Promise<User> {
  try {
    const userCredential = await signInWithEmailAndPassword(auth, email, pass);
    return userCredential.user;
  } catch (err: any) {
    const isDbTimeout =
      err?.code === 'auth/internal-error' &&
      String(err?.message || '').toUpperCase().includes('DB_TIMEOUT');
    if (!isDbTimeout) throw err;

    try {
      await setPersistence(auth, browserLocalPersistence);
    } catch {
      await setPersistence(auth, inMemoryPersistence).catch(() => {});
    }
    const retryCredential = await signInWithEmailAndPassword(auth, email, pass);
    return retryCredential.user;
  }
}

export async function signOutFirebaseAuth(): Promise<void> {
  await signOut(auth);
}

export function subscribeToFirebaseAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function sendFirebaseAuthPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email);
}

export function getCurrentFirebaseAuthUser(): User | null {
  return auth.currentUser;
}

/**
 * Provisions a new Firebase Authentication account via a secondary app instance (so the active
 * manager session is preserved) with an admin-supplied initial password, or falls back to
 * creating with a temporary secret + dispatching the official password setup email link.
 */
export async function provisionFirebaseAuthUserAccount(
  email: string,
  initialPassword?: string
): Promise<{
  success: boolean;
  message: string;
  userCreatedInAuth: boolean;
  alreadyExists?: boolean;
}> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isValidEmailFormat(cleanEmail)) {
    return {
      success: false,
      message: 'A valid email address is required.',
      userCreatedInAuth: false,
    };
  }

  const trimmedPassword = (initialPassword || '').trim();
  if (!trimmedPassword) {
    return triggerFirebaseAuthUserSetupEmail(cleanEmail);
  }

  if (trimmedPassword.length < 6) {
    return {
      success: false,
      message: 'Initial password must be at least 6 characters long.',
      userCreatedInAuth: false,
    };
  }

  let secondaryApp: any = null;
  let secondaryAuth: Auth | null = null;
  try {
    const secondaryAppName = `provisioning-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
    secondaryAuth = initializeAuth(secondaryApp, { persistence: inMemoryPersistence });
    await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, trimmedPassword);
    return {
      success: true,
      message: `Account ready for ${cleanEmail} with the configured initial password.`,
      userCreatedInAuth: true,
    };
  } catch (createErr: any) {
    if (createErr?.code === 'auth/email-already-in-use') {
      return {
        success: false,
        userCreatedInAuth: false,
        alreadyExists: true,
        message: `An account for ${cleanEmail} already exists in Firebase Auth. Use "Resend Email" if they need a password reset link.`,
      };
    }
    if (createErr?.code === 'auth/unauthorized-domain') {
      return {
        success: false,
        userCreatedInAuth: false,
        message: `This domain (${window.location.hostname}) is not authorized in Firebase Authentication. Add it in Firebase Console → Authentication → Settings → Authorized domains.`,
      };
    }
    if (createErr?.code === 'auth/operation-not-allowed') {
      return {
        success: false,
        userCreatedInAuth: false,
        message: 'Email/Password sign-in is disabled in Firebase Console → Authentication → Sign-in method.',
      };
    }
    return {
      success: false,
      userCreatedInAuth: false,
      message: createErr?.message || 'Failed to provision Firebase Authentication account.',
    };
  } finally {
    if (secondaryAuth) {
      await signOut(secondaryAuth).catch(() => {});
    }
    if (secondaryApp) {
      try {
        await deleteApp(secondaryApp);
      } catch {}
    }
  }
}

/**
 * Triggers Firebase Authentication to provision the account (if not already existing)
 * and dispatches the official automated password setup / reset email link.
 */
export async function triggerFirebaseAuthUserSetupEmail(email: string): Promise<{
  success: boolean;
  message: string;
  userCreatedInAuth: boolean;
}> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isValidEmailFormat(cleanEmail)) {
    return {
      success: false,
      message: 'A valid email address is required.',
      userCreatedInAuth: false,
    };
  }

  let userCreatedInAuth = false;
  let secondaryApp: any = null;
  let secondaryAuth: Auth | null = null;
  let createFailureMessage: string | null = null;

  // 1. Ensure user account exists in Firebase Authentication
  try {
    const secondaryAppName = `provisioning-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
    secondaryAuth = initializeAuth(secondaryApp, { persistence: inMemoryPersistence });

    // Temporary strong random password so account exists in Firebase Auth
    const tempPassword = `Aat@${Math.random().toString(36).slice(2, 10)}${Date.now() % 1000}!`;

    try {
      await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, tempPassword);
      userCreatedInAuth = true;
    } catch (createErr: any) {
      if (createErr?.code === 'auth/email-already-in-use') {
        // User is already registered in Firebase Authentication
        userCreatedInAuth = false;
      } else if (createErr?.code === 'auth/unauthorized-domain') {
        createFailureMessage = `This domain (${window.location.hostname}) is not authorized in Firebase Authentication. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
      } else if (createErr?.code === 'auth/operation-not-allowed') {
        createFailureMessage = 'Email/Password sign-in is disabled in Firebase Console → Authentication → Sign-in method.';
      } else if (createErr?.code === 'auth/invalid-email') {
        createFailureMessage = `Invalid email address format: "${cleanEmail}".`;
      } else if (createErr?.code === 'auth/too-many-requests') {
        createFailureMessage = 'Too many account creation attempts. Please wait a few minutes and try again.';
      } else if (createErr?.code === 'auth/network-request-failed') {
        createFailureMessage = 'Network error while creating the Firebase Authentication account. Check your connection and retry.';
      } else {
        createFailureMessage = createErr?.message || `Failed to create Firebase Auth account (${createErr?.code || 'unknown error'}).`;
      }
    }
  } catch (initErr: any) {
    createFailureMessage = initErr?.message || 'Failed to initialize Firebase Auth provisioning client.';
  } finally {
    if (secondaryAuth) {
      await signOut(secondaryAuth).catch(() => {});
    }
    if (secondaryApp) {
      try {
        await deleteApp(secondaryApp);
      } catch {}
    }
  }

  // Stop here if creating the Auth account genuinely failed — otherwise with Email Enumeration
  // Protection enabled, sendPasswordResetEmail returns success without actually emailing anyone.
  if (createFailureMessage) {
    return {
      success: false,
      message: createFailureMessage,
      userCreatedInAuth: false,
    };
  }

  // 2. Dispatch password setup / reset email from Firebase Authentication
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      success: true,
      message: userCreatedInAuth
        ? `Account created and setup email sent to ${cleanEmail}. Ask the user to check Inbox and Spam/Junk.`
        : `Password reset email requested for ${cleanEmail}. Ask the user to check Inbox and Spam/Junk.`,
      userCreatedInAuth,
    };
  } catch (resetErr: any) {
    let userMsg = resetErr?.message || 'Firebase Auth failed to dispatch email.';
    if (resetErr?.code === 'auth/user-not-found') {
      userMsg = `Account "${cleanEmail}" was not found in Firebase Authentication.`;
    } else if (resetErr?.code === 'auth/too-many-requests') {
      userMsg = `Too many email requests sent to ${cleanEmail}. Please wait a few minutes.`;
    } else if (resetErr?.code === 'auth/invalid-email') {
      userMsg = 'Invalid email address format.';
    } else if (resetErr?.code === 'auth/unauthorized-domain') {
      userMsg = `This domain (${window.location.hostname}) is not authorized in Firebase Authentication. Add it under Authorized domains in Firebase Console.`;
    } else if (resetErr?.code === 'auth/operation-not-allowed') {
      userMsg = 'Email/Password sign-in is disabled in Firebase Console → Authentication → Sign-in method.';
    } else if (resetErr?.code === 'auth/network-request-failed') {
      userMsg = 'Network error while requesting the setup email. Check your connection and try again.';
    }
    return {
      success: false,
      message: userMsg,
      userCreatedInAuth,
    };
  }
}

export interface AdminSetPasswordInput {
  userId?: string;
  username: string;
  email: string;
  newPassword: string;
}

export interface AdminSetPasswordResult {
  success: boolean;
  message: string;
  functionNotDeployed?: boolean;
  usedSelfUpdate?: boolean;
}

/**
 * Sets a team member's real Firebase Authentication password matching the Android app's contract:
 * - For another user: calls the `adminSetUserPassword` Cloud Function (`{ username, email, newPassword }`),
 *   which updates Firebase Auth securely and records non-sensitive metadata (`auth_uid`,
 *   `password_managed_by: "admin"`, `password_set_at`, `password_change_required: true`) in Firestore.
 * - For the currently signed-in user: calls `updatePassword(auth.currentUser, newPassword)` and writes
 *   `auth_uid`, `password_managed_by: "self"`, `password_set_at`, and `password_change_required: false`.
 * Never stores plaintext passwords in Firestore or Realtime Database.
 */
export async function adminSetUserPasswordViaCloudFunction(
  input: AdminSetPasswordInput
): Promise<AdminSetPasswordResult> {
  const cleanUsername = (input.username || '').trim();
  const cleanEmail = (input.email || '').trim().toLowerCase();
  const trimmedPassword = (input.newPassword || '').trim();

  if (!trimmedPassword || trimmedPassword.length < 6) {
    return {
      success: false,
      message: 'New password must be at least 6 characters long.',
    };
  }

  if (!cleanEmail || !isValidEmailFormat(cleanEmail)) {
    return {
      success: false,
      message: 'A valid member Auth Email is required to update the password.',
    };
  }

  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.isAnonymous) {
    return {
      success: false,
      message: 'You must be signed in as an authorized Manager / Full Access user to set passwords.',
    };
  }

  // If updating the currently signed-in user's own account, use direct Firebase Auth updatePassword
  const currentEmail = (currentUser.email || '').trim().toLowerCase();
  if (currentEmail && currentEmail === cleanEmail) {
    try {
      await updatePassword(currentUser, trimmedPassword);
      const docId = input.userId || buildUserDocId(cleanUsername, cleanEmail);
      const { primaryRef, primaryExists, primaryData, siblingDocs } = await resolveUserDocTargets(
        docId,
        cleanEmail,
        cleanUsername
      );
      const nowIso = new Date().toISOString();
      const metaPayload: Record<string, any> = {
        auth_uid: currentUser.uid,
        password_managed_by: 'self',
        password_set_at: serverTimestamp(),
        password_change_required: false,
        passwordUpdatedAt: nowIso,
        updatedAt: nowIso,
        updatedAtTimestamp: serverTimestamp(),
      };
      if (primaryExists) {
        await updateDoc(primaryRef, metaPayload);
      } else {
        await setDoc(primaryRef, { username: cleanUsername, email: cleanEmail, ...metaPayload }, { merge: true });
      }
      if (siblingDocs.length > 0) {
        await Promise.allSettled(siblingDocs.map((s) => updateDoc(s.ref, metaPayload)));
      }
      return {
        success: true,
        usedSelfUpdate: true,
        message: `Password updated in Firebase Authentication for "${cleanUsername}" (${cleanEmail}). Works immediately on both Web and Android.`,
      };
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/requires-recent-login') {
        return {
          success: false,
          message: 'For security, please sign out and sign back in before changing your own password (or update it from your profile menu with your current password).',
        };
      }
      if (code === 'auth/weak-password') {
        return {
          success: false,
          message: 'Password is too weak. Please choose a stronger password (at least 6 characters).',
        };
      }
      return {
        success: false,
        message: err?.message || 'Failed to update your password in Firebase Authentication.',
      };
    }
  }

  // Otherwise call the shared Cloud Function deployed from the Android / Firebase backend
  try {
    const callable = httpsCallable<
      { username: string; email: string; newPassword: string },
      { success?: boolean; message?: string; uid?: string }
    >(functions, 'adminSetUserPassword');

    const result = await callable({
      username: cleanUsername || cleanEmail.split('@')[0],
      email: cleanEmail,
      newPassword: trimmedPassword,
    });

    const data = result?.data;
    if (data && data.success === false) {
      return {
        success: false,
        message: data.message || 'The server declined the password update.',
      };
    }

    return {
      success: true,
      message:
        data?.message ||
        `Password updated in Firebase Authentication for "${cleanUsername}" (${cleanEmail}). They can log in immediately on both Web and Android.`,
    };
  } catch (err: any) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '');

    // Detect undeployed Cloud Function (404 / not-found / CORS preflight failure / internal unavailable)
    const isLikelyNotDeployed =
      code === 'functions/not-found' ||
      code === 'not-found' ||
      msg.toLowerCase().includes('not found') ||
      msg.toLowerCase().includes('cors') ||
      msg.toLowerCase().includes('failed to fetch') ||
      (code === 'functions/internal' && !msg.toLowerCase().includes('password'));

    if (isLikelyNotDeployed) {
      return {
        success: false,
        functionNotDeployed: true,
        message:
          'Cloud Function "adminSetUserPassword" is not deployed yet on this Firebase project (or blocked by CORS). Deploy it once using "firebase deploy --only functions", or use "Resend Email" in the meantime.',
      };
    }

    if (code === 'functions/unauthenticated') {
      return {
        success: false,
        message: 'Your session is not authenticated. Please sign out and sign back in, then try again.',
      };
    }
    if (code === 'functions/permission-denied') {
      return {
        success: false,
        message: msg || 'Permission denied: only Manager / Full Access / Access Control accounts can set another user’s password.',
      };
    }
    if (code === 'functions/invalid-argument') {
      return {
        success: false,
        message: msg || 'Invalid password or user details provided.',
      };
    }

    return {
      success: false,
      message: msg || 'Unable to reach adminSetUserPassword to update the password.',
    };
  }
}

export interface UpdateActiveAccountInput {
  docId?: string;
  currentUsername: string;
  currentFullName?: string;
  email?: string;
  role?: string;
  badge?: string;
  newUsername: string;
  newPassword?: string;
  currentPassword?: string;
}

export interface UpdateActiveAccountResult {
  success: boolean;
  message: string;
  requiresReauth?: boolean;
  updatedUsername: string;
  updatedFullName?: string;
  resolvedEmail: string;
  resolvedDocId: string;
}

/**
 * Updates the active logged-in user's username (Firestore "users" + RTDB "users" + login_directory)
 * and, when a new password is entered, updates Firebase Authentication + timestamps on user nodes
 * so both Web and Android stay synchronized.
 */
export async function updateActiveAccountProfileAndPassword(
  input: UpdateActiveAccountInput
): Promise<UpdateActiveAccountResult> {
  const trimmedUsername = (input.newUsername || '').trim();
  const trimmedNewPassword = (input.newPassword || '').trim();
  const trimmedCurrentPassword = (input.currentPassword || '').trim();

  const fallbackDocId =
    (input.docId || '').trim() ||
    buildUserDocId(input.currentUsername || trimmedUsername, input.email || '');

  // Resolve exact email from Firebase Auth, authUser state, or directory
  let resolvedEmail = (auth.currentUser?.email || input.email || '').trim().toLowerCase();
  if (!isValidEmailFormat(resolvedEmail)) {
    try {
      const ctx = await resolveLoginContext(input.docId || input.currentUsername);
      resolvedEmail =
        (ctx.matchedUser?.email && isValidEmailFormat(ctx.matchedUser.email) ? ctx.matchedUser.email : '') ||
        ctx.candidateEmails[0] ||
        '';
    } catch {
      // ignore lookup fallback failure
    }
  }

  if (!trimmedUsername) {
    return {
      success: false,
      message: 'Username cannot be empty.',
      updatedUsername: input.currentUsername,
      updatedFullName: input.currentFullName,
      resolvedEmail,
      resolvedDocId: fallbackDocId,
    };
  }

  // 1. If password change is requested, validate & update Firebase Auth first
  if (trimmedNewPassword) {
    if (trimmedNewPassword.length < 6) {
      return {
        success: false,
        message: 'New password must be at least 6 characters long.',
        updatedUsername: input.currentUsername,
        updatedFullName: input.currentFullName,
        resolvedEmail,
        resolvedDocId: fallbackDocId,
      };
    }

    try {
      let fbUser = auth.currentUser;

      if (!fbUser || fbUser.isAnonymous) {
        if (!trimmedCurrentPassword || !isValidEmailFormat(resolvedEmail)) {
          return {
            success: false,
            requiresReauth: true,
            message: 'Please enter your current password to verify your account before updating the password.',
            updatedUsername: input.currentUsername,
            updatedFullName: input.currentFullName,
            resolvedEmail,
            resolvedDocId: fallbackDocId,
          };
        }
        const signInCred = await signInWithEmailAndPassword(auth, resolvedEmail, trimmedCurrentPassword);
        fbUser = signInCred.user;
      } else if (trimmedCurrentPassword && (fbUser.email || isValidEmailFormat(resolvedEmail))) {
        const authEmail = fbUser.email || resolvedEmail;
        const cred = EmailAuthProvider.credential(authEmail, trimmedCurrentPassword);
        await reauthenticateWithCredential(fbUser, cred);
      }

      await updatePassword(fbUser, trimmedNewPassword);
    } catch (authErr: any) {
      const code = authErr?.code || '';
      if (code === 'auth/requires-recent-login') {
        return {
          success: false,
          requiresReauth: true,
          message: 'For security, please enter your current password to confirm this password change.',
          updatedUsername: input.currentUsername,
          updatedFullName: input.currentFullName,
          resolvedEmail,
          resolvedDocId: fallbackDocId,
        };
      }
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        return {
          success: false,
          requiresReauth: true,
          message: 'Current password is incorrect. Please check and try again.',
          updatedUsername: input.currentUsername,
          updatedFullName: input.currentFullName,
          resolvedEmail,
          resolvedDocId: fallbackDocId,
        };
      }
      if (code === 'auth/weak-password') {
        return {
          success: false,
          message: 'Password is too weak. Please choose at least 6 characters.',
          updatedUsername: input.currentUsername,
          updatedFullName: input.currentFullName,
          resolvedEmail,
          resolvedDocId: fallbackDocId,
        };
      }
      return {
        success: false,
        message: authErr?.message || 'Unable to update password in Firebase Authentication.',
        updatedUsername: input.currentUsername,
        updatedFullName: input.currentFullName,
        resolvedEmail,
        resolvedDocId: fallbackDocId,
      };
    }
  }

  // 2. Sync username & update timestamps to Firestore "users", sibling docs, RTDB "users" (if present), and login_directory
  const usernameChanged = trimmedUsername !== (input.currentUsername || '').trim();
  const passwordChanged = Boolean(trimmedNewPassword);

  const { primaryRef, primaryExists, primaryData, siblingDocs } = await resolveUserDocTargets(
    fallbackDocId,
    resolvedEmail || undefined,
    input.currentUsername
  );

  const nowIso = new Date().toISOString();
  const resolvedDocId = primaryRef.id || fallbackDocId;
  const effectiveEmail = resolvedEmail || extractDocEmail(primaryData) || synthesizeDocEmail(resolvedDocId, trimmedUsername, '');

  const buildNodePayload = (existingData?: Record<string, any>) => {
    const payload: Record<string, any> = {
      username: trimmedUsername,
      updatedAt: nowIso,
      updatedAtTimestamp: serverTimestamp(),
    };

    if (effectiveEmail && !existingData?.email) {
      payload.email = effectiveEmail;
    }

    // Preserve distinct displayName like "Administrator" unless username changed on a profile where displayName == username
    const existingDisplayName = String(existingData?.displayName || '').trim();
    const existingName = String(existingData?.name || '').trim();
    const prevUsername = String(existingData?.username || input.currentUsername || '').trim();

    if (usernameChanged) {
      if (!existingDisplayName || existingDisplayName.toLowerCase() === prevUsername.toLowerCase()) {
        payload.displayName = trimmedUsername;
      }
      if (!existingName || existingName.toLowerCase() === prevUsername.toLowerCase()) {
        payload.name = trimmedUsername;
      }
    }

    if (!primaryExists && !existingData) {
      payload.displayName = input.currentFullName || trimmedUsername;
      payload.name = input.currentFullName || trimmedUsername;
      payload.role = input.role || 'Administrator';
      payload.badge = input.badge || 'MANAGER';
      payload.status = 'Active';
    }

    if (passwordChanged) {
      payload.passwordUpdatedAt = nowIso;
      payload.password_managed_by = 'self';
      payload.password_set_at = serverTimestamp();
      payload.password_change_required = false;
      if (auth.currentUser?.uid) {
        payload.auth_uid = auth.currentUser.uid;
      }
    }

    return payload;
  };

  const primaryPayload = buildNodePayload(primaryData);
  if (primaryExists) {
    await updateDoc(primaryRef, primaryPayload);
  } else {
    await setDoc(primaryRef, primaryPayload, { merge: true });
  }

  if (siblingDocs.length > 0) {
    await Promise.allSettled(
      siblingDocs.map((s) => updateDoc(s.ref, buildNodePayload(s.data)))
    );
  }

  await syncExistingRtdbUserIfPresent(resolvedDocId, primaryPayload);

  if (effectiveEmail && isValidEmailFormat(effectiveEmail)) {
    recordUserDirectoryMapping({
      id: resolvedDocId,
      username: trimmedUsername,
      name: primaryPayload.name || primaryData?.name || input.currentFullName,
      displayName: primaryPayload.displayName || primaryData?.displayName || input.currentFullName,
      emailPrefix: getEmailPrefix(effectiveEmail),
      email: effectiveEmail,
      status: primaryData?.status || 'Active',
    });
  }

  const nextFullName =
    primaryPayload.displayName ||
    primaryData?.displayName ||
    primaryData?.name ||
    input.currentFullName ||
    trimmedUsername;

  const successMessage =
    passwordChanged && usernameChanged
      ? 'Username and password updated successfully.'
      : passwordChanged
      ? 'Password updated and synced to Firebase Auth.'
      : usernameChanged
      ? 'Username updated successfully.'
      : 'Account profile verified and saved.';

  return {
    success: true,
    message: successMessage,
    updatedUsername: trimmedUsername,
    updatedFullName: nextFullName,
    resolvedEmail: effectiveEmail,
    resolvedDocId,
  };
}

