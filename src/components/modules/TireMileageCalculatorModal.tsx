import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  Gauge,
  RefreshCw,
  X,
} from 'lucide-react';
import { CloudflareHistoryRecord } from '../../services/bikeApiService';

export interface TireMileageCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  bikeNumber?: string;
  tireChangeRecords: CloudflareHistoryRecord[];
}

const DEFAULT_FALLBACK_TIRE_TYPES = [
  'Rear Tire Honda',
  'Front Tire Honda',
  'Front Tire ABS',
  'Rear Tire ABS',
];

const ABS_ROLLOVER_OPTIONS = ['Front Tire ABS', 'Rear Tire ABS'];

function getTireType(record: CloudflareHistoryRecord): string {
  return String(record.tire_type ?? record.tireType ?? '').trim();
}

function getChangeDate(record: CloudflareHistoryRecord): string {
  return String(
    record.change_date ??
      record.changeDate ??
      record.date_of_service ??
      record.service_date ??
      record.vch_date ??
      record.date ??
      ''
  ).trim();
}

function getVoucherNo(record: CloudflareHistoryRecord): string {
  return String(record.vch_no ?? record.vchNo ?? '').trim();
}

function parseDigitsOnlyKm(record: CloudflareHistoryRecord): number | null {
  const raw = String(
    record.km_run ??
      record.kmRun ??
      record.kilometer ??
      record.odometer ??
      record.km ??
      ''
  );
  const digitsOnly = raw.replace(/\D/g, '');
  if (!digitsOnly) return null;
  const parsed = parseInt(digitsOnly, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Parse a change date string to a timestamp in ms.
 * Supports ISO (YYYY-MM-DD), named-month (DD-MMM-YY / DD-MMM-YYYY),
 * and slash/dash D/M/Y formats commonly found in workshop Google Sheets.
 */
function parseChangeDateTimestamp(dateStr: string): number | null {
  const clean = dateStr.trim();
  if (!clean) return null;

  // 1. YYYY-MM-DD or YYYY/MM/DD (with optional time)
  const isoMatch = clean.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    const ts = new Date(year, month, day).getTime();
    return Number.isNaN(ts) ? null : ts;
  }

  // 2. DD-MMM-YY or DD-MMM-YYYY (e.g. 05-Jan-26, 23-Nov-2025)
  const namedMonthMatch = clean.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,})[-\s/](\d{2,4})$/);
  if (namedMonthMatch) {
    const day = parseInt(namedMonthMatch[1], 10);
    const monthToken = namedMonthMatch[2].slice(0, 3).toLowerCase();
    const monthMap: Record<string, number> = {
      jan: 0,
      feb: 1,
      mar: 2,
      apr: 3,
      may: 4,
      jun: 5,
      jul: 6,
      aug: 7,
      sep: 8,
      oct: 9,
      nov: 10,
      dec: 11,
    };
    const monthIdx = monthMap[monthToken];
    if (monthIdx !== undefined) {
      const rawYear = parseInt(namedMonthMatch[3], 10);
      const year = namedMonthMatch[3].length === 2 ? 2000 + rawYear : rawYear;
      const ts = new Date(year, monthIdx, day).getTime();
      return Number.isNaN(ts) ? null : ts;
    }
  }

  // 3. DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmyMatch = clean.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyMatch) {
    const part1 = parseInt(dmyMatch[1], 10);
    const part2 = parseInt(dmyMatch[2], 10);
    const rawYear = parseInt(dmyMatch[3], 10);
    const year = dmyMatch[3].length === 2 ? 2000 + rawYear : rawYear;
    // Interpret as DD/MM/YYYY unless second segment > 12 (MM/DD/YYYY)
    const day = part2 > 12 ? part2 : part1;
    const month = (part2 > 12 ? part1 : part2) - 1;
    const ts = new Date(year, month, day).getTime();
    return Number.isNaN(ts) ? null : ts;
  }

  // 4. Native Date.parse fallback
  const fallback = Date.parse(clean);
  return Number.isNaN(fallback) ? null : fallback;
}

function getTireDotColor(tireType: string): string {
  return tireType.toLowerCase().includes('front') ? '#F59E0B' : '#00BCD4';
}

