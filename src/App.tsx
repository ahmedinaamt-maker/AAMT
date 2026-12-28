import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { LandingView } from './components/LandingView';
import { LoginView } from './components/LoginView';
import {
  DashboardLayout,
  DashboardViewMode,
  ActiveModule,
  ScreenFlipPhase,
} from './components/DashboardLayout';
import {
  ScreenTransitionId,
  pickRandomTransition,
  getTransitionClass,
} from './utils/screenTransitions';
import { PortalModulesGrid } from './components/PortalModulesGrid';
import { SearchPortal } from './components/modules/SearchPortal';
import { AppointmentDesk } from './components/modules/AppointmentDesk';
import { PerformanceInsights } from './components/modules/PerformanceInsights';
import { StaffManagement } from './components/modules/StaffManagement';
import { AccessControl } from './components/modules/AccessControl';
import { GarageTrafficStatus } from './components/modules/GarageTrafficStatus';
import { ServiceQueueManager } from './components/modules/ServiceQueueManager';
import { GarageAmbientBackground } from './components/GarageAmbientBackground';
import { StartupIntroOverlay } from './components/StartupIntroOverlay';

import {
  AuthUser,
  VehicleRecord,
  Appointment,
  StaffMember,
  BayInfo,
  ServiceQueueItem,
  AuditLogItem,
} from './types';

