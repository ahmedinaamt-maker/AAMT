import React, { useState, useEffect } from 'react';
import { LandingView } from './components/LandingView';
import { LoginView } from './components/LoginView';
import { DashboardLayout, DashboardViewMode, ActiveModule } from './components/DashboardLayout';
import { PortalModulesGrid } from './components/PortalModulesGrid';
import { SearchPortal } from './components/modules/SearchPortal';
import { AppointmentDesk } from './components/modules/AppointmentDesk';
import { PerformanceInsights } from './components/modules/PerformanceInsights';
import { StaffManagement } from './components/modules/StaffManagement';
import { AccessControl } from './components/modules/AccessControl';
import { GarageTrafficStatus } from './components/modules/GarageTrafficStatus';
import { ServiceQueueManager } from './components/modules/ServiceQueueManager';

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
      const saved = localStorage.getItem('aat_current_auth_user');
      return saved ? 'dashboard' : 'landing';
    } catch {
      return 'landing';
    }
  });
  const [activeModule, setActiveModule] = useState<DashboardViewMode>('grid');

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

    let singleUnsubs: (() => void)[] = [];
    let unsubCol: (() => void) = () => {};

    const attachListeners = () => {
      // Clean up previous listeners
      singleUnsubs.forEach((unsub) => unsub());
      unsubCol();

      // Immediate one-shot sync for instant update upon page load/reload
      const primaryTarget = docId || (isAhmed ? 'ahmed' : uLower);
      checkFirestoreUserAuthorization(primaryTarget)
        .then((res) => {
          if (res.authorized && res.user) {
            if (res.user.status === 'Revoked') {
              handleLogout();
              return;
            }
            setCurrentUser((prev) => {
              if (!prev) return null;
              const updated: AuthUser = {
                ...prev,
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
          if (liveUser.status === 'Revoked') {
            console.warn('Account status revoked by manager');
            handleLogout();
            return;
          }
          setCurrentUser((prev) => {
            if (!prev) return null;
            const updated: AuthUser = {
              ...prev,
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
            if (!prev) return null;
            const updated: AuthUser = {
              ...prev,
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

    // Attach listeners immediately
    attachListeners();

    // Re-attach whenever Firebase Authentication initializes or refreshes tokens
    const unsubAuth = subscribeToFirebaseAuth((fbUser) => {
      if (fbUser) {
        attachListeners();
      }
    });

    return () => {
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

  // Auth Handlers
  const handleOpenManagementPortal = () => {
    if (currentUser) {
      setActiveModule('grid');
      setCurrentView('dashboard');
    } else {
      setCurrentView('login');
    }
  };

  const handleLoginSuccess = (user: AuthUser) => {
    setCurrentUser(user);
    setActiveModule('grid'); // Default directly to clean PORTAL MODULES GRID on login!
    setCurrentView('dashboard');
    
    // Add audit log
    const newLog: AuditLogItem = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString(),
      actor: user.username,
      action: 'Management Portal Access Verified',
      target: 'Portal Modules Grid',
      deviceOrigin: 'Web Management',
    };
    setAuditLogs((prev) => [newLog, ...prev]);
  };

  const handleLogout = () => {
    signOutFirebaseAuth().catch(() => {});
    localStorage.removeItem('aat_current_auth_user');
    setCurrentUser(null);
    setActiveModule('grid');
    setCurrentView('landing');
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

  return (
    <div className="min-h-screen bg-neutral-50 font-sans text-neutral-900">
      {/* View 1: Website Landing View */}
      {currentView === 'landing' && (
        <LandingView
          onOpenManagementPortal={handleOpenManagementPortal}
          activeBaysCount={activeBaysCount}
          queueCount={queueItems.length}
          appointmentsCount={appointments.length}
        />
      )}

      {/* View 2: Management Portal Access (Login) */}
      {currentView === 'login' && (
        <LoginView
          onLoginSuccess={handleLoginSuccess}
          onBackToHome={() => setCurrentView('landing')}
        />
      )}

      {/* View 3: Logged-in Management Dashboard */}
      {currentView === 'dashboard' && currentUser && (
        <DashboardLayout
          user={currentUser}
          activeModule={activeModule}
          onSelectModule={(mod: DashboardViewMode) => {
            if (mod === 'grid' || isModulePermitted(currentUser, mod as ActiveModule)) {
              setActiveModule(mod);
            }
          }}
          onLogout={handleLogout}
        >
          {/* Home View: PORTAL MODULES GRID (Clean 2-column modules grid matching screenshot) */}
          {activeModule === 'grid' && (
            <PortalModulesGrid 
              user={currentUser}
              onSelectModule={(mod: ActiveModule) => {
                if (isModulePermitted(currentUser, mod)) {
                  setActiveModule(mod);
                }
              }} 
            />
          )}

          {/* Module 1: Search Portal (سرچ پورٹل) */}
          {activeModule === 'search' && (
            <SearchPortal
              vehicles={vehicles}
              queueItems={queueItems}
              user={currentUser}
              onBackToGrid={() => setActiveModule('grid')}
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
            />
          )}
        </DashboardLayout>
      )}
    </div>
  );
}
