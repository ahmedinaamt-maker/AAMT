import React, { useState, useEffect, useMemo } from 'react';
import { 
  UserPlus, 
  RefreshCw, 
  ChevronDown, 
  ChevronUp, 
  User, 
  Mail, 
  Info, 
  Search, 
  Calendar, 
  List, 
  Gauge, 
  Star, 
  Users, 
  Lock, 
  Check, 
  X, 
  Trash2, 
  CheckCircle2, 
  AlertCircle,
  Home,
  LogOut,
  Sliders,
  ShieldAlert,
  ShieldCheck,
  Filter,
  Eye,
  EyeOff
} from 'lucide-react';
import { 
  FirestoreUser, 
  MemberModuleAccess,
  DEFAULT_ALL_MODULES_ACCESS,
  DEFAULT_STAFF_MODULES_ACCESS,
  DEFAULT_TV_MODULES_ACCESS,
  subscribeToFirestoreUsers, 
  addFirestoreAuthorizedUser, 
  updateFirestoreUserStatus, 
  updateFirestoreUser, 
  deleteFirestoreUser, 
  sendFirebaseAuthPasswordReset,
  triggerFirebaseAuthUserSetupEmail,
  provisionFirebaseAuthUserAccount,
  syncLegacyFirestoreUserToAuth,
  getCurrentFirebaseAuthUser,
  subscribeToFirebaseAuth
} from '../../services/firebaseAuthUserService';
import { User as FirebaseUser } from 'firebase/auth';


interface AccessControlProps {
  auditLogs?: any[];
  onTriggerSync?: () => void;
}

