import React, { useState } from 'react';
import { 
  LogOut, 
  Menu, 
  X, 
  ArrowLeft, 
  CheckCircle2, 
  Smartphone,
  ShieldCheck,
  LayoutGrid,
  Lock
} from 'lucide-react';
import { AuthUser } from '../types';
import { isModulePermitted } from '../utils/permissionUtils';

export type ActiveModule = 
  | 'search'
  | 'appointments'
  | 'performance'
  | 'staff'
  | 'access'
  | 'traffic'
  | 'queue';

export type DashboardViewMode = ActiveModule | 'grid';

interface DashboardLayoutProps {
  user: AuthUser;
  activeModule: DashboardViewMode;
  onSelectModule: (module: DashboardViewMode) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  user,
  activeModule,
  onSelectModule,
  onLogout,
  children,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const modulesList: { id: ActiveModule; label: string; urduLabel: string }[] = [
    { id: 'search', label: 'Search Portal', urduLabel: 'سرچ پورٹل' },
    { id: 'appointments', label: 'Appointment desk', urduLabel: 'اپوائنٹمنٹ ڈیسک' },
    { id: 'performance', label: 'Performance Insights', urduLabel: 'پرفارمنس انسائٹس' },
    { id: 'staff', label: 'Staff Management', urduLabel: 'سٹاف مینجمنٹ' },
    { id: 'access', label: 'Access Control', urduLabel: 'ایکسیس کنٹرول' },
    { id: 'traffic', label: 'Garage Traffic Status', urduLabel: 'گیراج ٹریفک سٹیٹس' },
    { id: 'queue', label: 'Service Queue Manager', urduLabel: 'سروس کیو مینیجر' },
  ];

  const currentModuleObj = modulesList.find((m) => m.id === activeModule);

  return (
    <div className="min-h-screen bg-white text-neutral-900 flex flex-col selection:bg-[#1ea74d] selection:text-white">
      {/* Clean Navigation Header Scaled for Laptop & Desktop */}
      <header className="border-b border-neutral-100 bg-white sticky top-0 z-40 shadow-2xs">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 h-16 sm:h-20 flex items-center justify-between">
          {/* Left: Menu & Brand */}
          <div className="flex items-center gap-3.5 sm:gap-4">
            <button
              onClick={() => setDrawerOpen(true)}
              className="p-2 -ml-2 rounded-xl text-neutral-800 hover:bg-neutral-100 transition-colors cursor-pointer"
              aria-label="Open Menu"
            >
              <Menu className="w-6 h-6 sm:w-7 sm:h-7 stroke-[2.2]" />
            </button>

            <div
              onClick={() => onSelectModule('grid')}
              className="flex items-center gap-3 sm:gap-3.5 cursor-pointer group"
            >
              <img
                src="/logo.png"
                alt="Advance Auto Logo"
                className="w-10 h-10 sm:w-12 sm:h-12 object-contain transition-transform duration-200 group-hover:scale-105"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
              <div className="leading-tight">
                <span className="text-base sm:text-xl font-black text-[#1ea74d] tracking-wide uppercase block leading-none">
                  ADVANCE AUTO
                </span>
                <span className="text-[10px] sm:text-xs font-extrabold text-neutral-800 tracking-[0.18em] uppercase block mt-1">
                  MOTOR TRADING
                </span>
              </div>
            </div>
          </div>

          {/* Right: User Role & Logout */}
          <div className="flex items-center gap-3.5">
            <span className="text-xs sm:text-sm font-semibold text-neutral-600 hidden sm:inline">
              {user.fullName}
            </span>
            <button
              onClick={onLogout}
              className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold text-neutral-600 hover:text-rose-600 hover:bg-neutral-50 transition-colors cursor-pointer flex items-center gap-1.5 border border-neutral-200/80 shadow-2xs"
              title="Logout from Management Portal"
            >
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Screen Content Viewport - Full screen for Search Portal & wide horizontal grid */}
      <main
        className={`flex-1 w-full ${
          activeModule === 'search'
            ? 'px-3 sm:px-6 lg:px-10 py-2 sm:py-4'
            : activeModule === 'grid'
            ? 'max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-8'
            : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6'
        }`}
      >


