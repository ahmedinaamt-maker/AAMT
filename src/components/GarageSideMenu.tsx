import React, { useState, useEffect, useRef } from 'react';
import {
  Info,
  Sun,
  Moon,
  LogOut,
  MapPin,
  Pencil,
  X,
  Loader2,
  Check,
  AlertCircle,
} from 'lucide-react';
import { BRAND_LOGO_URL } from '../assets/brandLogo';
import { AuthUser } from '../types';
import {
  GarageDetailsData,
  GarageTimingsData,
  loadCachedGarageDetails,
  loadCachedGarageTimings,
  computeOperatingHours,
  subscribeToGarageDetails,
  saveGarageDetailsToFirebase,
  subscribeToGarageTimings,
} from '../services/firebaseGarageService';

const APP_VERSION = '2.5.7';

export function isManagementRole(user?: AuthUser | null): boolean {
  if (!user) return false;
  const role = String(user.role || '').toUpperCase().trim();
  const badge = String(user.badge || '').toUpperCase().trim();
  const username = String(user.username || '').toLowerCase().trim();

  if (role === 'RIDER' || badge === 'RIDER' || badge === 'TV ONLY') {
    return false;
  }

  return (
    role === 'MANAGEMENT' ||
    role === 'MANAGER' ||
    role === 'ADMINISTRATOR' ||
    role === 'WORKSHOP SUPERVISOR' ||
    badge === 'MANAGEMENT' ||
    badge === 'MANAGER' ||
    username === 'admin'
  );
}

interface GarageSideMenuProps {
  isOpen: boolean;
  onOpen?: () => void;
  onClose: () => void;
  onExitToRoleSelection: () => void;
  isDarkTheme: boolean;
  onToggleDarkTheme: () => void;
  user?: AuthUser | null;
  isTvDisplayMode?: boolean;
}

