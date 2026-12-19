import React, { useState } from 'react';
import { 
  LogOut, 
  Menu,
} from 'lucide-react';
import { AuthUser } from '../types';
import { BRAND_LOGO_URL } from '../assets/brandLogo';
import { GarageSideMenu } from './GarageSideMenu';
import { ChangeAccountCredentialsModal } from './ChangeAccountCredentialsModal';

export type ActiveModule = 
  | 'search'
  | 'appointments'
  | 'performance'
  | 'staff'
  | 'access'
  | 'traffic'
  | 'queue';

export type DashboardViewMode = ActiveModule | 'grid';
export type ScreenFlipPhase = 'idle' | 'out-forward' | 'in-forward' | 'out-back' | 'in-back';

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
  children,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const moduleFlipClass =
    moduleFlipPhase === 'out-forward'
      ? 'animate-screen-flip-out-forward'
      : moduleFlipPhase === 'in-forward'
      ? 'animate-screen-flip-in-forward'
      : moduleFlipPhase === 'out-back'
      ? 'animate-screen-flip-out-back'
      : moduleFlipPhase === 'in-back'
      ? 'animate-screen-flip-in-back'
      : '';

  return (
    <div className="min-h-screen bg-transparent text-neutral-900 flex flex-col selection:bg-[#1ea74d] selection:text-white relative z-10">
      {/* Clean Navigation Header Scaled for Laptop & Desktop */}
      <header className="border-b border-neutral-100 bg-white/90 backdrop-blur-xs sticky top-0 z-40 shadow-2xs">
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
                src={BRAND_LOGO_URL}
                alt="Advance Auto Logo"
                className="w-10 h-10 sm:w-12 sm:h-12 object-contain transition-transform duration-200 group-hover:scale-105"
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
          <div className="flex items-center gap-2.5 sm:gap-3.5">
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              title="Change Username & Password"
              className="text-xs sm:text-sm font-semibold text-neutral-600 hover:text-[#1ea74d] hover:bg-neutral-100/80 px-2.5 py-1.5 rounded-xl transition-colors cursor-pointer truncate max-w-[130px] sm:max-w-none"
            >
              {user.fullName}
            </button>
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
          moduleFlipPhase !== 'idle' ? 'screen-flip-stage overflow-x-hidden ' : ''
        }${
          activeModule === 'search'
            ? 'px-3 sm:px-6 lg:px-10 py-2 sm:py-4'
            : activeModule === 'grid'
            ? 'max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-8'
            : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6'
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