        {children}
      </main>

      {/* Clean Slide Drawer Menu for Hamburger Navigation */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex">
          <div className="w-80 max-w-[85vw] bg-white h-full shadow-2xl p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-neutral-100 mb-5">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/logo.png"
                    alt="Logo"
                    className="w-8 h-8 object-contain"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                  <div>
                    <h3 className="text-base font-extrabold text-[#1ea74d]">ADVANCE AUTO</h3>
                    <p className="text-xs font-bold text-neutral-900">MOTOR TRADING</p>
                  </div>
                </div>
                <button
                  onClick={() => setDrawerOpen(false)}
                  className="p-1 rounded-lg text-neutral-400 hover:text-neutral-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* User badge */}
              <div className="p-3 mb-4 rounded-xl bg-neutral-50 border border-neutral-100 text-xs flex items-center justify-between">
                <div>
                  <span className="font-bold text-neutral-900 block">{user.fullName}</span>
                  <span className="text-[11px] text-[#1ea74d] font-bold font-mono uppercase">{user.role}</span>
                </div>
                <div className="flex items-center gap-1 text-[11px] text-[#1ea74d] font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Synced</span>
                </div>
              </div>

              {/* Drawer Links */}
              <div className="space-y-1.5 text-xs font-semibold">
                <button
                  onClick={() => {
                    onSelectModule('grid');
                    setDrawerOpen(false);
                  }}
                  className={`w-full p-2.5 rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer ${
                    activeModule === 'grid'
                      ? 'bg-[#1ea74d] text-white font-bold'
                      : 'text-neutral-700 hover:bg-neutral-50'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                  <span>Portal Modules Grid</span>
                </button>

                {modulesList.map((m) => {
                  const permitted = isModulePermitted(user, m.id);

                  if (!permitted) {
                    return (
                      <div
                        key={m.id}
                        className="w-full p-2.5 rounded-xl flex items-center justify-between opacity-35 grayscale text-neutral-400 bg-neutral-50/70 border border-neutral-100 select-none cursor-not-allowed"
                        title="Access Restricted by Manager"
                      >
                        <div className="flex items-center gap-2">
                          <Lock className="w-3.5 h-3.5 text-neutral-400" />
                          <span className="line-through decoration-neutral-300">{m.label}</span>
                        </div>
                        <span className="text-[10px] text-neutral-400 font-medium">Restricted</span>
                      </div>
                    );
                  }

                  return (
                    <button
                      key={m.id}
                      onClick={() => {
                        onSelectModule(m.id);
                        setDrawerOpen(false);
                      }}
                      className={`w-full p-2.5 rounded-xl flex items-center justify-between transition-colors cursor-pointer ${
                        activeModule === m.id
                          ? 'bg-[#1ea74d] text-white font-bold'
                          : 'text-neutral-700 hover:bg-neutral-50'
                      }`}
                    >
                      <span>{m.label}</span>
                      <span className={`text-[10px] ${activeModule === m.id ? 'text-white' : 'text-neutral-400'}`}>
                        {m.urduLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-neutral-100 flex items-center justify-between text-xs">
              <span className="text-neutral-400">Advance Auto &copy; 2026</span>
              <button
                onClick={() => {
                  setDrawerOpen(false);
                  onLogout();
                }}
                className="text-rose-600 font-bold hover:text-rose-700 cursor-pointer flex items-center gap-1"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout</span>
              </button>
            </div>
          </div>

          <div className="flex-1" onClick={() => setDrawerOpen(false)} />
        </div>
      )}
    </div>
  );
};