import {
  INITIAL_VEHICLES,
  INITIAL_APPOINTMENTS,
  INITIAL_STAFF,
  INITIAL_BAYS,
  INITIAL_SERVICE_QUEUE,
  INITIAL_AUDIT_LOGS,
  loadData,
  saveData,
} from './data/mockData';
import { isModulePermitted } from './utils/permissionUtils';
import { 
  subscribeToFirestoreUsers, 
  subscribeToUserDocument, 
  subscribeToFirebaseAuth,
  getCurrentFirebaseAuthUser,
  checkFirestoreUserAuthorization,
  signOutFirebaseAuth
} from './services/firebaseAuthUserService';

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    try {
      const saved = localStorage.getItem('aat_current_auth_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [currentView, setCurrentView] = useState<'landing' | 'login' | 'dashboard'>(() => {
    try {
      const savedUser = localStorage.getItem('aat_current_auth_user');
      if (savedUser) {
        return 'dashboard';
      }
      const savedView = sessionStorage.getItem('aat_active_view');
      if (savedView === 'login') {
        return 'login';
      }
      return 'landing';
    } catch {
      return 'landing';
    }
  });
  const [activeModule, setActiveModule] = useState<DashboardViewMode>(() => {
    try {
      // Remove any legacy localStorage value so a fresh login/tab never jumps back to an old module
      localStorage.removeItem('aat_active_module');
      const savedUser = localStorage.getItem('aat_current_auth_user');
      if (!savedUser) return 'grid';
      const savedModule = sessionStorage.getItem('aat_active_module') as DashboardViewMode | null;
      const validModules: DashboardViewMode[] = [
        'grid',
        'search',
        'appointments',
        'performance',
        'staff',
        'access',
        'traffic',
        'queue',
      ];
      return savedModule && validModules.includes(savedModule) ? savedModule : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [loginResetKey, setLoginResetKey] = useState(0);
  const [showStartupIntro, setShowStartupIntro] = useState(true);
  const [startupIntroMode] = useState<'dock' | 'fade-center'>(() =>
    currentView === 'landing' ? 'dock' : 'fade-center'
  );
  const pageLayerRef = useRef<HTMLDivElement>(null);
  const [viewFlipPhase, setViewFlipPhase] = useState<ScreenFlipPhase>('idle');
  const [moduleFlipPhase, setModuleFlipPhase] = useState<ScreenFlipPhase>('idle');
  const [viewTransition, setViewTransition] = useState<ScreenTransitionId>('flip-y');
  const [moduleTransition, setModuleTransition] = useState<ScreenTransitionId>('flip-y');
  const viewTransitionRef = useRef<ScreenTransitionId>('flip-y');
  const moduleTransitionRef = useRef<ScreenTransitionId>('flip-y');
  const viewFlipTimerRef = useRef<number | null>(null);
  const moduleFlipTimerRef = useRef<number | null>(null);
  const isLoggingOutRef = useRef(false);

  useLayoutEffect(() => {
    if (showStartupIntro && startupIntroMode === 'fade-center' && pageLayerRef.current) {
      pageLayerRef.current.style.opacity = '0';
    }
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem('aat_active_view', currentView);
    } catch {
      // ignore storage errors
    }
  }, [currentView]);

  useEffect(() => {
    if (!currentUser || currentView !== 'dashboard' || isLoggingOutRef.current) return;
    try {
      sessionStorage.setItem('aat_active_module', activeModule);
    } catch {
      // ignore storage errors
    }
  }, [activeModule, currentUser, currentView]);

  useEffect(() => {
    return () => {
      if (viewFlipTimerRef.current !== null) window.clearTimeout(viewFlipTimerRef.current);
      if (moduleFlipTimerRef.current !== null) window.clearTimeout(moduleFlipTimerRef.current);
    };
  }, []);

  const triggerViewFlip = (
    nextView: 'landing' | 'login' | 'dashboard',
    direction: 'forward' | 'back',
    beforeSwap?: () => void
  ) => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (viewFlipTimerRef.current !== null) {
      window.clearTimeout(viewFlipTimerRef.current);
      viewFlipTimerRef.current = null;
    }

    if (prefersReduced) {
      beforeSwap?.();
      setCurrentView(nextView);
      setViewFlipPhase('idle');
      window.scrollTo({ top: 0 });
      return;
    }

    const nextTransition = pickRandomTransition(viewTransitionRef.current);
    viewTransitionRef.current = nextTransition;
    setViewTransition(nextTransition);
    setViewFlipPhase(direction === 'forward' ? 'out-forward' : 'out-back');
    viewFlipTimerRef.current = window.setTimeout(() => {
      beforeSwap?.();
      setCurrentView(nextView);
      window.scrollTo({ top: 0 });
      setViewFlipPhase(direction === 'forward' ? 'in-forward' : 'in-back');
      viewFlipTimerRef.current = window.setTimeout(() => {
        setViewFlipPhase('idle');
        viewFlipTimerRef.current = null;
      }, 360);
    }, 210);
  };

  const triggerModuleFlip = (nextMod: DashboardViewMode) => {
    if (isLoggingOutRef.current) return;
    if (nextMod === activeModule) return;
    if (nextMod !== 'grid' && currentUser && !isModulePermitted(currentUser, nextMod as ActiveModule)) {
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (moduleFlipTimerRef.current !== null) {
      window.clearTimeout(moduleFlipTimerRef.current);
      moduleFlipTimerRef.current = null;
    }

    if (prefersReduced) {
      setActiveModule(nextMod);
      setModuleFlipPhase('idle');
      window.scrollTo({ top: 0 });
      return;
    }

    const nextTransition = pickRandomTransition(moduleTransitionRef.current);
    moduleTransitionRef.current = nextTransition;
    setModuleTransition(nextTransition);
    const direction = nextMod === 'grid' ? 'back' : 'forward';
    setModuleFlipPhase(direction === 'forward' ? 'out-forward' : 'out-back');
    moduleFlipTimerRef.current = window.setTimeout(() => {
      setActiveModule(nextMod);
      window.scrollTo({ top: 0 });
      setModuleFlipPhase(direction === 'forward' ? 'in-forward' : 'in-back');
      moduleFlipTimerRef.current = window.setTimeout(() => {
        setModuleFlipPhase('idle');
        moduleFlipTimerRef.current = null;
      }, 360);
    }, 210);
  };

  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aat_is_dark_theme') === 'true';
    } catch {
      return false;
    }
  });

  // Apply & persist Light / Dark theme preference globally
  useEffect(() => {
    document.documentElement.classList.toggle('dark-theme', isDarkTheme);
    try {
      localStorage.setItem('aat_is_dark_theme', String(isDarkTheme));
    } catch {
      // ignore storage errors
    }
  }, [isDarkTheme]);

  const handleToggleDarkTheme = () => {
    setIsDarkTheme((prev) => !prev);
  };

  // Real-time synchronization with Firestore users collection to update permissions live
  useEffect(() => {
    if (!currentUser) return;

    const uLower = (currentUser.username || '').toLowerCase().trim();
    const eLower = (currentUser.email || '').toLowerCase().trim();
    const docId = (currentUser.firestoreDocId || '').toLowerCase().trim();
    const isAhmed = uLower.includes('ahmed') || eLower.includes('ahmed') || docId === 'ahmed';

    const docIdCandidates = Array.from(new Set([
      docId,
      uLower,
      eLower,
      eLower.split('@')[0],
      isAhmed ? 'ahmed' : '',
      uLower === 'admin' || eLower.includes('admin') ? 'admin' : '',
    ])).filter(Boolean) as string[];

    let isCancelled = false;
    let singleUnsubs: (() => void)[] = [];
    let unsubCol: (() => void) = () => {};

    const attachListeners = () => {
      if (isCancelled || isLoggingOutRef.current) return;
      // Clean up previous listeners
      singleUnsubs.forEach((unsub) => unsub());
      unsubCol();

      // Immediate one-shot sync for instant update upon page load/reload
      const primaryTarget = docId || (isAhmed ? 'ahmed' : uLower);
      checkFirestoreUserAuthorization(primaryTarget)
        .then((res) => {
          if (isCancelled || isLoggingOutRef.current) return;
          if (res.authorized && res.user) {
            if (res.user.status === 'Revoked') {
              handleLogout();
              return;
            }
            setCurrentUser((prev) => {
              if (!prev || isCancelled || isLoggingOutRef.current) return prev;
              const updated: AuthUser = {
                ...prev,
                username: res.user!.username || prev.username,
                firestoreDocId: res.user!.id,
                modules: res.user!.modules,
                badge: res.user!.badge || prev.badge,
                fullName: res.user!.displayName || res.user!.name || prev.fullName,
                role: (res.user!.role as any) || prev.role,
              };
              localStorage.setItem('aat_current_auth_user', JSON.stringify(updated));
              return updated;
            });
          }
        })
        .catch(() => {});

      // 1. Direct real-time listeners on individual document candidates (Instant, zero-latency sync)
      singleUnsubs = docIdCandidates.map((candidateId) =>
        subscribeToUserDocument(candidateId, (liveUser) => {
          if (isCancelled || isLoggingOutRef.current) return;
          if (liveUser.status === 'Revoked') {
            console.warn('Account status revoked by manager');
            handleLogout();
            return;
          }
          setCurrentUser((prev) => {
            if (!prev || isCancelled || isLoggingOutRef.current) return prev;
            const updated: AuthUser = {
              ...prev,
              username: liveUser.username || prev.username,
              firestoreDocId: liveUser.id,
              modules: liveUser.modules,
              badge: liveUser.badge,
              fullName: liveUser.displayName || liveUser.name || prev.fullName,
              role: (liveUser.role as any) || prev.role,
            };
            localStorage.setItem('aat_current_auth_user', JSON.stringify(updated));
            return updated;
          });
        })
      );

      // 2. Collection-level real-time listener (Ensures full synchronization across accounts)
      unsubCol = subscribeToFirestoreUsers((allUsers) => {
        if (isCancelled || isLoggingOutRef.current) return;
        const matched =
          (docId ? allUsers.find((u) => u.id.toLowerCase().trim() === docId) : undefined) ||
          allUsers.find((u) => u.id.toLowerCase().trim() === uLower) ||
          allUsers.find((u) => u.username.toLowerCase().trim() === uLower) ||
          allUsers.find((u) => u.email && u.email.toLowerCase().trim() === eLower) ||
          (isAhmed ? allUsers.find((u) => u.id.toLowerCase().trim() === 'ahmed') : undefined);

        if (matched) {
          if (matched.status === 'Revoked') {
            console.warn('Account status revoked by manager');
            handleLogout();
            return;
          }
          setCurrentUser((prev) => {
            if (!prev || isCancelled || isLoggingOutRef.current) return prev;
            const updated: AuthUser = {
              ...prev,
              username: matched.username || prev.username,
              firestoreDocId: matched.id,
              modules: matched.modules,
              badge: matched.badge,
              fullName: matched.displayName || matched.name || prev.fullName,
              role: (matched.role as any) || prev.role,
            };
            localStorage.setItem('aat_current_auth_user', JSON.stringify(updated));
            return updated;
          });
        }
      });
    };

    let attachedUid: string | null = null;

    const existingFbUser = getCurrentFirebaseAuthUser();
    if (existingFbUser) {
      attachedUid = existingFbUser.uid;
      attachListeners();
    }

    // Attach/re-attach once Firebase Authentication initializes or refreshes tokens
    const unsubAuth = subscribeToFirebaseAuth((fbUser) => {
      if (isCancelled || isLoggingOutRef.current) return;
      if (fbUser && fbUser.uid !== attachedUid) {
        attachedUid = fbUser.uid;
        attachListeners();
      }
    });

    return () => {
      isCancelled = true;
      singleUnsubs.forEach((unsub) => unsub());
      unsubCol();
      unsubAuth();
    };
  }, [currentUser?.username, currentUser?.email, currentUser?.firestoreDocId]);

  // Guard active module against unpermitted access
  useEffect(() => {
    if (activeModule !== 'grid' && currentUser) {
      if (!isModulePermitted(currentUser, activeModule as ActiveModule)) {
        setActiveModule('grid');
      }
    }
  }, [activeModule, currentUser]);

  // Persistent garage state
  const [vehicles, setVehicles] = useState<VehicleRecord[]>(() =>
    loadData('vehicles', INITIAL_VEHICLES)
  );
  const [appointments, setAppointments] = useState<Appointment[]>(() =>
    loadData('appointments', INITIAL_APPOINTMENTS)
  );
  const [staffList, setStaffList] = useState<StaffMember[]>(() =>
    loadData('staff', INITIAL_STAFF)
  );
  const [bays, setBays] = useState<BayInfo[]>(() =>
    loadData('bays', INITIAL_BAYS)
  );
  const [queueItems, setQueueItems] = useState<ServiceQueueItem[]>(() =>
    loadData('queue', INITIAL_SERVICE_QUEUE)
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>(() =>
    loadData('audit_logs', INITIAL_AUDIT_LOGS)
  );

  // Sync to LocalStorage on updates
  useEffect(() => {
    saveData('vehicles', vehicles);
  }, [vehicles]);

  useEffect(() => {
    saveData('appointments', appointments);
  }, [appointments]);

  useEffect(() => {
    saveData('staff', staffList);
  }, [staffList]);

  useEffect(() => {
    saveData('bays', bays);
  }, [bays]);

  useEffect(() => {
    saveData('queue', queueItems);
  }, [queueItems]);

  useEffect(() => {
    saveData('audit_logs', auditLogs);
  }, [auditLogs]);

  // Auth Handlers with 3D Screen Flip Transitions
  const handleOpenManagementPortal = () => {
    if (moduleFlipTimerRef.current !== null) {
      window.clearTimeout(moduleFlipTimerRef.current);
      moduleFlipTimerRef.current = null;
    }
    if (currentUser && !isLoggingOutRef.current) {
      try {
        localStorage.removeItem('aat_active_module');
        sessionStorage.setItem('aat_active_module', 'grid');
      } catch {
        // ignore storage errors
      }
      triggerViewFlip('dashboard', 'forward', () => {
        setActiveModule('grid');
        setModuleFlipPhase('idle');
      });
    } else {
      triggerViewFlip('login', 'forward');
    }
  };

  const handleLoginSuccess = (user: AuthUser) => {
    isLoggingOutRef.current = false;
    if (moduleFlipTimerRef.current !== null) {
      window.clearTimeout(moduleFlipTimerRef.current);
      moduleFlipTimerRef.current = null;
    }
    // Always start fresh on the Home (Portal Modules Grid) page after login
    try {
      localStorage.removeItem('aat_active_module');
      sessionStorage.setItem('aat_active_module', 'grid');
    } catch {
      // ignore storage errors
    }
    setActiveModule('grid');
    setModuleFlipPhase('idle');

    const newLog: AuditLogItem = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString(),
      actor: user.username,
      action: 'Management Portal Access Verified',
      target: 'Portal Modules Grid',
      deviceOrigin: 'Web Management',
    };

    triggerViewFlip('dashboard', 'forward', () => {
      setCurrentUser(user);
      setActiveModule('grid');
      setAuditLogs((prev) => [newLog, ...prev]);
    });
  };

  const handleLogout = () => {
    isLoggingOutRef.current = true;
    if (moduleFlipTimerRef.current !== null) {
      window.clearTimeout(moduleFlipTimerRef.current);
      moduleFlipTimerRef.current = null;
    }
    // Immediately purge stored session & active module so a reload/re-login never resumes the old module
    try {
      localStorage.removeItem('aat_current_auth_user');
      localStorage.removeItem('aat_remember_user');
      localStorage.removeItem('aat_active_module');
      sessionStorage.clear();
    } catch {
      // ignore storage errors
    }

    signOutFirebaseAuth().catch(() => {});

    const finalizeLogout = () => {
      setCurrentUser(null);
      setActiveModule('grid');
      setModuleFlipPhase('idle');
      setLoginResetKey((prev) => prev + 1);
      isLoggingOutRef.current = false;
    };

    if (currentView !== 'landing') {
      triggerViewFlip('landing', 'back', finalizeLogout);
    } else {
      finalizeLogout();
    }
  };

  const handleUserProfileUpdated = (updates: {
    username: string;
    fullName?: string;
    email?: string;
    firestoreDocId?: string;
    passwordChanged: boolean;
  }) => {
    setCurrentUser((prev) => {
      if (!prev) return null;
      const next: AuthUser = {
        ...prev,
        username: updates.username || prev.username,
        fullName: updates.fullName || prev.fullName,
        email: updates.email || prev.email,
        firestoreDocId: updates.firestoreDocId || prev.firestoreDocId,
      };
      try {
        localStorage.setItem('aat_current_auth_user', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });

    const newLog: AuditLogItem = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString(),
      actor: updates.username || currentUser?.username || 'admin',
      action: updates.passwordChanged ? 'Updated Password & Account Profile' : 'Updated Account Username',
      target: updates.email || updates.username,
      deviceOrigin: 'Web Management',
    };
    setAuditLogs((prev) => [newLog, ...prev]);
  };

  // Appointment Handlers
  const handleAddAppointment = (newApt: Appointment) => {
    setAppointments((prev) => [newApt, ...prev]);
    const newLog: AuditLogItem = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString(),
      actor: currentUser?.username || 'admin',
      action: 'Appointment Created',
      target: `${newApt.vehicleModel} (${newApt.vehiclePlate})`,
      deviceOrigin: 'Web Management',
    };
    setAuditLogs((prev) => [newLog, ...prev]);
  };

  const handleUpdateAppointmentStatus = (id: string, status: Appointment['status']) => {
    setAppointments((prev) =>
      prev.map((apt) => (apt.id === id ? { ...apt, status } : apt))
    );
  };

  const handleEditAppointment = (updatedApt: Appointment) => {
    setAppointments((prev) =>
      prev.map((apt) => (apt.id === updatedApt.id ? updatedApt : apt))
    );
  };

  const handleDeleteAppointment = (id: string) => {
    setAppointments((prev) => prev.filter((apt) => apt.id !== id));
  };

  // Staff Handlers
  const handleAddStaff = (newStaff: StaffMember) => {
    setStaffList((prev) => [...prev, newStaff]);
  };

  const handleUpdateStaffStatus = (id: string, status: StaffMember['status']) => {
    setStaffList((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status } : s))
    );
  };

  // Bay Traffic Handlers
  const handleUpdateBayStatus = (bayId: string, newStatus: BayInfo['status']) => {
    setBays((prev) =>
      prev.map((bay) => (bay.id === bayId ? { ...bay, status: newStatus } : bay))
    );
  };

  const handleClearBay = (bayId: string) => {
    setBays((prev) =>
      prev.map((bay) =>
        bay.id === bayId
          ? {
              ...bay,
              status: 'Available',
              currentJobCard: undefined,
              vehiclePlate: undefined,
              vehicleModel: undefined,
              assignedTechnician: undefined,
              durationMinutes: 0,
            }
          : bay
      )
    );
  };

  // Service Queue Handlers
  const handleAdvanceQueueStage = (itemId: string) => {
    const stageOrder: ServiceQueueItem['stage'][] = [
      'intake',
      'diagnostics',
      'in_bay',
      'parts_waiting',
      'qc_testing',
      'ready',
    ];

    setQueueItems((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          const currentIndex = stageOrder.indexOf(item.stage);
          if (currentIndex < stageOrder.length - 1) {
            const nextStage = stageOrder[currentIndex + 1];
            return { ...item, stage: nextStage };
          }
        }
        return item;
      })
    );
  };

  const handleAddJobCard = (newItem: ServiceQueueItem) => {
    setQueueItems((prev) => [newItem, ...prev]);

    // Also add to vehicle list for search portal
    const newVehicle: VehicleRecord = {
      id: `veh-${Date.now()}`,
      vin: `1HG${Math.random().toString(36).substring(2, 10).toUpperCase()}948`,
      plateNumber: newItem.vehiclePlate,
      make: newItem.vehicleModel.split(' ')[0] || 'Generic',
      model: newItem.vehicleModel.split(' ').slice(1).join(' ') || 'Automobile',
      year: 2023,
      color: 'Metallic Silver',
      mileage: 45000,
      ownerName: newItem.customerName,
      ownerPhone: newItem.customerPhone,
      jobCardId: newItem.jobCardNumber,
      status: 'Intake',
      currentBay: newItem.bayAllocated,
      assignedTechnician: newItem.assignedTechnician,
      intakeDate: new Date().toLocaleString(),
      estimatedDelivery: 'Tomorrow 17:00',
      issueReported: 'Intake inspection & repair diagnostic request',
      diagnosticsNotes: 'Initial intake completed. Awaiting preliminary hoist inspection.',
      partsUsed: newItem.partsRequired,
      totalEstimate: newItem.costEstimate,
    };

    setVehicles((prev) => [newVehicle, ...prev]);
  };

  const activeBaysCount = bays.filter((b) => b.status === 'Occupied').length;

  const viewFlipClass = getTransitionClass(viewTransition, viewFlipPhase);

  return (
    <div
      className={`min-h-screen font-sans relative ${
        isDarkTheme ? 'bg-neutral-950 text-neutral-100' : 'bg-white text-neutral-900'
      }`}
    >
      {showStartupIntro && (
        <StartupIntroOverlay
          isDarkTheme={isDarkTheme}
          mode={startupIntroMode}
          onComplete={() => {
            if (pageLayerRef.current) {
              pageLayerRef.current.style.transition = '';
              pageLayerRef.current.style.opacity = '';
            }
            setShowStartupIntro(false);
          }}
        />
      )}
      <div ref={pageLayerRef} data-app-page-layer="true" className="min-h-screen">
        <GarageAmbientBackground isDarkTheme={isDarkTheme} />
        <div className={viewFlipPhase !== 'idle' ? 'screen-flip-stage overflow-x-hidden' : ''}>
          <div className={viewFlipClass}>
          {/* View 1: Website Landing View */}
          {currentView === 'landing' && (
            <LandingView
              onOpenManagementPortal={handleOpenManagementPortal}
              isDarkTheme={isDarkTheme}
              onToggleDarkTheme={handleToggleDarkTheme}
              onExitToRoleSelection={handleLogout}
              activeBaysCount={activeBaysCount}
              queueCount={queueItems.length}
              appointmentsCount={appointments.length}
              hideBrandLogo={showStartupIntro}
            />
          )}

          {/* View 2: Management Portal Access (Login) */}
          {currentView === 'login' && (
            <LoginView
              key={loginResetKey}
              onLoginSuccess={handleLoginSuccess}
              onBackToHome={() => triggerViewFlip('landing', 'back')}
            />
          )}

          {/* View 3: Logged-in Management Dashboard */}
          {currentView === 'dashboard' && currentUser && (
            <DashboardLayout
              user={currentUser}
              activeModule={activeModule}
              onSelectModule={triggerModuleFlip}
              onLogout={handleLogout}
              onUserProfileUpdated={handleUserProfileUpdated}
              isDarkTheme={isDarkTheme}
              onToggleDarkTheme={handleToggleDarkTheme}
              moduleFlipPhase={moduleFlipPhase}
              moduleTransition={moduleTransition}
            >
              {/* Home View: PORTAL MODULES GRID */}
              {activeModule === 'grid' && (
                <PortalModulesGrid
                  user={currentUser}
                  onSelectModule={(mod: ActiveModule) => triggerModuleFlip(mod)}
                />
              )}

              {/* Module 1: Search Portal (سرچ پورٹل) */}
              {activeModule === 'search' && (
                <SearchPortal
                  vehicles={vehicles}
                  queueItems={queueItems}
                  user={currentUser}
                  onBackToGrid={() => triggerModuleFlip('grid')}
                />
              )}

          {/* Module 2: Appointment desk (اپوائنٹمنٹ ڈیسک) */}
          {activeModule === 'appointments' && (
            <AppointmentDesk
              appointments={appointments}
              user={currentUser}
              onAddAppointment={handleAddAppointment}
              onUpdateStatus={handleUpdateAppointmentStatus}
              onEditAppointment={handleEditAppointment}
              onDeleteAppointment={handleDeleteAppointment}
            />
          )}

          {/* Module 3: Performance Insights (پرفارمنس انسائٹس) */}
          {activeModule === 'performance' && <PerformanceInsights />}

          {/* Module 4: Staff Management (سٹاف مینجمنٹ) */}
          {activeModule === 'staff' && (
            <StaffManagement
              staffList={staffList}
              onAddStaff={handleAddStaff}
              onUpdateStatus={handleUpdateStaffStatus}
            />
          )}

          {/* Module 5: Access Control (ایکسیس کنٹرول) */}
          {activeModule === 'access' && <AccessControl auditLogs={auditLogs} />}

          {/* Module 6: Garage Traffic Status (گیراج ٹریفک سٹیٹس) */}
          {activeModule === 'traffic' && (
            <GarageTrafficStatus
              bays={bays}
              onUpdateBayStatus={handleUpdateBayStatus}
              onClearBay={handleClearBay}
            />
          )}

          {/* Module 7: Service Queue Manager (سروس کیو مینیجر) */}
          {activeModule === 'queue' && (
            <ServiceQueueManager
              queueItems={queueItems}
              onAdvanceStage={handleAdvanceQueueStage}
              onAddJobCard={handleAddJobCard}
              onRequireLogin={handleLogout}
            />
          )}
            </DashboardLayout>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
