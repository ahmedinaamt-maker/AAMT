import React, { useState, useEffect, useRef } from 'react';
import { 
  Settings, 
  Search, 
  ShoppingCart, 
  CircleDot, 
  Info, 
  Calendar, 
  Calculator, 
  X, 
  Wrench, 
  Camera,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Database,
  ExternalLink,
  Zap,
  Clock,
  Layers,
  Activity,
  Check,
  ZoomIn,
  Eye,
  ShieldCheck,
  ImageIcon,
  ArrowUpDown,
  Grid,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  CalendarDays,
  Lock,
  Download,
  Printer,
  FileSpreadsheet,
  FileText,
  Filter
} from 'lucide-react';
import { TireMileageCalculatorModal } from './TireMileageCalculatorModal';
import {
  ScreenTransitionId,
  pickRandomTransition,
  getResultEnterClass,
} from '../../utils/screenTransitions';
import {
  OilHistoryA4ReportModal,
  downloadOilHistoryStyledExcel,
  downloadOilHistoryCSV,
  downloadOilHistoryJSON,
} from './OilHistoryA4ReportModal';
import { VehicleRecord, ServiceQueueItem, AuthUser } from '../../types';
import { isSearchSubmodulePermitted } from '../../utils/permissionUtils';
import { fetchBikeHistory, CloudflareHistoryRecord, CLOUDFLARE_API_BASE } from '../../services/bikeApiService';
import {
  fetchCombinedVisitHistory,
  UnifiedVisitRecord,
  testFirestoreVisitConnection,
  formatDuration,
  formatVisitDateTime,
  groupVisitsByDate,
} from '../../services/firebaseVisitService';
import {
  normalizeBikeNumber,
  fetchBikePhotos,
  InspectionPhotoDisplay,
  DatePhotoGroup,
  groupPhotosByDate,
  extractDateFromPhoto,
  CLOUDFLARE_PHOTOS_WORKER_BASE,
  R2_BUCKET_NAME,
  D1_PHOTOS_TABLE,
  getStoredPhotosProxyUrl,
  setStoredPhotosProxyUrl,
} from '../../services/photoApiService';

interface SearchPortalProps {
  user?: AuthUser | null;
  vehicles: VehicleRecord[];
  queueItems?: ServiceQueueItem[];
  onBackToGrid?: () => void;
  onUpdateVehicle?: (updated: VehicleRecord) => void;
}

type TabType = 'with_parts' | 'oil_change' | 'without_parts' | 'tyre' | 'photos' | 'visit_history';

interface BikeRecord {
  bikeNo: string;
  year: number;
  model: string;
  ownerName: string;
  phone: string;
  currentOdo: number;
  lastOilOdo: number;
  oilInterval: number;
  oilBrand: string;
  lastOilDate: string;
  tyreFrontCondition: string;
  tyreRearCondition: string;
  tyreInstallOdo: number;
  tyreInterval: number;
  tyreBrand: string;
  withoutPartsServices: { date: string; description: string; mechanic: string; charge: number }[];
  withPartsServices: { date: string; partName: string; partNumber: string; cost: number; mechanic: string }[];
  photos: { url: string; caption: string; date: string }[];
  visitHistory: { date: string; invoiceNo: string; serviceSummary: string; totalAmount: number; status: string }[];
}

// Helper to format Date: YYYY-MM-DD -> DD-MMM-YY (e.g. 2026-01-05 -> 05-Jan-26)
function formatServiceDate(dateStr?: string): string {
  if (!dateStr) return '-';
  const clean = String(dateStr).trim();
  if (/^\d{2}-[A-Za-z]{3}-\d{2}$/.test(clean)) return clean;
  const parts = clean.split('-');
  if (parts.length === 3) {
    const y = parts[0].slice(-2);
    const mNum = parseInt(parts[1], 10);
    const d = parts[2].padStart(2, '0');
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const m = monthNames[mNum - 1] || parts[1];
    return `${d}-${m}-${y}`;
  }
  return clean;
}

function parseKmNumber(val?: string | number): number {
  if (val === undefined || val === null) return 0;
  const clean = String(val).replace(/,/g, '').trim();
  const num = Number(clean);
  return isNaN(num) ? 0 : num;
}

function formatKmDisplay(val?: string | number): string {
  if (val === undefined || val === null || val === '') return '-';
  const num = parseKmNumber(val);
  return num > 0 ? num.toLocaleString() : String(val);
}

// Mapping of database key to human-readable label
const COLUMN_LABEL_MAP: Record<string, string> = {
  id: 'ID',
  sheet_row: 'Row #',
  bike_number: 'Bike No.',
  service_year: 'Year',
  service_date: 'Service Date',
  vch_date: 'Voucher Date',
  change_date: 'Change Date',
  date_of_service: 'Date',
  talabat_id: 'Talabat ID',
  km_run: 'KM Run',
  kilometer: 'Kilometer',
  next_service: 'Next Service',
  job_card: 'Job Card',
  job_done: 'Job Done',
  service_type: 'Service Type',
  mechanic_name: 'Mechanic Name',
  sku_no: 'SKU No.',
  vch_no: 'Voucher No.',
  item_name: 'Item Name',
  quantity: 'Quantity',
  tire_type: 'Tire Type',
  next_change_after: 'Next Change After',
  tire_brand: 'Tire Brand',
  prev_mileage: 'Prev Mileage',
  remarks: 'Remarks',
};