export const TireMileageCalculatorModal: React.FC<TireMileageCalculatorModalProps> = ({
  isOpen,
  onClose,
  bikeNumber,
  tireChangeRecords,
}) => {
  // Build Tire Type dropdown options following exact rules:
  // - Extract distinct non-empty tireType values from tireChangeRecords
  // - If records exist, append "Front Tire ABS" and "Rear Tire ABS" (deduplicated)
  // - If no tire records exist, fall back to ["Rear Tire Honda", "Front Tire Honda", "Front Tire ABS", "Rear Tire ABS"]
  const tireOptions = useMemo(() => {
    if (!tireChangeRecords || tireChangeRecords.length === 0) {
      return DEFAULT_FALLBACK_TIRE_TYPES;
    }

    const seenLower = new Set<string>();
    const extracted: string[] = [];

    for (const rec of tireChangeRecords) {
      const t = getTireType(rec);
      if (!t) continue;
      const key = t.toLowerCase();
      if (!seenLower.has(key)) {
        seenLower.add(key);
        extracted.push(t);
      }
    }

    if (extracted.length === 0) {
      return DEFAULT_FALLBACK_TIRE_TYPES;
    }

    for (const absOpt of ABS_ROLLOVER_OPTIONS) {
      if (!seenLower.has(absOpt.toLowerCase())) {
        seenLower.add(absOpt.toLowerCase());
        extracted.push(absOpt);
      }
    }

    return extracted;
  }, [tireChangeRecords]);

  const [selectedTireType, setSelectedTireType] = useState<string>(tireOptions[0]);
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const [currentKmInput, setCurrentKmInput] = useState<string>('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Reset default selection & input whenever modal opens or bike changes
  useEffect(() => {
    if (isOpen) {
      setSelectedTireType(tireOptions[0]);
      setDropdownOpen(false);
      setCurrentKmInput('');
    }
  }, [isOpen, bikeNumber, tireOptions]);

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!dropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [dropdownOpen]);

  // Escape key closes dropdown first, otherwise modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dropdownOpen) {
          setDropdownOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, dropdownOpen, onClose]);

  // Filter tireChangeRecords matching selectedTireType (case-insensitive, trimmed)
  // and find the most recent record by parsing changeDate to timestamp
  // (if dates tie or are unparseable, pick the latest entry in the array).
  const lastTireLookup = useMemo(() => {
    const targetLower = selectedTireType.trim().toLowerCase();
    const matching = (tireChangeRecords || []).filter(
      (rec) => getTireType(rec).toLowerCase() === targetLower
    );

    if (matching.length === 0) {
      return {
        record: null as CloudflareHistoryRecord | null,
        lastKm: null as number | null,
        changeDate: '',
        vchNo: '',
      };
    }

    let bestRecord: CloudflareHistoryRecord | null = null;
    let bestTs: number | null = null;

    for (const rec of matching) {
      const ts = parseChangeDateTimestamp(getChangeDate(rec));
      if (!bestRecord) {
        bestRecord = rec;
        bestTs = ts;
        continue;
      }

      if (ts !== null && bestTs !== null) {
        // Higher timestamp wins; exact ties pick the latest entry in the array (>=)
        if (ts >= bestTs) {
          bestRecord = rec;
          bestTs = ts;
        }
      } else if (ts !== null && bestTs === null) {
        bestRecord = rec;
        bestTs = ts;
      } else if (ts === null && bestTs === null) {
        // Both unparseable -> pick the latest entry in the array
        bestRecord = rec;
      }
    }

    if (!bestRecord) {
      return {
        record: null,
        lastKm: null,
        changeDate: '',
        vchNo: '',
      };
    }

    const lastKm = parseDigitsOnlyKm(bestRecord);
    const changeDate = getChangeDate(bestRecord);
    const vchNo = getVoucherNo(bestRecord).replace(/^#/, '');

    return {
      record: bestRecord,
      lastKm,
      changeDate,
      vchNo,
    };
  }, [tireChangeRecords, selectedTireType]);

  if (!isOpen) return null;

  const hasCurrentKm = currentKmInput.length > 0;
  const currentKm = hasCurrentKm ? parseInt(currentKmInput, 10) : 0;
  const { lastKm, changeDate, vchNo } = lastTireLookup;

  const isAbsSelected = selectedTireType.toLowerCase().includes('abs');

  // Compute live calculation state when both currentKm and lastKm are available
  type CalculationState =
    | { mode: 'idle' }
    | { mode: 'rollover'; mileage: number }
    | { mode: 'standard'; mileage: number }
    | { mode: 'invalid'; reason: 'above_rollover_limit' | 'non_abs' | 'verify' };

  let calcState: CalculationState = { mode: 'idle' };

  if (hasCurrentKm && lastKm !== null) {
    if (currentKm < lastKm && isAbsSelected && lastKm <= 99999) {
      calcState = {
        mode: 'rollover',
        mileage: 100000 - lastKm + currentKm,
      };
    } else if (currentKm >= lastKm) {
      calcState = {
        mode: 'standard',
        mileage: currentKm - lastKm,
      };
    } else {
      const reason =
        lastKm > 99999
          ? 'above_rollover_limit'
          : !isAbsSelected
          ? 'non_abs'
          : 'verify';
      calcState = {
        mode: 'invalid',
        reason,
      };
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative border border-[#00BCD4]/60"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top-Right Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer"
          aria-label="Close modal"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Modal Header */}
        <div className="flex items-center gap-3 mb-5 pr-8">
          <div className="w-11 h-11 rounded-full bg-[#00BCD4]/12 border border-[#00BCD4]/35 flex items-center justify-center text-[#00BCD4] shrink-0 shadow-2xs">
            {/* Clean Motorcycle Tire / Wheel SVG */}
            <svg
              className="w-6 h-6"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="4" />
              <path d="M12 3v5" />
              <path d="M12 16v5" />
              <path d="M3 12h5" />
              <path d="M16 12h5" />
              <path d="M5.64 5.64l3.53 3.53" />
              <path d="M14.83 14.83l3.53 3.53" />
              <path d="M18.36 5.64l-3.53 3.53" />
              <path d="M9.17 14.83l-3.53 3.53" />
            </svg>
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-neutral-900 leading-tight">
              Tire Mileage Calculator
            </h3>
            <p className="text-xs font-bold text-[#00BCD4] mt-0.5">
              {bikeNumber && bikeNumber.trim() ? `Bike #${bikeNumber.trim()}` : 'Select Bike Tire'}
            </p>
          </div>
        </div>

        <div className="space-y-4 text-xs">
          {/* 3. Tire Type Dropdown ("Tire Type (from records)") */}
          <div ref={dropdownRef} className="relative">
            <label className="block text-neutral-700 font-bold mb-1.5">
              Tire Type (from records)
            </label>
            <button
              type="button"
              onClick={() => setDropdownOpen((prev) => !prev)}
              className={`w-full px-3.5 py-2.5 bg-neutral-50 hover:bg-white border rounded-xl text-left flex items-center justify-between gap-2 transition-all cursor-pointer shadow-2xs ${
                dropdownOpen
                  ? 'border-[#00BCD4] ring-2 ring-[#00BCD4]/20 bg-white'
                  : 'border-neutral-200 hover:border-[#00BCD4]/60'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: getTireDotColor(selectedTireType) }}
                />
                <span className="text-sm font-semibold text-neutral-900 truncate">
                  {selectedTireType}
                </span>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-neutral-400 shrink-0 transition-transform duration-200 ${
                  dropdownOpen ? 'rotate-180 text-[#00BCD4]' : ''
                }`}
              />
            </button>

            {dropdownOpen && (
              <div className="absolute z-30 mt-1.5 w-full bg-white rounded-xl border border-[#00BCD4]/40 shadow-xl py-1 max-h-56 overflow-y-auto">
                {tireOptions.map((option) => {
                  const isSelected = option === selectedTireType;
                  const dotColor = getTireDotColor(option);
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => {
                        setSelectedTireType(option);
                        setDropdownOpen(false);
                      }}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-cyan-50/90 text-neutral-900 font-bold'
                          : 'text-neutral-700 hover:bg-neutral-50 font-medium'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: dotColor }}
                        />
                        <span className="text-sm truncate">{option}</span>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-[#00BCD4] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Last Tire Change Lookup */}
          {lastTireLookup.record && lastKm !== null ? (
            <div className="p-3.5 rounded-xl bg-cyan-50/60 border border-[#00BCD4]/35 space-y-1.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-neutral-600">
                  Last Changed At:
                </span>
                <span className="font-mono font-extrabold text-sm sm:text-base text-neutral-900">
                  {lastKm.toLocaleString()} KM
                </span>
              </div>
              {(changeDate || vchNo) && (
                <div className="flex items-center flex-wrap gap-x-3 gap-y-1 pt-1 border-t border-[#00BCD4]/20 text-[11px] text-neutral-600 font-medium">
                  {changeDate && (
                    <span>
                      Date: <strong className="text-neutral-800">{changeDate}</strong>
                    </span>
                  )}
                  {vchNo && (
                    <span>
                      Voucher: <strong className="font-mono text-neutral-800">#{vchNo}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 shadow-2xs">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p className="text-xs font-semibold text-amber-800 leading-relaxed">
                No previous change records found for &ldquo;{selectedTireType}&rdquo;.
              </p>
            </div>
          )}

          {/* 5. Current Kilometers Input ("Enter Current Kilometers") */}
          <div>
            <label className="block text-neutral-700 font-bold mb-1.5">
              Enter Current Kilometers
            </label>
            <div className="relative flex items-center">
              <Gauge className="w-4 h-4 text-[#00BCD4] absolute left-3.5 pointer-events-none" />
              <input
                type="text"
                inputMode="numeric"
                value={currentKmInput}
                onChange={(e) => setCurrentKmInput(e.target.value.replace(/\D/g, ''))}
                placeholder="e.g. 260000"
                className="w-full pl-10 pr-9 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl font-mono text-base font-bold text-neutral-900 placeholder:text-neutral-400 placeholder:font-normal focus:outline-none focus:border-[#00BCD4] focus:ring-2 focus:ring-[#00BCD4]/20 focus:bg-white transition-all shadow-2xs"
              />
              {hasCurrentKm && (
                <button
                  type="button"
                  onClick={() => setCurrentKmInput('')}
                  className="absolute right-2.5 w-6 h-6 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-700 hover:bg-neutral-200/70 transition-colors cursor-pointer"
                  aria-label="Clear current kilometers"
                  title="Clear"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {!hasCurrentKm && (
              <p className="mt-1.5 text-[11px] text-neutral-500 font-medium">
                Enter current bike kilometers above to see tire mileage.
              </p>
            )}
          </div>

          {/* 6. Live Mileage Calculation & ABS Rollover Result Cards */}
          {calcState.mode === 'rollover' && lastKm !== null && (
            <div className="p-4 rounded-xl bg-gradient-to-br from-cyan-50 via-sky-50/70 to-white border-2 border-[#00BCD4]/60 space-y-2 shadow-xs">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#00BCD4]/15 border border-[#00BCD4]/35 text-[#00838F] text-[10px] font-extrabold tracking-wide">
                <RefreshCw className="w-3 h-3 stroke-[2.4]" />
                <span>Analog Meter Rollover Detected (99,999 KM Cycle • ABS)</span>
              </div>
              <div className="font-mono font-black text-2xl text-[#00838F] tracking-tight pt-0.5">
                {calcState.mileage.toLocaleString()} KM
              </div>
              <p className="text-[11px] font-mono font-semibold text-neutral-700">
                (100,000 − {lastKm.toLocaleString()}) + {currentKm.toLocaleString()} KM ={' '}
                {calcState.mileage.toLocaleString()} KM (Rollover Completed)
              </p>
            </div>
          )}

          {calcState.mode === 'standard' && lastKm !== null && (
            <div className="p-4 rounded-xl bg-gradient-to-br from-cyan-50 via-sky-50/70 to-white border-2 border-[#00BCD4]/60 space-y-1.5 shadow-xs">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#00838F]">
                TIRE MILEAGE
              </div>
              <div className="font-mono font-black text-2xl text-[#00838F] tracking-tight">
                {calcState.mileage.toLocaleString()} KM
              </div>
              <p className="text-[11px] font-mono font-semibold text-neutral-700">
                {currentKm.toLocaleString()} KM (Current) − {lastKm.toLocaleString()} KM (Last Change)
              </p>
            </div>
          )}

          {calcState.mode === 'invalid' && lastKm !== null && (
            <div className="p-3.5 rounded-xl bg-red-50 border-2 border-red-300 text-red-800 flex items-start gap-2.5 shadow-2xs">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-[11px] leading-relaxed font-semibold">
                {calcState.reason === 'above_rollover_limit' && (
                  <p>
                    Entered kilometers ({currentKm.toLocaleString()} KM) is less than last change (
                    {lastKm.toLocaleString()} KM). Analog rollover does not apply above 99,999 KM.
                  </p>
                )}
                {calcState.reason === 'non_abs' && (
                  <p>
                    Entered kilometers ({currentKm.toLocaleString()} KM) is less than last change (
                    {lastKm.toLocaleString()} KM). Analog meter rollover only applies to{' '}
                    <strong>Front/Rear Tire ABS</strong>.
                  </p>
                )}
                {calcState.reason === 'verify' && (
                  <p>
                    Entered kilometers ({currentKm.toLocaleString()} KM) is lower than last change (
                    {lastKm.toLocaleString()} KM). Please verify the entered KM reading.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Full-width Cyan Done Button */}
          <div className="pt-1">
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 bg-[#00BCD4] hover:bg-[#00acc1] text-white font-bold rounded-xl text-xs uppercase tracking-wider shadow-md shadow-[#00BCD4]/25 transition-all active:scale-[0.99] cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
