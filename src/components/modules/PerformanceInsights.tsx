import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  TrendingUp, 
  RotateCw, 
  Settings, 
  Download, 
  ChevronDown, 
  Check, 
  X, 
  CheckCircle2, 
  AlertCircle,
  FileSpreadsheet,
  FileText,
  Printer,
  Globe,
  Sliders,
  Send,
  Sparkles
} from 'lucide-react';
import { 
  subscribeToFirebaseStaff, 
  fetchFirebaseStaff, 
  FirebaseStaffItem 
} from '../../services/firebaseStaffService';
import {
  fetchCloudflarePerformance,
  MechanicPerformanceMetrics,
  PerformanceMatrixTotals,
  getStoredWorkerUrl,
  setStoredWorkerUrl,
  getStoredHttpMethod,
  setStoredHttpMethod,
  WorkerPerformanceResponse,
  isMechanicRole
} from '../../services/cloudflarePerformanceService';
import {
  PerformanceA4ReportModal,
  downloadStyledExcelReport,
} from './PerformanceA4ReportModal';

type PerformanceViewMode = '1_mechanic' | 'team_wise' | 'all_mechanics';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function buildMonthOptions(): string[] {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonthIndex = now.getMonth();
  const minYear = 2026;
  const minMonthIndex = 0; // January 2026

  const endYear = Math.max(currentYear, minYear);
  const endMonthIndex = currentYear >= minYear ? currentMonthIndex : 11;

  const options: string[] = [];
  for (let y = endYear; y >= minYear; y--) {
    const startM = y === endYear ? endMonthIndex : 11;
    const stopM = y === minYear ? minMonthIndex : 0;
    for (let m = startM; m >= stopM; m--) {
      options.push(`${MONTH_NAMES[m]} ${y}`);
    }
  }
  return options;
}

const MONTH_OPTIONS = buildMonthOptions();