export const GarageSideMenu: React.FC<GarageSideMenuProps> = ({
  isOpen,
  onOpen,
  onClose,
  onExitToRoleSelection,
  isDarkTheme,
  onToggleDarkTheme,
  user,
  isTvDisplayMode = false,
}) => {
  const canEditManagement = isManagementRole(user);

  const [garageDetails, setGarageDetails] = useState<GarageDetailsData>(() =>
    loadCachedGarageDetails()
  );
  const [garageTimings, setGarageTimings] = useState<GarageTimingsData>(() =>
    loadCachedGarageTimings()
  );

  // Edit Location Modal state
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [draftLocation, setDraftLocation] = useState<GarageDetailsData>(garageDetails);
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  // Live RTDB subscriptions for Location & Timings
  useEffect(() => {
    const unsubDetails = subscribeToGarageDetails((liveDetails) => {
      setGarageDetails(liveDetails);
    });
    const unsubTimings = subscribeToGarageTimings((liveTimings) => {
      setGarageTimings(liveTimings);
    });

    return () => {
      unsubDetails();
      unsubTimings();
    };
  }, []);

  // Swipe-to-open gesture from left screen edge (strictly disabled in TV Display mode)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      const inTvMode =
        isTvDisplayMode || document.body.dataset.tvMode === 'true';
      if (inTvMode || !e.touches.length) {
        touchStartRef.current = null;
        return;
      }
      const touch = e.touches[0];
      // Edge swipe zone to open drawer, or any touch inside open drawer to swipe close
      if ((!isOpen && touch.clientX <= 28) || isOpen) {
        touchStartRef.current = { x: touch.clientX, y: touch.clientY };
      } else {
        touchStartRef.current = null;
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (!touchStartRef.current || !e.changedTouches.length) return;
      const inTvMode =
        isTvDisplayMode || document.body.dataset.tvMode === 'true';
      if (inTvMode) {
        touchStartRef.current = null;
        return;
      }
      const touch = e.changedTouches[0];
      const deltaX = touch.clientX - touchStartRef.current.x;
      const deltaY = Math.abs(touch.clientY - touchStartRef.current.y);
      touchStartRef.current = null;

      if (deltaY > 45) return;

      if (!isOpen && deltaX > 55 && onOpen) {
        onOpen();
      } else if (isOpen && deltaX < -55) {
        onClose();
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [isOpen, isTvDisplayMode, onOpen, onClose]);

  if (!isOpen) return null;

  // Build Google Maps URL according to exact specification
  const usesDefaultWukair =
    garageDetails.garageBuilding.includes('5G5F+363') ||
    garageDetails.garageStreet.includes('Al Wukair');
  const rawMapsQuery = usesDefaultWukair
    ? '5G5F+363, Al Wukair'
    : `${garageDetails.garageBuilding} ${garageDetails.garageStreet} ${garageDetails.garageZone} ${garageDetails.garageArea}`.trim();
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    rawMapsQuery
  )}`;

  // Compute All Days operating hours automatically from Shift A start & Shift B end
  const { displayHours } = computeOperatingHours(
    garageTimings.shiftATiming,
    garageTimings.shiftBTiming
  );

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLocation(true);
    setLocationError(null);
    try {
      await saveGarageDetailsToFirebase(draftLocation);
      setGarageDetails(draftLocation);
      setShowLocationModal(false);
    } catch (err: any) {
      setLocationError(err?.message || 'Failed to save location to cloud.');
    } finally {
      setSavingLocation(false);
    }
  };

  const drawerBg = isDarkTheme
    ? 'bg-neutral-900 text-neutral-100 border-r border-neutral-800'
    : 'bg-white text-neutral-900';
  const sectionTitleCls = isDarkTheme
    ? 'text-[11px] font-bold text-neutral-400 uppercase tracking-wider'
    : 'text-[11px] font-bold text-neutral-500 uppercase tracking-wider';
  const cardBg = isDarkTheme
    ? 'bg-neutral-800/80 border-neutral-700/80'
    : 'bg-white border-neutral-200/90';
  const rowHoverCls = isDarkTheme
    ? 'hover:bg-neutral-800 border-transparent hover:border-neutral-700'
    : 'hover:bg-neutral-50 border-transparent hover:border-neutral-200/70';
  const dividerCls = isDarkTheme ? 'border-neutral-800' : 'border-neutral-100';
  const modalSurface = isDarkTheme
    ? 'bg-neutral-900 border-neutral-700 text-neutral-100'
    : 'bg-white border-neutral-200 text-neutral-900';
  const modalInput = isDarkTheme
    ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder-neutral-500 focus:border-[#1ea74d]'
    : 'bg-neutral-50 border-neutral-200 text-neutral-900 placeholder-neutral-400 focus:border-[#1ea74d]';

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex">
      {/* Slide-over Drawer Panel */}
      <aside
        className={`w-[320px] max-w-[88vw] h-full shadow-2xl flex flex-col justify-between overflow-y-auto px-5 py-6 transition-colors duration-200 ${drawerBg}`}
      >
        <div className="space-y-5">
          {/* 1. Drawer Header */}
          <div className={`flex items-center justify-between gap-2 pb-4 border-b ${dividerCls}`}>
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={BRAND_LOGO_URL}
                alt="Advance Auto Motor Trading"
                className="w-12 h-12 object-contain shrink-0"
              />
              <div className="min-w-0">
                <h3 className="text-[14px] font-extrabold text-[#1ea74d] tracking-wide uppercase leading-tight">
                  ADVANCE AUTO MOTOR TRADING
                </h3>
                <span
                  className={`text-xs font-medium block mt-0.5 ${
                    isDarkTheme ? 'text-neutral-400' : 'text-neutral-500'
                  }`}
                >
                  Garage App Options
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 self-start ${
                isDarkTheme
                  ? 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800'
                  : 'text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100'
              }`}
              aria-label="Close Menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 2. APP SETTINGS Section */}
          <div>
            <h4 className={`${sectionTitleCls} mb-2`}>APP SETTINGS</h4>
            <button
              type="button"
              onClick={onToggleDarkTheme}
              className={`w-full flex items-center justify-between py-2.5 px-2.5 rounded-xl border transition-all cursor-pointer group ${rowHoverCls}`}
            >
              <div className="flex items-center gap-3">
                <span className="w-6 h-6 rounded-full bg-[#1ea74d] text-white flex items-center justify-center shrink-0">
                  <Info className="w-3.5 h-3.5 stroke-[2.5]" />
                </span>
                <span className="text-sm font-bold">
                  {isDarkTheme ? 'Dark Theme' : 'Light Theme'}
                </span>
              </div>
              <span
                className={`p-1 rounded-lg transition-transform duration-300 ${
                  isDarkTheme ? 'rotate-180 scale-110' : 'rotate-0 group-hover:rotate-45'
                }`}
              >
                {isDarkTheme ? (
                  <Moon className="w-5 h-5 text-[#1ea74d] stroke-[2.2]" />
                ) : (
                  <Sun className="w-5 h-5 text-[#1ea74d] stroke-[2.2]" />
                )}
              </span>
            </button>
          </div>

          {/* 3. NAVIGATION SHORTCUTS Section */}
          <div>
            <h4 className={`${sectionTitleCls} mb-2`}>NAVIGATION SHORTCUTS</h4>
            <button
              type="button"
              onClick={() => {
                onClose();
                onExitToRoleSelection();
              }}
              className={`w-full flex items-center gap-3 py-2.5 px-2.5 rounded-xl border text-left transition-colors cursor-pointer ${rowHoverCls}`}
            >
              <LogOut className="w-5 h-5 text-[#1ea74d] stroke-[2.2] shrink-0 ml-0.5" />
              <span className="text-sm font-bold">Exit to Role Selection</span>
            </button>
          </div>

          {/* 4. GARAGE INFORMATION (QATAR) Section */}
          <div className="space-y-3">
            <h4 className={sectionTitleCls}>GARAGE INFORMATION (QATAR)</h4>

            {/* Card 1 — Location Card */}
            <div className={`border rounded-2xl p-4 shadow-2xs space-y-3 ${cardBg}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin className="w-4 h-4 text-[#1ea74d] shrink-0 fill-[#1ea74d]/15" />
                  <span className="text-xs font-extrabold tracking-wide uppercase truncate">
                    {garageDetails.garageName}
                  </span>
                </div>
                {canEditManagement && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftLocation(garageDetails);
                      setLocationError(null);
                      setShowLocationModal(true);
                    }}
                    className="text-[#1ea74d] hover:opacity-75 p-0.5 cursor-pointer shrink-0"
                    title="Edit Garage Location"
                    aria-label="Edit Garage Location"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div
                className={`text-xs space-y-1.5 font-medium leading-relaxed ${
                  isDarkTheme ? 'text-neutral-300' : 'text-neutral-600'
                }`}
              >
                <div>{garageDetails.garageBuilding}</div>
                <div>{garageDetails.garageStreet}</div>
                <div>{garageDetails.garageZone}</div>
                <div>{garageDetails.garageArea}</div>
              </div>

              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 bg-[#1ea74d] hover:bg-[#188a3f] active:scale-[0.99] text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 shadow-sm transition-all"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Open Google Maps</span>
              </a>
            </div>

            {/* Card 2 — Garage Timings Card */}
            <div className={`border rounded-2xl p-4 shadow-2xs space-y-2.5 ${cardBg}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#1ea74d] text-white flex items-center justify-center shrink-0">
                    <Info className="w-3 h-3 stroke-[2.5]" />
                  </span>
                  <span className="text-xs font-extrabold tracking-wide uppercase">
                    GARAGE TIMINGS
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
                <span className="font-bold">All Days:</span>
                <span
                  className={`font-medium tabular-nums ${
                    isDarkTheme ? 'text-neutral-300' : 'text-neutral-600'
                  }`}
                >
                  {displayHours}
                </span>
              </div>

              <div className={`pt-2 border-t space-y-1 text-xs ${dividerCls}`}>
                <span className="font-bold text-[11px] block">Note:</span>
                <p
                  className={`leading-relaxed ${
                    isDarkTheme ? 'text-neutral-300' : 'text-neutral-600'
                  }`}
                >
                  {garageTimings.fridayNote}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 5. Footer */}
        <div
          className={`pt-4 mt-5 border-t text-[11px] font-medium ${dividerCls} ${
            isDarkTheme ? 'text-neutral-500' : 'text-neutral-400'
          }`}
        >
          Build v{APP_VERSION} &bull; Live Cloud Sync
        </div>
      </aside>

      {/* Backdrop click to close */}
      <div className="flex-1" onClick={onClose} />

      {/* Edit Location Modal (Management Only) */}
      {showLocationModal && canEditManagement && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-md border rounded-2xl p-6 shadow-2xl space-y-4 ${modalSurface}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-[#1ea74d]" />
                <h3 className="text-base font-bold">Edit Garage Location</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowLocationModal(false)}
                className="p-1 rounded-lg text-neutral-400 hover:text-neutral-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {locationError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{locationError}</span>
              </div>
            )}

            <form onSubmit={handleSaveLocation} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Garage Name</label>
                <input
                  type="text"
                  required
                  value={draftLocation.garageName}
                  onChange={(e) =>
                    setDraftLocation({ ...draftLocation, garageName: e.target.value })
                  }
                  className={`w-full px-3 py-2 border rounded-xl focus:outline-none ${modalInput}`}
                  placeholder="ADVANCE AUTO MOTOR TRADING"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Building Info</label>
                  <input
                    type="text"
                    required
                    value={draftLocation.garageBuilding}
                    onChange={(e) =>
                      setDraftLocation({ ...draftLocation, garageBuilding: e.target.value })
                    }
                    className={`w-full px-3 py-2 border rounded-xl focus:outline-none ${modalInput}`}
                    placeholder="5G5F+363"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Street Info</label>
                  <input
                    type="text"
                    required
                    value={draftLocation.garageStreet}
                    onChange={(e) =>
                      setDraftLocation({ ...draftLocation, garageStreet: e.target.value })
                    }
                    className={`w-full px-3 py-2 border rounded-xl focus:outline-none ${modalInput}`}
                    placeholder="Al Wukair"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Zone Info</label>
                  <input
                    type="text"
                    required
                    value={draftLocation.garageZone}
                    onChange={(e) =>
                      setDraftLocation({ ...draftLocation, garageZone: e.target.value })
                    }
                    className={`w-full px-3 py-2 border rounded-xl focus:outline-none ${modalInput}`}
                    placeholder="Doha"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Area / Country</label>
                  <input
                    type="text"
                    required
                    value={draftLocation.garageArea}
                    onChange={(e) =>
                      setDraftLocation({ ...draftLocation, garageArea: e.target.value })
                    }
                    className={`w-full px-3 py-2 border rounded-xl focus:outline-none ${modalInput}`}
                    placeholder="Qatar"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLocationModal(false)}
                  disabled={savingLocation}
                  className="px-4 py-2 rounded-xl border border-neutral-300 font-semibold text-neutral-600 hover:bg-neutral-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingLocation}
                  className="px-4 py-2 rounded-xl bg-[#1ea74d] hover:bg-[#188a3f] text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {savingLocation ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
