import React, { useState } from 'react';
import {
  LogOut,
  Menu,
  Pencil,
} from 'lucide-react';
import { AuthUser } from '../types';
import { BRAND_LOGO_URL } from '../assets/brandLogo';
import { GarageSideMenu } from './GarageSideMenu';
import { ChangeAccountCredentialsModal } from './ChangeAccountCredentialsModal';
import {
  ScreenTransitionId,
  TransitionPhase,
  getTransitionClass,
} from '../utils/screenTransitions';

export type ActiveModule = 
  | 'search'
  | 'appointments'
  | 'performance'
  | 'staff'
  | 'access'
  | 'traffic'
  | 'queue';

export type DashboardViewMode = ActiveModule | 'grid';
export type ScreenFlipPhase = TransitionPhase;

interface DashboardLayoutProps {
  user: AuthUser;
  activeModule: DashboardViewMode;
  onSelectModule: (module: DashboardViewMode) => void;
  onLogout: () => void;
  onUserProfileUpdated?: (updates: {
    username: string;
    fullName?: string;
    email?: string;
    firestoreDocId?: string;
    passwordChanged: boolean;
  }) => void;
  isDarkTheme: boolean;
  onToggleDarkTheme: () => void;
  moduleFlipPhase?: ScreenFlipPhase;
  moduleTransition?: ScreenTransitionId;
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  user,
  activeModule,
  onSelectModule,
  onLogout,
  onUserProfileUpdated,
  isDarkTheme,
  onToggleDarkTheme,
  moduleFlipPhase = 'idle',
  moduleTransition = 'flip-y',
  children,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const moduleFlipClass = getTransitionClass(moduleTransition, moduleFlipPhase);

  return (
    <div className="min-h-screen bg-transparent text-neutral-900 flex flex-col selection:bg-[#1ea74d] selection:text-white relative z-10">
      {/* Clean Navigation Header: Android-style on Phone (< sm), original Laptop/Desktop on sm+ */}
      <header className="border-b border-neutral-100 bg-white sm:bg-white/90 sm:backdrop-blur-xs sticky top-0 z-40 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:shadow-2xs">
        <div className="max-w-[1440px] mx-auto px-3.5 sm:px-8 lg:px-10 h-14 sm:h-20 flex items-center justify-between gap-2 sm:gap-2">
          {/* Left: Menu & Brand */}
          <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1">
            <button
              onClick={() => setDrawerOpen(true)}
              className="w-10 h-10 rounded-full bg-neutral-100/90 hover:bg-neutral-200/80 text-neutral-900 sm:w-auto sm:h-auto sm:p-2 sm:-ml-2 sm:rounded-xl sm:bg-transparent sm:text-neutral-800 sm:hover:bg-neutral-100 active:scale-95 transition-all cursor-pointer shrink-0 sm:min-w-[40px] sm:min-h-[40px] flex items-center justify-center"
              aria-label="Open Menu"
            >
              <Menu className="w-5 h-5 sm:w-7 sm:h-7 stroke-[2.2]" />
            </button>

            <div
              onClick={() => onSelectModule('grid')}
              className="flex items-center gap-2 sm:gap-3.5 cursor-pointer group min-w-0"
            >
              <img
                src={BRAND_LOGO_URL}
                alt="Advance Auto Logo"
                className="w-8 h-8 sm:w-12 sm:h-12 object-contain transition-transform duration-200 group-hover:scale-105 shrink-0"
              />
              {/* Phone-only single-line Android-style title */}
              <span className="sm:hidden text-[11.5px] min-[375px]:text-[12.5px] min-[400px]:text-[13.5px] font-extrabold text-[#1ea74d] uppercase tracking-tight whitespace-nowrap truncate">
                ADVANCE AUTO MOTOR TRADING
              </span>
              {/* Desktop/tablet original 2-line title */}
              <div className="hidden sm:block leading-tight min-w-0">
                <span className="text-xl font-black text-[#1ea74d] tracking-wide uppercase block leading-none truncate">
                  ADVANCE AUTO
                </span>
                <span className="text-xs font-extrabold text-neutral-800 tracking-[0.18em] uppercase block mt-1 truncate">
                  MOTOR TRADING
                </span>
              </div>
            </div>
          </div>

          {/* Right: Android-style Edit Pencil on Phone (< sm) */}
          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            title="Change Username & Password"
            aria-label="Edit Account Credentials"
            className="sm:hidden w-9 h-9 rounded-xl border border-[#1ea74d]/40 bg-white text-[#1ea74d] hover:bg-emerald-50/70 active:scale-95 transition-all cursor-pointer flex items-center justify-center shadow-2xs shrink-0"
          >
            <Pencil className="w-[17px] h-[17px] stroke-[2]" />
          </button>

          {/* Right: Original User Role & Logout on Tablet/Laptop/Desktop (sm+) */}
          <div className="hidden sm:flex items-center gap-3.5 shrink-0">
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              title="Change Username & Password"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-600 hover:text-[#1ea74d] hover:bg-neutral-100/80 px-2.5 py-1.5 rounded-xl transition-colors cursor-pointer"
            >
              <span>{user.fullName}</span>
            </button>
            <button
              onClick={onLogout}
              className="px-3.5 py-2 rounded-xl text-sm font-bold text-neutral-600 hover:text-rose-600 hover:bg-neutral-50 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5 border border-neutral-200/80 shadow-2xs"
              title="Logout from Management Portal"
              aria-label="Logout"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Screen Content Viewport - Full screen for Search Portal & wide horizontal grid */}
      <main
        className={`flex-1 w-full pb-6 pb-safe sm:pb-0 ${
          moduleFlipPhase !== 'idle' ? 'screen-flip-stage overflow-x-hidden ' : ''
        }${
          activeModule === 'search'
            ? 'px-3 sm:px-6 lg:px-10 py-2.5 sm:py-4'
            : activeModule === 'grid'
            ? 'max-w-[1440px] mx-auto px-3.5 sm:px-8 lg:px-10 py-4 sm:py-8'
            : 'max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-3 sm:py-6'
        }`}
      >
        <div className={moduleFlipClass}>{children}</div>
      </main>

      {/* Slide Drawer Menu for Hamburger Navigation */}
      <GarageSideMenu
        isOpen={drawerOpen}
        onOpen={() => setDrawerOpen(true)}
        onClose={() => setDrawerOpen(false)}
        onExitToRoleSelection={onLogout}
        isDarkTheme={isDarkTheme}
        onToggleDarkTheme={onToggleDarkTheme}
        user={user}
        isTvDisplayMode={user.badge === 'TV ONLY'}
      />

      {/* Account Username & Password Modal */}
      <ChangeAccountCredentialsModal
        isOpen={profileModalOpen}
        user={user}
        isDarkTheme={isDarkTheme}
        onClose={() => setProfileModalOpen(false)}
        onSaved={(updates) => {
          onUserProfileUpdated?.(updates);
        }}
      />
    </div>
  );
};

