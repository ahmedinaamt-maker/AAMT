import React, { useState, useEffect, useMemo } from 'react';
import { 
  Gauge, 
  Settings, 
  CheckCircle2, 
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import { BayInfo } from '../../types';
import {
  subscribeToGarageTraffic,
  fetchGarageTraffic,
  updateGarageTrafficThresholds,
  DailyTrafficRecord,
  DEFAULT_GARAGE_TRAFFIC,
} from '../../services/firebaseTrafficService';

interface GarageTrafficStatusProps {
  bays?: BayInfo[];
  onUpdateBayStatus?: (bayId: string, newStatus: BayInfo['status']) => void;
  onClearBay?: (bayId: string) => void;
}

export const GarageTrafficStatus: React.FC<GarageTrafficStatusProps> = () => {
  // 1. Status Thresholds (Linked with RTDB node "garage_traffic")
  const [notBusyMax, setNotBusyMax] = useState<number>(DEFAULT_GARAGE_TRAFFIC.not_busy_max);
  const [moderateMax, setModerateMax] = useState<number>(DEFAULT_GARAGE_TRAFFIC.moderate_max);

  // Inputs for threshold form
  const [notBusyInput, setNotBusyInput] = useState<string>(String(DEFAULT_GARAGE_TRAFFIC.not_busy_max));
  const [moderateInput, setModerateInput] = useState<string>(String(DEFAULT_GARAGE_TRAFFIC.moderate_max));

  // 2. Active Bikes Occupancy Count (Linked with RTDB node "garage_traffic")
  const [occupancyCount, setOccupancyCount] = useState<number>(DEFAULT_GARAGE_TRAFFIC.bikes_count);

  // 3. 7-Day Traffic History Data
  const [historyData, setHistoryData] = useState<DailyTrafficRecord[]>(DEFAULT_GARAGE_TRAFFIC.history || []);

  // 4. Live RTDB Connection & Sync State
  const [loading, setLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Real-time synchronization with Firebase Realtime Database node "garage_traffic"
  useEffect(() => {
    setLoading(true);

    const unsubscribe = subscribeToGarageTraffic(
      (data) => {
        setOccupancyCount(data.bikes_count);
        setNotBusyMax(data.not_busy_max);
        setModerateMax(data.moderate_max);
        setNotBusyInput(String(data.not_busy_max));
        setModerateInput(String(data.moderate_max));

        if (data.history && data.history.length > 0) {
          setHistoryData(data.history);
        }
        if (data.last_updated) {
          setLastUpdated(data.last_updated);
        }
        setLoading(false);
      },
      (err) => {
        console.error('Realtime Database listener error for garage_traffic:', err);
        setLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, []);

  // Sync inputs if thresholds change
  useEffect(() => {
    setNotBusyInput(String(notBusyMax));
  }, [notBusyMax]);

  useEffect(() => {
    setModerateInput(String(moderateMax));
  }, [moderateMax]);

  // Determine occupancy status based on configured threshold rules
  const occupancyTier = useMemo(() => {
    if (occupancyCount <= notBusyMax) {
      return {
        label: 'NOT BUSY',
        colorClass: 'text-[#1ea74d]',
        dotColorClass: 'bg-[#1ea74d]',
        borderClass: 'border-[#1ea74d]',
        headerBadgeBg: 'bg-white text-emerald-950 border-2 border-emerald-300 shadow-lg shadow-black/10',
        badgeBg: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
        barColor: 'bg-[#86efac]',
      };
    }
    if (occupancyCount <= moderateMax) {
      return {
        label: 'MODERATE',
        colorClass: 'text-amber-500',
        dotColorClass: 'bg-amber-500',
        borderClass: 'border-amber-400',
        headerBadgeBg: 'bg-white text-amber-950 border-2 border-amber-400 shadow-lg shadow-black/10',
        badgeBg: 'bg-amber-50 text-amber-700 border border-amber-200',
        barColor: 'bg-[#fde047]',
      };
    }
    return {
      label: 'VERY BUSY',
      colorClass: 'text-rose-500',
      dotColorClass: 'bg-rose-600',
      borderClass: 'border-rose-400',
      headerBadgeBg: 'bg-white text-rose-950 border-2 border-rose-400 shadow-lg shadow-black/10',
      badgeBg: 'bg-rose-50 text-rose-700 border border-rose-200',
      barColor: 'bg-[#fca5a5]',
    };
  }, [occupancyCount, notBusyMax, moderateMax]);

  // Color coding historical bar chart
  const getBarColor = (count: number) => {
    if (count <= notBusyMax) {
      return 'bg-[#86efac]';
    }
    if (count <= moderateMax) {
      return 'bg-[#fde047]';
    }
    return 'bg-[#fca5a5]';
  };

  // Maximum value for proportional bar height scaling
  const maxHistoryCount = useMemo(() => {
    const highest = Math.max(...historyData.map((d) => d.count), 24);
    return Math.max(highest, 25);
  }, [historyData]);

  // Handle Save Thresholds to Realtime Database node "garage_traffic"
  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const parsedNotBusy = parseInt(notBusyInput.trim(), 10);
    const parsedModerate = parseInt(moderateInput.trim(), 10);

    if (isNaN(parsedNotBusy) || parsedNotBusy < 0) {
      setErrorMessage('Please enter a valid positive number for Not Busy Max');
      return;
    }
    if (isNaN(parsedModerate) || parsedModerate <= parsedNotBusy) {
      setErrorMessage(`Moderate Max must be greater than Not Busy Max (${parsedNotBusy})`);
      return;
    }

    setNotBusyMax(parsedNotBusy);
    setModerateMax(parsedModerate);
    try {
      localStorage.setItem('aat_traffic_not_busy_max', String(parsedNotBusy));
      localStorage.setItem('aat_traffic_moderate_max', String(parsedModerate));
    } catch {
      // ignore
    }

    setIsSyncing(true);
    const res = await updateGarageTrafficThresholds(parsedNotBusy, parsedModerate, occupancyCount);
    setIsSyncing(false);

    if (res.success) {
      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
      }, 3500);
    } else {
      setErrorMessage(res.error || 'Failed to sync thresholds to Realtime Database');
    }
  };

  // Manual refresh from RTDB node "garage_traffic"
  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const data = await fetchGarageTraffic();
      setOccupancyCount(data.bikes_count);
      setNotBusyMax(data.not_busy_max);
      setModerateMax(data.moderate_max);
      setNotBusyInput(String(data.not_busy_max));
      setModerateInput(String(data.moderate_max));
      if (data.history && data.history.length > 0) {
        setHistoryData(data.history);
      }
      if (data.last_updated) {
        setLastUpdated(data.last_updated);
      }
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Sync failed');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="w-full space-y-6 pb-12">
      {/* 1. Advance Auto Signature Green Top Header */}
      <div className="bg-gradient-to-r from-[#1ea74d] via-[#199443] to-[#147a37] border border-emerald-400/40 rounded-2xl p-4 sm:p-5 shadow-lg shadow-emerald-950/15 text-white space-y-3 sm:space-y-4 sm:min-h-[128px] flex flex-col justify-center">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white shadow-inner shrink-0">
              <Gauge className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-md shadow-xs">
                  ADVANCE AUTO
                </span>
                <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">Garage Traffic Status</h2>
              </div>
              <p className="text-xs text-emerald-100/90 mt-1">
                Real-time workshop occupancy monitoring and capacity management
              </p>
            </div>
          </div>

          {/* Right Header items: Prominent Single-Row Status Badge */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className={`inline-flex items-center gap-2 px-4 py-1.5 sm:py-2 rounded-full font-black text-xs tracking-wide whitespace-nowrap transition-all duration-300 ${occupancyTier.headerBadgeBg}`}>
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${occupancyTier.dotColorClass}`} />
              <span className="whitespace-nowrap uppercase">{occupancyTier.label}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Last updated timestamp */}
      {lastUpdated && (
        <div className="flex justify-end text-xs text-neutral-400 px-1">
          <span className="text-[11px] font-mono">
            Last updated: {lastUpdated}
          </span>
        </div>
      )}

      {/* Alerts */}
      {errorMessage && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl font-medium flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button onClick={() => setErrorMessage(null)} className="text-neutral-400 hover:text-neutral-700 cursor-pointer">
            &times;
          </button>
        </div>
      )}

      {saveSuccess && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl font-medium flex items-center gap-2 shadow-2xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Traffic settings updated successfully!</span>
        </div>
      )}

      {/* Main Responsive Grid: Card 1 (Live Occupancy) & Card 2 (Threshold Settings) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* CARD 1: LIVE GARAGE OCCUPANCY */}
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 sm:p-8 shadow-xs text-center flex flex-col justify-center">
          <div>
            <h3 className="text-xs font-bold text-neutral-500 tracking-widest uppercase">
              LIVE GARAGE OCCUPANCY
            </h3>

            {/* Circular Occupancy Meter */}
            <div className="my-4 sm:my-6">
              <div 
                className={`w-32 h-32 sm:w-36 sm:h-36 rounded-full mx-auto flex flex-col items-center justify-center bg-white shadow-xs transition-all duration-300 border-[3px] ${occupancyTier.borderClass}`}
              >
                <span className="text-4xl sm:text-5xl font-black text-neutral-900 tracking-tight select-none tabular-nums">
                  {occupancyCount}
                </span>
                <span className="text-[11px] font-extrabold tracking-widest text-neutral-600 uppercase mt-0.5 select-none">
                  BIKES
                </span>
              </div>
            </div>

            {/* Status Text & Dot */}
            <div className="flex items-center justify-center gap-2">
              <span className={`text-xl sm:text-2xl font-black tracking-wide uppercase ${occupancyTier.colorClass}`}>
                {occupancyTier.label}
              </span>
              <span className={`w-3.5 h-3.5 rounded-full inline-block shadow-xs transition-colors ${occupancyTier.dotColorClass}`} />
            </div>

            {/* Active Rider Profiles Count */}
            <p className="text-xs text-neutral-500 mt-1.5 font-medium">
              {occupancyCount} active rider profiles in garage
            </p>

            {/* Exclusion Filter Badge */}
            <div className="mt-4">
              <span className="inline-block px-4 py-1.5 rounded-full border border-emerald-300 bg-emerald-50 text-emerald-700 text-xs font-semibold shadow-2xs">
                Rider Portal Users Only (Management Excluded)
              </span>
            </div>

            {/* Explanatory Footnote */}
            <p className="mt-4 text-xs text-neutral-400 max-w-md mx-auto leading-relaxed">
              Traffic is automatically counted for users logged in from the Rider Portal and rider geofence entries. Synchronized live via Realtime Database.
            </p>
          </div>
        </div>

        {/* CARD 2: STATUS THRESHOLD SETTINGS */}
        <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 sm:p-7 shadow-xs flex flex-col justify-between">
          <div>
            {/* Header with gear/settings icon */}
            <div className="flex items-center gap-2 text-neutral-600 mb-1.5">
              <Settings className="w-4 h-4 text-cyan-600 stroke-[2.2]" />
              <span className="text-[11px] font-bold tracking-widest uppercase">
                STATUS THRESHOLD SETTINGS
              </span>
            </div>

            <h3 className="text-base font-bold text-neutral-900">
              Configure Status Threshold Limits
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Customize how many bikes determine each occupancy label in RTDB
            </p>

            {/* Inputs Form */}
            <form onSubmit={handleSaveThresholds} className="mt-5 sm:mt-6 space-y-4 sm:space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                {/* Field 1: Not Busy Max */}
                <div className="relative">
                  <label className="absolute -top-2.5 left-3 bg-white px-1.5 text-xs text-neutral-500 font-medium">
                    Not Busy Max
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="99"
                    value={notBusyInput}
                    onChange={(e) => setNotBusyInput(e.target.value)}
                    className="w-full px-4 py-3 border border-neutral-300 rounded-lg text-sm font-semibold text-neutral-900 focus:outline-none focus:border-[#1ea74d] focus:ring-1 focus:ring-[#1ea74d] transition-all"
                    placeholder="8"
                  />
                </div>

                {/* Field 2: Moderate Max */}
                <div className="relative">
                  <label className="absolute -top-2.5 left-3 bg-white px-1.5 text-xs text-neutral-500 font-medium">
                    Moderate Max
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="99"
                    value={moderateInput}
                    onChange={(e) => setModerateInput(e.target.value)}
                    className="w-full px-4 py-3 border border-neutral-300 rounded-lg text-sm font-semibold text-neutral-900 focus:outline-none focus:border-[#1ea74d] focus:ring-1 focus:ring-[#1ea74d] transition-all"
                    placeholder="18"
                  />
                </div>
              </div>

              {/* Action Button: Save Thresholds */}
              <button
                type="submit"
                disabled={isSyncing}
                className="w-full py-3 bg-[#1ea74d] hover:bg-[#168a3f] active:scale-[0.99] text-white font-bold rounded-xl text-sm transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isSyncing ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>Save Thresholds</span>
              </button>
            </form>
          </div>

          {/* Current Active Threshold Rules */}
          <div className="mt-6 pt-5 border-t border-neutral-100">
            <p className="text-xs font-bold text-neutral-900 mb-3">
              Current Active Threshold Rules:
            </p>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {/* Rule 1: Not Busy */}
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>Not Busy: 0 to {notBusyMax}</span>
              </span>

              {/* Rule 2: Moderate */}
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                <span>Moderate: {notBusyMax + 1} to {moderateMax}</span>
              </span>

              {/* Rule 3: Very Busy */}
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                <span>Very Busy: &gt; {moderateMax}</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. CARD 3: 7-DAY TRAFFIC HISTORY */}
      <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-7 shadow-xs">
        <div className="flex items-center justify-between mb-4 sm:mb-6 flex-wrap gap-2">
          <h3 className="text-xs font-bold text-neutral-500 tracking-widest uppercase">
            7-DAY TRAFFIC HISTORY
          </h3>
        </div>

        {/* Vertical Bar Chart */}
        <div className="pt-2 sm:pt-4 pb-2">
          <div className="grid grid-cols-7 gap-1 sm:gap-4 items-end h-40 sm:h-44 border-b border-neutral-100 px-0.5 sm:px-6">
            {historyData.map((item) => {
              const barColor = getBarColor(item.count);
              const heightPercent = item.count > 0 
                ? Math.max(12, Math.min(100, Math.round((item.count / maxHistoryCount) * 100))) 
                : 2;

              return (
                <div key={item.day} className="flex flex-col items-center justify-end h-full group">
                  {/* Count Number on Top */}
                  <span className="text-xs font-bold text-neutral-700 mb-2 tabular-nums">
                    {item.count}
                  </span>

                  {/* Vertical Bar */}
                  <div className="w-full flex justify-center items-end" style={{ height: `${heightPercent}%` }}>
                    {item.count === 0 ? (
                      <div className="w-5 sm:w-6 h-0.5 bg-emerald-500 rounded-full" />
                    ) : (
                      <div 
                        className={`w-5 sm:w-6 rounded-xs sm:rounded-sm transition-all duration-300 ${barColor} shadow-2xs group-hover:brightness-95`}
                        style={{ height: '100%' }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Date Numbers Underneath Bar Chart */}
          <div className="grid grid-cols-7 gap-1 sm:gap-4 px-0.5 sm:px-6 mt-3 text-center">
            {historyData.map((item) => (
              <span key={item.day} className="text-xs font-medium text-neutral-400">
                {item.day}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
