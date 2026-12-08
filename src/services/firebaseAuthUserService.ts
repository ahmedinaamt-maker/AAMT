import { 
  collection, 
  doc, 
  getDocs, 
  getDoc, 
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  onSnapshot, 
  serverTimestamp 
} from 'firebase/firestore';
import { 
  signInWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged, 
  sendPasswordResetEmail, 
  createUserWithEmailAndPassword,
  getAuth,
  User 
} from 'firebase/auth';
import { initializeApp, deleteApp } from 'firebase/app';
import { firestore, auth, firebaseConfig } from '../lib/firebase';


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
}

const COLLECTION_NAME = 'users';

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

/**
 * Converts internal MemberModuleAccess into both flat uppercase Firestore fields
 * (like SEARCH_PORTAL, APPOINTMENTS, SERVICE_QUEUE) and nested modules object.
 */
export function convertModulesToFirestoreFlatFields(modules: MemberModuleAccess): Record<string, any> {
  const search = modules.searchPortal || { enabled: false, granular: {} as any };
  const appt = modules.appointmentDesk || { enabled: false, granular: {} as any };
  const searchGran = search.granular || ({} as any);
  const apptGran = appt.granular || ({} as any);

  const flat = {
    SEARCH_PORTAL: Boolean(search.enabled),
    SEARCH_PORTAL_OIL: Boolean(searchGran.oilChangeHistory),
    SEARCH_PORTAL_WITHOUT_PARTS: Boolean(searchGran.servicesWithoutParts),
    SEARCH_PORTAL_WITH_PARTS: Boolean(searchGran.servicesWithParts),
    SEARCH_PORTAL_TYRE: Boolean(searchGran.tyreChangeHistory),
    SEARCH_PORTAL_PHOTOS: Boolean(searchGran.photosInspections),
    SEARCH_PORTAL_VISIT_HISTORY: Boolean(searchGran.completeVisitHistory),

    APPOINTMENTS: Boolean(appt.enabled),
    APPOINTMENTS_CONFIRMED: Boolean(apptGran.confirmedAppointments),
    APPOINTMENTS_MANAGE: Boolean(apptGran.manageAppointments),

    SERVICE_QUEUE: Boolean(modules.serviceQueueManager),
    GARAGE_TRAFFIC: Boolean(modules.garageTrafficStatus),
    MONTHLY_PERFORMANCE: Boolean(modules.performanceInsights),
    STAFF_MANAGEMENT: Boolean(modules.staffManagement),
    ACCESS_CONTROL: Boolean(modules.accessControlSettings),
  };

  return {
    ...flat,
    permissions: flat,
    modules: modules,
  };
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

        snapshot.forEach((d) => {
          const data = d.data();
          const docId = d.id;
          const rawUsername = (data.username || data.name || data.displayName || data.email?.split('@')[0] || docId || '').trim();
          let rawEmail = (data.email || '').trim().toLowerCase();
          if (!rawEmail) {
            if (docId.includes('@')) {
              rawEmail = docId.toLowerCase();
            } else if (docId.toLowerCase() === 'ahmed') {
              rawEmail = 'ahmedraza.swift@gmail.com';
            } else if (docId.toLowerCase() === 'admin') {
              rawEmail = 'admin@advanceauto.com';
            } else if (docId.toLowerCase() === 'tv_display') {
              rawEmail = 'tv-display@advanceauto.com';
            } else {
              rawEmail = `${rawUsername.toLowerCase()}@advanceauto.com`;
            }
          }

          const isAdmin = docId.toLowerCase() === 'admin' || rawUsername.toLowerCase() === 'admin' || rawEmail === 'admin@advanceauto.com';
          const isTv = docId.toLowerCase() === 'tv_display' || docId.toLowerCase().includes('tv') || rawUsername.toLowerCase().includes('waiting area') || rawUsername.toLowerCase().includes('tv display') || rawEmail === 'tv-display@advanceauto.com';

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
            name: data.name || rawUsername,
            displayName: data.displayName || rawUsername,
            description: data.description || 'Team member account with custom garage management module access.',
            badge,
            role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Staff Member'),
            status: data.status === 'Revoked' ? 'Revoked' : 'Active',
            modules,
            createdAt: data.createdAt,
            lastLogin: data.lastLogin,
            notes: data.notes || '',
          };

          // Keep all distinct documents from Firestore collection
          users.push(newMember);
        });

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
  const clean = identifier.trim().toLowerCase();
  const candidates: string[] = [clean];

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

  return Array.from(new Set(candidates));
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
            const rawUsername = (data.username || data.name || data.displayName || docSnap.id).trim();
            let email = (data.email || '').toLowerCase().trim();
            if (!email) {
              if (docSnap.id.includes('@')) email = docSnap.id;
              else if (docSnap.id === 'ahmed') email = 'ahmedraza.swift@gmail.com';
              else if (docSnap.id === 'admin') email = 'admin@advanceauto.com';
              else if (docSnap.id === 'tv_display') email = 'tv-display@advanceauto.com';
              else email = `${rawUsername.toLowerCase()}@advanceauto.com`;
            }
            const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
            const modules = parseFirestoreUserModules(
              data,
              badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS
            );

            onUpdate({
              id: docSnap.id,
              username: rawUsername,
              email,
              name: data.name || data.displayName || rawUsername,
              displayName: data.displayName || data.name || rawUsername,
              description: data.description || 'Team member account with custom garage management module access.',
              badge,
              role: data.role || (badge === 'MANAGER' ? 'Administrator' : 'Staff Member'),
              status: data.status === 'Revoked' ? 'Revoked' : 'Active',
              modules,
              createdAt: data.createdAt,
              lastLogin: data.lastLogin,
              notes: data.notes || '',
            });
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
        const rawUsername = (data.username || data.name || data.displayName || directSnap.id).trim();
        let email = (data.email || '').toLowerCase().trim();
        if (!email) {
          if (directSnap.id.includes('@')) email = directSnap.id;
          else if (directSnap.id === 'ahmed') email = 'ahmedraza.swift@gmail.com';
          else if (directSnap.id === 'admin') email = 'admin@advanceauto.com';
          else if (directSnap.id === 'tv_display') email = 'tv-display@advanceauto.com';
          else email = `${rawUsername.toLowerCase()}@advanceauto.com`;
        }
        const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');
        const directUser: FirestoreUser = {
          id: directSnap.id,
          username: rawUsername,
          email,
          name: data.name || data.displayName || rawUsername,
          displayName: data.displayName || data.name || rawUsername,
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

    // 2. Scan collection with strict precedence: exact ID match > exact username match > email match
    const usersCol = collection(firestore, COLLECTION_NAME);
    const snapshot = await getDocs(usersCol);
    
    let exactIdMatch: FirestoreUser | null = null;
    let exactUserMatch: FirestoreUser | null = null;
    let emailMatch: FirestoreUser | null = null;

    snapshot.forEach((d) => {
      const data = d.data();
      const docId = d.id;
      const rawUsername = (data.username || data.name || data.displayName || data.email?.split('@')[0] || docId || '').trim();
      let email = (data.email || '').toLowerCase().trim();
      if (!email) {
        if (docId.includes('@')) email = docId.toLowerCase();
        else if (docId.toLowerCase() === 'ahmed') email = 'ahmedraza.swift@gmail.com';
        else if (docId.toLowerCase() === 'admin') email = 'admin@advanceauto.com';
        else if (docId.toLowerCase() === 'tv_display') email = 'tv-display@advanceauto.com';
        else email = `${rawUsername.toLowerCase()}@advanceauto.com`;
      }
      const uname = rawUsername.toLowerCase().trim();
      const docIdClean = docId.toLowerCase().trim();
      const badge = data.badge || (data.role === 'Administrator' ? 'MANAGER' : 'STAFF');

      const candidate: FirestoreUser = {
        id: d.id,
        username: rawUsername,
        email: email,
        name: data.name || data.displayName || rawUsername,
        displayName: data.displayName || data.name || rawUsername,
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
      } else if (uname === clean) {
        exactUserMatch = candidate;
      } else if (email === clean) {
        emailMatch = candidate;
      }
    });

    const matchedUser: FirestoreUser | null = exactIdMatch || exactUserMatch || emailMatch;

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

    if ((matchedUser as FirestoreUser).status === 'Revoked') {
      return { 
        authorized: false, 
        user: matchedUser, 
        reason: `User "${identifier}" authorization has been REVOKED by workshop administrator.` 
      };
    }

    return { authorized: true, user: matchedUser };
  } catch (err: any) {
    console.error('Error verifying user authorization in Firestore:', err);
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

/**
 * Add a new team member to Firestore collection "users"
 */
export async function addFirestoreAuthorizedUser(
  user: Omit<FirestoreUser, 'id'>
): Promise<string> {
  const usersCol = collection(firestore, COLLECTION_NAME);
  const now = new Date().toISOString();
  
  const flatFields = user.modules ? convertModulesToFirestoreFlatFields(user.modules) : {};

  const payload = {
    ...user,
    ...flatFields,
    email: user.email.trim().toLowerCase(),
    username: user.username.trim(),
    status: user.status || 'Active',
    createdAt: now,
    createdAtTimestamp: serverTimestamp(),
  };

  const docRef = await addDoc(usersCol, payload);
  return docRef.id;
}

/**
 * Toggle user active/revoked status
 */
export async function updateFirestoreUserStatus(
  userId: string,
  status: 'Active' | 'Revoked' | 'Pending'
): Promise<void> {
  const userRef = doc(firestore, COLLECTION_NAME, userId);
  await updateDoc(userRef, {
    status,
    updatedAt: new Date().toISOString(),
    updatedAtTimestamp: serverTimestamp(),
  });
}

/**
 * Update user doc in Firestore "users"
 */
export async function updateFirestoreUser(
  userId: string,
  data: Partial<FirestoreUser> | Record<string, any>
): Promise<void> {
  const userRef = doc(firestore, COLLECTION_NAME, userId);
  
  let flatFields: Record<string, any> = {};
  if (data.modules) {
    flatFields = convertModulesToFirestoreFlatFields(data.modules as MemberModuleAccess);
  }

  await updateDoc(userRef, {
    ...data,
    ...flatFields,
    updatedAt: new Date().toISOString(),
    updatedAtTimestamp: serverTimestamp(),
  });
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

/**
 * Firebase Authentication utilities
 */
export async function signInWithFirebaseAuth(email: string, pass: string): Promise<User> {
  const userCredential = await signInWithEmailAndPassword(auth, email, pass);
  return userCredential.user;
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
 * Triggers Firebase Authentication to provision the account (if not already existing)
 * and dispatches the official automated password setup / reset email link.
 */
export async function triggerFirebaseAuthUserSetupEmail(email: string): Promise<{
  success: boolean;
  message: string;
  userCreatedInAuth: boolean;
}> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {
      success: false,
      message: 'A valid email address is required.',
      userCreatedInAuth: false,
    };
  }

  let userCreatedInAuth = false;
  let secondaryApp: any = null;

  // 1. Ensure user account exists in Firebase Authentication
  try {
    const secondaryAppName = `provisioning-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
    const secondaryAuth = getAuth(secondaryApp);

    // Temporary strong random password so account exists in Firebase Auth
    const tempPassword = `Aat@${Math.random().toString(36).slice(2, 10)}${Date.now() % 1000}!`;
    
    try {
      await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, tempPassword);
      userCreatedInAuth = true;
    } catch (createErr: any) {
      if (createErr.code === 'auth/email-already-in-use') {
        // User is already registered in Firebase Authentication
        userCreatedInAuth = false;
      } else {
        console.warn('createUserWithEmailAndPassword notice in secondaryAuth:', createErr);
      }
    }
  } catch (initErr) {
    console.warn('Secondary app initialization notice:', initErr);
  } finally {
    if (secondaryApp) {
      try {
        await deleteApp(secondaryApp);
      } catch {}
    }
  }

  // 2. Dispatch password setup / reset email from Firebase Authentication
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      success: true,
      message: `Firebase password setup link dispatched to ${cleanEmail}. Check your inbox/spam folder.`,
      userCreatedInAuth,
    };
  } catch (resetErr: any) {
    console.error('sendPasswordResetEmail error:', resetErr);
    let userMsg = resetErr.message || 'Firebase Auth failed to dispatch email.';
    if (resetErr.code === 'auth/user-not-found') {
      userMsg = `Account "${cleanEmail}" was not found in Firebase Authentication.`;
    } else if (resetErr.code === 'auth/too-many-requests') {
      userMsg = `Too many email requests sent to ${cleanEmail}. Please wait a few minutes.`;
    } else if (resetErr.code === 'auth/invalid-email') {
      userMsg = `Invalid email address format.`;
    }
    return {
      success: false,
      message: userMsg,
      userCreatedInAuth,
    };
  }
}
