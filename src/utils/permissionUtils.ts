import { AuthUser } from '../types';
import { ActiveModule } from '../components/DashboardLayout';

/**
 * Checks whether the logged-in user is the built-in Master Administrator account (admin).
 */
export function isMasterAdmin(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  const username = (user.username || '').toLowerCase().trim();
  const email = (user.email || '').toLowerCase().trim();

  return username === 'admin' || email === 'admin@advanceauto.com';
}

/**
 * Checks whether a high-level module in the Portal Modules Grid is permitted for the user.
 * Permissions are strictly derived from the user's Firestore 'users' collection document.
 */
export function isModulePermitted(user: AuthUser | null | undefined, moduleId: ActiveModule): boolean {
  if (!user) return false;

  // Built-in master admin account has full unrestricted access
  if (isMasterAdmin(user)) return true;

  // Fallback for legacy manager records that have no explicit modules map yet
  if (!user.modules && (user.badge === 'MANAGER' || (user.role as string) === 'Administrator')) {
    return true;
  }

  const raw = user as any;
  const mods = user.modules;
  const perms = raw.permissions || {};

  // Helper to check boolean across mods, raw fields, and permissions map
  const checkPerm = (
    modBool: boolean | undefined, 
    ...keys: string[]
  ): boolean => {
    if (modBool !== undefined) return Boolean(modBool);
    for (const k of keys) {
      if (perms[k] !== undefined) return Boolean(perms[k]);
      if (raw[k] !== undefined) return Boolean(raw[k]);
    }
    return false;
  };

  // Strict enforcement directly from user's Firestore permissions
  switch (moduleId) {
    case 'search':
      return checkPerm(
        mods?.searchPortal?.enabled,
        'SEARCH_PORTAL',
        'search_portal',
        'searchPortal'
      );
    case 'appointments':
      return checkPerm(
        mods?.appointmentDesk?.enabled,
        'APPOINTMENTS',
        'appointments',
        'appointmentDesk',
        'appointment_desk'
      );
    case 'traffic':
      return checkPerm(
        mods?.garageTrafficStatus,
        'GARAGE_TRAFFIC',
        'garage_traffic',
        'garageTraffic',
        'garageTrafficStatus'
      );
    case 'queue':
      return checkPerm(
        mods?.serviceQueueManager,
        'SERVICE_QUEUE',
        'service_queue',
        'serviceQueue',
        'serviceQueueManager'
      );
    case 'performance':
      return checkPerm(
        mods?.performanceInsights,
        'MONTHLY_PERFORMANCE',
        'monthly_performance',
        'performance',
        'performanceInsights'
      );
    case 'staff':
      return checkPerm(
        mods?.staffManagement,
        'STAFF_MANAGEMENT',
        'staff_management',
        'staff',
        'staffManagement'
      );
    case 'access':
      return checkPerm(
        mods?.accessControlSettings,
        'ACCESS_CONTROL',
        'ACCESS_CONTROL_SETTINGS',
        'access_control',
        'accessControl',
        'accessControlSettings'
      );
    default:
      return false;
  }
}

export type SearchSubmoduleKey = 
  | 'oil_change' 
  | 'without_parts' 
  | 'with_parts' 
  | 'tyre' 
  | 'photos' 
  | 'visit_history';

/**
 * Checks whether a granular sub-tab inside Search Portal is permitted for the user.
 */
export function isSearchSubmodulePermitted(
  user: AuthUser | null | undefined, 
  tabId: SearchSubmoduleKey
): boolean {
  if (!user) return false;
  if (isMasterAdmin(user)) return true;

  const searchMod = user.modules?.searchPortal;
  if (!searchMod || !searchMod.enabled) return false;

  const granular = searchMod.granular;
  if (!granular) return false;

  switch (tabId) {
    case 'oil_change':
      return Boolean(granular.oilChangeHistory);
    case 'without_parts':
      return Boolean(granular.servicesWithoutParts);
    case 'with_parts':
      return Boolean(granular.servicesWithParts);
    case 'tyre':
      return Boolean(granular.tyreChangeHistory);
    case 'photos':
      return Boolean(granular.photosInspections);
    case 'visit_history':
      return Boolean(granular.completeVisitHistory);
    default:
      return false;
  }
}

export type AppointmentSubmoduleKey = 'confirmed' | 'manage' | 'released';

/**
 * Checks whether an appointment submodule/action is permitted for the user.
 */
export function isAppointmentSubmodulePermitted(
  user: AuthUser | null | undefined,
  subKey: AppointmentSubmoduleKey
): boolean {
  if (!user) return false;
  if (isMasterAdmin(user)) return true;

  const apptMod = user.modules?.appointmentDesk;
  if (!apptMod || !apptMod.enabled) return false;

  const granular = apptMod.granular;
  if (!granular) return false;

  switch (subKey) {
    case 'confirmed':
      return Boolean(granular.confirmedAppointments);
    case 'manage':
      return Boolean(granular.manageAppointments);
    case 'released':
      return Boolean(granular.confirmedAppointments || granular.manageAppointments);
    default:
      return false;
  }
}
