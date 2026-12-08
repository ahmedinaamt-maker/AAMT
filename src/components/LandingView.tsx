import React, { useState, useRef, useEffect } from 'react';
import { 
  Menu, 
  X, 
  Upload, 
  Check, 
  Settings, 
  Wrench, 
  ShieldCheck, 
  Laptop, 
  Smartphone,
  ChevronRight,
  Info
} from 'lucide-react';

interface LandingViewProps {
  onOpenManagementPortal: () => void;
  activeBaysCount?: number;
  queueCount?: number;
  appointmentsCount?: number;
}

export const LandingView: React.FC<LandingViewProps> = ({
  onOpenManagementPortal,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [logoSrc, setLogoSrc] = useState<string | null>(() => {
    return localStorage.getItem('aat_uploaded_logo') || '/logo.png';
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const result = event.target?.result as string;
        setLogoSrc(result);
        localStorage.setItem('aat_uploaded_logo', result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveLogo = () => {
    setLogoSrc(null);
    localStorage.removeItem('aat_uploaded_logo');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div className="min-h-screen bg-white text-neutral-900 flex flex-col justify-between selection:bg-[#1ea74d] selection:text-white relative">
      {/* Hidden file input for logo upload */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept="image/*"
        className="hidden"
      />

      {/* Top Bar with Hamburger Menu (Matching Android screen) */}
      <header className="w-full px-5 py-4 flex items-center justify-between border-b border-neutral-100 bg-white">
        <button
          onClick={() => setDrawerOpen(true)}
          className="p-2 -ml-2 rounded-lg text-neutral-800 hover:bg-neutral-100 transition-colors cursor-pointer"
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

      {/* Main Content Area: Centered container matching mobile app screenshot layout */}
      <main className="flex-1 w-full max-w-md mx-auto px-6 py-6 sm:py-10 flex flex-col justify-between">
        <div className="flex-1 flex flex-col justify-center">
          {/* 1. Logo Area (Configured to be empty as requested, with easy upload / placement slot) */}
          <div className="flex flex-col items-center justify-center mb-6">
            {logoSrc ? (
              <div className="relative group">
                <img
                  src={logoSrc}
                  alt="Advance Auto Motor Trading Logo"
                  className="w-24 h-24 sm:w-28 sm:h-28 object-contain"
                  onError={() => setLogoSrc(null)}
                />
                <button
                  onClick={handleRemoveLogo}
                  className="absolute -top-2 -right-2 bg-neutral-900 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity text-xs"
                  title="Remove custom logo"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              /* Dedicated Empty Logo Place with clear instruction */
              <div
                onClick={() => fileInputRef.current?.click()}
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl border-2 border-dashed border-neutral-200 hover:border-[#1ea74d] bg-neutral-50/70 hover:bg-neutral-50 transition-all flex flex-col items-center justify-center p-2 text-center cursor-pointer group"
                title="Click to select logo image or place logo.png inside /public/"
              >
                <div className="w-8 h-8 rounded-full bg-neutral-200/60 group-hover:bg-[#1ea74d]/10 flex items-center justify-center text-neutral-400 group-hover:text-[#1ea74d] transition-colors mb-1">
                  <Upload className="w-4 h-4" />
                </div>
                <span className="text-[10px] font-bold text-neutral-400 group-hover:text-[#1ea74d] uppercase tracking-wide">
                  Logo Area
                </span>
                <span className="text-[9px] text-neutral-400 leading-tight">
                  Click to add
                </span>
              </div>
            )}
          </div>

          {/* 2. Main Title & Subtitle (Exact green & black styling from screenshot) */}
          <div className="text-center mb-8">
            <h1 className="text-3xl sm:text-4xl font-extrabold text-[#1ea74d] tracking-wide uppercase leading-none">
              ADVANCE AUTO
            </h1>
            <h2 className="text-base sm:text-lg font-bold text-neutral-900 tracking-wider uppercase mt-1.5">
              MOTOR TRADING
            </h2>

            {/* 3. Short 2-line Description from screenshot */}
            <p className="text-xs sm:text-[13px] text-neutral-500 max-w-[280px] sm:max-w-xs mx-auto mt-2 leading-relaxed">
              Reliable motorcycle servicing, oil life tracking, and seamless slot bookings.
            </p>
          </div>

          {/* 4. Section Label */}
          <div className="w-full mb-3 text-left">
            <span className="text-[11px] font-bold text-neutral-500 tracking-wider uppercase">
              SELECT PORTAL TO OPEN
            </span>
          </div>

          {/* 5. Management Portal Card (Single Card - Rider Portal omitted as instructed) */}
          <div
            onClick={onOpenManagementPortal}
            className="w-full bg-white border-2 border-[#1ea74d] rounded-2xl p-4 shadow-sm hover:shadow-md transition-all cursor-pointer flex items-center gap-4 group"
          >
            {/* Gear / Mechanical Badge Icon matching screenshot */}
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-neutral-950 flex items-center justify-center p-2.5 shrink-0 shadow-sm relative overflow-hidden">
              {/* Golden Gear Artwork simulation */}
              <div className="absolute inset-0 bg-radial from-amber-600/20 to-neutral-950" />
              <div className="relative text-amber-400 flex items-center justify-center">
                <Settings className="w-8 h-8 animate-[spin_12s_linear_infinite]" />
                <Wrench className="w-4 h-4 text-amber-200 absolute -bottom-0.5 -right-0.5" />
              </div>
            </div>

            {/* Content Text */}
            <div className="flex-1">
              <h3 className="text-sm sm:text-base font-bold text-neutral-900 group-hover:text-[#1ea74d] transition-colors">
                Management Portal
              </h3>
              <p className="text-[11px] sm:text-xs text-neutral-500 leading-snug mt-1">
                Review logs, schedule release windows, set booking conditions, and access the Appointment desk.
              </p>
            </div>
          </div>

          {/* Architecture info pill */}
          <div className="mt-4 p-2.5 rounded-xl bg-neutral-50 border border-neutral-100 flex items-center gap-2 text-[11px] text-neutral-500">
            <Info className="w-4 h-4 text-[#1ea74d] shrink-0" />
            <span>
              Bike Rider Portal is actively running on Android mobile devices for road riders.
            </span>
          </div>
        </div>

        {/* 6. Primary Action Button: "OPEN MANAGEMENT PORTAL" (Exact green solid button from screenshot) */}
        <div className="w-full pt-8 pb-4">
          <button
            onClick={onOpenManagementPortal}
            className="w-full py-4 px-6 bg-[#1ea74d] hover:bg-[#188a3f] active:scale-[0.99] text-white font-bold text-sm tracking-wider uppercase rounded-xl transition-all shadow-md shadow-[#1ea74d]/20 cursor-pointer flex items-center justify-center gap-2"
          >
            <span>OPEN MANAGEMENT PORTAL</span>
          </button>
        </div>
      </main>

      {/* Side Drawer Menu for Hamburger */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex">
          <div className="w-80 max-w-[85vw] bg-white h-full shadow-2xl p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-neutral-100 mb-6">
                <div>
                  <h3 className="text-base font-extrabold text-[#1ea74d]">ADVANCE AUTO</h3>
                  <p className="text-xs font-bold text-neutral-900">MOTOR TRADING</p>
                </div>
                <button
                  onClick={() => setDrawerOpen(false)}
                  className="p-1 rounded-lg text-neutral-400 hover:text-neutral-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Drawer Links */}
              <div className="space-y-3 text-sm">
                <button
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenManagementPortal();
                  }}
                  className="w-full p-3 rounded-xl bg-neutral-50 hover:bg-[#1ea74d]/10 text-neutral-900 hover:text-[#1ea74d] font-semibold flex items-center justify-between text-left transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="w-5 h-5 text-[#1ea74d]" />
                    <span>Management Portal</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-neutral-400" />
                </button>

                <div className="p-3.5 rounded-xl border border-neutral-100 bg-neutral-50/50 text-xs text-neutral-600 space-y-2">
                  <div className="font-bold text-neutral-900 flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-[#1ea74d]" />
                    <span>Mobile App Architecture</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    The <strong>Bike Rider Portal</strong> is kept on the Android APK for mobile motorcycle technicians and riders. This web app connects to the identical database for central management.
                  </p>
                </div>

                {/* Logo instructions helper */}
                <div className="p-3.5 rounded-xl border border-dashed border-[#1ea74d]/40 bg-[#1ea74d]/5 text-xs text-neutral-700 space-y-1.5">
                  <div className="font-bold text-[#1ea74d] flex items-center gap-1.5">
                    <Upload className="w-4 h-4" />
                    <span>How to Upload Your Logo</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-neutral-600">
                    Place your logo file as <code className="bg-white px-1.5 py-0.5 rounded font-mono font-bold text-neutral-900 border border-neutral-200">/public/logo.png</code> in the project root, or click the <strong>&quot;Logo Area&quot;</strong> box on the main screen to upload it directly from your device.
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-neutral-100 text-xs text-neutral-400 text-center">
              Advance Auto Motor Trading &copy; 2026
            </div>
          </div>

          <div className="flex-1" onClick={() => setDrawerOpen(false)} />
        </div>
      )}
    </div>
  );
};