export const PerformanceInsights: React.FC = () => {
  // 1. View Mode & Filters
  const [viewMode, setViewMode] = useState<PerformanceViewMode>('1_mechanic');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => MONTH_OPTIONS[0] || 'November 2026');
  const [selectedMechanic, setSelectedMechanic] = useState<string>('316-MOHAMMAD AFTAB ALAM');
  const [selectedTeam, setSelectedTeam] = useState<'Team A' | 'Team B'>('Team A');

  // 2. Staff Roster & Team Formations from RTDB node "staff"
  const [staffList, setStaffList] = useState<FirebaseStaffItem[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);

  // 3. Performance Data & Worker Communication State
  const [isLoading, setIsLoading] = useState(false);
  const [currentMetrics, setCurrentMetrics] = useState<MechanicPerformanceMetrics | null>(null);
  const [matrixRecords, setMatrixRecords] = useState<MechanicPerformanceMetrics[]>([]);
  const [matrixTotals, setMatrixTotals] = useState<PerformanceMatrixTotals | null>(null);
  const [lastResponse, setLastResponse] = useState<WorkerPerformanceResponse | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // 4. Export Menu Dropdown & A4 Form Preview State
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showA4Modal, setShowA4Modal] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  // 5. Cloudflare Worker Settings Modal State
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [workerUrlInput, setWorkerUrlInput] = useState(() => getStoredWorkerUrl());
  const [httpMethodInput, setHttpMethodInput] = useState<'GET' | 'POST'>(() => getStoredHttpMethod());
  const [testingWorker, setTestingWorker] = useState(false);
  const [testResult, setTestResult] = useState<{ status: 'idle' | 'success' | 'error'; message: string; json?: any }>({
    status: 'idle',
    message: '',
  });

  const latestRequestIdRef = useRef(0);

  // Subscribe to live staff from RTDB node "staff"
  useEffect(() => {
    const unsubscribe = subscribeToFirebaseStaff(
      (staff) => {
        setStaffList(staff);
        setStaffLoading(false);
        // Strictly filter to mechanics only
        const validMechanics = staff.filter((s) => isMechanicRole(s.designation));
        if (validMechanics.length > 0) {
          setSelectedMechanic((prev) =>
            validMechanics.some((s) => s.key === prev) ? prev : validMechanics[0].key
          );
        }
      },
      () => {
        setStaffLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, []);

  // Filter strictly to Mechanics only (storekeeper, cleaner, admin, supervisor excluded)
  const mechanicsOnly = useMemo(() => {
    return staffList.filter((s) => isMechanicRole(s.designation));
  }, [staffList]);

  // Filter mechanics by team
  const teamAMechanics = useMemo(() => {
    return mechanicsOnly.filter((s) => s.team === 'Team A' || s.shift === 'Shift A');
  }, [mechanicsOnly]);

  const teamBMechanics = useMemo(() => {
    return mechanicsOnly.filter((s) => s.team === 'Team B' || s.shift === 'Shift B');
  }, [mechanicsOnly]);

  // List of all mechanics formatted for query
  const formattedStaffList = useMemo(() => {
    return mechanicsOnly.map((s) => ({
      name: s.key,
      shift: s.shift,
      team: s.team,
      designation: 'Mechanic',
    }));
  }, [mechanicsOnly]);

  // Fetch performance from Cloudflare Worker
  const loadPerformanceData = async () => {
    const requestId = ++latestRequestIdRef.current;
    setIsLoading(true);
    try {
      const res = await fetchCloudflarePerformance({
        mechanic: selectedMechanic,
        timeframe: selectedMonth,
        mode: viewMode,
        team: selectedTeam,
        allMechanics: formattedStaffList,
      });

      if (requestId !== latestRequestIdRef.current) return;

      setLastResponse(res);
      if (res.metrics) {
        setCurrentMetrics(res.metrics);
      }
      if (res.records) {
        setMatrixRecords(res.records);
      }
      if (res.totals) {
        setMatrixTotals(res.totals);
      }
    } catch (err: any) {
      if (requestId === latestRequestIdRef.current) {
        console.error('Failed to load performance insights:', err);
      }
    } finally {
      if (requestId === latestRequestIdRef.current) {
        setIsLoading(false);
      }
    }
  };

  // Re-fetch on filter change once staff list is ready
  useEffect(() => {
    if (staffLoading) return;
    loadPerformanceData();
  }, [viewMode, selectedMonth, selectedMechanic, selectedTeam, mechanicsOnly.length, staffLoading]);

  // Close export dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Show temporary toast
  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Export handlers
  const handleExportCSV = () => {
    setShowExportMenu(false);
    let csvContent = 'data:text/csv;charset=utf-8,';

    if (viewMode === '1_mechanic' && currentMetrics) {
      csvContent += `Advance Auto - Mechanic Performance Breakdown\r\n`;
      csvContent += `Mechanic,${currentMetrics.mechanic}\r\n`;
      csvContent += `Shift,${currentMetrics.shift}\r\n`;
      csvContent += `Month,${currentMetrics.month}\r\n`;
      csvContent += `Total Repairs,${currentMetrics.total}\r\n\r\n`;
      csvContent += `Category,Details,Repairs Count\r\n`;
      csvContent += `ENGINE OIL -,Service with parts • Item is Engine Oil (1L),${currentMetrics.engine_oil}\r\n`;
      csvContent += `ROUTINE,Service with parts • Type contains 'routine',${currentMetrics.routine}\r\n`;
      csvContent += `ENGINE,Service with parts • Type contains 'engine',${currentMetrics.engine}\r\n`;
      csvContent += `ACCIDENTS,Service with parts • Type contains 'accident',${currentMetrics.accidents}\r\n`;
      csvContent += `SERVICE WITHOUT PARTS,Service without parts table • Unique Bike repairs,${currentMetrics.without_parts}\r\n`;
    } else {
      const title = viewMode === 'team_wise' ? `${selectedTeam} Performance Matrix` : `All Mechanics Performance Matrix`;
      csvContent += `Advance Auto - ${title} (${selectedMonth})\r\n\r\n`;
      csvContent += `Mechanic Name,Designation,ENGINE OIL,ROUTINE,ENGINE,ACCIDENTS,WITHOUT PARTS,TOTAL\r\n`;
      if (matrixTotals) {
        csvContent += `${matrixTotals.label},${matrixTotals.monthStr},${matrixTotals.engine_oil},${matrixTotals.routine},${matrixTotals.engine},${matrixTotals.accidents},${matrixTotals.without_parts},${matrixTotals.total}\r\n`;
      }
      matrixRecords.forEach((r) => {
        csvContent += `"${r.mechanic}",${r.designation},${r.engine_oil},${r.routine},${r.engine},${r.accidents},${r.without_parts},${r.total}\r\n`;
      });
    }

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    const filename = `${(selectedMechanic || 'performance').replace(/[^a-zA-Z0-9_-]/g, '_')}_${selectedMonth.replace(/\s+/g, '_')}.csv`;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    triggerToast('CSV export downloaded successfully');
  };

  const handleExportJSON = () => {
    setShowExportMenu(false);
    const dataToExport = viewMode === '1_mechanic' ? currentMetrics : { totals: matrixTotals, records: matrixRecords };
    const jsonStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(dataToExport, null, 2));
    const link = document.createElement('a');
    link.setAttribute('href', jsonStr);
    const filename = `performance_${selectedMonth.replace(/\s+/g, '_')}.json`;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    triggerToast('JSON export downloaded successfully');
  };

  const handlePrint = () => {
    setShowExportMenu(false);
    setShowA4Modal(true);
  };

  const handleExportStyledExcel = () => {
    setShowExportMenu(false);
    downloadStyledExcelReport({
      viewMode,
      selectedMonth,
      selectedTeam,
      currentMetrics,
      matrixRecords,
      matrixTotals,
    });
    triggerToast('Formatted Excel report (.xls) downloaded');
  };

  const renderExportDropdown = () => (
    <div className="relative" ref={exportRef}>
      <button
        type="button"
        onClick={() => setShowExportMenu((prev) => !prev)}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800 text-xs font-bold shadow-2xs cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="uppercase text-[11px] tracking-wider">Export</span>
        <ChevronDown className="w-3 h-3 text-neutral-500" />
      </button>

      {showExportMenu && (
        <div className="absolute right-0 top-full mt-1.5 w-56 bg-white border border-neutral-200 rounded-2xl shadow-xl z-20 py-1.5 animate-in fade-in zoom-in-95 duration-100">
          <button
            type="button"
            onClick={handlePrint}
            className="w-full px-3.5 py-2.5 text-left text-xs font-extrabold text-[#147a37] bg-emerald-50/60 hover:bg-emerald-100/70 flex items-center gap-2.5 cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#1ea74d] shrink-0" />
            <span>A4 Form (Print / PDF)</span>
          </button>
          <button
            type="button"
            onClick={handleExportStyledExcel}
            className="w-full px-3.5 py-2 text-left text-xs font-bold text-neutral-700 hover:bg-neutral-100 flex items-center gap-2.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Formatted Excel (.xls)</span>
          </button>
          <div className="my-1 border-t border-neutral-100" />
          <button
            type="button"
            onClick={handleExportCSV}
            className="w-full px-3.5 py-2 text-left text-xs font-bold text-neutral-600 hover:bg-neutral-100 flex items-center gap-2.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-neutral-500 shrink-0" />
            <span>Raw CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportJSON}
            className="w-full px-3.5 py-2 text-left text-xs font-bold text-neutral-600 hover:bg-neutral-100 flex items-center gap-2.5 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Export as JSON</span>
          </button>
        </div>
      )}
    </div>
  );

  // Cloudflare Worker settings handlers
  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    setStoredWorkerUrl(workerUrlInput);
    setStoredHttpMethod(httpMethodInput);
    setShowSettingsModal(false);
    triggerToast('Cloudflare Worker configuration saved');
    loadPerformanceData();
  };

  const handleTestConnection = async () => {
    setTestingWorker(true);
    setTestResult({ status: 'idle', message: 'Testing connection to Cloudflare Worker...' });

    try {
      const res = await fetchCloudflarePerformance({
        mechanic: selectedMechanic,
        timeframe: selectedMonth,
        mode: viewMode,
        team: selectedTeam,
        allMechanics: formattedStaffList,
        customWorkerUrl: workerUrlInput,
        customMethod: httpMethodInput,
      });

      if (res.source === 'cloudflare_worker') {
        setTestResult({
          status: 'success',
          message: `Success: Connected to Cloudflare Worker! Received live JSON response for ${selectedMechanic}.`,
          json: res.rawJson,
        });
      } else {
        setTestResult({
          status: 'error',
          message: `Worker returned fallback response or is awaiting performance deployment. (Target: ${workerUrlInput})`,
          json: res.rawJson,
        });
      }
    } catch (err: any) {
      setTestResult({
        status: 'error',
        message: `Connection failed: ${err?.message || 'Unable to reach worker'}`,
      });
    } finally {
      setTestingWorker(false);
    }
  };

  // Helper for max value in visual breakdown
  const maxRepairs = useMemo(() => {
    if (!currentMetrics) return 100;
    const values = [
      currentMetrics.engine_oil,
      currentMetrics.routine,
      currentMetrics.engine,
      currentMetrics.accidents,
      currentMetrics.without_parts,
    ];
    const maxVal = Math.max(...values);
    return Math.max(maxVal, 97);
  }, [currentMetrics]);

  return (
    <div className="space-y-6">
      {/* 1. Advance Auto Signature Green Header Card (Matching Appointment Desk & Staff Management) */}
      <div className="bg-gradient-to-r from-[#1ea74d] via-[#199443] to-[#147a37] border border-emerald-400/40 rounded-2xl p-4 sm:p-5 shadow-lg shadow-emerald-950/15 text-white space-y-3 sm:space-y-4 sm:min-h-[128px] flex flex-col justify-center">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white shadow-inner shrink-0">
              <TrendingUp className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-md shadow-xs">
                  ADVANCE AUTO
                </span>
                <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">Performance Insights</h2>
              </div>
              <p className="text-xs text-emerald-100/90 mt-1 line-clamp-2 sm:line-clamp-none">
                Duplicate-controlled repairs breakdown, visual service analytics, and Shift A &amp; Shift B performance matrices
              </p>
            </div>
          </div>

          {/* Mode Selector Buttons (Top Right Yellow/Amber Theme) */}
          <div className="w-full sm:w-auto grid grid-cols-3 sm:flex items-center p-1 bg-emerald-950/60 backdrop-blur-xs rounded-xl border border-emerald-400/30 shrink-0 self-start lg:self-center gap-1">
            <button
              type="button"
              onClick={() => setViewMode('1_mechanic')}
              className={`px-2 sm:px-4 py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap active:scale-95 text-center ${
                viewMode === '1_mechanic'
                  ? 'bg-amber-400 text-neutral-950 shadow-md'
                  : 'text-emerald-100 hover:text-white hover:bg-white/10'
              }`}
            >
              1 Mechanic
            </button>

            <button
              type="button"
              onClick={() => setViewMode('team_wise')}
              className={`px-2 sm:px-4 py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap active:scale-95 text-center ${
                viewMode === 'team_wise'
                  ? 'bg-amber-400 text-neutral-950 shadow-md'
                  : 'text-emerald-100 hover:text-white hover:bg-white/10'
              }`}
            >
              Team-wise
            </button>

            <button
              type="button"
              onClick={() => setViewMode('all_mechanics')}
              className={`px-2 sm:px-4 py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap active:scale-95 text-center ${
                viewMode === 'all_mechanics'
                  ? 'bg-amber-400 text-neutral-950 shadow-md'
                  : 'text-emerald-100 hover:text-white hover:bg-white/10'
              }`}
            >
              All Mechanics
            </button>
          </div>
        </div>
      </div>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold px-4 py-2.5 rounded-xl flex items-center justify-between shadow-2xs animate-in fade-in slide-in-from-top-1 duration-150">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#1ea74d]" />
            <span>{toastMessage}</span>
          </div>
          <button onClick={() => setToastMessage(null)} className="text-emerald-600 hover:text-emerald-900 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. Top Controls Card */}
      <div className="bg-white border border-neutral-200 rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xs space-y-3 sm:space-y-4">
        {/* Dynamic Filter Inputs Row */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {/* Month Selector Box */}
          <div className="flex-1 bg-white border border-neutral-200 rounded-2xl p-2.5 shadow-2xs">
            <label className="block text-[10px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">
              Month
            </label>
            <div className="relative">
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full bg-transparent text-xs font-bold text-neutral-900 pr-7 focus:outline-none appearance-none cursor-pointer"
              >
                {MONTH_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-neutral-500 absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          {/* Mode-Specific Selector */}
          {viewMode === '1_mechanic' && (
            <div className="flex-1 sm:flex-[1.5] bg-white border border-neutral-200 rounded-2xl p-2.5 shadow-2xs">
              <label className="block text-[10px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">
                Mechanic
              </label>
              <div className="relative">
                <select
                  value={selectedMechanic}
                  onChange={(e) => setSelectedMechanic(e.target.value)}
                  className="w-full bg-transparent text-xs font-bold text-neutral-900 pr-7 focus:outline-none appearance-none cursor-pointer truncate"
                >
                  {mechanicsOnly.length > 0 ? (
                    mechanicsOnly.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.key} ({s.shift})
                      </option>
                    ))
                  ) : (
                    <option value="316-MOHAMMAD AFTAB ALAM">316-MOHAMMAD AFTAB ALAM (Shift A)</option>
                  )}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-500 absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          )}

          {viewMode === 'team_wise' && (
            <div className="flex-1 sm:flex-[1.5] bg-white border border-neutral-200 rounded-2xl p-2.5 shadow-2xs">
              <span className="block text-[10px] font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                Select Team
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(['Team A', 'Team B'] as const).map((team) => {
                  const isOn = selectedTeam === team;
                  return (
                    <button
                      key={team}
                      type="button"
                      aria-pressed={isOn}
                      onClick={() => setSelectedTeam(team)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 border active:scale-[0.98] ${
                        isOn
                          ? 'bg-[#1ea74d] text-white border-[#1ea74d] shadow-sm shadow-emerald-600/20'
                          : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-neutral-100 hover:text-neutral-800'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full transition-colors ${
                          isOn ? 'bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]' : 'bg-neutral-300'
                        }`}
                      />
                      <span>{team === 'Team A' ? 'Team A (Shift A)' : 'Team B (Shift B)'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action Buttons: Refresh & Settings */}
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <button
              type="button"
              onClick={loadPerformanceData}
              disabled={isLoading}
              title="Refresh performance data from Cloudflare Worker"
              className="w-11 h-11 rounded-2xl border border-neutral-200 bg-white hover:bg-neutral-50 text-[#1ea74d] flex items-center justify-center transition-colors shadow-2xs cursor-pointer active:scale-95"
            >
              <RotateCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => {
                setWorkerUrlInput(getStoredWorkerUrl());
                setHttpMethodInput(getStoredHttpMethod());
                setTestResult({ status: 'idle', message: '' });
                setShowSettingsModal(true);
              }}
              title="Cloudflare Worker Settings"
              className="w-11 h-11 rounded-2xl border border-neutral-200 bg-white hover:bg-neutral-50 text-[#1ea74d] flex items-center justify-center transition-colors shadow-2xs cursor-pointer active:scale-95"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* ======================================================================= */}
      {/* VIEW MODE 1: 1 MECHANIC (Screenshots 1 & 2)                             */}
      {/* ======================================================================= */}
      {viewMode === '1_mechanic' && currentMetrics && (
        <div className="space-y-6">
          {/* Card 1: Mechanic Performance & Duplicate-Controlled Breakdowns */}
          <div className="bg-white border border-neutral-200 rounded-3xl p-6 shadow-xs space-y-6">
            {/* Header: Name, Subtitle, Export, Total Circular Badge */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-100">
              <div>
                <h3 className="text-2xl font-black text-neutral-900 tracking-tight">
                  {currentMetrics.mechanic}
                </h3>
                <p className="text-xs font-semibold text-[#1ea74d] mt-1">
                  {currentMetrics.shift} &bull; Selected Month: {currentMetrics.month}
                </p>
              </div>

              <div className="flex items-center gap-4 self-end sm:self-center">
                {/* Export Dropdown Button */}
                {renderExportDropdown()}

                {/* Circular Total Badge (Green Double Ring matching image_992d0b60.png) */}
                <div className="w-18 h-18 rounded-full border-2 border-emerald-500 p-0.5 flex items-center justify-center bg-white shadow-2xs">
                  <div className="w-full h-full rounded-full border border-emerald-200 flex flex-col items-center justify-center">
                    <span className="text-xl font-black text-emerald-600 leading-none">
                      {currentMetrics.total}
                    </span>
                    <span className="text-[9px] font-extrabold text-emerald-700 uppercase tracking-widest mt-0.5">
                      TOTAL
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* DUPLICATE-CONTROLLED BREAKDOWNS SECTION */}
            <div className="space-y-4">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-neutral-400">
                DUPLICATE-CONTROLLED BREAKDOWNS
              </div>

              <div className="divide-y divide-neutral-100 space-y-1">
                {/* 1. ENGINE OIL - */}
                <div className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 tracking-tight">
                      ENGINE OIL -
                    </h4>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Service with parts &bull; Item is Engine Oil (1L)
                    </p>
                  </div>
                  <div className="text-sm font-bold text-emerald-600 whitespace-nowrap">
                    {currentMetrics.engine_oil} Repairs
                  </div>
                </div>

                {/* 2. ROUTINE */}
                <div className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 tracking-tight">
                      ROUTINE
                    </h4>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Service with parts &bull; Type contains &apos;routine&apos;
                    </p>
                  </div>
                  <div className="text-sm font-bold text-emerald-600 whitespace-nowrap">
                    {currentMetrics.routine} Repairs
                  </div>
                </div>

                {/* 3. ENGINE */}
                <div className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 tracking-tight">
                      ENGINE
                    </h4>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Service with parts &bull; Type contains &apos;engine&apos;
                    </p>
                  </div>
                  <div className="text-sm font-bold text-red-500 whitespace-nowrap">
                    {currentMetrics.engine} Repairs
                  </div>
                </div>

                {/* 4. ACCIDENTS */}
                <div className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 tracking-tight">
                      ACCIDENTS
                    </h4>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Service with parts &bull; Type contains &apos;accident&apos;
                    </p>
                  </div>
                  <div className="text-sm font-bold text-pink-500 whitespace-nowrap">
                    {currentMetrics.accidents} Repairs
                  </div>
                </div>

                {/* 5. SERVICE WITHOUT PARTS */}
                <div className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 tracking-tight">
                      SERVICE WITHOUT PARTS
                    </h4>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Service without parts table &bull; Unique Bike repairs
                    </p>
                  </div>
                  <div className="text-sm font-bold text-purple-600 whitespace-nowrap">
                    {currentMetrics.without_parts} Repairs
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Visual Breakdown Bar Chart (Exact Match to Screenshot 2) */}
          <div className="bg-white border border-neutral-200 rounded-3xl p-6 shadow-xs space-y-6">
            <h4 className="text-xs font-black uppercase tracking-wider text-[#1ea74d]">
              SERVICE TYPES VISUAL BREAKDOWN
            </h4>

            {/* Custom SVG / HTML Bar Chart matching Screenshot 2 */}
            <div className="relative pt-6 pb-2">
              <div className="flex items-end gap-3 sm:gap-6 h-64 pl-8 sm:pl-12 pr-4 border-b border-neutral-200">
                {/* Y-Axis Guidelines & Labels */}
                <div className="absolute left-0 top-6 bottom-8 w-8 sm:w-10 flex flex-col justify-between text-[11px] font-mono text-neutral-400 text-right pr-2 select-none">
                  <span>97</span>
                  <span>72</span>
                  <span>48</span>
                  <span>24</span>
                  <span>0</span>
                </div>

                {/* 1. OIL Bar */}
                <div className="flex-1 flex flex-col items-center h-full justify-end group">
                  <span className="text-xs font-bold text-neutral-900 mb-1">
                    {currentMetrics.engine_oil}
                  </span>
                  <div
                    style={{ height: `${Math.max(6, (currentMetrics.engine_oil / maxRepairs) * 80)}%` }}
                    className="w-full max-w-[48px] bg-[#1ea74d] rounded-t-xl transition-all duration-500 shadow-xs group-hover:opacity-90"
                  />
                  <span className="text-[11px] font-bold text-neutral-700 mt-2">OIL</span>
                </div>

                {/* 2. ROUT Bar */}
                <div className="flex-1 flex flex-col items-center h-full justify-end group">
                  <span className="text-xs font-bold text-neutral-900 mb-1">
                    {currentMetrics.routine}
                  </span>
                  <div
                    style={{ height: `${Math.max(6, (currentMetrics.routine / maxRepairs) * 80)}%` }}
                    className="w-full max-w-[48px] bg-[#1ea74d] rounded-t-xl transition-all duration-500 shadow-xs group-hover:opacity-90"
                  />
                  <span className="text-[11px] font-bold text-neutral-700 mt-2">ROUT</span>
                </div>

                {/* 3. ENG Bar */}
                <div className="flex-1 flex flex-col items-center h-full justify-end group">
                  <span className="text-xs font-bold text-neutral-900 mb-1">
                    {currentMetrics.engine}
                  </span>
                  <div
                    style={{ height: `${Math.max(6, (currentMetrics.engine / maxRepairs) * 80)}%` }}
                    className="w-full max-w-[48px] bg-red-600 rounded-t-xl transition-all duration-500 shadow-xs group-hover:opacity-90"
                  />
                  <span className="text-[11px] font-bold text-neutral-700 mt-2">ENG</span>
                </div>

                {/* 4. ACC Bar */}
                <div className="flex-1 flex flex-col items-center h-full justify-end group">
                  <span className="text-xs font-bold text-neutral-900 mb-1">
                    {currentMetrics.accidents}
                  </span>
                  <div
                    style={{ height: `${Math.max(4, (currentMetrics.accidents / maxRepairs) * 80)}%` }}
                    className="w-full max-w-[48px] bg-pink-500 rounded-t-xl transition-all duration-500 shadow-xs group-hover:opacity-90"
                  />
                  <span className="text-[11px] font-bold text-neutral-700 mt-2">ACC</span>
                </div>

                {/* 5. LAB Bar */}
                <div className="flex-1 flex flex-col items-center h-full justify-end group">
                  <span className="text-xs font-bold text-neutral-900 mb-1">
                    {currentMetrics.without_parts}
                  </span>
                  <div
                    style={{ height: `${Math.max(6, (currentMetrics.without_parts / maxRepairs) * 80)}%` }}
                    className="w-full max-w-[48px] bg-purple-600 rounded-t-xl transition-all duration-500 shadow-xs group-hover:opacity-90"
                  />
                  <span className="text-[11px] font-bold text-neutral-700 mt-2">LAB</span>
                </div>
              </div>
            </div>

            {/* Legend matching Screenshot 2 */}
            <div className="flex items-center justify-center gap-4 sm:gap-6 flex-wrap pt-2 text-xs font-semibold text-neutral-600">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1ea74d]" />
                <span>Oil Change</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1ea74d]" />
                <span>Routine</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                <span>Engine</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-pink-500" />
                <span>Accidents</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-600" />
                <span>Labor Only</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* VIEW MODE 2: TEAM-WISE MATRIX (Screenshots 3 & 4)                       */}
      {/* ======================================================================= */}
      {viewMode === 'team_wise' && (
        <div className="bg-white border border-neutral-200 rounded-3xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-neutral-100 flex-wrap gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-[#1ea74d]">
              {selectedTeam === 'Team A' ? 'SHIFT A PERFORMANCE MATRIX' : 'SHIFT B PERFORMANCE MATRIX'}
            </h3>

            {/* Export Dropdown */}
            {renderExportDropdown()}
          </div>

          {/* Matrix Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-extrabold uppercase tracking-wider text-neutral-600">
                  <th className="py-3 px-3">Mechanic Name</th>
                  <th className="py-3 px-3">Designation</th>
                  <th className="py-3 px-3 text-center">ENGINE OIL</th>
                  <th className="py-3 px-3 text-center">ROUTINE</th>
                  <th className="py-3 px-3 text-center">ENGINE</th>
                  <th className="py-3 px-3 text-center">ACCIDENTS</th>
                  <th className="py-3 px-3 text-center">WITHOUT PARTS</th>
                  <th className="py-3 px-3 text-center">TOTAL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {/* Monthly Performance Total Row (Yellow Highlight matching Screenshot 3 & 4) */}
                {matrixTotals && (
                  <tr className="bg-amber-50/80 font-bold border-y-2 border-amber-200/80 text-amber-900">
                    <td className="py-3.5 px-3 font-extrabold text-amber-950">
                      {matrixTotals.label}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-amber-900">
                      {matrixTotals.monthStr}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.engine_oil}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.routine}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.engine}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.accidents}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.without_parts}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.total}
                    </td>
                  </tr>
                )}

                {/* Mechanic rows */}
                {matrixRecords.map((rec) => (
                  <tr key={rec.mechanic} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="py-3.5 px-3 font-bold text-neutral-900">
                      {rec.mechanic}
                    </td>
                    <td className="py-3.5 px-3 text-neutral-500 font-medium">
                      {rec.designation}
                    </td>
                    {/* ENGINE OIL pill */}
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.engine_oil > 0 ? 'bg-emerald-100/80 text-emerald-800' : 'bg-red-50 text-red-400'
                        }`}
                      >
                        {rec.engine_oil}
                      </span>
                    </td>
                    {/* ROUTINE pill */}
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.routine > 0 ? 'bg-emerald-100/80 text-emerald-800' : 'bg-red-50 text-red-400'
                        }`}
                      >
                        {rec.routine}
                      </span>
                    </td>
                    {/* ENGINE pill */}
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.engine > 0 ? 'bg-emerald-100/80 text-emerald-800' : 'bg-red-50 text-red-400'
                        }`}
                      >
                        {rec.engine}
                      </span>
                    </td>
                    {/* ACCIDENTS pill */}
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.accidents > 0 ? 'bg-emerald-100/80 text-emerald-800' : 'bg-red-50 text-red-400'
                        }`}
                      >
                        {rec.accidents}
                      </span>
                    </td>
                    {/* WITHOUT PARTS pill */}
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.without_parts > 0 ? 'bg-purple-100 text-purple-800' : 'bg-neutral-100 text-neutral-400'
                        }`}
                      >
                        {rec.without_parts}
                      </span>
                    </td>
                    {/* TOTAL pill */}
                    <td className="py-3.5 px-3 text-center">
                      <span className="inline-block min-w-12 px-2.5 py-0.5 rounded-md font-mono font-black text-xs bg-emerald-600 text-white shadow-2xs">
                        {rec.total}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* VIEW MODE 3: ALL MECHANICS MATRIX (Screenshot 5)                        */}
      {/* ======================================================================= */}
      {viewMode === 'all_mechanics' && (
        <div className="bg-white border border-neutral-200 rounded-3xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-neutral-100 flex-wrap gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-[#1ea74d]">
              ALL MECHANICS PERFORMANCE MATRIX
            </h3>

            {/* Export Dropdown */}
            {renderExportDropdown()}
          </div>

          {/* Matrix Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-extrabold uppercase tracking-wider text-neutral-600">
                  <th className="py-3 px-3">Mechanic Name</th>
                  <th className="py-3 px-3">Designation</th>
                  <th className="py-3 px-3 text-center">ENGINE OIL</th>
                  <th className="py-3 px-3 text-center">ROUTINE</th>
                  <th className="py-3 px-3 text-center">ENGINE</th>
                  <th className="py-3 px-3 text-center">ACCIDENTS</th>
                  <th className="py-3 px-3 text-center">WITHOUT PARTS</th>
                  <th className="py-3 px-3 text-center">TOTAL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {/* Monthly Performance Total Row (Matching Screenshot 5) */}
                {matrixTotals && (
                  <tr className="bg-amber-50/80 font-bold border-y-2 border-amber-200/80 text-amber-900">
                    <td className="py-3.5 px-3 font-extrabold text-amber-950">
                      {matrixTotals.label}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-amber-900">
                      {matrixTotals.monthStr}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.engine_oil}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.routine}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.engine}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.accidents}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.without_parts}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-black text-amber-950">
                      {matrixTotals.total}
                    </td>
                  </tr>
                )}

                {/* All mechanics rows */}
                {matrixRecords.map((rec) => (
                  <tr key={rec.mechanic} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="py-3.5 px-3 font-bold text-neutral-900">
                      {rec.mechanic}
                    </td>
                    <td className="py-3.5 px-3 text-neutral-500 font-medium">
                      {rec.designation}
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.engine_oil > 0 ? 'bg-emerald-100/80 text-emerald-800' : 'bg-red-50 text-red-400'
                        }`}
                      >
                        {rec.engine_oil}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.routine > 0 ? 'bg-emerald-100/80 text-emerald-800' : 'bg-red-50 text-red-400'
                        }`}
                      >
                        {rec.routine}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.engine > 0 ? 'bg-emerald-100/80 text-emerald-800' : 'bg-red-50 text-red-400'
                        }`}
                      >
                        {rec.engine}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.accidents > 0 ? 'bg-emerald-100/80 text-emerald-800' : 'bg-red-50 text-red-400'
                        }`}
                      >
                        {rec.accidents}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block min-w-10 px-2 py-0.5 rounded-md font-mono font-bold text-xs ${
                          rec.without_parts > 0 ? 'bg-purple-100 text-purple-800' : 'bg-neutral-100 text-neutral-400'
                        }`}
                      >
                        {rec.without_parts}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span className="inline-block min-w-12 px-2.5 py-0.5 rounded-md font-mono font-black text-xs bg-emerald-600 text-white shadow-2xs">
                        {rec.total}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* CLOUDFLARE WORKER CONFIGURATION & TEST MODAL (Gear Button)              */}
      {/* ======================================================================= */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-neutral-200 rounded-3xl max-w-lg w-full p-6 shadow-2xl relative space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <button
              onClick={() => setShowSettingsModal(false)}
              className="absolute top-5 right-5 text-neutral-400 hover:text-neutral-700 p-1 rounded-full cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 pb-2 border-b border-neutral-100">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#1ea74d] flex items-center justify-center">
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-neutral-900">Cloudflare Worker Settings</h3>
                <p className="text-xs text-neutral-500">Configure remote worker endpoint &amp; query parameters</p>
              </div>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4 text-xs">
              <div>
                <label className="block text-neutral-700 font-bold mb-1">
                  Cloudflare Worker URL / Endpoint
                </label>
                <input
                  type="url"
                  required
                  value={workerUrlInput}
                  onChange={(e) => setWorkerUrlInput(e.target.value)}
                  placeholder="https://bike-api.ahmedraza-swift.workers.dev/mechanic-performance"
                  className="w-full px-3.5 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl font-mono text-neutral-900 focus:outline-none focus:border-[#1ea74d]"
                />
                <span className="text-[10px] text-neutral-400 mt-1 block">
                  The app sends timeframe (month &amp; year) and mechanic name to this Cloudflare Worker endpoint.
                </span>
              </div>

              <div>
                <label className="block text-neutral-700 font-bold mb-1">
                  HTTP Request Method
                </label>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="httpMethod"
                      value="GET"
                      checked={httpMethodInput === 'GET'}
                      onChange={() => setHttpMethodInput('GET')}
                      className="accent-[#1ea74d]"
                    />
                    <span className="font-bold text-neutral-800">GET (Query String Parameters)</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="httpMethod"
                      value="POST"
                      checked={httpMethodInput === 'POST'}
                      onChange={() => setHttpMethodInput('POST')}
                      className="accent-[#1ea74d]"
                    />
                    <span className="font-bold text-neutral-800">POST (JSON Body)</span>
                  </label>
                </div>
              </div>

              {/* Test Connection Button */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testingWorker}
                  className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-[#1ea74d] border border-emerald-200 font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Send className={`w-3.5 h-3.5 ${testingWorker ? 'animate-spin' : ''}`} />
                  <span>{testingWorker ? 'Sending Request...' : 'Test Worker Response'}</span>
                </button>
              </div>

              {/* Test Result Display */}
              {testResult.message && (
                <div
                  className={`p-3 rounded-xl border text-[11px] font-mono ${
                    testResult.status === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : testResult.status === 'error'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-neutral-50 border-neutral-200 text-neutral-700'
                  }`}
                >
                  <div className="font-bold mb-1">{testResult.message}</div>
                  {testResult.json && (
                    <pre className="max-h-36 overflow-y-auto bg-neutral-900 text-emerald-400 p-2 rounded-lg text-[10px] mt-2">
                      {JSON.stringify(testResult.json, null, 2)}
                    </pre>
                  )}
                </div>
              )}

              {/* Modal Action Buttons */}
              <div className="pt-3 border-t border-neutral-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="px-4 py-2 border border-neutral-300 text-neutral-700 font-bold rounded-xl hover:bg-neutral-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#1ea74d] hover:bg-[#188a3f] text-white font-bold rounded-xl cursor-pointer shadow-xs transition-colors"
                >
                  Save &amp; Apply
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* A4 Performance Form Preview & Print Modal */}
      <PerformanceA4ReportModal
        isOpen={showA4Modal}
        onClose={() => setShowA4Modal(false)}
        viewMode={viewMode}
        selectedMonth={selectedMonth}
        selectedTeam={selectedTeam}
        currentMetrics={currentMetrics}
        matrixRecords={matrixRecords}
        matrixTotals={matrixTotals}
        onToast={triggerToast}
      />
    </div>
  );
};