function getColumnHeader(key: string): string {
  if (COLUMN_LABEL_MAP[key]) return COLUMN_LABEL_MAP[key];
  return key
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function formatCellValue(key: string, val: any): React.ReactNode {
  if (val === undefined || val === null || val === '') {
    return <span className="text-neutral-300">-</span>;
  }
  const str = String(val).trim();
  if (!str) return <span className="text-neutral-300">-</span>;

  // Format date fields (e.g. 2025-01-23 -> 23-Jan-25)
  if (key.includes('date') && /^\d{4}-\d{2}-\d{2}/.test(str)) {
    return (
      <span title={str} className="font-medium text-neutral-800">
        {formatServiceDate(str)}
      </span>
    );
  }

  // Format odometer/km/mileage values with commas
  if (
    key === 'km_run' ||
    key === 'next_change_after' ||
    key === 'prev_mileage' ||
    key === 'kilometer' ||
    key === 'next_service'
  ) {
    const parsed = parseKmNumber(str);
    if (parsed > 0) {
      return <span className="font-mono text-neutral-800">{parsed.toLocaleString()}</span>;
    }
  }

  // Format job_card / vch_no / talabat_id / sku_no with clean monospace styling
  if (key === 'job_card' || key === 'vch_no' || key === 'sku_no' || key === 'talabat_id') {
    return <span className="font-mono text-xs text-neutral-700">{str}</span>;
  }

  return <span className="text-neutral-800">{str}</span>;
}

// Initial bike records with authentic motorcycle servicing data
const SAMPLE_BIKES: BikeRecord[] = [
  {
    bikeNo: '12237',
    year: 2026,
    model: 'Honda CB150 / Fleet Rider',
    ownerName: 'Advance Fleet Trading',
    phone: '+971 50 122 3700',
    currentOdo: 355202,
    lastOilOdo: 355202,
    oilInterval: 3000,
    oilBrand: 'Genuine 10W-30',
    lastOilDate: '2026-10-08',
    tyreFrontCondition: 'Optimal (3.8 mm)',
    tyreRearCondition: 'Good (3.2 mm)',
    tyreInstallOdo: 320000,
    tyreInterval: 15000,
    tyreBrand: 'MRF Zapper',
    withoutPartsServices: [],
    withPartsServices: [],
    photos: [],
    visitHistory: [],
  },
  {
    bikeNo: '8492',
    year: 2026,
    model: 'Yamaha MT-07 / Tracer',
    ownerName: 'Rashid Al-Maktoum',
    phone: '+971 50 839 2109',
    currentOdo: 14250,
    lastOilOdo: 12000,
    oilInterval: 3000,
    oilBrand: 'Motul 7100 10W-40 Synthetic',
    lastOilDate: '2026-09-15',
    tyreFrontCondition: 'Good (3.8 mm tread)',
    tyreRearCondition: 'Fair (2.4 mm tread - replacement recommended at 16,000 km)',
    tyreInstallOdo: 4000,
    tyreInterval: 12000,
    tyreBrand: 'Michelin Road 6',
    withoutPartsServices: [
      { date: '2026-10-18', description: 'Chain slack adjustment, cleaning & Motul lube', mechanic: 'Tariq Mehmood', charge: 45 },
      { date: '2026-09-15', description: 'Clutch free-play calibration and throttle sync', mechanic: 'Hamza Bilal', charge: 60 },
    ],
    withPartsServices: [
      { date: '2026-09-15', partName: 'Engine Oil Filter OEM Yamaha', partNumber: '5GH-13440-60', cost: 55, mechanic: 'Tariq Mehmood' },
      { date: '2026-07-10', partName: 'Front Sintered Brake Pads (Pair)', partNumber: 'Brembo-07YA23SA', cost: 180, mechanic: 'Marcus Vance' },
    ],
    photos: [
      { url: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=600&auto=format&fit=crop', caption: 'Intake Inspection - Front suspension and wheel check', date: '2026-10-18' },
      { url: 'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?w=600&auto=format&fit=crop', caption: 'Oil drainage and magnetic plug inspection', date: '2026-09-15' },
    ],
    visitHistory: [
      { date: '2026-10-18', invoiceNo: 'INV-2026-441', serviceSummary: 'Chain Maintenance & Inspection', totalAmount: 45, status: 'Paid' },
      { date: '2026-09-15', invoiceNo: 'INV-2026-389', serviceSummary: 'Full Synthetic Oil Change & Filter Replacement', totalAmount: 240, status: 'Paid' },
      { date: '2026-07-10', invoiceNo: 'INV-2026-290', serviceSummary: 'Front Brake Disc Pads Overhaul & Bleed', totalAmount: 260, status: 'Paid' },
    ],
  },
  {
    bikeNo: '4210',
    year: 2026,
    model: 'Honda CB650R Neo Sports',
    ownerName: 'Fahad Siddiqui',
    phone: '+971 55 492 8812',
    currentOdo: 21800,
    lastOilOdo: 19500,
    oilInterval: 3000,
    oilBrand: 'Castrol Power1 Racing 10W-30',
    lastOilDate: '2026-08-20',
    tyreFrontCondition: 'Optimal (4.2 mm)',
    tyreRearCondition: 'Good (3.5 mm)',
    tyreInstallOdo: 14000,
    tyreInterval: 14000,
    tyreBrand: 'Pirelli Diablo Rosso IV',
    withoutPartsServices: [
      { date: '2026-08-20', description: 'Electronic diagnostic scan and TPS reset', mechanic: 'Hamza Bilal', charge: 80 },
    ],
    withPartsServices: [
      { date: '2026-08-20', partName: 'Castrol 10W-30 3.2L + Hiflo Filter', partNumber: 'HF204RC', cost: 195, mechanic: 'Tariq Mehmood' },
    ],
    photos: [
      { url: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=600&auto=format&fit=crop', caption: 'Diagnostic report and oil service check', date: '2026-08-20' },
    ],
    visitHistory: [
      { date: '2026-08-20', invoiceNo: 'INV-2026-312', serviceSummary: 'Scheduled Lube & Electronic Scan', totalAmount: 275, status: 'Paid' },
    ],
  },
  {
    bikeNo: '9912',
    year: 2025,
    model: 'BMW R1250 GS Adventure',
    ownerName: 'Zainab Qureshi',
    phone: '+971 52 311 0945',
    currentOdo: 38400,
    lastOilOdo: 35000,
    oilInterval: 5000,
    oilBrand: 'BMW Motorrad Advantec Ultimate 5W-40',
    lastOilDate: '2025-11-12',
    tyreFrontCondition: 'Replacement Due (1.8 mm)',
    tyreRearCondition: 'Replacement Due (1.5 mm)',
    tyreInstallOdo: 24000,
    tyreInterval: 14000,
    tyreBrand: 'Continental TKC 70 Rocks',
    withoutPartsServices: [
      { date: '2025-11-12', description: 'Final shaft drive inspection & splines greasing', mechanic: 'Marcus Vance', charge: 120 },
    ],
    withPartsServices: [
      { date: '2025-11-12', partName: 'NGK LMAR8D-J Spark Plug Set (2x)', partNumber: 'NGK-93444', cost: 110, mechanic: 'Marcus Vance' },
    ],
    photos: [],
    visitHistory: [
      { date: '2025-11-12', invoiceNo: 'INV-2025-881', serviceSummary: 'Cardan Shaft Service & Oil Change', totalAmount: 430, status: 'Paid' },
    ],
  },
];

/**
 * Accurately extract the 4-digit service year from a record.
 * Prioritizes the actual service date field, which represents when the work took place.
 * Note: Never uses created_at as that is a database insert timestamp.
 */
export function getRecordYear(record: CloudflareHistoryRecord): number | null {
  const dateStr =
    record.date_of_service ||
    record.service_date ||
    record.vch_date ||
    record.change_date ||
    record.date;

  if (dateStr && typeof dateStr === 'string') {
    const clean = dateStr.trim();

    // 1. Format: YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD (e.g. "2026-01-09", "2025-03-26")
    const leadingYearMatch = clean.match(/^(\d{4})[-/.]/);
    if (leadingYearMatch) {
      return parseInt(leadingYearMatch[1], 10);
    }

    // 2. Format: DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY (e.g. "09/01/2026", "26-03-2025")
    const trailing4YearMatch = clean.match(/[-/.](\d{4})\s*$/);
    if (trailing4YearMatch) {
      return parseInt(trailing4YearMatch[1], 10);
    }

    // 3. Format: DD-MMM-YY or DD-MMM-YYYY (e.g. "09-Jan-26", "26-Mar-2025", "15-Dec-25")
    const namedMonthMatch = clean.match(/\b([A-Za-z]{3})[-/ ](\d{2,4})\s*$/);
    if (namedMonthMatch) {
      const yrDigits = namedMonthMatch[2];
      if (yrDigits.length === 4) return parseInt(yrDigits, 10);
      if (yrDigits.length === 2) return 2000 + parseInt(yrDigits, 10);
    }

    // 4. Format: DD/MM/YY or DD-MM-YY (e.g. "09/01/26", "26/03/25")
    const trailing2YearMatch = clean.match(/[-/.](\d{2})\s*$/);
    if (trailing2YearMatch) {
      const y2 = parseInt(trailing2YearMatch[1], 10);
      if (y2 >= 20 && y2 <= 40) {
        return 2000 + y2;
      }
    }
  }

  // Fallback to explicit service_year only if no service date was found
  if (record.service_year !== undefined && record.service_year !== null && record.service_year !== '') {
    const sYr = parseInt(String(record.service_year).trim(), 10);
    if (!isNaN(sYr)) {
      if (sYr >= 2000) return sYr;
      if (sYr >= 20 && sYr <= 40) return 2000 + sYr;
    }
  }

  // Fallback to year field
  if (record.year !== undefined && record.year !== null && record.year !== '') {
    const yr = parseInt(String(record.year).trim(), 10);
    if (!isNaN(yr)) {
      if (yr >= 2000) return yr;
      if (yr >= 20 && yr <= 40) return 2000 + yr;
    }
  }

  return null;
}

// Helper to check if record strictly matches the selected year
export function recordMatchesYear(record: CloudflareHistoryRecord, year: number): boolean {
  return getRecordYear(record) === year;
}

// Helper to get normalized ISO sort key (YYYY-MM-DD) for accurate chronological sorting
export function getRecordSortKey(record: CloudflareHistoryRecord): string {
  const d =
    record.date_of_service ||
    record.service_date ||
    record.vch_date ||
    record.change_date ||
    record.date ||
    '';
  if (!d) return '';
  const clean = String(d).trim();
  // Already in YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean;
  // If DD-MMM-YY (e.g. 09-Jan-26)
  const m = clean.match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[-/ ](\d{2,4})/);
  if (m) {
    const day = m[1].padStart(2, '0');
    const monthMap: Record<string, string> = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
      jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
    };
    const month = monthMap[m[2].toLowerCase()] || '01';
    const yr = m[3].length === 4 ? m[3] : `20${m[3]}`;
    return `${yr}-${month}-${day}`;
  }
  return clean;
}

// Helper to get raw record date string for display
export function getRecordDate(record: CloudflareHistoryRecord): string {
  return (
    record.date_of_service ||
    record.service_date ||
    record.vch_date ||
    record.change_date ||
    record.date ||
    ''
  );
}

export interface CachedTabRecord {
  history: CloudflareHistoryRecord[];
  url: string;
  timestamp: string;
  count: number;
}

export function getCacheKey(bikeNo: string, year: number, tab: TabType): string {
  return `${bikeNo.trim().toLowerCase()}__${year}__${tab}`;
}

export interface OilRowStyle {
  trClass: string;
  textClass: string;
  kmPillClass: string;
  badgeText: string | null;
}

/**
 * Row highlighting for Oil Change table according to KM Driven:
 * - > 4000 KM: Intensive red highlight
 * - > 3300 KM: Increased intensity red highlight
 * - > 3000 KM: Red highlight
 * - <= 3000 KM: Light alternating zebra striping
 */
export function getOilRowStyle(kmDrivenNum: number = 0, idx: number): OilRowStyle {
  // Threshold 3: More than 4000 km -> Most intensive red
  if (kmDrivenNum > 4000) {
    return {
      trClass: 'bg-red-200/90 hover:bg-red-300/80 transition-colors border-l-4 border-l-red-700',
      textClass: 'text-red-950 font-medium',
      kmPillClass: 'bg-red-700 text-white font-extrabold shadow-2xs',
      badgeText: '> 4,000 KM',
    };
  }
  // Threshold 2: More than 3300 km -> Increased intensity red
  if (kmDrivenNum > 3300) {
    return {
      trClass: 'bg-red-100 hover:bg-red-200/80 transition-colors border-l-4 border-l-red-500',
      textClass: 'text-red-950',
      kmPillClass: 'bg-red-500 text-white font-bold shadow-2xs',
      badgeText: '> 3,300 KM',
    };
  }
  // Threshold 1: More than 3000 km -> Red highlight
  if (kmDrivenNum > 3000) {
    return {
      trClass: 'bg-red-50 hover:bg-red-100/70 transition-colors border-l-4 border-l-red-400',
      textClass: 'text-red-900',
      kmPillClass: 'bg-red-100 text-red-700 border border-red-300 font-semibold',
      badgeText: '> 3,000 KM',
    };
  }
  // Normal rows (<= 3000 or first row / no diff): Clear alternating row colors
  const isEven = idx % 2 === 0;
  return {
    trClass: isEven
      ? 'bg-white hover:bg-emerald-50/50 transition-colors'
      : 'bg-neutral-200/70 hover:bg-emerald-100/55 transition-colors',
    textClass: 'text-neutral-800',
    kmPillClass: 'text-neutral-700',
    badgeText: null,
  };
}

export const SearchPortal: React.FC<SearchPortalProps> = ({ user, queueItems = [] }) => {
  const [bikeQuery, setBikeQuery] = useState('');
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [activeTab, setActiveTab] = useState<TabType>('with_parts');
  const [searchedBike, setSearchedBike] = useState<BikeRecord | null>(null);

  // Auto-switch to first permitted tab if currently selected tab is not permitted
  useEffect(() => {
    if (user && !isSearchSubmodulePermitted(user, activeTab)) {
      const allTabs: TabType[] = ['with_parts', 'oil_change', 'without_parts', 'tyre', 'photos', 'visit_history'];
      const firstPermitted = allTabs.find((t) => isSearchSubmodulePermitted(user, t));
      if (firstPermitted) {
        setActiveTab(firstPermitted);
      }
    }
  }, [user, activeTab]);

  // Modals for Mileage Calculators & Oil Change Export
  const [showOilModal, setShowOilModal] = useState(false);
  const [showTyreModal, setShowTyreModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showOilExportMenu, setShowOilExportMenu] = useState(false);
  const [showOilA4Modal, setShowOilA4Modal] = useState(false);
  const [oilExportToast, setOilExportToast] = useState<string | null>(null);
  const oilExportRef = useRef<HTMLDivElement | null>(null);

  // With Parts item filter state
  const [withPartsItemFilter, setWithPartsItemFilter] = useState<string>('all');
  const [showWithPartsFilterMenu, setShowWithPartsFilterMenu] = useState(false);
  const [withPartsMenuSearch, setWithPartsMenuSearch] = useState('');
  const withPartsFilterRef = useRef<HTMLDivElement | null>(null);
  const withPartsSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setWithPartsItemFilter('all');
    setShowWithPartsFilterMenu(false);
    setWithPartsMenuSearch('');
  }, [searchedBike?.bikeNo, selectedYear, activeTab]);

  useEffect(() => {
    if (showWithPartsFilterMenu) {
      setWithPartsMenuSearch('');
      const timer = window.setTimeout(() => {
        withPartsSearchInputRef.current?.focus();
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [showWithPartsFilterMenu]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (oilExportRef.current && !oilExportRef.current.contains(e.target as Node)) {
        setShowOilExportMenu(false);
      }
      if (withPartsFilterRef.current && !withPartsFilterRef.current.contains(e.target as Node)) {
        setShowWithPartsFilterMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const triggerOilExportToast = (msg: string) => {
    setOilExportToast(msg);
    window.setTimeout(() => {
      setOilExportToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  // Mileage Calculation State
  const [calcCurrentOdo, setCalcCurrentOdo] = useState<number | ''>('');
  const [calcLastOdo, setCalcLastOdo] = useState<number | ''>(12000);
  const [calcInterval, setCalcInterval] = useState<number | ''>(3000);

  // Cloudflare Worker API Integration State
  const [cfHistory, setCfHistory] = useState<CloudflareHistoryRecord[]>([]);
  const [cfLoading, setCfLoading] = useState<boolean>(false);

  // Randomized entrance transition across 10 animations for results tables
  const [resultsTransition, setResultsTransition] = useState<ScreenTransitionId>(() =>
    pickRandomTransition()
  );
  const resultsTransitionRef = useRef<ScreenTransitionId>(resultsTransition);
  const [resultsAnimKey, setResultsAnimKey] = useState<number>(0);

  useEffect(() => {
    if (cfLoading) return;
    if (!searchedBike) return;
    const next = pickRandomTransition(resultsTransitionRef.current);
    resultsTransitionRef.current = next;
    setResultsTransition(next);
    setResultsAnimKey((k) => k + 1);
  }, [activeTab, selectedYear, searchedBike?.bikeNo, cfLoading]);

  const resultsEnterClass = getResultEnterClass(resultsTransition);

  // Keyboard ArrowUp / ArrowDown navigation for results tables
  const [activeTableRowIndex, setActiveTableRowIndex] = useState<number | null>(null);
  const activeTableBodyRef = useRef<HTMLTableSectionElement | null>(null);

  // Reset highlighted row when results dataset changes
  useEffect(() => {
    setActiveTableRowIndex(null);
  }, [activeTab, selectedYear, searchedBike?.bikeNo, withPartsItemFilter, cfLoading]);

  useEffect(() => {
    const isTableTab =
      activeTab === 'with_parts' ||
      activeTab === 'without_parts' ||
      activeTab === 'tyre' ||
      activeTab === 'oil_change';

    const handleTableKeyDown = (e: KeyboardEvent) => {
      if (!isTableTab || !searchedBike || cfLoading) return;
      if (
        showOilModal ||
        showTyreModal ||
        showSettingsModal ||
        showOilA4Modal ||
        showWithPartsFilterMenu ||
        showOilExportMenu
      ) {
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const tbody = activeTableBodyRef.current;
      if (!tbody) return;
      const rows = tbody.querySelectorAll<HTMLTableRowElement>('tr');
      if (rows.length === 0) return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveTableRowIndex((prev) => {
          let next: number;
          if (e.key === 'ArrowDown') {
            next = prev === null ? 0 : Math.min(rows.length - 1, prev + 1);
          } else {
            next = prev === null ? rows.length - 1 : Math.max(0, prev - 1);
          }
          const targetRow = rows[next];
          if (targetRow) {
            targetRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }
          return next;
        });
      } else if (e.key === 'Escape') {
        setActiveTableRowIndex(null);
      }
    };

    window.addEventListener('keydown', handleTableKeyDown);
    return () => window.removeEventListener('keydown', handleTableKeyDown);
  }, [
    activeTab,
    searchedBike,
    cfLoading,
    showOilModal,
    showTyreModal,
    showSettingsModal,
    showOilA4Modal,
    showWithPartsFilterMenu,
    showOilExportMenu,
  ]);
  const [cfError, setCfError] = useState<string | null>(null);
  const [cfQueriedUrl, setCfQueriedUrl] = useState<string>('');
  const [cfLastChecked, setCfLastChecked] = useState<string | null>(null);
  const [hasCompletedSearch, setHasCompletedSearch] = useState<boolean>(false);
  const [lastLoadedSource, setLastLoadedSource] = useState<'cache' | 'network' | null>(null);

  // Cloud Firestore: Visit History State (Collection: bike_visit_history/{bikeNumber})
  const [activeVisits, setActiveVisits] = useState<UnifiedVisitRecord[]>([]);
  const [archivedVisits, setArchivedVisits] = useState<UnifiedVisitRecord[]>([]);
  const [allVisits, setAllVisits] = useState<UnifiedVisitRecord[]>([]);
  const [visitFilter, setVisitFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [visitDateFilter, setVisitDateFilter] = useState<string>('all');
  const [expandedVisitRawId, setExpandedVisitRawId] = useState<string | null>(null);
  const [visitLoading, setVisitLoading] = useState<boolean>(false);
  const [visitError, setVisitError] = useState<string | null>(null);
  const [visitSource, setVisitSource] = useState<'firebase_firestore' | 'local_fallback' | 'partial'>('firebase_firestore');
  const [firestoreTesting, setFirestoreTesting] = useState<boolean>(false);
  const [firestoreTestResult, setFirestoreTestResult] = useState<string | null>(null);

  // Cloudflare R2 / Worker Storage Photos State
  // Worker Base URL: https://bike-api.ahmedraza-swift.workers.dev
  // Endpoint: GET /photos?bike_number={ENCODED_BIKE_NUMBER}
  // Photos stored in Cloudflare R2 bucket 'bike-images', URLs/records displayed date-wise
  const [bikePhotos, setBikePhotos] = useState<InspectionPhotoDisplay[]>([]);
  const [groupedPhotos, setGroupedPhotos] = useState<DatePhotoGroup[]>([]);
  const [photosLoading, setPhotosLoading] = useState<boolean>(false);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [photosSource, setPhotosSource] = useState<'cloudflare_r2_worker' | 'fallback_local' | null>(null);
  const [photosQueriedUrl, setPhotosQueriedUrl] = useState<string>('');
  const [selectedPhotoModal, setSelectedPhotoModal] = useState<InspectionPhotoDisplay | null>(null);
  const [selectedPhotoDate, setSelectedPhotoDate] = useState<string | null>(null);
  const [photosWorkerUrl, setPhotosWorkerUrl] = useState<string>(() => getStoredPhotosProxyUrl());
  const [tempPhotosWorkerUrl, setTempPhotosWorkerUrl] = useState<string>(() => getStoredPhotosProxyUrl());
  const [photosSaveSuccess, setPhotosSaveSuccess] = useState<boolean>(false);
  const [photosTesting, setPhotosTesting] = useState<boolean>(false);
  const [photosTestResult, setPhotosTestResult] = useState<string | null>(null);

  // Client-side per-tab cache to strictly control and reduce Cloudflare search quota:
  // Key format: `${cleanBikeNo}__${year}__${tabId}`
  const tabCacheRef = useRef<Record<string, CachedTabRecord>>({});
  const [tabDataCache, setTabDataCache] = useState<Record<string, CachedTabRecord>>({});

  // Helper to get loaded count for a specific tab from cache
  const getTabCount = (tabId: TabType): number | null => {
    if (!searchedBike) return null;
    if (tabId === 'visit_history') {
      return allVisits.length;
    }
    if (tabId === 'photos') {
      return bikePhotos.length;
    }
    const key = getCacheKey(searchedBike.bikeNo, selectedYear, tabId);
    const entry = tabCacheRef.current[key] || tabDataCache[key];
    if (entry) {
      return entry.count;
    }
    return null;
  };

  // Load photos from Cloudflare Worker with date-wise organization
  const loadPhotosForBike = async (
    bikeNo: string,
    force: boolean = false,
    forceSample: boolean = false
  ) => {
    const { sanitized, trimmed } = normalizeBikeNumber(bikeNo);
    const targetNo = sanitized || trimmed;
    if (!targetNo) return;

    setPhotosLoading(true);
    setPhotosError(null);
    setSelectedPhotoDate(null);

    try {
      const res = await fetchBikePhotos(targetNo, {
        customBaseUrl: photosWorkerUrl,
        forceSampleIfEmpty: forceSample,
      });
      setBikePhotos(res.photos);
      setGroupedPhotos(res.groupedByDate);
      setPhotosSource(res.source);
      setPhotosQueriedUrl(res.url);
      if (!res.success && res.error) {
        setPhotosError(res.error);
      }
    } catch (err: any) {
      setPhotosError(err?.message || 'Error communicating with Cloudflare Photos Worker');
    } finally {
      setPhotosLoading(false);
    }
  };

  // Load Visit History by combining Active Visits (service_queue.json) and Archived Visits (service_archive.json)
  const loadFirebaseVisitHistory = async (bikeNo: string, force: boolean = false) => {
    const cleanNo = bikeNo.trim();
    if (!cleanNo) return;

    setVisitLoading(true);
    setVisitError(null);

    try {
      const res = await fetchCombinedVisitHistory(cleanNo, {
        localQueueItems: queueItems,
        year: selectedYear,
      });

      setActiveVisits(res.activeVisits);
      setArchivedVisits(res.archivedVisits);
      setAllVisits(res.allVisits);
      setVisitSource(res.source);
      if (res.error && res.allVisits.length === 0) {
        setVisitError(res.error);
      } else {
        setVisitError(null);
      }
    } catch (err: any) {
      setVisitError(err?.message || 'Error loading visit history from Cloudflare and Firebase');
    } finally {
      setVisitLoading(false);
    }
  };

  // Automatically sync visit history when Visit History tab is opened or bike / year updates
  useEffect(() => {
    const target = searchedBike?.bikeNo || bikeQuery.trim();
    if (activeTab === 'visit_history' && target) {
      loadFirebaseVisitHistory(target);
    }
  }, [activeTab, searchedBike?.bikeNo, queueItems, selectedYear]);

  // Automatically sync photos when Photos tab is opened
  useEffect(() => {
    const target = searchedBike?.bikeNo || bikeQuery.trim();
    if (activeTab === 'photos' && target) {
      loadPhotosForBike(target);
    }
  }, [activeTab, searchedBike?.bikeNo]);

  // Query Cloudflare Worker API on demand for a single service type ONLY
  const queryCloudflareApi = async (
    bikeNo: string,
    year: number,
    tab: TabType,
    forceRefresh: boolean = false
  ) => {
    const cleanNo = bikeNo.trim();
    if (!cleanNo) return;

    if (tab === 'photos') {
      setCfLoading(false);
      loadPhotosForBike(cleanNo, forceRefresh);
      return;
    }

    if (tab === 'visit_history') {
      setCfLoading(false);
      loadFirebaseVisitHistory(cleanNo, forceRefresh);
      return;
    }

    const cacheKey = getCacheKey(cleanNo, year, tab);

    // If this service type tab has already been searched for this bike and year,
    // restore it immediately from cache without making any network call (0 quota consumed)
    if (!forceRefresh && tabCacheRef.current[cacheKey]) {
      const cached = tabCacheRef.current[cacheKey];
      setCfHistory(cached.history);
      setCfQueriedUrl(cached.url);
      setCfLastChecked(cached.timestamp);
      setCfError(null);
      setCfLoading(false);
      setHasCompletedSearch(true);
      setLastLoadedSource('cache');

      if (cached.history.length > 0 && tab === 'oil_change') {
        const sortedDesc = [...cached.history].sort((a, b) =>
          getRecordSortKey(b).localeCompare(getRecordSortKey(a))
        );
        const latest = sortedDesc[0];
        const parsedOdo = parseKmNumber(latest.kilometer || latest.odometer || latest.km);
        if (parsedOdo > 0) {
          setCalcLastOdo(parsedOdo);
        }
      }
      return;
    }

    // Not in cache or user explicitly clicked Sync: fetch ONLY this specific category
    setCfLoading(true);
    setCfError(null);

    const res = await fetchBikeHistory(cleanNo, year, tab);
    const nowStr = new Date().toLocaleTimeString();
    setCfQueriedUrl(res.url);
    setCfLastChecked(nowStr);

    if (res.success) {
      // Results are strictly taken only for the selected year and shown only for the selected year
      const yearOnlyRecords = res.history.filter((item) => recordMatchesYear(item, year));
      setCfHistory(yearOnlyRecords);
      setCfError(null);
      setHasCompletedSearch(true);
      setLastLoadedSource('network');

      const finalCount = yearOnlyRecords.length;

      const newRecord: CachedTabRecord = {
        history: yearOnlyRecords,
        url: res.url,
        timestamp: nowStr,
        count: finalCount,
      };

      tabCacheRef.current[cacheKey] = newRecord;
      setTabDataCache((prev) => ({
        ...prev,
        [cacheKey]: newRecord,
      }));

      // Pre-populate other year partition in cache from this response so switching years uses 0 network requests
      const otherYear = year === 2026 ? 2025 : 2026;
      const otherCacheKey = getCacheKey(cleanNo, otherYear, tab);
      if (!tabCacheRef.current[otherCacheKey]) {
        const otherYearRecords = res.history.filter((item) => recordMatchesYear(item, otherYear));
        const otherRecord: CachedTabRecord = {
          history: otherYearRecords,
          url: res.url,
          timestamp: nowStr,
          count: otherYearRecords.length,
        };
        tabCacheRef.current[otherCacheKey] = otherRecord;
        setTabDataCache((prev) => ({
          ...prev,
          [otherCacheKey]: otherRecord,
        }));
      }

      // If live records exist in Cloudflare, extract latest odometer reading for oil change calculation
      if (yearOnlyRecords.length > 0 && tab === 'oil_change') {
        const sortedDesc = [...yearOnlyRecords].sort((a, b) =>
          getRecordSortKey(b).localeCompare(getRecordSortKey(a))
        );
        const latest = sortedDesc[0];
        const parsedOdo = parseKmNumber(latest.kilometer || latest.odometer || latest.km);
        if (parsedOdo > 0) {
          setCalcLastOdo(parsedOdo);
        }
      }
    } else {
      setCfHistory([]);
      setCfError(res.error || 'Failed to query Cloudflare Worker');
    }
    setCfLoading(false);
  };

  const handleSearch = (
    e?: React.FormEvent,
    overrideBikeNo?: string,
    overrideYear?: number,
    overrideTab?: TabType
  ) => {
    if (e) e.preventDefault();

    const rawInput = (overrideBikeNo !== undefined ? overrideBikeNo : bikeQuery).trim();
    if (!rawInput) {
      setSearchedBike(null);
      setCfHistory([]);
      setBikePhotos([]);
      setSelectedPhotoDate(null);
      setHasCompletedSearch(false);
      setLastLoadedSource(null);
      setCalcCurrentOdo('');
      return;
    }

    // A. Plate / Bike Number Normalization
    // When a user searches for a bike number, the input is sanitized before querying:
    // e.g. "12345", "DXB 12345", "123/45" -> sanitized: "DXB_12345" / "123_45", alphanumericOnly: "DXB12345" / "12345"
    const { trimmed, sanitized, alphanumericOnly } = normalizeBikeNumber(rawInput);
    const targetBikeNo = sanitized || trimmed;
    const targetYear = overrideYear !== undefined ? overrideYear : selectedYear;
    const targetTab = overrideTab !== undefined ? overrideTab : activeTab;

    // Keep current odo meter reading saved only until a new bike is searched
    const prevNormalized = searchedBike ? normalizeBikeNumber(searchedBike.bikeNo).sanitized : '';
    const isNewBike = !searchedBike || prevNormalized !== sanitized;
    if (isNewBike) {
      setCalcCurrentOdo('');
    }

    const found = SAMPLE_BIKES.find((b) => {
      const bNorm = normalizeBikeNumber(b.bikeNo);
      return (
        bNorm.sanitized === sanitized ||
        bNorm.alphanumericOnly === alphanumericOnly ||
        (alphanumericOnly && bNorm.alphanumericOnly.includes(alphanumericOnly)) ||
        b.bikeNo.toLowerCase().includes(sanitized.toLowerCase()) ||
        b.model.toLowerCase().includes(sanitized.toLowerCase()) ||
        b.ownerName.toLowerCase().includes(sanitized.toLowerCase())
      );
    });

    if (found) {
      setSearchedBike({ ...found, bikeNo: targetBikeNo, year: targetYear });
      setCalcLastOdo(targetTab === 'tyre' ? found.tyreInstallOdo : found.lastOilOdo);
      setCalcInterval(targetTab === 'tyre' ? found.tyreInterval : found.oilInterval);
    } else {
      // Dynamic motorcycle profile for any bike number
      const dynamicBike: BikeRecord = {
        bikeNo: targetBikeNo,
        year: targetYear,
        model: `Bike #${targetBikeNo}`,
        ownerName: 'Registered Fleet Client',
        phone: 'Workshop Database',
        currentOdo: 0,
        lastOilOdo: 0,
        oilInterval: 3000,
        oilBrand: 'Standard 10W-40 Synthetic',
        lastOilDate: 'Cloudflare Live Sync',
        tyreFrontCondition: 'Recorded in Tyre tab',
        tyreRearCondition: 'Recorded in Tyre tab',
        tyreInstallOdo: 0,
        tyreInterval: 12000,
        tyreBrand: 'Standard Spec',
        withoutPartsServices: [],
        withPartsServices: [],
        photos: [],
        visitHistory: [],
      };
      setSearchedBike(dynamicBike);
    }

    // Query Cloudflare Worker API ONLY for the currently active tab!
    // No background pre-fetching of other categories to keep search quota strictly in control.
    queryCloudflareApi(targetBikeNo, targetYear, targetTab);
    if (targetTab === 'photos') {
      loadPhotosForBike(targetBikeNo);
    }
  };

  const getOilStatus = (bike: BikeRecord) => {
    const elapsed = bike.currentOdo - bike.lastOilOdo;
    const remaining = Math.max(0, bike.oilInterval - elapsed);
    const percentRemaining = Math.max(0, Math.min(100, Math.round((remaining / bike.oilInterval) * 100)));
    return { elapsed, remaining, percentRemaining };
  };

  const getTyreStatus = (bike: BikeRecord) => {
    const elapsed = bike.currentOdo - bike.tyreInstallOdo;
    const remaining = Math.max(0, bike.tyreInterval - elapsed);
    const percentRemaining = Math.max(0, Math.min(100, Math.round((remaining / bike.tyreInterval) * 100)));
    return { elapsed, remaining, percentRemaining };
  };

  const serviceCategories = [
    {
      id: 'with_parts' as TabType,
      label: 'With Parts',
      icon: <ShoppingCart className="w-4 h-4 text-purple-600" />,
      iconWhite: <ShoppingCart className="w-4 h-4 text-white stroke-[2.4]" />,
      activeBorder: 'border-purple-600',
      ringColor: 'ring-purple-600/30',
      liquid: {
        fill: '#9333ea',
        light: 'rgba(147, 51, 234, 0.12)',
        waveFront: '#9333ea',
        waveBack: '#c084fc',
      },
    },
    {
      id: 'oil_change' as TabType,
      label: 'Oil Change',
      icon: <Wrench className="w-4 h-4 text-[#1ea74d]" />,
      iconWhite: <Wrench className="w-4 h-4 text-white stroke-[2.4]" />,
      activeBorder: 'border-[#1ea74d]',
      ringColor: 'ring-[#1ea74d]/30',
      liquid: {
        fill: '#1ea74d',
        light: 'rgba(30, 167, 77, 0.12)',
        waveFront: '#1ea74d',
        waveBack: '#34d399',
      },
    },
    {
      id: 'without_parts' as TabType,
      label: 'Without Parts',
      icon: <Settings className="w-4 h-4 text-sky-500" />,
      iconWhite: <Settings className="w-4 h-4 text-white stroke-[2.4]" />,
      activeBorder: 'border-sky-500',
      ringColor: 'ring-sky-500/30',
      liquid: {
        fill: '#0284c7',
        light: 'rgba(14, 165, 233, 0.12)',
        waveFront: '#0284c7',
        waveBack: '#38bdf8',
      },
    },
    {
      id: 'tyre' as TabType,
      label: 'Tyre',
      icon: <CircleDot className="w-4 h-4 text-cyan-500" />,
      iconWhite: <CircleDot className="w-4 h-4 text-white stroke-[2.4]" />,
      activeBorder: 'border-cyan-500',
      ringColor: 'ring-cyan-500/30',
      liquid: {
        fill: '#06b6d4',
        light: 'rgba(6, 182, 212, 0.12)',
        waveFront: '#06b6d4',
        waveBack: '#67e8f9',
      },
    },
    {
      id: 'photos' as TabType,
      label: 'Photos',
      icon: <Info className="w-4 h-4 text-emerald-600" />,
      iconWhite: <Info className="w-4 h-4 text-white stroke-[2.4]" />,
      activeBorder: 'border-emerald-600',
      ringColor: 'ring-emerald-600/30',
      liquid: {
        fill: '#059669',
        light: 'rgba(16, 185, 129, 0.12)',
        waveFront: '#059669',
        waveBack: '#34d399',
      },
    },
    {
      id: 'visit_history' as TabType,
      label: 'Visit History',
      icon: <Calendar className="w-4 h-4 text-amber-500" />,
      iconWhite: <Calendar className="w-4 h-4 text-white stroke-[2.4]" />,
      activeBorder: 'border-amber-500',
      ringColor: 'ring-amber-500/30',
      liquid: {
        fill: '#f59e0b',
        light: 'rgba(245, 158, 11, 0.14)',
        waveFront: '#f59e0b',
        waveBack: '#fbbf24',
      },
    },
  ];

  // 1. Records for Oil Change tab (strictly for selected year)
  const oilRecordsForYear = cfHistory.filter((item) => recordMatchesYear(item, selectedYear));

  const sortedOilRecords = [...oilRecordsForYear].sort((a, b) => {
    return getRecordSortKey(a).localeCompare(getRecordSortKey(b));
  });

  const computedOilRows = sortedOilRecords.map((item, idx) => {
    const currentKm = parseKmNumber(item.kilometer || item.odometer || item.km);
    let kmDriven = '-';
    let kmDrivenNum = 0;

    // Check if the record already has an explicit km_run, km_driven, etc.
    const explicitKmDriven = parseKmNumber(item.km_run || item.km_driven || item.kmdriven || item.distance);
    if (explicitKmDriven > 0) {
      kmDriven = `${explicitKmDriven.toLocaleString()} KM`;
      kmDrivenNum = explicitKmDriven;
    } else if (idx > 0) {
      const prevKm = parseKmNumber(
        sortedOilRecords[idx - 1].kilometer ||
        sortedOilRecords[idx - 1].odometer ||
        sortedOilRecords[idx - 1].km
      );
      const diff = currentKm - prevKm;
      if (diff > 0) {
        kmDriven = `${diff.toLocaleString()} KM`;
        kmDrivenNum = diff;
      }
    }
    return {
      ...item,
      formattedDate: formatServiceDate(item.date_of_service || item.date),
      bikeNumber: item.bike_number || searchedBike?.bikeNo || bikeQuery,
      formattedKm: formatKmDisplay(item.kilometer || item.odometer || item.km),
      formattedNextKm: formatKmDisplay(item.next_service),
      kmDriven,
      kmDrivenNum,
      displayRemarks: item.remarks && item.remarks.trim() ? item.remarks : '-',
    };
  });

  // Fallback to sample data row if no Cloudflare records for demo bikes
  const displayRows = computedOilRows.length > 0 ? computedOilRows : (
    searchedBike && searchedBike.lastOilDate && searchedBike.lastOilDate !== 'Cloudflare Live Sync' ? [
      {
        formattedDate: formatServiceDate(searchedBike.lastOilDate),
        bikeNumber: searchedBike.bikeNo,
        formattedKm: formatKmDisplay(searchedBike.lastOilOdo),
        formattedNextKm: formatKmDisplay(searchedBike.lastOilOdo + searchedBike.oilInterval),
        kmDriven: '-',
        kmDrivenNum: 0,
        displayRemarks: searchedBike.oilBrand || '-',
      }
    ] : []
  );

  // Helper to extract the most recent oil change kilometer from live records, cache, or bike profile
  const getLatestOilKmFromData = (): number => {
    // 1. From sorted oil records for the currently selected year (newest first)
    if (sortedOilRecords.length > 0) {
      const sortedDesc = [...sortedOilRecords].sort((a, b) => {
        return getRecordSortKey(b).localeCompare(getRecordSortKey(a));
      });
      for (const r of sortedDesc) {
        const val = parseKmNumber(r.kilometer || r.odometer || r.km);
        if (val > 0) return val;
      }
    }

    // 2. From all cached oil records for this bike across both years
    const bikeNum = searchedBike?.bikeNo || bikeQuery.trim();
    if (bikeNum) {
      const clean = bikeNum.toLowerCase();
      const c26 = tabCacheRef.current[getCacheKey(clean, 2026, 'oil_change')];
      const c25 = tabCacheRef.current[getCacheKey(clean, 2025, 'oil_change')];
      const all = [...(c26?.history || []), ...(c25?.history || [])];
      if (all.length > 0) {
        const sortedDesc = [...all].sort((a, b) => {
          return getRecordSortKey(b).localeCompare(getRecordSortKey(a));
        });
        for (const r of sortedDesc) {
          const val = parseKmNumber(r.kilometer || r.odometer || r.km);
          if (val > 0) return val;
        }
      }
    }

    // 3. Fallback to searched bike record lastOilOdo or currentOdo
    if (searchedBike?.lastOilOdo && searchedBike.lastOilOdo > 0) {
      return searchedBike.lastOilOdo;
    }
    if (searchedBike?.currentOdo && searchedBike.currentOdo > 0) {
      return searchedBike.currentOdo;
    }

    return typeof calcLastOdo === 'number' ? calcLastOdo : 0;
  };

  const handleOpenOilModal = () => {
    const latestKm = getLatestOilKmFromData();
    if (latestKm > 0) {
      setCalcLastOdo(latestKm);
    }
    setShowOilModal(true);
  };

  // 2. Records for other tabs (Without Parts, With Parts, Tyre) strictly for selected year
  const tabRecordsForYear = cfHistory.filter((item) => recordMatchesYear(item, selectedYear));

  const sortedTabRecords = [...tabRecordsForYear].sort((a, b) => {
    return getRecordSortKey(a).localeCompare(getRecordSortKey(b));
  });

  // Collect all loaded tire change records across cached years (2025 & 2026) + active Tyre tab for the selected bike
  const tireChangeRecordsForCalc = React.useMemo(() => {
    if (!searchedBike?.bikeNo) return [];
    const clean = searchedBike.bikeNo.trim().toLowerCase();
    const c25 =
      tabDataCache[getCacheKey(clean, 2025, 'tyre')]?.history ||
      tabCacheRef.current[getCacheKey(clean, 2025, 'tyre')]?.history ||
      [];
    const c26 =
      tabDataCache[getCacheKey(clean, 2026, 'tyre')]?.history ||
      tabCacheRef.current[getCacheKey(clean, 2026, 'tyre')]?.history ||
      [];
    const currentTabList = activeTab === 'tyre' ? cfHistory : [];
    const combined = [...c25, ...c26, ...currentTabList];

    const seen = new Set<string>();
    const unique: CloudflareHistoryRecord[] = [];
    for (const r of combined) {
      const sig = `${r.id ?? ''}|${r.sheet_row ?? ''}|${r.change_date ?? r.date ?? ''}|${r.tire_type ?? ''}|${r.km_run ?? ''}|${r.vch_no ?? ''}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        unique.push(r);
      }
    }
    return unique.sort((a, b) => getRecordSortKey(a).localeCompare(getRecordSortKey(b)));
  }, [searchedBike?.bikeNo, activeTab, cfHistory, tabDataCache]);

  // Reusable responsive data table for Without Parts, With Parts, Tyre matching Cloudflare schema
  const renderCloudflareDataTable = (
    tabTitle: string,
    categoryKey: string,
    records: CloudflareHistoryRecord[]
  ) => {
    if (cfLoading) {
      return (
        <div className="py-16 text-center">
          <div className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-emerald-50 text-[#1ea74d] animate-spin mb-3">
            <RefreshCw className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-neutral-600">
            Loading {tabTitle} records from Cloudflare ({categoryKey})...
          </p>
        </div>
      );
    }

    if (cfError) {
      return (
        <div className="py-10 px-4 text-center">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-rose-50 text-rose-500 mb-2">
            <AlertCircle className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-rose-600 mb-1">Failed to load {tabTitle} records</p>
          <p className="text-xs text-neutral-500 max-w-md mx-auto mb-3">{cfError}</p>
          <button
            type="button"
            onClick={() => queryCloudflareApi(searchedBike?.bikeNo || bikeQuery, selectedYear, activeTab)}
            className="px-3.5 py-1.5 bg-[#1ea74d] text-white text-xs font-bold rounded-lg cursor-pointer hover:bg-[#188a3f]"
          >
            Retry
          </button>
        </div>
      );
    }

    if (records.length === 0) {
      return (
        <div className="py-16 text-center text-xs text-neutral-500">
          <p className="text-sm font-semibold text-neutral-800 mb-1">
            No {tabTitle} records found for Bike #{searchedBike?.bikeNo} in {selectedYear}
          </p>
          <p className="text-neutral-400">
            Try switching to Year {selectedYear === 2026 ? '2025' : '2026'} using the year buttons above.
          </p>
        </div>
      );
    }

    // Strict fixed columns for Without Parts & With Parts; dynamic schema for Tyre
    const WITHOUT_PARTS_COLS: { key: string; label: string; fallbacks?: string[] }[] = [
      { key: 'service_date', label: 'Service Date', fallbacks: ['serviceDate', 'date_of_service', 'date'] },
      { key: 'talabat_id', label: 'Talabat ID', fallbacks: ['talabatId'] },
      { key: 'km_run', label: 'KM Run', fallbacks: ['kmRun', 'kilometer', 'odometer', 'km'] },
      { key: 'job_card', label: 'Job Card', fallbacks: ['jobCard'] },
      { key: 'job_done', label: 'Job Done', fallbacks: ['jobDone'] },
      { key: 'service_type', label: 'Service Type', fallbacks: ['serviceType'] },
      { key: 'mechanic_name', label: 'Mechanic Name', fallbacks: ['mechanicName', 'mechanic', 'technician'] },
      { key: 'bike_number', label: 'Bike No.', fallbacks: ['bikeNumber'] },
    ];

    const WITH_PARTS_COLS: { key: string; label: string; fallbacks?: string[] }[] = [
      { key: 'vch_date', label: 'Voucher Date', fallbacks: ['vchDate', 'voucher_date', 'date_of_service', 'service_date', 'date'] },
      { key: 'vch_no', label: 'Voucher Number', fallbacks: ['vchNo', 'voucher_no', 'voucher_number', 'voucherNo'] },
      { key: 'item_name', label: 'Item Name', fallbacks: ['itemName'] },
      { key: 'sku_no', label: 'SKU No.', fallbacks: ['skuNo', 'sku'] },
      { key: 'mechanic_name', label: 'Mechanic Name', fallbacks: ['mechanicName', 'mechanic', 'technician'] },
      { key: 'bike_number', label: 'Bike No.', fallbacks: ['bikeNumber'] },
    ];

    const getCellRawValue = (
      row: CloudflareHistoryRecord,
      col: { key: string; fallbacks?: string[] }
    ) => {
      if (row[col.key] !== undefined && row[col.key] !== null && row[col.key] !== '') {
        return row[col.key];
      }
      if (col.fallbacks) {
        for (const fb of col.fallbacks) {
          if (row[fb] !== undefined && row[fb] !== null && row[fb] !== '') {
            return row[fb];
          }
        }
      }
      return undefined;
    };

    const isWithoutParts = categoryKey === 'bikes_visit';
    const isWithParts = categoryKey === 'exported_reports';
    const isTyre = categoryKey === 'tire_change_record';

    // Build distinct SKU-Part dropdown list from all records in With Parts results
    const getRowPartMeta = (row: CloudflareHistoryRecord) => {
      const rawPart = getCellRawValue(row, { key: 'item_name', fallbacks: ['itemName'] });
      const partName = rawPart !== undefined && rawPart !== null ? String(rawPart).trim() : '';
      const rawSku = getCellRawValue(row, { key: 'sku_no', fallbacks: ['skuNo', 'sku'] });
      const skuTrimmed = rawSku !== undefined && rawSku !== null ? String(rawSku).trim() : '';
      const sku = skuTrimmed && skuTrimmed !== '-' ? skuTrimmed : '';
      const normKey = `${sku.toLowerCase()}||${partName.toLowerCase()}`;
      const label = sku ? `${sku}-${partName}` : partName;
      return { partName, sku, normKey, label };
    };

    const partCountMap = new Map<string, { label: string; partName: string; sku: string; count: number }>();
    if (isWithParts) {
      for (const row of records) {
        const { partName, sku, normKey, label } = getRowPartMeta(row);
        if (!partName) continue;
        const existing = partCountMap.get(normKey);
        if (existing) {
          existing.count += 1;
        } else {
          partCountMap.set(normKey, { label, partName, sku, count: 1 });
        }
      }
    }

    const partOptions = Array.from(partCountMap.entries())
      .map(([key, info]) => ({
        key,
        label: info.label,
        partName: info.partName,
        sku: info.sku,
        count: info.count,
      }))
      .sort((a, b) => a.partName.localeCompare(b.partName) || a.sku.localeCompare(b.sku));

    const activePartKey =
      isWithParts && withPartsItemFilter !== 'all' && partCountMap.has(withPartsItemFilter)
        ? withPartsItemFilter
        : 'all';
    const activePartLabel =
      activePartKey !== 'all' ? partCountMap.get(activePartKey)?.label || '' : '';

    const displayedRecords =
      isWithParts && activePartKey !== 'all'
        ? records.filter((row) => getRowPartMeta(row).normKey === activePartKey)
        : records;

    const sampleRecord = displayedRecords[0] || records[0];
    const columnsToRender: { key: string; label: string; fallbacks?: string[] }[] =
      categoryKey === 'bikes_visit'
        ? WITHOUT_PARTS_COLS
        : categoryKey === 'exported_reports'
        ? WITH_PARTS_COLS
        : Object.keys(sampleRecord)
            .filter((k) => k !== 'created_at' && k !== 'id' && k !== 'sheet_row')
            .map((k) => ({ key: k, label: getColumnHeader(k) }));

    const voucherBandMap = new Map<string, number>();
    let nextVoucherGroupIndex = 0;

    const tireTypeBandMap = new Map<string, number>();
    let nextTireTypeGroupIndex = 0;

    const rowAltFlags = displayedRecords.map((row, idx) => {
      if (isWithParts) {
        const rawVoucher = getCellRawValue(row, {
          key: 'vch_no',
          fallbacks: ['vchNo', 'voucher_no', 'voucher_number', 'voucherNo'],
        });
        const voucherKey =
          rawVoucher !== undefined && rawVoucher !== null && String(rawVoucher).trim() !== ''
            ? String(rawVoucher).trim().toLowerCase()
            : '';

        if (voucherKey) {
          let band = voucherBandMap.get(voucherKey);
          if (band === undefined) {
            band = nextVoucherGroupIndex % 2;
            voucherBandMap.set(voucherKey, band);
            nextVoucherGroupIndex += 1;
          }
          return band === 1;
        }

        const fallbackBand = nextVoucherGroupIndex % 2;
        nextVoucherGroupIndex += 1;
        return fallbackBand === 1;
      }

      if (isTyre) {
        const rawTireType = getCellRawValue(row, {
          key: 'tire_type',
          fallbacks: ['tireType', 'tyre_type', 'tyreType'],
        });
        const tireTypeKey =
          rawTireType !== undefined && rawTireType !== null && String(rawTireType).trim() !== ''
            ? String(rawTireType).trim().toLowerCase()
            : '';

        if (tireTypeKey) {
          let band = tireTypeBandMap.get(tireTypeKey);
          if (band === undefined) {
            band = nextTireTypeGroupIndex % 2;
            tireTypeBandMap.set(tireTypeKey, band);
            nextTireTypeGroupIndex += 1;
          }
          return band === 1;
        }

        const fallbackBand = nextTireTypeGroupIndex % 2;
        nextTireTypeGroupIndex += 1;
        return fallbackBand === 1;
      }

      if (isWithoutParts) {
        return idx % 2 === 1;
      }

      return false;
    });

    return (
      <div
        key={`cf-table-${activeTab}-${selectedYear}-${resultsAnimKey}`}
        className={`w-fit min-w-[min(100%,460px)] max-w-full mx-auto pb-16 ${resultsEnterClass}`}
      >
        {/* Sub-header / metadata toolbar aligned with centered table */}
        <div className="flex items-center justify-between mb-2.5 text-xs text-neutral-500 px-1 flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-neutral-800">
              {activePartKey !== 'all'
                ? `${displayedRecords.length} of ${records.length} records`
                : `${displayedRecords.length} ${displayedRecords.length === 1 ? 'record' : 'records'}`}
            </span>
            <span className="text-neutral-400">&bull;</span>
            <span className="text-neutral-600">Year {selectedYear}</span>

            {/* Quota & Cache Indicator */}
            {lastLoadedSource === 'cache' && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-[#1ea74d] text-[11px] font-semibold border border-emerald-200/60"
                title="Loaded from local memory cache - 0 API requests used"
              >
                <Zap className="w-3 h-3 fill-current" />
                <span>Cached (0 quota)</span>
              </span>
            )}
          </div>

          {/* Right side of results table toolbar: Part Name Filter Dropdown (With Parts) */}
          {isWithParts && partOptions.length > 0 && (
            <div className="flex items-center gap-1.5 relative" ref={withPartsFilterRef}>
              {activePartKey !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setWithPartsItemFilter('all');
                    setShowWithPartsFilterMenu(false);
                  }}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#147a37] cursor-pointer transition-colors"
                  title="Clear part filter"
                  aria-label="Clear part filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowWithPartsFilterMenu((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold shadow-2xs cursor-pointer transition-colors ${
                  activePartKey !== 'all'
                    ? 'border-[#1ea74d]/60 bg-emerald-50/80 hover:bg-emerald-100/70 text-[#147a37]'
                    : 'border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800'
                }`}
              >
                <Filter className="w-3.5 h-3.5 text-[#1ea74d] shrink-0" />
                <span className="max-w-[180px] sm:max-w-[240px] truncate">
                  {activePartKey === 'all' ? 'Filter by Part' : activePartLabel}
                </span>
                <ChevronDown className="w-3 h-3 text-neutral-500 shrink-0" />
              </button>

              {showWithPartsFilterMenu && (() => {
                const menuQuery = withPartsMenuSearch.trim().toLowerCase();
                const escapedQuery = menuQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const wordPrefixRegex = menuQuery
                  ? new RegExp(`(?:^|[\\s,(/\\-])${escapedQuery}`)
                  : null;

                const filteredPartOptions = menuQuery
                  ? partOptions
                      .map((part) => {
                        const lowerLabel = part.label.toLowerCase();
                        const lowerName = part.partName.toLowerCase();
                        const lowerSku = part.sku.toLowerCase();
                        let rank = -1;
                        if (
                          (lowerSku && lowerSku.startsWith(menuQuery)) ||
                          lowerLabel.startsWith(menuQuery) ||
                          lowerName.startsWith(menuQuery)
                        ) {
                          rank = 0;
                        } else if (
                          wordPrefixRegex &&
                          (wordPrefixRegex.test(lowerName) || wordPrefixRegex.test(lowerLabel))
                        ) {
                          rank = 1;
                        } else if (
                          lowerLabel.includes(menuQuery) ||
                          (menuQuery.length >= 2 && lowerName.includes(menuQuery))
                        ) {
                          rank = 2;
                        }
                        return { part, rank };
                      })
                      .filter((entry) => entry.rank >= 0)
                      .sort(
                        (a, b) =>
                          a.rank - b.rank ||
                          a.part.partName.localeCompare(b.part.partName) ||
                          a.part.sku.localeCompare(b.part.sku)
                      )
                      .map((entry) => entry.part)
                  : partOptions;

                return (
                  <div className="absolute right-0 top-full mt-1.5 w-72 sm:w-80 bg-white border border-neutral-200 rounded-2xl shadow-xl z-20 py-1.5 animate-in fade-in zoom-in-95 duration-100">
                    {/* Search input to filter dropdown part names */}
                    <div className="px-2.5 pt-1 pb-2 border-b border-neutral-100">
                      <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 pointer-events-none" />
                        <input
                          ref={withPartsSearchInputRef}
                          type="text"
                          value={withPartsMenuSearch}
                          onChange={(e) => setWithPartsMenuSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              if (withPartsMenuSearch) {
                                setWithPartsMenuSearch('');
                              } else {
                                setShowWithPartsFilterMenu(false);
                              }
                            } else if (e.key === 'Enter') {
                              e.preventDefault();
                              if (filteredPartOptions.length > 0) {
                                setWithPartsItemFilter(filteredPartOptions[0].key);
                                setShowWithPartsFilterMenu(false);
                              }
                            }
                          }}
                          placeholder="Type to search SKU or part..."
                          className="w-full pl-8 pr-7 py-1.5 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-medium text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-[#1ea74d] focus:bg-white transition-colors"
                        />
                        {withPartsMenuSearch && (
                          <button
                            type="button"
                            onClick={() => {
                              setWithPartsMenuSearch('');
                              withPartsSearchInputRef.current?.focus();
                            }}
                            className="absolute right-2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                            aria-label="Clear part search"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                      {menuQuery
                        ? `Matching Parts (${filteredPartOptions.length} of ${partOptions.length})`
                        : `Parts in Results (${partOptions.length})`}
                    </div>

                    <div className="max-h-72 overflow-y-auto">
                      {!menuQuery && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setWithPartsItemFilter('all');
                              setShowWithPartsFilterMenu(false);
                            }}
                            className={`w-full px-3.5 py-2 text-left text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              activePartKey === 'all'
                                ? 'bg-emerald-50 text-[#147a37]'
                                : 'text-neutral-700 hover:bg-neutral-50'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <Check
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  activePartKey === 'all' ? 'opacity-100 text-[#1ea74d]' : 'opacity-0'
                                }`}
                              />
                              <span>All Parts</span>
                            </span>
                            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-md bg-neutral-100 text-neutral-600 shrink-0">
                              {records.length}
                            </span>
                          </button>

                          <div className="my-1 border-t border-neutral-100" />
                        </>
                      )}

                      {filteredPartOptions.length === 0 ? (
                        <div className="px-3.5 py-5 text-center text-xs text-neutral-400">
                          No parts match &ldquo;{withPartsMenuSearch}&rdquo;
                        </div>
                      ) : (
                        filteredPartOptions.map((part) => {
                          const isSelected = activePartKey === part.key;
                          return (
                            <button
                              key={part.key}
                              type="button"
                              onClick={() => {
                                setWithPartsItemFilter(part.key);
                                setShowWithPartsFilterMenu(false);
                              }}
                              className={`w-full px-3.5 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-emerald-50 text-[#147a37] font-bold'
                                  : 'text-neutral-700 hover:bg-neutral-50'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <Check
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isSelected ? 'opacity-100 text-[#1ea74d]' : 'opacity-0'
                                  }`}
                                />
                                <span className="truncate">{part.label}</span>
                              </span>
                              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-md bg-neutral-100 text-neutral-600 shrink-0">
                                {part.count}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Centered Graceful Table with horizontal scroll on narrow screens */}
        <div className="w-full overflow-x-auto bg-white/90 backdrop-blur-[1px] rounded-2xl border border-neutral-200/80 shadow-xs">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50/70">
                {columnsToRender.map((col) => (
                  <th
                    key={col.key}
                    className="py-3 px-4 sm:px-5 text-[#1ea74d] text-xs sm:text-sm font-bold whitespace-nowrap"
                  >
                    <div>{col.label}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody ref={activeTableBodyRef} className="divide-y divide-neutral-200/80">
              {displayedRecords.map((row, idx) => {
                const useZebra = isWithoutParts || isWithParts || isTyre;
                const isAlt = rowAltFlags[idx];
                const isRowActive = activeTableRowIndex === idx;
                const rowBgClass = isRowActive
                  ? 'bg-emerald-200/85 ring-2 ring-inset ring-[#1ea74d] transition-colors cursor-pointer'
                  : useZebra
                  ? isAlt
                    ? 'bg-emerald-100/80 hover:bg-emerald-200/70 transition-colors cursor-pointer'
                    : 'bg-white hover:bg-emerald-50/70 transition-colors cursor-pointer'
                  : 'hover:bg-neutral-100/80 transition-colors cursor-pointer';

                return (
                  <tr
                    key={idx}
                    className={rowBgClass}
                    aria-selected={isRowActive}
                    onClick={() => setActiveTableRowIndex(idx)}
                  >
                    {columnsToRender.map((col) => (
                      <td
                        key={col.key}
                        className={`py-2.5 sm:py-3 px-4 sm:px-5 text-xs sm:text-sm font-normal text-neutral-800 ${
                          col.key === 'remarks' || col.key === 'job_done' || col.key === 'item_name'
                            ? 'max-w-[260px]'
                            : 'whitespace-nowrap'
                        }`}
                      >
                        {formatCellValue(col.key, getCellRawValue(row, col))}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full mx-auto pb-28 selection:bg-[#1ea74d] selection:text-white">
      {/* Liquid Wave and Bubble Animation Keyframes */}
      <style>{`
        @keyframes waveMotionFront {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        @keyframes waveMotionBack {
          0% { transform: translateX(-50%); }
          100% { transform: translateX(0); }
        }
        @keyframes bubbleFloat1 {
          0% { transform: translateY(35px) scale(0.6); opacity: 0; }
          25% { opacity: 0.85; }
          80% { opacity: 0.5; }
          100% { transform: translateY(-20px) scale(1.15); opacity: 0; }
        }
        @keyframes bubbleFloat2 {
          0% { transform: translateY(35px) scale(0.5); opacity: 0; }
          30% { opacity: 0.9; }
          75% { opacity: 0.45; }
          100% { transform: translateY(-28px) scale(1.25); opacity: 0; }
        }
        @keyframes bubbleFloat3 {
          0% { transform: translateY(35px) scale(0.7); opacity: 0; }
          35% { opacity: 0.8; }
          85% { opacity: 0.4; }
          100% { transform: translateY(-18px) scale(1.05); opacity: 0; }
        }
        .anim-wave-front {
          animation: waveMotionFront 4s linear infinite;
        }
        .anim-wave-back {
          animation: waveMotionBack 6.2s linear infinite;
        }
        .anim-bubble-1 {
          animation: bubbleFloat1 2.6s ease-in-out infinite;
        }
        .anim-bubble-2 {
          animation: bubbleFloat2 3.4s ease-in-out 0.7s infinite;
        }
        .anim-bubble-3 {
          animation: bubbleFloat3 2.1s ease-in-out 1.3s infinite;
        }
      `}</style>

      {/* 1. Advance Auto Signature Green Header Dashboard (Matching All Other Modules) */}
      <div className="max-w-[1216px] mx-auto mt-1 sm:mt-2 bg-gradient-to-r from-[#1ea74d] via-[#199443] to-[#147a37] border border-emerald-400/40 rounded-2xl p-4 sm:p-5 shadow-lg shadow-emerald-950/15 text-white space-y-3 sm:space-y-4 mb-4 sm:mb-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white shadow-inner shrink-0">
              <Search className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-md shadow-xs">
                  ADVANCE AUTO
                </span>
                <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">Search Portal</h2>
              </div>
              <p className="text-xs text-emerald-100/90 mt-1 line-clamp-2 sm:line-clamp-none">
                Vehicle service history, oil change tracking, parts records, inspection photos, and visit logs
              </p>
            </div>
          </div>

          {/* Year Buttons (2025 / 2026) + Settings */}
          <div className="flex items-center justify-between sm:justify-start gap-2.5 shrink-0 w-full sm:w-auto self-start lg:self-center">
            <div className="flex items-center p-1 bg-emerald-950/60 backdrop-blur-xs rounded-xl border border-emerald-400/30 gap-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedYear(2025);
                  if (searchedBike) {
                    queryCloudflareApi(searchedBike.bikeNo, 2025, activeTab);
                  }
                }}
                className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  selectedYear === 2025
                    ? 'bg-amber-400 text-neutral-950 shadow-md'
                    : 'text-emerald-100 hover:text-white hover:bg-white/10'
                }`}
              >
                2025
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedYear(2026);
                  if (searchedBike) {
                    queryCloudflareApi(searchedBike.bikeNo, 2026, activeTab);
                  }
                }}
                className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  selectedYear === 2026
                    ? 'bg-amber-400 text-neutral-950 shadow-md'
                    : 'text-emerald-100 hover:text-white hover:bg-white/10'
                }`}
              >
                2026
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowSettingsModal(true)}
              className="p-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white transition-all cursor-pointer active:scale-95"
              title="Search Configuration & Thresholds"
              aria-label="Search Configuration & Thresholds"
            >
              <Settings className="w-4 h-4 stroke-[2.2]" />
            </button>
          </div>
        </div>

        {/* Integrated Search Input Bar */}
        <div className="pt-3 border-t border-emerald-400/30">
          <form onSubmit={handleSearch} className="w-full flex items-center gap-2 sm:gap-3">
            <div className="flex-1 min-w-0 flex items-center bg-white rounded-xl p-1 pl-3 shadow-md shadow-emerald-950/15 border border-white/80">
              <Search className="w-4 h-4 text-neutral-400 shrink-0 mr-2" />
              <input
                type="text"
                value={bikeQuery}
                onChange={(e) => setBikeQuery(e.target.value)}
                placeholder="12237 (or e.g. DXB 12345, 123/45)"
                className="flex-1 min-w-0 bg-transparent text-base sm:text-sm font-semibold text-neutral-900 placeholder-neutral-400 focus:outline-none py-1.5"
              />
              {bikeQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setBikeQuery('');
                    setSearchedBike(null);
                    setCfHistory([]);
                    setBikePhotos([]);
                    setSelectedPhotoDate(null);
                    setHasCompletedSearch(false);
                    setLastLoadedSource(null);
                    setCalcCurrentOdo('');
                  }}
                  className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer mr-1.5"
                  title="Clear"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                className="px-4 py-2 bg-[#1ea74d] hover:bg-[#188a3f] active:scale-[0.98] text-white text-xs sm:text-sm font-bold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer shrink-0 shadow-xs"
              >
                <Search className="w-3.5 h-3.5 stroke-[2.4]" />
                <span>Search</span>
              </button>
            </div>
          </form>

          {/* Real-time Plate / Bike Number Normalization */}
          {bikeQuery.trim() && (() => {
            const norm = normalizeBikeNumber(bikeQuery);
            return (
              <div className="flex items-center gap-2 mt-2 px-1 text-[11px] text-emerald-50/95 flex-wrap">
                <span className="font-semibold text-emerald-100/90">Normalized Query:</span>
                <span className="font-mono font-bold text-white bg-emerald-950/50 px-2 py-0.5 rounded-md border border-white/20">
                  {norm.sanitized}
                </span>
                {norm.alphanumericOnly && norm.alphanumericOnly !== norm.sanitized && (
                  <span className="font-mono text-emerald-100/90">
                    (alphanumeric: <strong className="text-white">{norm.alphanumericOnly}</strong>)
                  </span>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {/* 3. Service Type Buttons with Floating Water Filling Effect */}
      <div className="w-full max-w-[1216px] mx-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 sm:gap-3 mb-4 sm:mb-6">
        {serviceCategories.map((cat, idx) => {
          const isPermitted = isSearchSubmodulePermitted(user, cat.id);
          const isActive = activeTab === cat.id;
          const count = getTabCount(cat.id);
          const isThisTabLoading = cfLoading && activeTab === cat.id;

          if (!isPermitted) {
            return (
              <div
                key={cat.id}
                title={`Access Restricted: "${cat.label}" is not permitted for your account`}
                className="relative h-[72px] sm:h-[80px] rounded-xl border border-neutral-200/80 bg-neutral-100/70 opacity-35 grayscale flex flex-col justify-between overflow-hidden select-none cursor-not-allowed shadow-none p-0"
              >
                {/* Top-Right Locked Indicator */}
                <span className="absolute top-1.5 right-1.5 z-20 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-neutral-200 text-neutral-500 flex items-center gap-0.5 border border-neutral-300">
                  <Lock className="w-2.5 h-2.5" />
                  <span>Lock</span>
                </span>

                {/* Foreground Dull Content */}
                <div className="relative z-10 flex flex-col justify-between h-full w-full">
                  <div className="pt-2.5 pb-0.5 flex items-center justify-center text-neutral-400">
                    {cat.icon}
                  </div>
                  <div className="py-1.5 text-center text-xs font-semibold text-neutral-400 whitespace-nowrap px-1 line-through decoration-neutral-300">
                    {cat.label}
                  </div>
                </div>
              </div>
            );
          }

          // Liquid fill height:
          // Active button: 88%
          // Inactive buttons: 36% (matching the bottom colored label band in user's screenshot image_fcffe2bc.png)
          const fillHeight = isActive ? 88 : 36;

          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setActiveTab(cat.id);
                if (searchedBike) {
                  queryCloudflareApi(searchedBike.bikeNo, selectedYear, cat.id);
                }
              }}
              className={`relative h-[72px] sm:h-[80px] rounded-xl border transition-all duration-500 cursor-pointer flex flex-col justify-between overflow-hidden group select-none text-left p-0 ${
                isActive
                  ? `${cat.activeBorder} bg-white shadow-md ring-2 ring-offset-1 ${cat.ringColor}`
                  : 'border-neutral-200 bg-white hover:border-neutral-300 shadow-2xs hover:shadow-xs'
              }`}
            >
              {/* 1. Floating Water Filling Layer */}
              <div className="absolute inset-0 overflow-hidden rounded-xl pointer-events-none z-0">
                <div
                  className="absolute left-0 right-0 bottom-0 transition-all duration-700 ease-out"
                  style={{
                    height: `${fillHeight}%`,
                    backgroundColor: isActive ? cat.liquid.fill : cat.liquid.light,
                    transitionDelay: hasCompletedSearch ? `${idx * 40}ms` : '0ms',
                  }}
                >
                  {/* Floating Wave Front */}
                  <div className="absolute -top-[16px] left-0 w-[200%] h-[18px] overflow-visible pointer-events-none">
                    <svg
                      viewBox="0 0 600 24"
                      className="w-full h-full anim-wave-front"
                      preserveAspectRatio="none"
                    >
                      <path
                        d="M 0 12 Q 37.5 0, 75 12 T 150 12 T 225 12 T 300 12 T 375 12 T 450 12 T 525 12 T 600 12 V 30 H 0 Z"
                        fill={isActive ? cat.liquid.waveFront : cat.liquid.waveBack}
                        opacity={isActive ? 0.95 : 0.45}
                      />
                    </svg>
                  </div>

                  {/* Floating Wave Back (Parallax wave) */}
                  <div className="absolute -top-[14px] left-0 w-[200%] h-[16px] overflow-visible pointer-events-none">
                    <svg
                      viewBox="0 0 600 24"
                      className="w-full h-full anim-wave-back"
                      preserveAspectRatio="none"
                    >
                      <path
                        d="M 0 12 Q 37.5 24, 75 12 T 150 12 T 225 12 T 300 12 T 375 12 T 450 12 T 525 24 T 600 12 V 30 H 0 Z"
                        fill={isActive ? cat.liquid.waveBack : cat.liquid.waveFront}
                        opacity={isActive ? 0.65 : 0.25}
                      />
                    </svg>
                  </div>

                  {/* Floating Water Bubbles drifting upward */}
                  <span className="anim-bubble-1 absolute w-1.5 h-1.5 rounded-full bg-white/70 left-[20%] bottom-0 pointer-events-none" />
                  <span className="anim-bubble-2 absolute w-2 h-2 rounded-full bg-white/60 left-[55%] bottom-0 pointer-events-none" />
                  <span className="anim-bubble-3 absolute w-1 h-1 rounded-full bg-white/70 left-[80%] bottom-0 pointer-events-none" />
                </div>
              </div>

              {/* 2. Top Right Floating Count Badge (when loaded or searching) */}
              {isThisTabLoading ? (
                <span
                  className="absolute top-1.5 right-2 z-20 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-neutral-900 text-white shadow-2xs flex items-center justify-center"
                  title="Querying Cloudflare..."
                >
                  <RefreshCw className="w-2.5 h-2.5 text-white animate-spin" />
                </span>
              ) : count !== null && count !== undefined ? (
                <span
                  className={`absolute top-1.5 right-2 z-20 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full transition-all duration-300 shadow-2xs ${
                    isActive
                      ? 'bg-white/90 text-neutral-900 shadow-xs'
                      : count > 0
                      ? 'bg-neutral-900 text-white'
                      : 'bg-neutral-100 text-neutral-400'
                  }`}
                  title={`${count} records in ${cat.label}`}
                >
                  {count}
                </span>
              ) : null}

              {/* 3. Button Foreground Content (Icon & Text) */}
              <div className="relative z-10 flex flex-col justify-between h-full w-full">
                <div className="pt-2.5 pb-0.5 flex items-center justify-center transition-transform group-hover:scale-105 duration-200">
                  {isActive ? cat.iconWhite : cat.icon}
                </div>
                <div
                  className={`py-1.5 text-center text-xs font-bold transition-colors whitespace-nowrap px-1 ${
                    isActive ? 'text-white drop-shadow-xs' : 'text-neutral-800'
                  }`}
                >
                  {cat.label}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* 4. Content Area: Idle/Empty prompt OR Searched Vehicle Details */}
      {!searchedBike ? (
        /* Empty / Idle State */
        <div className="flex flex-col items-center justify-center text-center py-12 sm:py-16 px-4">
          <div className="w-14 h-14 rounded-full bg-emerald-50 flex items-center justify-center text-[#1ea74d] mb-4">
            <Search className="w-7 h-7 stroke-[2.2]" />
          </div>

          <h3 className="text-base sm:text-lg font-bold text-neutral-900 mb-1.5">
            Please search a bike number to get the results
          </h3>

          <p className="text-xs sm:text-sm text-neutral-500 max-w-sm leading-relaxed mb-6">
            Enter a bike number above and tap Search to query live service, parts, and tyre history records.
          </p>

          {/* Quick demo pills */}
          <div className="flex items-center gap-2 flex-wrap justify-center">
            <span className="text-[11px] text-neutral-400">Try quick demo:</span>
            {SAMPLE_BIKES.map((bike) => (
              <button
                key={bike.bikeNo}
                type="button"
                onClick={() => {
                  setBikeQuery(bike.bikeNo);
                  handleSearch(undefined, bike.bikeNo, selectedYear, activeTab);
                }}
                className="px-3 py-1 text-xs font-mono font-bold bg-neutral-100 hover:bg-[#1ea74d] hover:text-white rounded-lg text-neutral-700 transition-colors cursor-pointer"
              >
                #{bike.bikeNo}
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* Populated Bike Record Details */
        <div className="w-full screen-flip-stage overflow-x-hidden">
          {/* Vehicle Info Card - only shown for photos tab */}
          {activeTab === 'photos' && (
            <div className="bg-neutral-50 border border-neutral-200/90 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="text-lg font-extrabold text-neutral-900">
                    {searchedBike.model}
                  </span>
                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-white text-[#1ea74d] border border-neutral-200">
                    #{searchedBike.bikeNo}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-[#1ea74d]/10 text-[#1ea74d] font-bold">
                    Year {searchedBike.year}
                  </span>
                </div>
                <p className="text-xs text-neutral-500 mt-1">
                  Owner: <strong className="text-neutral-800">{searchedBike.ownerName}</strong> &middot; {searchedBike.phone}
                </p>
              </div>
            </div>
          )}

          {/* Tab 1: Oil Change View - Exact Table as requested in reference screenshots */}
          {activeTab === 'oil_change' && (
            <div className="w-full pb-20">
              {cfLoading ? (
                <div className="py-16 text-center">
                  <div className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-emerald-50 text-[#1ea74d] animate-spin mb-3">
                    <RefreshCw className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-medium text-neutral-600">
                    Loading records for Bike #{searchedBike.bikeNo}...
                  </p>
                </div>
              ) : displayRows.length > 0 ? (
                <div
                  key={`oil-table-${selectedYear}-${resultsAnimKey}`}
                  className={`w-fit min-w-[min(100%,460px)] max-w-full mx-auto ${resultsEnterClass}`}
                >
                  {/* Sub-header / metadata toolbar + Oil Export button aligned to table width */}
                  <div className="flex items-center justify-between mb-2.5 text-xs text-neutral-500 px-1 flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-neutral-800">
                        {displayRows.length} {displayRows.length === 1 ? 'record' : 'records'}
                      </span>
                      <span className="text-neutral-400">&bull;</span>
                      <span className="text-neutral-600">Year {selectedYear}</span>

                      {/* Quota & Cache Indicator */}
                      {lastLoadedSource === 'cache' && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-[#1ea74d] text-[11px] font-semibold border border-emerald-200/60"
                          title="Loaded from local memory cache - 0 API requests used"
                        >
                          <Zap className="w-3 h-3 fill-current" />
                          <span>Cached (0 quota)</span>
                        </span>
                      )}
                    </div>

                    {/* Oil Change Special Format Export Dropdown */}
                    <div className="relative" ref={oilExportRef}>
                      <button
                        type="button"
                        onClick={() => setShowOilExportMenu((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800 text-xs font-bold shadow-2xs cursor-pointer transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span className="uppercase text-[11px] tracking-wider">Export</span>
                        <ChevronDown className="w-3 h-3 text-neutral-500" />
                      </button>

                      {showOilExportMenu && (
                        <div className="absolute right-0 top-full mt-1.5 w-56 bg-white border border-neutral-200 rounded-2xl shadow-xl z-20 py-1.5 animate-in fade-in zoom-in-95 duration-100">
                          <button
                            type="button"
                            onClick={() => {
                              setShowOilExportMenu(false);
                              setShowOilA4Modal(true);
                            }}
                            className="w-full px-3.5 py-2.5 text-left text-xs font-extrabold text-[#147a37] bg-emerald-50/60 hover:bg-emerald-100/70 flex items-center gap-2.5 cursor-pointer"
                          >
                            <Printer className="w-4 h-4 text-[#1ea74d] shrink-0" />
                            <span>A4 Form (Print / PDF)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowOilExportMenu(false);
                              downloadOilHistoryStyledExcel(
                                searchedBike.bikeNo,
                                selectedYear,
                                displayRows
                              );
                              triggerOilExportToast('Formatted Excel report (.xls) downloaded');
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-bold text-neutral-700 hover:bg-neutral-100 flex items-center gap-2.5 cursor-pointer"
                          >
                            <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>Formatted Excel (.xls)</span>
                          </button>
                          <div className="my-1 border-t border-neutral-100" />
                          <button
                            type="button"
                            onClick={() => {
                              setShowOilExportMenu(false);
                              downloadOilHistoryCSV(
                                searchedBike.bikeNo,
                                selectedYear,
                                displayRows
                              );
                              triggerOilExportToast('CSV export downloaded');
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-bold text-neutral-600 hover:bg-neutral-100 flex items-center gap-2.5 cursor-pointer"
                          >
                            <FileSpreadsheet className="w-4 h-4 text-neutral-500 shrink-0" />
                            <span>Raw CSV</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowOilExportMenu(false);
                              downloadOilHistoryJSON(
                                searchedBike.bikeNo,
                                selectedYear,
                                displayRows
                              );
                              triggerOilExportToast('JSON export downloaded');
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-bold text-neutral-600 hover:bg-neutral-100 flex items-center gap-2.5 cursor-pointer"
                          >
                            <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                            <span>Export as JSON</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {oilExportToast && (
                    <div className="mb-2.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#1ea74d] shrink-0" />
                      <span>{oilExportToast}</span>
                    </div>
                  )}

                  <div className="w-full overflow-x-auto bg-white/90 backdrop-blur-[1px] rounded-2xl border border-neutral-200/80 shadow-xs">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-neutral-200 bg-neutral-50/70">
                          <th className="py-3 px-4 sm:px-5 text-[#1ea74d] text-xs sm:text-sm font-bold whitespace-nowrap">
                            Date
                          </th>
                          <th className="py-3 px-4 sm:px-5 text-[#1ea74d] text-xs sm:text-sm font-bold whitespace-nowrap">
                            Bike No.
                          </th>
                          <th className="py-3 px-4 sm:px-5 text-[#1ea74d] text-xs sm:text-sm font-bold whitespace-nowrap">
                            Kilometer
                          </th>
                          <th className="py-3 px-4 sm:px-5 text-[#1ea74d] text-xs sm:text-sm font-bold whitespace-nowrap">
                            Next oil change
                          </th>
                          <th className="py-3 px-4 sm:px-5 text-[#1ea74d] text-xs sm:text-sm font-bold whitespace-nowrap">
                            KM Driven
                          </th>
                          <th className="py-3 px-4 sm:px-5 text-[#1ea74d] text-xs sm:text-sm font-bold whitespace-nowrap">
                            Remarks
                          </th>
                        </tr>
                      </thead>
                      <tbody ref={activeTableBodyRef} className="divide-y divide-neutral-200/80">
                        {displayRows.map((row, idx) => {
                          const rowStyle = getOilRowStyle(row.kmDrivenNum, idx);
                          const isRowActive = activeTableRowIndex === idx;
                          return (
                            <tr
                              key={idx}
                              aria-selected={isRowActive}
                              onClick={() => setActiveTableRowIndex(idx)}
                              className={`${rowStyle.trClass} cursor-pointer ${
                                isRowActive ? 'ring-2 ring-inset ring-[#1ea74d]' : ''
                              }`}
                            >
                              <td className={`py-2.5 sm:py-3 px-4 sm:px-5 text-xs sm:text-sm whitespace-nowrap ${rowStyle.textClass}`}>
                                {row.formattedDate}
                              </td>
                              <td className={`py-2.5 sm:py-3 px-4 sm:px-5 text-xs sm:text-sm whitespace-nowrap tabular-nums ${rowStyle.textClass}`}>
                                {row.bikeNumber}
                              </td>
                              <td className={`py-2.5 sm:py-3 px-4 sm:px-5 text-xs sm:text-sm whitespace-nowrap font-mono tabular-nums ${rowStyle.textClass}`}>
                                {row.formattedKm}
                              </td>
                              <td className={`py-2.5 sm:py-3 px-4 sm:px-5 text-xs sm:text-sm whitespace-nowrap font-mono tabular-nums ${rowStyle.textClass}`}>
                                {row.formattedNextKm}
                              </td>
                              <td className="py-2.5 sm:py-3 px-4 sm:px-5 text-xs sm:text-sm whitespace-nowrap">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`font-mono font-bold tabular-nums ${rowStyle.textClass}`}>
                                    {row.kmDriven}
                                  </span>
                                  {rowStyle.badgeText && (
                                    <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded ${rowStyle.kmPillClass}`}>
                                      {rowStyle.badgeText}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className={`py-2.5 sm:py-3 px-4 sm:px-5 text-xs sm:text-sm max-w-[240px] ${row.kmDrivenNum > 3000 ? 'text-red-950 font-medium' : 'text-neutral-500'}`}>
                                {row.displayRemarks}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center text-xs text-neutral-500">
                  <p className="text-sm font-semibold text-neutral-800 mb-1">
                    No oil change records found for Bike #{searchedBike.bikeNo} in {selectedYear}
                  </p>
                  <p className="text-neutral-400">
                    Try switching to Year {selectedYear === 2026 ? '2025' : '2026'} using the year buttons above.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Without Parts (bikes_visit in Cloudflare) */}
          {activeTab === 'without_parts' &&
            renderCloudflareDataTable('Without Parts', 'bikes_visit', sortedTabRecords)}

          {/* Tab 3: With Parts (exported_reports in Cloudflare) */}
          {activeTab === 'with_parts' &&
            renderCloudflareDataTable('With Parts', 'exported_reports', sortedTabRecords)}

          {/* Tab 4: Tyre (tire_change_record in Cloudflare) */}
          {activeTab === 'tyre' &&
            renderCloudflareDataTable('Tyre', 'tire_change_record', sortedTabRecords)}

          {/* Tab 5: Photos (Date-First Selection & Perspective Display) */}
          {activeTab === 'photos' && (() => {
            // Group photos by date
            const availableDateGroups = groupPhotosByDate(bikePhotos, 'desc');
            const availableDates = availableDateGroups.map((g) => g.isoDate);

            // Active date group if user selected a date
            const activeDateGroup = selectedPhotoDate
              ? availableDateGroups.find((g) => g.isoDate === selectedPhotoDate)
              : null;

            return (
              <div className="w-full space-y-4 pb-20">
                {/* 1. Header Toolbar: Clean, NO technical details */}
                <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 shadow-2xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#1ea74d] flex items-center justify-center shrink-0">
                        <Camera className="w-5 h-5 stroke-[2.2]" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-base font-bold text-neutral-900 leading-tight">
                            Inspection Photos
                          </h4>
                          {bikePhotos.length > 0 && (
                            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-[#1ea74d] border border-emerald-200">
                              {bikePhotos.length} {bikePhotos.length === 1 ? 'Photo' : 'Photos'}
                            </span>
                          )}
                          {availableDates.length > 0 && (
                            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-neutral-100 text-neutral-700 border border-neutral-200">
                              {availableDates.length} {availableDates.length === 1 ? 'Date' : 'Dates'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {selectedPhotoDate && activeDateGroup
                            ? `Showing inspection photos from ${activeDateGroup.displayDate}`
                            : availableDates.length > 1
                            ? 'Select a date below to view inspection photos'
                            : availableDates.length === 1
                            ? 'Select date to view inspection photos'
                            : 'No photos recorded for this bike'}
                        </p>
                      </div>
                    </div>

                    {/* Actions: Clean Back & Sync buttons (No Add Photo) */}
                    <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
                      {selectedPhotoDate && (
                        <button
                          type="button"
                          onClick={() => setSelectedPhotoDate(null)}
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-neutral-700 hover:text-neutral-900 bg-neutral-100 hover:bg-neutral-200 px-3 py-1.5 rounded-xl cursor-pointer transition-colors shadow-2xs"
                        >
                          <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                          <span>All Dates</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          const target = searchedBike?.bikeNo || bikeQuery.trim();
                          if (target) loadPhotosForBike(target, true);
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-700 hover:text-[#1ea74d] px-3 py-1.5 rounded-xl border border-neutral-200 hover:bg-neutral-50 cursor-pointer transition-colors shadow-2xs"
                        title="Sync photos"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${photosLoading ? 'animate-spin text-[#1ea74d]' : ''}`} />
                        <span>Sync Photos</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* 2. Content */}
                {photosLoading ? (
                  <div className="py-16 text-center bg-white rounded-2xl border border-neutral-200 p-8">
                    <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-emerald-50 text-[#1ea74d] animate-spin mb-3">
                      <RefreshCw className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-semibold text-neutral-800">
                      Loading photos for Bike #{searchedBike.bikeNo}...
                    </p>
                  </div>
                ) : bikePhotos.length === 0 ? (
                  <div className="py-14 text-center bg-white rounded-2xl border border-neutral-200 p-8 space-y-3">
                    <div className="w-12 h-12 rounded-full bg-neutral-100 text-neutral-400 flex items-center justify-center mx-auto mb-1">
                      <Camera className="w-6 h-6 stroke-[1.8]" />
                    </div>
                    <h5 className="text-sm font-bold text-neutral-900">
                      No inspection photos found for Bike #{searchedBike.bikeNo}
                    </h5>
                    <p className="text-xs text-neutral-500 max-w-md mx-auto">
                      There are currently no inspection photos available for this bike.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const target = searchedBike?.bikeNo || bikeQuery.trim();
                        if (target) loadPhotosForBike(target, true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1ea74d] hover:bg-[#188a3f] text-white text-xs font-bold rounded-xl cursor-pointer transition-colors shadow-2xs"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Refresh</span>
                    </button>
                  </div>
                ) : !selectedPhotoDate ? (
                  /* 3. SHOW ONLY THE DATE AND DATES IF MORE THAN ONE */
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                      {availableDateGroups.map((group) => (
                        <div
                          key={group.isoDate}
                          onClick={() => setSelectedPhotoDate(group.isoDate)}
                          className="group bg-white border-2 border-neutral-200 hover:border-[#1ea74d] rounded-2xl p-4 sm:p-5 shadow-2xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
                        >
                          <div className="flex items-start justify-between gap-3 mb-4">
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-11 rounded-xl bg-emerald-50 group-hover:bg-[#1ea74d] text-[#1ea74d] group-hover:text-white flex items-center justify-center transition-colors shrink-0 shadow-2xs">
                                <Calendar className="w-5 h-5 stroke-[2.2]" />
                              </div>
                              <div>
                                <h5 className="text-base font-bold text-neutral-900 group-hover:text-[#1ea74d] transition-colors leading-tight">
                                  {group.displayDate}
                                </h5>
                                <span className="text-xs font-mono text-neutral-500">
                                  {group.isoDate}
                                </span>
                              </div>
                            </div>
                            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-[#1ea74d] border border-emerald-200/80">
                              {group.count} {group.count === 1 ? 'Photo' : 'Photos'}
                            </span>
                          </div>

                          <div className="pt-3 border-t border-neutral-100 flex items-center justify-between text-xs font-semibold text-neutral-600 group-hover:text-[#1ea74d]">
                            <span>View Photos</span>
                            <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform stroke-[2.5]" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  /* 4. ONCE WE OPEN A DATE: SHOW THE PHOTOS WITH PROMINENT PERSPECTIVE TITLES (Front Side, Back Side, Left Side, Right Side) */
                  <div className="space-y-4">
                    {/* Date Sub-bar with Back button and Quick Date Switcher */}
                    <div className="bg-white border border-neutral-200 rounded-2xl p-3.5 sm:p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setSelectedPhotoDate(null)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-xl cursor-pointer transition-colors shadow-2xs"
                          title="Back to all dates"
                        >
                          <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                          <span>Back to Dates</span>
                        </button>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-neutral-900">
                            {activeDateGroup?.displayDate || selectedPhotoDate}
                          </span>
                          <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-[#1ea74d] border border-emerald-200">
                            {activeDateGroup?.count || 0} Photos
                          </span>
                        </div>
                      </div>

                      {/* If more than 1 date exists, allow instant switching */}
                      {availableDates.length > 1 && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs text-neutral-400 font-medium">Switch date:</span>
                          {availableDateGroups.map((g) => (
                            <button
                              key={g.isoDate}
                              type="button"
                              onClick={() => setSelectedPhotoDate(g.isoDate)}
                              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                                g.isoDate === selectedPhotoDate
                                  ? 'bg-[#1ea74d] text-white font-bold shadow-2xs'
                                  : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                              }`}
                            >
                              {g.displayDate}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Photos Grid for the opened date */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                      {(activeDateGroup?.photos || []).map((photo) => (
                        <div
                          key={photo.id}
                          onClick={() => setSelectedPhotoModal(photo)}
                          className="group bg-white border border-neutral-200 hover:border-[#1ea74d] rounded-2xl overflow-hidden shadow-2xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
                        >
                          {/* Image Container */}
                          <div className="relative aspect-4/3 w-full bg-neutral-100 overflow-hidden">
                            <img
                              src={photo.url}
                              alt={photo.caption}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).src =
                                  'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=600&auto=format&fit=crop';
                              }}
                            />
                            {/* Hover Overlay */}
                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                              <span className="p-2.5 rounded-full bg-white/95 text-neutral-900 shadow-lg">
                                <ZoomIn className="w-5 h-5 stroke-[2.2]" />
                              </span>
                            </div>

                            {/* Perspective Badge on Top Left */}
                            <div className="absolute top-2.5 left-2.5 pointer-events-none">
                              <span className="px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-xs text-white text-xs font-bold tracking-wide shadow-2xs">
                                {photo.caption}
                              </span>
                            </div>
                          </div>

                          {/* Card Footer with Title */}
                          <div className="p-3.5 bg-white flex items-center justify-between border-t border-neutral-100">
                            <div>
                              <h6 className="font-extrabold text-sm text-neutral-900 group-hover:text-[#1ea74d] transition-colors leading-tight">
                                {photo.caption}
                              </h6>
                              <span className="text-[11px] font-mono text-neutral-400">
                                {photo.displayDate}
                              </span>
                            </div>
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-neutral-600 group-hover:text-[#1ea74d]">
                              <Eye className="w-3.5 h-3.5" />
                              <span>Open</span>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Tab 6: Visit History - Connected to Cloud Firestore (bike_visit_history/{bikeNumber}, ready_for_pickup, in_progress, active_queue) */}
          {activeTab === 'visit_history' && (() => {
            const currentBikeNo = searchedBike?.bikeNo || bikeQuery.trim() || 'Vehicle';

            return (
              <div className="w-full space-y-4 pb-20 max-w-4xl mx-auto">
                {/* 1. Header Card matching screenshots */}
                <div className="bg-white border border-sky-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xl leading-none" role="img" aria-label="motorcycle">🏍️</span>
                      <h4 className="text-base sm:text-lg font-bold text-neutral-900 leading-tight">
                        Visit History &amp; Turnaround Log
                      </h4>
                    </div>
                    <p className="text-xs sm:text-sm text-neutral-500 mt-1">
                      Bike #{currentBikeNo} has visited the garage {allVisits.length} time(s) in the last 90 days
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="px-4 py-1.5 rounded-full bg-sky-50 text-sky-600 border border-sky-200 text-xs sm:text-sm font-semibold">
                      {allVisits.length} Visits
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const target = searchedBike?.bikeNo || bikeQuery.trim();
                        if (target) loadFirebaseVisitHistory(target, true);
                      }}
                      className="p-1.5 text-neutral-400 hover:text-sky-600 rounded-lg hover:bg-neutral-100 transition-colors cursor-pointer"
                      title="Sync latest records from Cloud Firestore"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${visitLoading ? 'animate-spin text-sky-600' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* 2. Loading State */}
                {visitLoading ? (
                  <div className="py-14 text-center bg-white rounded-2xl border border-neutral-200 p-8">
                    <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-sky-50 text-sky-600 animate-spin mb-3">
                      <RefreshCw className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-semibold text-neutral-800">
                      Loading visit history from Cloud Firestore...
                    </p>
                    <p className="text-xs text-neutral-400 mt-1 font-mono">
                      Firestore: bike_visit_history/{currentBikeNo}, active_queue, in_progress, ready_for_pickup
                    </p>
                  </div>
                ) : allVisits.length === 0 ? (
                  /* 3. Empty State */
                  <div className="py-14 text-center bg-white rounded-2xl border border-neutral-200 p-8 space-y-3">
                    <div className="w-12 h-12 rounded-full bg-neutral-100 text-neutral-400 flex items-center justify-center mx-auto mb-2">
                      <Calendar className="w-6 h-6 stroke-[1.8]" />
                    </div>
                    <h5 className="text-sm font-bold text-neutral-900">
                      No visit history records found for Bike #{currentBikeNo}
                    </h5>
                    <p className="text-xs text-neutral-500 max-w-md mx-auto">
                      Cloud Firestore has zero entries for this vehicle in the last 90 days across bike_visit_history, active_queue, in_progress, or ready_for_pickup.
                    </p>
                  </div>
                ) : (
                  /* 4. Visit Cards Stream (Matching Image 1, 2, and 3) */
                  <div className="space-y-4">
                    {allVisits.map((visit, vIdx) => {
                      // Chronological visit number: oldest visit is #1, latest is #N
                      const visitNumber = allVisits.length - vIdx;
                      const statusUpper = (visit.status || 'READY').toUpperCase();
                      const isQueued = statusUpper === 'QUEUED';
                      const isInProgress = statusUpper === 'IN_PROGRESS';
                      const completionDisplay = isInProgress
                        ? '-'
                        : isQueued
                        ? 'In Service (Active)'
                        : (visit.formattedCompletionTime || (visit.completionTime ? formatVisitDateTime(visit.date, visit.completionTime) : 'In Service (Active)'));
                      
                      const arrivalDisplay = visit.formattedArrivalTime || formatVisitDateTime(visit.date, visit.arrivalTime || 'Just now');
                      const statusPillClass =
                        statusUpper === 'PICKED'
                          ? 'bg-sky-50 text-sky-600'
                          : statusUpper === 'IN_PROGRESS'
                          ? 'bg-cyan-50 text-cyan-700'
                          : statusUpper === 'QUEUED'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-[#dcfce7] text-[#15803d]';

                      return (
                        <div
                          key={visit.id || vIdx}
                          className="rounded-2xl border border-neutral-200/90 p-5 bg-white shadow-2xs space-y-3.5"
                        >
                          {/* Top Row: Circular number badge + Visit Title + Status Pill */}
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-[#dcfce7] text-[#15803d] font-bold text-xs flex items-center justify-center shrink-0">
                                #{visitNumber}
                              </div>
                              <h5 className="text-base font-bold text-neutral-900">
                                Visit #{visitNumber}
                              </h5>
                            </div>

                            <span className={`px-3 py-1 rounded-md font-bold text-xs uppercase tracking-wide ${statusPillClass}`}>
                              {visit.status || 'READY'}
                            </span>
                          </div>

                          {/* Timestamps Row: ARRIVAL TIME | STARTED SERVICING | COMPLETION TIME | REPAIRING TIME */}
                          {(() => {
                            const showRepairingTime =
                              !isQueued && !isInProgress && Boolean(visit.repairingTimeText);
                            return (
                              <div
                                className={
                                  showRepairingTime
                                    ? 'grid grid-cols-1 sm:grid-cols-2 md:flex md:items-start md:justify-between gap-4 pt-1'
                                    : `grid grid-cols-1 ${
                                        visit.formattedServiceStartTime
                                          ? 'sm:grid-cols-3'
                                          : 'sm:grid-cols-2'
                                      } gap-4 pt-1`
                                }
                              >
                                <div>
                                  <span className="text-[11px] font-bold text-neutral-500 uppercase tracking-wider block mb-1">
                                    ARRIVAL TIME
                                  </span>
                                  <span className="text-sm font-bold text-neutral-900 font-mono whitespace-nowrap">
                                    {arrivalDisplay}
                                  </span>
                                </div>

                                {visit.formattedServiceStartTime && (
                                  <div className={showRepairingTime ? 'sm:text-right md:text-center' : 'sm:text-center'}>
                                    <span className="text-[11px] font-bold text-cyan-600 uppercase tracking-wider block mb-1">
                                      STARTED SERVICING
                                    </span>
                                    <span className="text-sm font-bold text-cyan-600 font-mono whitespace-nowrap">
                                      {visit.formattedServiceStartTime}
                                    </span>
                                  </div>
                                )}

                                <div className={showRepairingTime ? 'md:text-center' : visit.formattedServiceStartTime ? 'sm:text-right' : ''}>
                                  <div className={isInProgress ? 'inline-flex flex-col items-center' : ''}>
                                    <span className="text-[11px] font-bold text-neutral-500 uppercase tracking-wider block mb-1">
                                      COMPLETION TIME
                                    </span>
                                    <span className="text-sm font-bold text-neutral-900 font-mono whitespace-nowrap">
                                      {completionDisplay}
                                    </span>
                                  </div>
                                </div>

                                {showRepairingTime && (
                                  <div className="sm:text-right">
                                    <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wider block mb-1">
                                      REPAIRING TIME
                                    </span>
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200/80 text-amber-700 text-sm font-bold font-mono whitespace-nowrap">
                                      <Wrench className="w-3.5 h-3.5 stroke-[2.2]" />
                                      {visit.repairingTimeText}
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {/* Bottom Turnaround Row: Shown if not QUEUED and turnaround duration available */}
                          {!isQueued && visit.turnaroundText && (
                            <div className="flex items-center gap-2 pt-0.5 text-[#16a34a] font-semibold text-xs">
                              <Calendar className="w-4 h-4 stroke-[2.2] text-[#16a34a]" />
                              <span>Total Turnaround Time: {visit.turnaroundText}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* 5. Bottom Floating Action Button - ONLY rendered when Oil Change tab is active */}
      {activeTab === 'oil_change' && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30">
          <button
            onClick={handleOpenOilModal}
            className="py-3 sm:py-3.5 px-6 sm:px-7 rounded-full bg-[#1ea74d] hover:bg-[#188a3f] text-white font-bold text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-[#1ea74d]/25 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            <Calculator className="w-4 h-4 stroke-[2.2]" />
            <span>Calculate Oil Mileage</span>
          </button>
        </div>
      )}

      {/* 5b. Bottom Floating Action Button - ONLY rendered when Tyre tab is active */}
      {activeTab === 'tyre' && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30">
          <button
            type="button"
            onClick={() => setShowTyreModal(true)}
            className="py-3 sm:py-3.5 px-6 sm:px-7 rounded-full bg-[#00BCD4] hover:bg-[#00acc1] text-white font-bold text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-[#00BCD4]/30 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            <Calculator className="w-4 h-4 stroke-[2.2]" />
            <span>Calculate Tire Mileage</span>
          </button>
        </div>
      )}

      {/* Oil Mileage Modal */}
      {showOilModal && (() => {
        const currentKm = typeof calcCurrentOdo === 'number' ? calcCurrentOdo : (Number(calcCurrentOdo) || 0);
        const lastKm = typeof calcLastOdo === 'number' ? calcLastOdo : (Number(calcLastOdo) || 0);
        const allowedLimit = typeof calcInterval === 'number' ? calcInterval : (Number(calcInterval) || 3000);
        const mileageDriven = Math.max(0, currentKm - lastKm);
        const diff = allowedLimit - mileageDriven;
        const isExceeded = diff < 0;
        const remainingKm = Math.max(0, diff);
        const exceededKm = Math.abs(diff);

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl relative border border-neutral-100">
              <button
                onClick={() => setShowOilModal(false)}
                className="absolute top-4 right-4 text-neutral-400 hover:text-neutral-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2.5 mb-4 text-[#1ea74d]">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center text-[#1ea74d]">
                  <Calculator className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-neutral-900 leading-tight">Oil Mileage Calculator</h3>
                  <p className="text-[11px] text-neutral-400 font-medium">Standard allowed mileage limit: 3,000 km</p>
                </div>
              </div>

              <div className="space-y-3.5 text-xs">
                {/* 1. Current Kilometers Input */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-neutral-700 font-semibold">Current Odometer (km)</label>
                    <span className="text-[10px] text-neutral-400">Enter current reading</span>
                  </div>
                  <input
                    type="number"
                    value={calcCurrentOdo}
                    onChange={(e) => setCalcCurrentOdo(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="e.g. 14250"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl font-mono text-base font-bold text-neutral-900 focus:outline-none focus:border-[#1ea74d] focus:bg-white transition-all shadow-2xs"
                  />
                </div>

                {/* 2. Kilometers on Last Change Input */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-neutral-700 font-semibold">Kilometers on Last Change (km)</label>
                    {lastKm > 0 && (
                      <span className="text-[10px] text-[#1ea74d] font-semibold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60">
                        Auto-filled from records
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    value={calcLastOdo}
                    onChange={(e) => setCalcLastOdo(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="e.g. 12000"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl font-mono text-base font-bold text-neutral-900 focus:outline-none focus:border-[#1ea74d] focus:bg-white transition-all shadow-2xs"
                  />
                </div>

                {/* 3. Allowed Mileage Limit (Default 3,000 km) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-neutral-700 font-semibold">Allowed Mileage Limit (km)</label>
                    <span className="text-[10px] text-neutral-400 font-mono">3,000 km limit</span>
                  </div>
                  <input
                    type="number"
                    value={calcInterval}
                    onChange={(e) => setCalcInterval(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl font-mono text-base font-bold text-neutral-900 focus:outline-none focus:border-[#1ea74d] focus:bg-white transition-all shadow-2xs"
                  />
                </div>

                {/* Validation note if current reading is below last oil change */}
                {currentKm > 0 && lastKm > 0 && currentKm < lastKm && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>Current odometer ({currentKm.toLocaleString()} km) is lower than last oil change ({lastKm.toLocaleString()} km).</span>
                  </div>
                )}

                {/* Result Calculation Card */}
                <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200 space-y-2.5 mt-2">
                  <div className="flex items-center justify-between text-neutral-600">
                    <span className="font-semibold text-xs">Mileage from Last to Current Oil:</span>
                    <span className="font-mono font-bold text-neutral-900 text-sm">
                      {calcCurrentOdo !== '' && currentKm > 0 ? `${mileageDriven.toLocaleString()} km` : '—'}
                    </span>
                  </div>

                  {/* Empty state: waiting for user to enter current km */}
                  {calcCurrentOdo === '' || currentKm <= 0 ? (
                    <div className="p-3.5 rounded-xl bg-neutral-100/90 border border-neutral-200 text-center space-y-1 mt-1 shadow-2xs">
                      <div className="flex items-center justify-center gap-1.5 text-neutral-800 font-semibold text-xs">
                        <Info className="w-4 h-4 text-[#1ea74d]" />
                        <span>Enter Current Odometer Above</span>
                      </div>
                      <p className="text-[11px] text-neutral-500 font-medium">
                        Enter current kilometers for Bike #{searchedBike?.bikeNo || bikeQuery || ''} to calculate mileage and verify 3,000 km allowed limit.
                      </p>
                    </div>
                  ) : !isExceeded ? (
                    /* Under 3000 limit -> GREEN */
                    <div className="p-3.5 rounded-xl bg-emerald-50 border-2 border-emerald-300 text-emerald-950 space-y-1.5 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs flex items-center gap-1.5 text-emerald-800">
                          <CheckCircle2 className="w-4 h-4 text-[#1ea74d]" />
                          <span>Within 3,000 km Limit</span>
                        </span>
                        <span className="font-mono font-extrabold text-[#1ea74d] text-base">
                          {remainingKm.toLocaleString()} km
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-700 font-semibold">
                        {remainingKm === 0
                          ? 'Reached allowed 3,000 km limit — oil change due now!'
                          : `${remainingKm.toLocaleString()} km remaining to reach 3,000 km allowed limit`}
                      </p>
                      {/* Visual progress bar */}
                      <div className="w-full bg-emerald-200/80 rounded-full h-2 mt-1.5 overflow-hidden">
                        <div
                          className="bg-[#1ea74d] h-2 rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.min(100, Math.round((mileageDriven / allowedLimit) * 100))}%`,
                          }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] text-emerald-700 font-mono pt-0.5">
                        <span>0 km</span>
                        <span>{Math.round((mileageDriven / allowedLimit) * 100)}% of limit</span>
                        <span>3,000 km</span>
                      </div>
                    </div>
                  ) : (
                    /* Exceeding 3000 limit -> RED */
                    <div className="p-3.5 rounded-xl bg-red-50 border-2 border-red-400 text-red-950 space-y-1.5 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs flex items-center gap-1.5 text-red-700">
                          <AlertCircle className="w-4 h-4 text-red-600" />
                          <span>Exceeded 3,000 km Limit!</span>
                        </span>
                        <span className="font-mono font-extrabold text-red-600 text-base">
                          +{exceededKm.toLocaleString()} km
                        </span>
                      </div>
                      <p className="text-[11px] text-red-800 font-bold">
                        Rider exceeded by +{exceededKm.toLocaleString()} km beyond allowed 3,000 km limit
                      </p>
                      {/* Visual progress bar exceeding 100% */}
                      <div className="w-full bg-red-200 rounded-full h-2 mt-1.5 overflow-hidden">
                        <div className="bg-red-600 h-2 rounded-full w-full" />
                      </div>
                      <div className="flex justify-between text-[10px] text-red-700 font-mono pt-0.5">
                        <span>Allowed: 3,000 km</span>
                        <span className="font-extrabold text-red-700">Driven: {mileageDriven.toLocaleString()} km</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowOilModal(false)}
                    className="w-full py-3 bg-[#1ea74d] hover:bg-[#188a3f] text-white font-bold rounded-xl text-xs uppercase tracking-wider cursor-pointer shadow-md shadow-[#1ea74d]/20 transition-all active:scale-[0.99]"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Tire Mileage Calculator Modal */}
      <TireMileageCalculatorModal
        isOpen={showTyreModal}
        onClose={() => setShowTyreModal(false)}
        bikeNumber={searchedBike?.bikeNo}
        tireChangeRecords={tireChangeRecordsForCalc}
      />

      {/* Settings Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative border border-neutral-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setShowSettingsModal(false)}
              className="absolute top-4 right-4 text-neutral-400 hover:text-neutral-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 mb-3 text-[#1ea74d]">
              <Settings className="w-5 h-5" />
              <h3 className="text-base font-bold text-neutral-900">Search Portal Configuration</h3>
            </div>

            <div className="space-y-4 text-xs text-neutral-600">
              {/* General Workshop Settings */}
              <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-neutral-800">Default Year</span>
                  <span className="font-mono font-bold text-[#1ea74d]">2026</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-neutral-800">Oil Interval Alert</span>
                  <span className="font-mono text-neutral-700">At 85% Usage (3,000 km)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-neutral-800">Tyre Wear Warning</span>
                  <span className="font-mono text-neutral-700">&lt; 2.0 mm</span>
                </div>
              </div>

              {/* Cloud Firestore: Visit History Configuration */}
              <div className="p-3.5 bg-amber-50/60 rounded-xl border border-amber-200/80 space-y-2.5">
                <div className="flex items-center gap-2 text-amber-900 font-bold">
                  <Database className="w-4 h-4 text-amber-600" />
                  <span>Cloud Firestore (Visit History &amp; Live Queue)</span>
                </div>

                <p className="text-[11px] text-amber-900/80 leading-relaxed">
                  Visit history performs a single document lookup on <code className="font-mono text-amber-900">bike_visit_history/&#123;bikeNumber&#125;</code> (last 90 days) combined with active workshop collections:
                </p>

                <div className="space-y-1.5 text-[11px] font-mono">
                  <div className="p-2 rounded-lg bg-white border border-amber-200 flex items-center justify-between gap-2">
                    <span className="text-neutral-700 font-bold">90-Day History Doc:</span>
                    <span className="text-emerald-800 font-semibold">bike_visit_history/&#123;bikeNumber&#125;</span>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-amber-200 flex items-center justify-between gap-2">
                    <span className="text-neutral-700 font-bold">Live Collections:</span>
                    <span className="text-amber-800 font-semibold">active_queue, in_progress, ready_for_pickup</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={firestoreTesting}
                    onClick={async () => {
                      setFirestoreTesting(true);
                      setFirestoreTestResult(null);
                      const res = await testFirestoreVisitConnection();
                      setFirestoreTestResult(res.message);
                      setFirestoreTesting(false);
                    }}
                    className="px-3 py-1.5 bg-white hover:bg-neutral-50 text-neutral-700 font-semibold rounded-lg text-xs border border-neutral-200 cursor-pointer transition-colors shadow-2xs"
                  >
                    {firestoreTesting ? 'Testing...' : 'Test Firestore Connection'}
                  </button>
                </div>

                {firestoreTestResult && (
                  <p className="text-[11px] font-mono text-neutral-600 bg-white p-2 rounded-lg border border-neutral-200">
                    {firestoreTestResult}
                  </p>
                )}
              </div>

              {/* Cloudflare R2 / Worker Storage: Photos Configuration */}
              <div className="p-3.5 bg-purple-50/60 rounded-xl border border-purple-200/80 space-y-2.5">
                <div className="flex items-center gap-2 text-purple-900 font-bold">
                  <Camera className="w-4 h-4 text-purple-600" />
                  <span>Cloudflare R2 Photos Storage Worker</span>
                </div>

                <p className="text-[11px] text-purple-900/80 leading-relaxed">
                  Photos are requested from Cloudflare Worker proxy and stored in R2 bucket (<code className="font-mono text-purple-800">bike-images</code>), displayed date-wise:
                </p>

                <div className="space-y-1.5 text-[11px] font-mono">
                  <div className="p-2 rounded-lg bg-white border border-purple-200 flex items-center justify-between gap-2">
                    <span className="text-neutral-700 font-bold">Worker URL:</span>
                    <span className="text-purple-800 font-semibold">{CLOUDFLARE_PHOTOS_WORKER_BASE}</span>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-purple-200 flex items-center justify-between gap-2">
                    <span className="text-neutral-700 font-bold">R2 Bucket:</span>
                    <span className="text-purple-800 font-semibold">{R2_BUCKET_NAME}</span>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-800 mb-1">
                    Photos Worker Base URL:
                  </label>
                  <input
                    type="text"
                    value={tempPhotosWorkerUrl}
                    onChange={(e) => {
                      setTempPhotosWorkerUrl(e.target.value);
                      setPhotosSaveSuccess(false);
                      setPhotosTestResult(null);
                    }}
                    placeholder={CLOUDFLARE_PHOTOS_WORKER_BASE}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl font-mono text-xs text-neutral-900 focus:outline-none focus:border-purple-500 shadow-2xs"
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setStoredPhotosProxyUrl(tempPhotosWorkerUrl);
                      setPhotosWorkerUrl(tempPhotosWorkerUrl);
                      setPhotosSaveSuccess(true);
                      const target = searchedBike?.bikeNo || bikeQuery.trim();
                      if (target) loadPhotosForBike(target, true);
                    }}
                    className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-lg text-xs cursor-pointer transition-colors shadow-2xs"
                  >
                    Save URL
                  </button>

                  <button
                    type="button"
                    disabled={photosTesting}
                    onClick={async () => {
                      setPhotosTesting(true);
                      setPhotosTestResult(null);
                      try {
                        const targetUrl = tempPhotosWorkerUrl.replace(/\/+$/, '');
                        const res = await fetch(`${targetUrl}/photos?bike_number=12237`, {
                          method: 'GET',
                          headers: { Accept: 'application/json' },
                        });
                        if (res.ok) {
                          setPhotosTestResult('Connected! Cloudflare Worker & R2 endpoint is responding.');
                        } else {
                          setPhotosTestResult(`Connected (${res.status} ${res.statusText})`);
                        }
                      } catch {
                        setPhotosTestResult('Fallback mode active: local inspection gallery fallback enabled');
                      } finally {
                        setPhotosTesting(false);
                      }
                    }}
                    className="px-3 py-1.5 bg-white hover:bg-neutral-50 text-neutral-700 font-semibold rounded-lg text-xs border border-neutral-200 cursor-pointer transition-colors shadow-2xs"
                  >
                    {photosTesting ? 'Testing...' : 'Test Connection'}
                  </button>

                  {photosSaveSuccess && (
                    <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>Saved!</span>
                    </span>
                  )}
                </div>

                {photosTestResult && (
                  <p className="text-[11px] font-mono text-neutral-600 bg-white p-2 rounded-lg border border-neutral-200">
                    {photosTestResult}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="w-full py-2.5 bg-[#1ea74d] hover:bg-[#188a3f] text-white font-bold rounded-xl text-xs uppercase cursor-pointer transition-all shadow-md shadow-[#1ea74d]/20"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox / High-Resolution Photo Inspector Modal with Date Navigation */}
      {selectedPhotoModal && (() => {
        const activeModalPhotos = selectedPhotoDate
          ? bikePhotos.filter((p) => p.date === selectedPhotoDate)
          : bikePhotos;
        const currentIndex = activeModalPhotos.findIndex((p) => p.id === selectedPhotoModal.id);
        const hasPrev = currentIndex > 0;
        const hasNext = currentIndex >= 0 && currentIndex < activeModalPhotos.length - 1;

        const handlePrev = (e: React.MouseEvent) => {
          e.stopPropagation();
          if (hasPrev) setSelectedPhotoModal(activeModalPhotos[currentIndex - 1]);
        };

        const handleNext = (e: React.MouseEvent) => {
          e.stopPropagation();
          if (hasNext) setSelectedPhotoModal(activeModalPhotos[currentIndex + 1]);
        };

        return (
          <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200">
            <div className="bg-neutral-900 border border-neutral-800 rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl relative text-white">
              {/* Top Bar: Clean perspective title & Date */}
              <div className="p-4 px-6 border-b border-neutral-800 flex items-center justify-between gap-3 bg-neutral-900/90">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="px-3 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold text-sm tracking-wide border border-emerald-500/30">
                    {selectedPhotoModal.caption}
                  </span>
                  <span className="font-mono text-xs text-neutral-300 bg-neutral-800 px-2.5 py-1 rounded-lg">
                    {selectedPhotoModal.displayDate}
                  </span>
                  <span className="font-mono text-xs text-neutral-400">
                    Bike #{selectedPhotoModal.bikeNumber}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={selectedPhotoModal.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white transition-colors cursor-pointer"
                    title="Open full photo in new tab"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setSelectedPhotoModal(null)}
                    className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white transition-colors cursor-pointer"
                    title="Close Inspector"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Photo Viewer with Prev / Next Navigation Controls */}
              <div className="flex-1 bg-black/70 flex items-center justify-center p-4 overflow-hidden relative min-h-[320px]">
                <img
                  src={selectedPhotoModal.url}
                  alt={selectedPhotoModal.caption}
                  className="max-h-[60vh] max-w-full object-contain rounded-xl shadow-2xl"
                />

                {/* Left Navigation Arrow */}
                {hasPrev && (
                  <button
                    type="button"
                    onClick={handlePrev}
                    className="absolute left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center backdrop-blur-xs transition-all cursor-pointer shadow-lg hover:scale-105"
                    title="Previous Photo"
                  >
                    <ChevronLeft className="w-6 h-6 stroke-[2.5]" />
                  </button>
                )}

                {/* Right Navigation Arrow */}
                {hasNext && (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="absolute right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center backdrop-blur-xs transition-all cursor-pointer shadow-lg hover:scale-105"
                    title="Next Photo"
                  >
                    <ChevronRight className="w-6 h-6 stroke-[2.5]" />
                  </button>
                )}
              </div>

              {/* Bottom Metadata Bar */}
              <div className="p-4 px-6 bg-neutral-900 border-t border-neutral-800 flex items-center justify-between text-xs text-neutral-400">
                <p className="font-bold text-sm text-neutral-100">
                  {selectedPhotoModal.caption}
                </p>

                <div className="flex items-center gap-3">
                  <span className="text-neutral-400 text-xs font-mono">
                    Photo {currentIndex + 1} of {activeModalPhotos.length}
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Official Oil Change A4 Form Report Modal */}
      {searchedBike && (
        <OilHistoryA4ReportModal
          isOpen={showOilA4Modal}
          onClose={() => setShowOilA4Modal(false)}
          bikeNo={searchedBike.bikeNo}
          selectedYear={selectedYear}
          rows={displayRows}
          onToast={triggerOilExportToast}
        />
      )}
    </div>
  );
};