export const AccessControl: React.FC<AccessControlProps> = () => {
  // Firestore collection "users" state
  const [users, setUsers] = useState<FirestoreUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Search & Role Filter for Desktop Horizontal Toolbar
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'ACTIVE' | 'MANAGER' | 'STAFF' | 'TV' | 'REVOKED'>('ALL');

  // Firebase Auth user
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(getCurrentFirebaseAuthUser());

  // Add New Team Member modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [formUsername, setFormUsername] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [formDescription, setFormDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [moduleAccess, setModuleAccess] = useState<MemberModuleAccess>(DEFAULT_STAFF_MODULES_ACCESS);

  // Edit Team Member modal state
  const [editingMember, setEditingMember] = useState<FirestoreUser | null>(null);
  const [editModuleAccess, setEditModuleAccess] = useState<MemberModuleAccess>(DEFAULT_ALL_MODULES_ACCESS);
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [updating, setUpdating] = useState(false);

  // Delete User Confirmation Modal state (avoids window.confirm which fails in iframes)
  const [confirmDeleteMember, setConfirmDeleteMember] = useState<FirestoreUser | null>(null);
  const [isDeletingMember, setIsDeletingMember] = useState(false);

  // Subscribe to Firestore users collection
  useEffect(() => {
    setLoading(true);
    const unsubscribe = subscribeToFirestoreUsers(
      (loadedUsers) => {
        setUsers(loadedUsers);
        setLoading(false);
      },
      (err) => {
        console.error('Firestore users error:', err);
        setLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, []);

  // Subscribe to Firebase Auth
  useEffect(() => {
    const unsubAuth = subscribeToFirebaseAuth((fbUser) => {
      setFirebaseUser(fbUser);
    });
    return () => {
      unsubAuth();
    };
  }, []);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Helper to determine if an account is a built-in protected profile (admin / TV display)
  const isBuiltInProfile = (member: FirestoreUser) => {
    const u = (member.username || '').toLowerCase().trim();
    const b = (member.badge || '').toUpperCase().trim();
    const e = (member.email || '').toLowerCase().trim();
    return (
      u === 'admin' || 
      u === 'waiting area tv display' || 
      b === 'TV ONLY' || 
      b === 'MANAGER' ||
      e === 'admin@advanceauto.com' ||
      e === 'tv-display@advanceauto.com'
    );
  };

  // Toggle card accordion
  const handleToggleCard = (id: string) => {
    setExpandedCardId((prev) => (prev === id ? null : id));
  };

  // Manual Refresh
  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => {
      setIsRefreshing(false);
      showToast('Synced with Firestore "users" collection');
    }, 600);
  };

  // Quick inline update for a member's module access
  const handleInlineModuleUpdate = async (member: FirestoreUser, updatedModules: MemberModuleAccess) => {
    if (isBuiltInProfile(member)) return;

    // Optimistically update local state
    setUsers((prev) =>
      prev.map((u) => (u.id === member.id ? { ...u, modules: updatedModules } : u))
    );

    try {
      await updateFirestoreUser(member.id, { modules: updatedModules });
      showToast(`Module permissions updated for ${member.username}`);
    } catch (err: any) {
      console.error('Failed to update modules in Firestore:', err);
      showToast(`Update error: ${err.message}`, 'error');
    }
  };

  // Force logout for a new team member
  const handleForceLogout = async (member: FirestoreUser) => {
    if (isBuiltInProfile(member)) return;

    const nextStatus = member.status === 'Active' ? 'Revoked' : 'Active';
    try {
      await updateFirestoreUserStatus(member.id, nextStatus);
      if (nextStatus === 'Revoked') {
        showToast(`User "${member.username}" forced to logout. Access has been revoked.`);
      } else {
        showToast(`User "${member.username}" access has been restored.`);
      }
    } catch (err: any) {
      showToast(`Failed to update status: ${err.message}`, 'error');
    }
  };

  // Trigger custom in-app Delete Confirmation Modal
  const handleDeleteClick = (member: FirestoreUser) => {
    if (isBuiltInProfile(member)) return;
    setConfirmDeleteMember(member);
  };

  // Confirm and permanently delete user from Firestore and app
  const handleConfirmDelete = async () => {
    if (!confirmDeleteMember) return;
    const target = confirmDeleteMember;
    setIsDeletingMember(true);

    // 1. Immediately remove from local state
    setUsers((prev) => prev.filter((u) => u.id !== target.id && u.username !== target.username));
    if (expandedCardId === target.id) {
      setExpandedCardId(null);
    }

    try {
      // 2. Permanently delete from Firestore collection "users"
      await deleteFirestoreUser(target.id, target.username, target.email);
      showToast(`User "${target.username}" successfully deleted from Firestore.`);
      setConfirmDeleteMember(null);
    } catch (err: any) {
      console.error('Failed to delete member from Firestore:', err);
      showToast(`Failed to delete user: ${err.message || 'Firestore error'}`, 'error');
    } finally {
      setIsDeletingMember(false);
    }
  };

  // Open Edit Modal for a newly added member
  const handleOpenEditModal = (member: FirestoreUser) => {
    if (isBuiltInProfile(member)) return;
    setEditingMember(member);
    setEditUsername(member.username || '');
    setEditEmail(member.email || '');
    setEditDescription(member.description || '');
    setEditModuleAccess(member.modules || DEFAULT_ALL_MODULES_ACCESS);
  };

  // Submit Edit Modal Changes
  const handleSaveEditMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;

    setUpdating(true);
    try {
      await updateFirestoreUser(editingMember.id, {
        username: editUsername.trim() || editingMember.username,
        name: editUsername.trim() || editingMember.username,
        displayName: editUsername.trim() || editingMember.username,
        email: editEmail.trim().toLowerCase() || editingMember.email,
        description: editDescription.trim() || editingMember.description,
        modules: editModuleAccess,
      });

      showToast(`Permissions and profile updated for "${editUsername.trim()}"`);
      setEditingMember(null);
    } catch (err: any) {
      console.error('Error saving member edits:', err);
      showToast(err.message || 'Failed to update Firestore', 'error');
    } finally {
      setUpdating(false);
    }
  };

  // Add New Member Submit
  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = formUsername.trim();
    const cleanEmail = formEmail.trim().toLowerCase();
    const cleanPassword = formPassword.trim();

    if (!cleanUsername) {
      showToast('Please enter a username', 'error');
      return;
    }
    if (!cleanEmail) {
      showToast('Please enter an email address', 'error');
      return;
    }
    if (cleanPassword && cleanPassword.length < 6) {
      showToast('Initial password must be at least 6 characters long', 'error');
      return;
    }
    if (!cleanPassword && cleanEmail.endsWith('@advanceauto.com')) {
      showToast('Internal @advanceauto.com addresses require an Initial Password (6+ chars) since they have no email inbox for setup links.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const generatedDesc = formDescription.trim() || 
        'Team member account with customized garage management module access.';

      await addFirestoreAuthorizedUser({
        username: cleanUsername,
        email: cleanEmail,
        name: cleanUsername,
        displayName: cleanUsername,
        description: generatedDesc,
        badge: 'STAFF',
        status: 'Active',
        modules: moduleAccess,
      });

      // Provision Firebase Auth account with initial password (or dispatch setup link)
      const authRes = await provisionFirebaseAuthUserAccount(cleanEmail, cleanPassword || undefined);

      if (authRes.success) {
        showToast(
          cleanPassword
            ? `Team member "${cleanUsername}" added and ready to log in immediately.`
            : `Team member "${cleanUsername}" added. Setup email sent to ${cleanEmail}.`
        );
      } else {
        showToast(`Saved to Firestore, notice: ${authRes.message}`, 'error');
      }

      setShowAddModal(false);
      setFormUsername('');
      setFormEmail('');
      setFormPassword('');
      setShowFormPassword(false);
      setFormDescription('');
      setModuleAccess(DEFAULT_STAFF_MODULES_ACCESS);
    } catch (err: any) {
      console.error('Error adding team member:', err);
      showToast(err.message || 'Failed to save to Firestore', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Re-trigger Firebase Auth setup email for an existing member
  const handleSendSetupEmail = async (email: string) => {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (cleanEmail.endsWith('@advanceauto.com')) {
      showToast(`"${cleanEmail}" is an internal domain without an email inbox. Edit the member to a real email address to receive reset links, or recreate the account with an Initial Password.`, 'error');
      return;
    }
    setIsRefreshing(true);
    try {
      const res = await triggerFirebaseAuthUserSetupEmail(cleanEmail);
      if (res.success) {
        showToast(res.message);
      } else {
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to dispatch email', 'error');
    } finally {
      setIsRefreshing(false);
    }
  };

  // Provision Firebase Auth account from an existing legacy/Android Firestore password field
  const handleSyncLegacyAuth = async (member: FirestoreUser) => {
    setIsRefreshing(true);
    try {
      const res = await syncLegacyFirestoreUserToAuth(member.id, member.email);
      if (res.success) {
        showToast(`"${member.username}" synced to Firebase Auth and ready for web login.`);
      } else {
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to sync account', 'error');
    } finally {
      setIsRefreshing(false);
    }
  };

  const activeCount = useMemo(() => users.filter((u) => u.status === 'Active').length, [users]);
  const managerCount = useMemo(() => users.filter((u) => u.badge === 'MANAGER' || u.role === 'Administrator').length, [users]);
  const staffCount = useMemo(() => users.filter((u) => u.badge === 'STAFF').length, [users]);
  const tvCount = useMemo(() => users.filter((u) => u.badge === 'TV ONLY' || u.username?.toLowerCase().includes('tv')).length, [users]);
  const revokedCount = useMemo(() => users.filter((u) => u.status === 'Revoked').length, [users]);

  const countActiveModules = (modules?: MemberModuleAccess) => {
    if (!modules) return 0;
    let count = 0;
    if (modules.searchPortal?.enabled) count++;
    if (modules.appointmentDesk?.enabled) count++;
    if (modules.serviceQueueManager) count++;
    if (modules.garageTrafficStatus) count++;
    if (modules.performanceInsights) count++;
    if (modules.staffManagement) count++;
    if (modules.accessControlSettings) count++;
    return count;
  };

  const filteredUsers = useMemo(() => {
    return users.filter((member) => {
      const q = searchQuery.toLowerCase().trim();
      if (q) {
        const matchName = member.username?.toLowerCase().includes(q);
        const matchEmail = member.email?.toLowerCase().includes(q);
        const matchDesc = member.description?.toLowerCase().includes(q);
        const matchBadge = member.badge?.toLowerCase().includes(q);
        if (!matchName && !matchEmail && !matchDesc && !matchBadge) return false;
      }
      if (roleFilter === 'ACTIVE') return member.status === 'Active';
      if (roleFilter === 'REVOKED') return member.status === 'Revoked';
      if (roleFilter === 'MANAGER') return member.badge === 'MANAGER' || member.role === 'Administrator';
      if (roleFilter === 'STAFF') return member.badge === 'STAFF';
      if (roleFilter === 'TV') return member.badge === 'TV ONLY' || member.username?.toLowerCase().includes('tv');
      return true;
    });
  }, [users, searchQuery, roleFilter]);


  // Render Module Access Control Section (reusable for Add, Edit, and in-card view)
  const renderModuleAccessControls = (
    currentAccess: MemberModuleAccess,
    onChange: (next: MemberModuleAccess) => void,
    readOnly: boolean = false
  ) => {
    return (
      <div className="space-y-3">
        {/* Header row with SELECT ALL / CLEAR ALL */}
        {!readOnly && (
          <div className="flex items-center justify-between pb-1">
            <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#1ea74d]">
              MODULE ACCESS CONTROL
            </h4>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() =>
                  onChange({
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
                  })
                }
                className="text-[#1ea74d] font-bold hover:underline cursor-pointer"
              >
                SELECT ALL
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange({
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
                    serviceQueueManager: false,
                    garageTrafficStatus: false,
                    performanceInsights: false,
                    staffManagement: false,
                    accessControlSettings: false,
                  })
                }
                className="text-rose-600 font-bold hover:underline cursor-pointer"
              >
                CLEAR ALL
              </button>
            </div>
          </div>
        )}

        {/* 3-Column Horizontal Grid for Laptop / Desktop Displays */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {/* 1. Search Portal Card */}
        <div className={`border rounded-2xl p-4 bg-white space-y-3 ${
          currentAccess.searchPortal.enabled ? 'border-sky-300 shadow-xs' : 'border-neutral-200'
        }`}>
          <div className="flex items-center justify-between">
            <div className="flex items-start gap-2.5 pr-2">
              <Search className={`w-4 h-4 shrink-0 mt-0.5 ${currentAccess.searchPortal.enabled ? 'text-sky-500' : 'text-neutral-400'}`} />
              <div>
                <h5 className="text-xs sm:text-sm font-bold text-neutral-900 leading-snug">
                  Search Portal
                </h5>
                <p className="text-[11px] text-neutral-500">
                  Master access to search customer bike database
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                !readOnly &&
                onChange({
                  ...currentAccess,
                  searchPortal: {
                    ...currentAccess.searchPortal,
                    enabled: !currentAccess.searchPortal.enabled,
                  },
                })
              }
              className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out shrink-0 ${
                readOnly ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              } ${currentAccess.searchPortal.enabled ? 'bg-[#3b82f6]' : 'bg-neutral-300'}`}
            >
              <div
                className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                  currentAccess.searchPortal.enabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {currentAccess.searchPortal.enabled && (
            <div className="pt-2 border-t border-sky-100 space-y-3">
              <h6 className="text-[10px] font-black uppercase tracking-wider text-sky-600">
                GRANULAR SEARCH PORTAL ACCESS
              </h6>

              <div className="space-y-3">
                {[
                  { key: 'oilChangeHistory', title: 'Oil Change History', sub: 'View engine oil service logs' },
                  { key: 'servicesWithoutParts', title: 'Services Without Parts', sub: 'View general labor & check records' },
                  { key: 'servicesWithParts', title: 'Services With Parts', sub: 'View replaced parts & exported reports' },
                  { key: 'tyreChangeHistory', title: 'Tyre Change History', sub: 'View tyre installation history' },
                  { key: 'photosInspections', title: 'Photos & Inspections', sub: 'View customer inspection photo groups' },
                  { key: 'completeVisitHistory', title: 'Complete Visit History', sub: 'View total queue & archive visits' },
                ].map((item) => {
                  const isChecked = (currentAccess.searchPortal.granular as any)[item.key];
                  return (
                    <div
                      key={item.key}
                      onClick={() => {
                        if (readOnly) return;
                        onChange({
                          ...currentAccess,
                          searchPortal: {
                            ...currentAccess.searchPortal,
                            granular: {
                              ...currentAccess.searchPortal.granular,
                              [item.key]: !isChecked,
                            },
                          },
                        });
                      }}
                      className={`flex items-center justify-between select-none ${
                        readOnly ? 'cursor-default' : 'cursor-pointer'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold text-neutral-900">{item.title}</div>
                        <div className="text-[11px] text-neutral-500">{item.sub}</div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded flex items-center justify-center transition-colors ${
                          isChecked ? 'bg-[#1ea74d] text-white' : 'border-2 border-neutral-300'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 2. Appointment Desk Card */}
        <div className={`border rounded-2xl p-4 bg-white space-y-3 ${
          currentAccess.appointmentDesk.enabled ? 'border-emerald-300 shadow-xs' : 'border-neutral-200'
        }`}>
          <div className="flex items-center justify-between">
            <div className="flex items-start gap-2.5 pr-2">
              <Calendar className={`w-4 h-4 shrink-0 mt-0.5 ${currentAccess.appointmentDesk.enabled ? 'text-[#1ea74d]' : 'text-neutral-400'}`} />
              <div>
                <h5 className="text-xs sm:text-sm font-bold text-neutral-900 leading-snug">
                  Appointment Desk
                </h5>
                <p className="text-[11px] text-neutral-500">
                  Master access to rider bookings &amp; scheduling
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                !readOnly &&
                onChange({
                  ...currentAccess,
                  appointmentDesk: {
                    ...currentAccess.appointmentDesk,
                    enabled: !currentAccess.appointmentDesk.enabled,
                  },
                })
              }
              className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out shrink-0 ${
                readOnly ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              } ${currentAccess.appointmentDesk.enabled ? 'bg-[#1ea74d]' : 'bg-neutral-300'}`}
            >
              <div
                className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                  currentAccess.appointmentDesk.enabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {currentAccess.appointmentDesk.enabled && (
            <div className="pt-2 border-t border-emerald-100 space-y-3">
              <h6 className="text-[10px] font-black uppercase tracking-wider text-[#1ea74d]">
                GRANULAR APPOINTMENT ACCESS
              </h6>

              <div className="space-y-3">
                {[
                  { key: 'confirmedAppointments', title: 'Confirmed Appointments', sub: 'View active & scheduled confirmed bookings' },
                  { key: 'manageAppointments', title: 'Manage Appointments', sub: 'Configure time slots, max caps & schedule controls' },
                ].map((item) => {
                  const isChecked = (currentAccess.appointmentDesk.granular as any)[item.key];
                  return (
                    <div
                      key={item.key}
                      onClick={() => {
                        if (readOnly) return;
                        onChange({
                          ...currentAccess,
                          appointmentDesk: {
                            ...currentAccess.appointmentDesk,
                            granular: {
                              ...currentAccess.appointmentDesk.granular,
                              [item.key]: !isChecked,
                            },
                          },
                        });
                      }}
                      className={`flex items-center justify-between select-none ${
                        readOnly ? 'cursor-default' : 'cursor-pointer'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold text-neutral-900">{item.title}</div>
                        <div className="text-[11px] text-neutral-500">{item.sub}</div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded flex items-center justify-center transition-colors ${
                          isChecked ? 'bg-[#1ea74d] text-white' : 'border-2 border-neutral-300'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 3. Other Core Operations */}
        <div className="border border-neutral-200 rounded-2xl p-4 bg-white space-y-4">
          <h6 className="text-[10px] font-black uppercase tracking-wider text-neutral-600">
            OTHER CORE OPERATIONS
          </h6>

          <div className="space-y-4">
            {[
              {
                id: 'serviceQueueManager',
                icon: List,
                title: 'Service Queue Manager',
                sub: 'Live garage service queue and bay assignments',
                activeColor: 'text-emerald-600',
              },
              {
                id: 'garageTrafficStatus',
                icon: Gauge,
                title: 'Garage Traffic Status',
                sub: 'Current bay capacity and garage activity status',
                activeColor: 'text-emerald-600',
              },
              {
                id: 'performanceInsights',
                icon: Star,
                title: 'Performance Insights',
                sub: 'Monthly analytics, revenue metrics and staff KPI charts',
                activeColor: 'text-neutral-500',
              },
              {
                id: 'staffManagement',
                icon: Users,
                title: 'Staff Management',
                sub: 'Technician rosters, shift assignments and friday notes',
                activeColor: 'text-neutral-500',
              },
              {
                id: 'accessControlSettings',
                icon: Lock,
                title: 'Access Control Settings',
                sub: 'Admin privilege to manage team accounts & permissions',
                activeColor: 'text-neutral-500',
              },
            ].map((op) => {
              const isEnabled = (currentAccess as any)[op.id];
              const IconComp = op.icon;
              return (
                <div key={op.id} className="flex items-center justify-between">
                  <div className="flex items-start gap-2.5 pr-2">
                    <IconComp className={`w-4 h-4 shrink-0 mt-0.5 ${isEnabled ? 'text-emerald-600' : 'text-neutral-400'}`} />
                    <div>
                      <div className="text-xs font-bold text-neutral-900">{op.title}</div>
                      <div className="text-[11px] text-neutral-500">{op.sub}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      !readOnly &&
                      onChange({
                        ...currentAccess,
                        [op.id]: !isEnabled,
                      })
                    }
                    className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out shrink-0 ${
                      readOnly ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                    } ${isEnabled ? 'bg-[#1ea74d]' : 'bg-neutral-300'}`}
                  >
                    <div
                      className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                        isEnabled ? 'translate-x-6' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full space-y-6">
      {/* 1. Advance Auto Signature Green Top Dashboard Header */}
      <div className="bg-gradient-to-r from-[#1ea74d] via-[#199443] to-[#147a37] border border-emerald-400/40 rounded-2xl p-5 sm:p-6 shadow-lg shadow-emerald-950/15 text-white space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white shadow-inner shrink-0">
              <Home className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-md shadow-xs">
                  ADVANCE AUTO
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">Access Control Settings</h2>
              </div>
              <p className="text-xs sm:text-sm text-emerald-100/90 mt-1">
                Manage team access accounts, login credentials, and granular module permissions
              </p>
            </div>
          </div>

          {/* Header Action Buttons & Live Sync */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/20 border border-white/15 text-[11px] font-mono text-emerald-200">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Realtime Database &bull; Live Sync</span>
            </div>

            <button
              onClick={handleRefresh}
              title="Refresh from Firestore"
              className="px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer backdrop-blur-xs active:scale-95 shadow-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || loading ? 'animate-spin' : ''}`} />
              <span>Sync Firestore</span>
            </button>

            <button
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2.5 bg-white text-[#1ea74d] hover:bg-emerald-50 active:scale-95 font-black text-xs rounded-xl transition-all shadow-md flex items-center gap-2 cursor-pointer"
            >
              <UserPlus className="w-4 h-4 stroke-[2.5]" />
              <span>Add New Member</span>
            </button>
          </div>
        </div>
      </div>

      {/* Toast Alert */}
      {toastMessage && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-2 shadow-xs transition-all ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toastMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-medium">{toastMessage.text}</span>
          </div>
          <button onClick={() => setToastMessage(null)} className="cursor-pointer text-neutral-400 hover:text-neutral-700 p-1">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Horizontal KPI Metric Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 shadow-2xs hover:shadow-xs transition-shadow">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500">Total Accounts</span>
            <span className="w-7 h-7 rounded-lg bg-neutral-100 flex items-center justify-center text-neutral-700">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-neutral-900">{users.length}</span>
            <span className="text-xs text-neutral-400 font-medium">registered</span>
          </div>
        </div>

        <div className="bg-white border border-emerald-200/80 rounded-2xl p-4 shadow-2xs hover:shadow-xs transition-shadow">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d]">Active Authorized</span>
            <span className="w-7 h-7 rounded-lg bg-emerald-50 text-[#1ea74d] flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#1ea74d]">{activeCount}</span>
            <span className="text-xs text-emerald-600/80 font-medium">active logins</span>
          </div>
        </div>

        <div className="bg-white border border-blue-200/80 rounded-2xl p-4 shadow-2xs hover:shadow-xs transition-shadow">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-blue-600">Managers &amp; Admins</span>
            <span className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-blue-700">{managerCount}</span>
            <span className="text-xs text-blue-600/80 font-medium">supervisors</span>
          </div>
        </div>

        <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 shadow-2xs hover:shadow-xs transition-shadow">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500">Staff &amp; TV Displays</span>
            <span className="w-7 h-7 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center">
              <User className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-neutral-800">{staffCount + tvCount}</span>
            <span className="text-xs text-neutral-400 font-medium">{revokedCount > 0 ? `(${revokedCount} revoked)` : 'accounts'}</span>
          </div>
        </div>
      </div>

      {/* Control & Filter Toolbar (Search + Filter Pills) */}
      <div className="bg-white border border-neutral-200/90 rounded-2xl p-3.5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Search Input */}
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search account by username, email, or badge..."
            className="w-full pl-9 pr-8 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-medium text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-[#1ea74d] focus:bg-white transition-colors"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          {[
            { id: 'ALL', label: `All (${users.length})` },
            { id: 'ACTIVE', label: `Active (${activeCount})` },
            { id: 'MANAGER', label: `Managers (${managerCount})` },
            { id: 'STAFF', label: `Staff (${staffCount})` },
            { id: 'TV', label: `TV (${tvCount})` },
            ...(revokedCount > 0 ? [{ id: 'REVOKED', label: `Revoked (${revokedCount})` }] : []),
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setRoleFilter(tab.id as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                roleFilter === tab.id
                  ? 'bg-[#1ea74d] text-white shadow-xs'
                  : 'bg-neutral-100 hover:bg-neutral-200/80 text-neutral-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Account Cards Responsive Multi-Column Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
        {filteredUsers.length === 0 ? (
          <div className="col-span-full bg-white border border-dashed border-neutral-300 rounded-2xl p-10 text-center text-neutral-500 space-y-2">
            <User className="w-9 h-9 mx-auto text-neutral-400" />
            <p className="text-sm font-bold text-neutral-700">No matching team accounts found</p>
            <p className="text-xs text-neutral-400">Try adjusting your search query or role filter</p>
            <button
              onClick={() => { setSearchQuery(''); setRoleFilter('ALL'); }}
              className="mt-2 px-3 py-1.5 text-xs font-bold text-[#1ea74d] hover:underline cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          filteredUsers.map((member) => {
            const isExpanded = expandedCardId === member.id;
            const isBuiltIn = isBuiltInProfile(member);
            const badge = member.badge || (member.role === 'Administrator' ? 'MANAGER' : 'STAFF');
            const activeModCount = countActiveModules(member.modules);

            return (
              <div
                key={member.id}
                className={`bg-white border rounded-2xl transition-all shadow-xs overflow-hidden ${
                  isExpanded
                    ? 'col-span-1 md:col-span-2 lg:col-span-3 border-emerald-400 ring-2 ring-emerald-500/20 shadow-md'
                    : 'border-neutral-200/90 hover:border-neutral-300 hover:shadow-sm'
                }`}
              >
                {/* Card Header clickable */}
                <div
                  onClick={() => handleToggleCard(member.id)}
                  className="p-5 cursor-pointer select-none space-y-3"
                >
                  {/* Top Row: User Avatar, Username, Status Dot and Chevron */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-sm shrink-0 ${
                        badge === 'MANAGER'
                          ? 'bg-emerald-100 text-emerald-800'
                          : badge === 'TV ONLY'
                          ? 'bg-sky-100 text-sky-800'
                          : 'bg-neutral-100 text-neutral-700'
                      }`}>
                        {member.username ? member.username[0].toUpperCase() : 'U'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm sm:text-base font-bold text-neutral-900 tracking-tight truncate">
                            {member.username}
                          </h4>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              member.status === 'Active' ? 'bg-[#1ea74d]' : 'bg-rose-500'
                            }`}
                            title={member.status}
                          />
                        </div>
                        <p className="text-[11px] text-neutral-400 font-mono truncate">
                          {member.email}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {/* Badge pill */}
                      {badge === 'MANAGER' ? (
                        <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200/80 rounded-md text-[10px] font-extrabold tracking-wider uppercase">
                          MANAGER
                        </span>
                      ) : badge === 'TV ONLY' ? (
                        <span className="px-2.5 py-1 bg-sky-50 text-sky-600 border border-sky-200/80 rounded-md text-[10px] font-extrabold tracking-wider uppercase">
                          TV ONLY
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 bg-neutral-100 text-neutral-700 border border-neutral-200 rounded-md text-[10px] font-extrabold tracking-wider uppercase">
                          {badge}
                        </span>
                      )}

                      <div className="text-neutral-400 hover:text-neutral-900 transition-colors p-1">
                        {isExpanded ? (
                          <ChevronUp className="w-5 h-5 stroke-[2.2]" />
                        ) : (
                          <ChevronDown className="w-5 h-5 stroke-[2.2]" />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Description */}
                  {member.description && (
                    <p className="text-xs text-neutral-500 leading-relaxed line-clamp-2">
                      {member.description}
                    </p>
                  )}

                  {/* Active Privileges Summary Row */}
                  <div className="flex items-center justify-between pt-2 border-t border-neutral-100 text-xs text-neutral-500">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-semibold text-neutral-600">
                        {activeModCount} of 7 modules
                      </span>
                      {member.status === 'Revoked' && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-600 border border-rose-200">
                          REVOKED
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[#1ea74d] font-bold hover:underline">
                      {isExpanded ? 'Collapse' : 'Configure'} &rarr;
                    </span>
                  </div>
                </div>

                {/* Expanded Card Details (Takes Full Desktop Width) */}
                {isExpanded && (
                  <div className="px-5 pb-5 pt-4 border-t border-neutral-100 bg-neutral-50/50 space-y-4 text-xs">
                    {/* CASE 1: Built-in System Profiles (admin & TV) */}
                    {isBuiltIn ? (
                      <div className="space-y-3">
                        <div className="p-3 bg-neutral-100/70 border border-neutral-200 rounded-xl text-neutral-600 text-xs flex items-center gap-2">
                          <Lock className="w-4 h-4 text-neutral-400 shrink-0" />
                          <span>System default profile with protected permissions. Access cannot be revoked or modified.</span>
                        </div>

                        {/* Display Read-only Module Overview in 6-column horizontal grid on laptops */}
                        <div>
                          <h5 className="font-bold text-neutral-700 mb-2 uppercase text-[10px] tracking-wider">
                            Active Module Privileges
                          </h5>
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                            {[
                              { name: 'Search Portal', enabled: member.modules?.searchPortal?.enabled, icon: Search },
                              { name: 'Appointment Desk', enabled: member.modules?.appointmentDesk?.enabled, icon: Calendar },
                              { name: 'Service Queue Manager', enabled: member.modules?.serviceQueueManager, icon: List },
                              { name: 'Garage Traffic Status', enabled: member.modules?.garageTrafficStatus, icon: Gauge },
                              { name: 'Performance Insights', enabled: member.modules?.performanceInsights, icon: Star },
                              { name: 'Staff Management', enabled: member.modules?.staffManagement, icon: Users },
                            ].map((item, idx) => {
                              const IconC = item.icon;
                              return (
                                <div
                                  key={idx}
                                  className={`p-2.5 rounded-xl border flex items-center justify-between ${
                                    item.enabled
                                      ? 'bg-white border-emerald-200 text-emerald-900 font-semibold shadow-2xs'
                                      : 'bg-neutral-100/60 border-neutral-200 text-neutral-400'
                                  }`}
                                >
                                  <div className="flex items-center gap-1.5 truncate">
                                    <IconC className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate text-[11px]">{item.name}</span>
                                  </div>
                                  {item.enabled ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  ) : (
                                    <span className="text-[10px] shrink-0">Off</span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* CASE 2: Newly Added Team Member Profile (Full control, editable modules, Force logout, Delete user) */
                      <div className="space-y-4">
                        {/* Top Action Buttons: Force logout, Edit Access, Delete user */}
                        <div className="flex items-center justify-between pb-3 border-b border-neutral-200/80 flex-wrap gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            {/* Force Logout Button */}
                            <button
                              type="button"
                              onClick={() => handleForceLogout(member)}
                              className={`px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer border ${
                                member.status === 'Active'
                                  ? 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800'
                                  : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-[#1ea74d]'
                              }`}
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>{member.status === 'Active' ? 'Force logout' : 'Restore Login Access'}</span>
                            </button>

                            {/* Edit Full Profile & Access Modal */}
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(member)}
                              className="px-3.5 py-2 bg-white hover:bg-neutral-50 border border-neutral-200 text-neutral-700 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Sliders className="w-3.5 h-3.5 text-[#1ea74d]" />
                              <span>Edit in Dialog</span>
                            </button>

                            {/* Send / Resend Setup Email */}
                            <button
                              type="button"
                              onClick={() => handleSendSetupEmail(member.email)}
                              className="px-3.5 py-2 bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Mail className="w-3.5 h-3.5 text-sky-600" />
                              <span>Send Reset / Setup Email</span>
                            </button>

                            {/* Sync Legacy / Android Firestore Credential to Firebase Auth */}
                            {member.hasLegacyPassword && (
                              <button
                                type="button"
                                onClick={() => handleSyncLegacyAuth(member)}
                                className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <ShieldCheck className="w-3.5 h-3.5 text-[#1ea74d]" />
                                <span>Sync Web Login</span>
                              </button>
                            )}
                          </div>

                          {/* Delete User Button */}
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(member)}
                            className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete user</span>
                          </button>
                        </div>

                        {/* Login Credentials Summary */}
                        <div className="p-3 rounded-xl bg-white border border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-neutral-600">
                            <span>
                              Sign-in Username: <strong className="text-neutral-900 font-mono">{member.username}</strong>
                            </span>
                            <span>
                              Auth Email: <strong className="text-neutral-900 font-mono">{member.email}</strong>
                            </span>
                          </div>
                          <span className="text-neutral-400">
                            Accepts either Username or Auth Email at login
                          </span>
                        </div>

                        {/* Live Editable Module Controls (3 Columns on Large Screens) */}
                        <div>
                          <div className="flex items-center justify-between mb-2.5">
                            <h5 className="font-bold text-neutral-800 text-xs">
                              Editable Module Permissions
                            </h5>
                            <span className="text-[10px] text-[#1ea74d] font-semibold">
                              Changes save directly to Firestore
                            </span>
                          </div>

                          {renderModuleAccessControls(
                            member.modules || (member.badge === 'MANAGER' ? DEFAULT_ALL_MODULES_ACCESS : DEFAULT_STAFF_MODULES_ACCESS),
                            (updated) => handleInlineModuleUpdate(member, updated),
                            false
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* =========================================================================
          4. "ADD NEW TEAM MEMBER" MODAL (Spacious Desktop Layout)
         ========================================================================= */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-sm sm:max-w-2xl lg:max-w-5xl bg-white rounded-3xl shadow-2xl relative border border-neutral-100 my-auto flex flex-col max-h-[92vh] overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 pt-5 pb-3.5 flex items-center justify-between border-b border-neutral-100 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <UserPlus className="w-5 h-5 stroke-[2.4]" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-neutral-900 tracking-tight leading-tight">
                    Add New Team Member
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Configure profile &amp; custom module access
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowAddModal(false);
                  setFormPassword('');
                  setShowFormPassword(false);
                }}
                className="text-neutral-400 hover:text-neutral-700 cursor-pointer p-1.5 rounded-lg"
              >
                <X className="w-5 h-5 stroke-[2.2]" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <form onSubmit={handleAddMemberSubmit} className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {/* MEMBER PROFILE DETAILS */}
              <div>
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#1ea74d] mb-2.5">
                  MEMBER PROFILE DETAILS
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="border border-neutral-200 rounded-xl px-3.5 py-2.5 flex items-center gap-3 bg-white focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all">
                    <User className="w-4 h-4 text-[#1ea74d] shrink-0" />
                    <input
                      type="text"
                      required
                      value={formUsername}
                      onChange={(e) => setFormUsername(e.target.value)}
                      placeholder="Username"
                      className="w-full text-xs font-semibold text-neutral-900 placeholder-neutral-400 bg-transparent focus:outline-none"
                    />
                  </div>

                  <div className="border border-neutral-200 rounded-xl px-3.5 py-2.5 flex items-center gap-3 bg-white focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all">
                    <Mail className="w-4 h-4 text-[#1ea74d] shrink-0" />
                    <input
                      type="email"
                      required
                      value={formEmail}
                      onChange={(e) => setFormEmail(e.target.value)}
                      placeholder="Email Address"
                      className="w-full text-xs font-semibold text-neutral-900 placeholder-neutral-400 bg-transparent focus:outline-none"
                    />
                  </div>

                  <div className="border border-neutral-200 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 bg-white focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all">
                    <Lock className="w-4 h-4 text-[#1ea74d] shrink-0" />
                    <input
                      type={showFormPassword ? 'text' : 'password'}
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      placeholder="Initial Password (optional)"
                      autoComplete="new-password"
                      className="w-full text-xs font-semibold text-neutral-900 placeholder-neutral-400 bg-transparent focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFormPassword((prev) => !prev)}
                      className="text-neutral-400 hover:text-neutral-700 cursor-pointer shrink-0"
                      aria-label={showFormPassword ? 'Hide password' : 'Show password'}
                    >
                      {showFormPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="sm:col-span-3 rounded-xl border border-sky-100 bg-sky-50/60 p-3 flex items-start gap-2.5 text-[11px] text-neutral-600 leading-relaxed">
                    <Info className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                    <span>
                      Enter an <strong>Initial Password</strong> (6+ characters) for instant login using their Username or Email, or leave it blank to email a Firebase password setup link to a real inbox.
                    </span>
                  </div>
                </div>
              </div>

              {/* MODULE ACCESS CONTROL */}
              {renderModuleAccessControls(moduleAccess, setModuleAccess, false)}

              {/* Modal Footer */}
              <div className="pt-2 pb-1 flex items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setFormPassword('');
                    setShowFormPassword(false);
                  }}
                  className="w-1/3 py-3 border border-neutral-300 hover:bg-neutral-50 rounded-xl text-xs font-bold text-neutral-700 uppercase tracking-wider transition-colors cursor-pointer"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-3 bg-[#1ea74d] hover:bg-[#188a3f] active:scale-[0.99] disabled:bg-neutral-300 text-white text-xs font-bold uppercase tracking-wider rounded-xl transition-all shadow-md shadow-[#1ea74d]/20 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {submitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4 stroke-[3]" />
                  )}
                  <span>{formPassword.trim() ? 'ADD MEMBER & SET PASSWORD' : 'ADD MEMBER & SEND LINK'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          5. "EDIT TEAM MEMBER ACCESS" MODAL (Spacious Desktop Layout)
         ========================================================================= */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-sm sm:max-w-2xl lg:max-w-5xl bg-white rounded-3xl shadow-2xl relative border border-neutral-100 my-auto flex flex-col max-h-[92vh] overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 pt-5 pb-3.5 flex items-center justify-between border-b border-neutral-100 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <Sliders className="w-5 h-5 stroke-[2.4]" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-neutral-900 tracking-tight leading-tight">
                    Edit Member Access
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Modify module privileges for {editingMember.username}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setEditingMember(null)}
                className="text-neutral-400 hover:text-neutral-700 cursor-pointer p-1.5 rounded-lg"
              >
                <X className="w-5 h-5 stroke-[2.2]" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <form onSubmit={handleSaveEditMember} className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {/* Profile Details */}
              <div>
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#1ea74d] mb-2.5">
                  MEMBER PROFILE DETAILS
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="border border-neutral-200 rounded-xl px-3.5 py-2.5 flex items-center gap-3 bg-white focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all">
                    <User className="w-4 h-4 text-[#1ea74d] shrink-0" />
                    <input
                      type="text"
                      required
                      value={editUsername}
                      onChange={(e) => setEditUsername(e.target.value)}
                      placeholder="Username"
                      className="w-full text-xs font-semibold text-neutral-900 placeholder-neutral-400 bg-transparent focus:outline-none"
                    />
                  </div>

                  <div className="border border-neutral-200 rounded-xl px-3.5 py-2.5 flex items-center gap-3 bg-white focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all">
                    <Mail className="w-4 h-4 text-[#1ea74d] shrink-0" />
                    <input
                      type="email"
                      required
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      placeholder="Email Address"
                      className="w-full text-xs font-semibold text-neutral-900 placeholder-neutral-400 bg-transparent focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* MODULE ACCESS CONTROL (Allows adding or removing any feature) */}
              {renderModuleAccessControls(editModuleAccess, setEditModuleAccess, false)}

              {/* Modal Footer */}
              <div className="pt-2 pb-1 flex items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  className="w-1/3 py-3 border border-neutral-300 hover:bg-neutral-50 rounded-xl text-xs font-bold text-neutral-700 uppercase tracking-wider transition-colors cursor-pointer"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={updating}
                  className="flex-1 py-3 bg-[#1ea74d] hover:bg-[#188a3f] active:scale-[0.99] disabled:bg-neutral-300 text-white text-xs font-bold uppercase tracking-wider rounded-xl transition-all shadow-md shadow-[#1ea74d]/20 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {updating ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4 stroke-[3]" />
                  )}
                  <span>SAVE CHANGES</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal (No window.confirm, 100% iframe and mobile safe) */}
      {confirmDeleteMember && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 shadow-2xl border border-neutral-100 max-w-md w-full space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-100">
                <Trash2 className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <h3 className="font-bold text-neutral-900 text-base">Delete Team Member</h3>
                <p className="text-xs text-neutral-500">Permanent removal from Firestore</p>
              </div>
            </div>

            <p className="text-xs text-neutral-600 leading-relaxed">
              Are you sure you want to permanently delete user <strong className="text-neutral-900">"{confirmDeleteMember.username}"</strong> ({confirmDeleteMember.email})? This account will be immediately deleted from Firestore collection <code className="text-emerald-700 bg-emerald-50 px-1 py-0.5 rounded font-mono text-[11px]">users</code> and will lose all access.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteMember(null)}
                disabled={isDeletingMember}
                className="px-4 py-2.5 rounded-xl border border-neutral-200 text-neutral-700 text-xs font-bold hover:bg-neutral-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeletingMember}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-[0.98] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center gap-2"
              >
                {isDeletingMember ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete User Permanently</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
