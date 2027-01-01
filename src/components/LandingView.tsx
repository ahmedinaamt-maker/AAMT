import React, { useState } from 'react';
import {
  Menu,
  Settings,
  Wrench,
  Info,
} from 'lucide-react';
import { BRAND_LOGO_URL } from '../assets/brandLogo';
import { GarageSideMenu } from './GarageSideMenu';

interface LandingViewProps {
  onOpenManagementPortal: () => void;
  isDarkTheme?: boolean;
  onToggleDarkTheme?: () => void;
  onExitToRoleSelection?: () => void;
  activeBaysCount?: number;
  queueCount?: number;
  appointmentsCount?: number;
  hideBrandLogo?: boolean;
}

export const LandingView: React.FC<LandingViewProps> = ({
  onOpenManagementPortal,
  isDarkTheme = false,
  onToggleDarkTheme,
  onExitToRoleSelection,
  hideBrandLogo = false,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="min-h-screen bg-transparent text-neutral-900 flex flex-col justify-between selection:bg-[#1ea74d] selection:text-white relative z-10">
      {/* Top Bar with Hamburger Menu */}
      <header className="w-full px-4 sm:px-5 h-14 sm:h-auto sm:py-4 flex items-center justify-between border-b border-neutral-100 bg-white/85 backdrop-blur-xs">
        <button
          onClick={() => setDrawerOpen(true)}
          className="p-2 -ml-1.5 sm:-ml-2 rounded-xl sm:rounded-lg text-neutral-800 hover:bg-neutral-100 active:scale-95 transition-all cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center sm:min-w-0 sm:min-h-0"
          aria-label="Open Menu"
        >
          <Menu className="w-6 h-6 stroke-[2.2]" />
        </button>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider hidden sm:inline">
            Web Management Edition
          </span>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-md mx-auto px-5 sm:px-6 py-4 sm:py-10 flex flex-col justify-between pb-safe">
        <div className="flex-1 flex flex-col justify-center">
          {/* 1. Permanent Built-In Logo */}
          <div className="flex flex-col items-center justify-center mb-1">
            <img
              data-brand-logo-target="true"
              src={BRAND_LOGO_URL}
              alt="Advance Auto Motor Trading Logo"
              className={`w-28 h-28 sm:w-40 sm:h-40 object-contain select-none ${
                hideBrandLogo ? 'opacity-0' : 'opacity-100'
              }`}
            />
          </div>

          {/* 2. Main Title & Subtitle */}
          <div className="text-center mb-6 sm:mb-8">
            <h1 className="text-[28px] sm:text-4xl font-extrabold text-[#1ea74d] tracking-wide uppercase leading-none">
              ADVANCE AUTO
            </h1>
            <h2 className="text-sm sm:text-lg font-bold text-neutral-900 tracking-[0.18em] sm:tracking-wider uppercase mt-1.5">
              MOTOR TRADING
            </h2>

            <p className="text-xs sm:text-[13px] text-neutral-500 max-w-[270px] sm:max-w-xs mx-auto mt-2 leading-relaxed">
              Reliable motorcycle servicing, oil life tracking, and seamless slot bookings.
            </p>
          </div>

          {/* 4. Section Label */}
          <div className="w-full mb-2.5 sm:mb-3 text-left">
            <span className="text-[11px] font-bold text-neutral-500 tracking-wider uppercase">
              SELECT PORTAL TO OPEN
            </span>
          </div>

          {/* 5. Management Portal Card */}
          <div
            onClick={onOpenManagementPortal}
            className="w-full bg-white border-2 border-[#1ea74d] rounded-2xl p-4 shadow-sm hover:shadow-md active:scale-[0.99] transition-all cursor-pointer flex items-center gap-3.5 sm:gap-4 group"
          >
            <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl bg-neutral-950 flex items-center justify-center p-2.5 shrink-0 shadow-sm relative overflow-hidden">
              <div className="absolute inset-0 bg-radial from-amber-600/20 to-neutral-950" />
              <div className="relative text-amber-400 flex items-center justify-center">
                <Settings className="w-7 h-7 sm:w-8 sm:h-8 animate-[spin_12s_linear_infinite]" />
                <Wrench className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-200 absolute -bottom-0.5 -right-0.5" />
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <h3 className="text-[15px] sm:text-base font-bold text-neutral-900 group-hover:text-[#1ea74d] transition-colors">
                Management Portal
              </h3>
              <p className="text-xs text-neutral-500 leading-snug mt-0.5 sm:mt-1">
                Review logs, schedule release windows, set booking conditions, and access the Appointment desk.
              </p>
            </div>
          </div>

          {/* Architecture info pill */}
          <div className="mt-3.5 sm:mt-4 p-3 sm:p-2.5 rounded-xl bg-neutral-50/90 border border-neutral-200/70 sm:border-neutral-100 flex items-center gap-2.5 sm:gap-2 text-[11px] text-neutral-500">
            <Info className="w-4 h-4 text-[#1ea74d] shrink-0" />
            <span>
              Bike Rider Portal is actively running on Android mobile devices for road riders.
            </span>
          </div>
        </div>

        {/* 6. Primary Action Button: "OPEN MANAGEMENT PORTAL" */}
        <div className="w-full pt-5 sm:pt-8 pb-3 sm:pb-4">
          <button
            onClick={onOpenManagementPortal}
            className="w-full min-h-[52px] sm:min-h-0 py-3.5 sm:py-4 px-6 bg-[#1ea74d] hover:bg-[#188a3f] active:scale-[0.98] text-white font-bold text-sm tracking-wider uppercase rounded-2xl sm:rounded-xl transition-all shadow-md shadow-[#1ea74d]/25 sm:shadow-[#1ea74d]/20 cursor-pointer flex items-center justify-center gap-2"
          >
            <span>OPEN MANAGEMENT PORTAL</span>
          </button>
        </div>
      </main>

      {/* Side Drawer Menu for Hamburger */}
      <GarageSideMenu
        isOpen={drawerOpen}
        onOpen={() => setDrawerOpen(true)}
        onClose={() => setDrawerOpen(false)}
        onExitToRoleSelection={() => {
          setDrawerOpen(false);
          if (onExitToRoleSelection) onExitToRoleSelection();
        }}
        isDarkTheme={isDarkTheme}
        onToggleDarkTheme={() => onToggleDarkTheme && onToggleDarkTheme()}
      />
    </div>
  );
};
