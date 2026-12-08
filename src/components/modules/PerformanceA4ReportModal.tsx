import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, FileDown, CheckCircle2 } from 'lucide-react';
import {
  MechanicPerformanceMetrics,
  PerformanceMatrixTotals,
} from '../../services/cloudflarePerformanceService';

export type PerformanceReportViewMode = '1_mechanic' | 'team_wise' | 'all_mechanics';

interface PerformanceA4ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  viewMode: PerformanceReportViewMode;
  selectedMonth: string;
  selectedTeam: 'Team A' | 'Team B';
  currentMetrics: MechanicPerformanceMetrics | null;
  matrixRecords: MechanicPerformanceMetrics[];
  matrixTotals: PerformanceMatrixTotals | null;
  onToast?: (msg: string) => void;
}

function getLogoSource(): string {
  try {
    return localStorage.getItem('aat_uploaded_logo') || '/logo.png';
  } catch {
    return '/logo.png';
  }
}

function formatGeneratedDate(): string {
  const now = new Date();
  return now.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildDocReference(month: string, viewMode: PerformanceReportViewMode): string {
  const cleanMonth = month.replace(/[^a-zA-Z0-9]/g, '').slice(0, 7).toUpperCase();
  const scopeCode = viewMode === '1_mechanic' ? 'IND' : viewMode === 'team_wise' ? 'TM' : 'ALL';
  return `AAT-PERF-${scopeCode}-${cleanMonth || '2026'}`;
}

function formatPercentage(part: number, total: number): string {
  if (!total || total <= 0) return '0.0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

function escapeHtml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function resolveLogoAsDataUrl(src: string): Promise<string> {
  if (src.startsWith('data:')) return src;
  try {
    const response = await fetch(src);
    const blob = await response.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : src);
      reader.onerror = () => resolve(src);
      reader.readAsDataURL(blob);
    });
  } catch {
    return src;
  }
}

export function downloadStyledExcelReport(params: {
  viewMode: PerformanceReportViewMode;
  selectedMonth: string;
  selectedTeam: 'Team A' | 'Team B';
  currentMetrics: MechanicPerformanceMetrics | null;
  matrixRecords: MechanicPerformanceMetrics[];
  matrixTotals: PerformanceMatrixTotals | null;
}): string {
  const { viewMode, selectedMonth, selectedTeam, currentMetrics, matrixRecords, matrixTotals } = params;
  const generatedDate = formatGeneratedDate();
  const docRef = buildDocReference(selectedMonth, viewMode);

  let bodyRowsHtml = '';
  let filePrefix = 'performance_report';

  if (viewMode === '1_mechanic' && currentMetrics) {
    filePrefix = currentMetrics.mechanic.replace(/[^a-zA-Z0-9_-]/g, '_');
    const total = currentMetrics.total || 0;
    const rows = [
      {
        sn: '01',
        cat: 'ENGINE OIL -',
        desc: 'Service with parts — Item is Engine Oil (1L)',
        count: currentMetrics.engine_oil,
      },
      {
        sn: '02',
        cat: 'ROUTINE',
        desc: "Service with parts — Type contains 'routine'",
        count: currentMetrics.routine,
      },
      {
        sn: '03',
        cat: 'ENGINE',
        desc: "Service with parts — Type contains 'engine'",
        count: currentMetrics.engine,
      },
      {
        sn: '04',
        cat: 'ACCIDENTS',
        desc: "Service with parts — Type contains 'accident'",
        count: currentMetrics.accidents,
      },
      {
        sn: '05',
        cat: 'SERVICE WITHOUT PARTS',
        desc: 'Service without parts table — Unique Bike repairs',
        count: currentMetrics.without_parts,
      },
    ];

    bodyRowsHtml = `
      <tr>
        <td colspan="5" class="section-bar">TECHNICIAN DETAILS &amp; REPORTING METADATA</td>
      </tr>
      <tr>
        <td class="meta-label">Mechanic Name &amp; ID</td>
        <td colspan="2" class="meta-val">${escapeHtml(currentMetrics.mechanic)}</td>
        <td class="meta-label">Document Ref</td>
        <td class="meta-val">${escapeHtml(docRef)}</td>
      </tr>
      <tr>
        <td class="meta-label">Assigned Shift / Team</td>
        <td colspan="2" class="meta-val">${escapeHtml(currentMetrics.shift)}</td>
        <td class="meta-label">Reporting Period</td>
        <td class="meta-val">${escapeHtml(currentMetrics.month)}</td>
      </tr>
      <tr>
        <td class="meta-label">Control Standard</td>
        <td colspan="2" class="meta-val">Duplicate-Controlled Repairs</td>
        <td class="meta-label">Generated Date</td>
        <td class="meta-val">${escapeHtml(generatedDate)}</td>
      </tr>
      <tr><td colspan="5" style="height:10px;border:none;"></td></tr>
      <tr>
        <th style="width:48px;">S/N</th>
        <th style="width:210px;">REPAIR CATEGORY</th>
        <th style="width:320px;">TRACKING CRITERIA &amp; SOURCE</th>
        <th style="width:120px;text-align:right;">REPAIRS COUNT</th>
        <th style="width:100px;text-align:right;">SHARE (%)</th>
      </tr>
      ${rows
        .map(
          (r) => `
        <tr>
          <td style="text-align:center;">${r.sn}</td>
          <td style="font-weight:bold;">${escapeHtml(r.cat)}</td>
          <td style="color:#4b5563;">${escapeHtml(r.desc)}</td>
          <td style="text-align:right;font-weight:bold;">${r.count}</td>
          <td style="text-align:right;">${formatPercentage(r.count, total)}</td>
        </tr>
      `
        )
        .join('')}
      <tr class="total-row">
        <td colspan="3" style="text-align:right;">TOTAL REPAIRS COMPLETED</td>
        <td style="text-align:right;">${total}</td>
        <td style="text-align:right;">100.0%</td>
      </tr>
    `;
  } else {
    const scopeTitle =
      viewMode === 'team_wise'
        ? `${selectedTeam} (${selectedTeam === 'Team A' ? 'Shift A' : 'Shift B'}) Performance Matrix`
        : 'All Mechanics Performance Matrix';
    filePrefix = viewMode === 'team_wise' ? selectedTeam.replace(/\s+/g, '_') : 'All_Mechanics';
    const sumTotal =
      matrixTotals?.total ?? matrixRecords.reduce((acc, r) => acc + (r.total || 0), 0);

    bodyRowsHtml = `
      <tr>
        <td colspan="9" class="section-bar">${escapeHtml(scopeTitle.toUpperCase())}</td>
      </tr>
      <tr>
        <td class="meta-label">Reporting Scope</td>
        <td colspan="3" class="meta-val">${escapeHtml(scopeTitle)}</td>
        <td class="meta-label">Document Ref</td>
        <td colspan="4" class="meta-val">${escapeHtml(docRef)}</td>
      </tr>
      <tr>
        <td class="meta-label">Reporting Period</td>
        <td colspan="3" class="meta-val">${escapeHtml(selectedMonth)}</td>
        <td class="meta-label">Technicians Count</td>
        <td colspan="4" class="meta-val">${matrixRecords.length} Mechanics &bull; Generated ${escapeHtml(generatedDate)}</td>
      </tr>
      <tr><td colspan="9" style="height:10px;border:none;"></td></tr>
      <tr>
        <th style="width:42px;">#</th>
        <th style="width:240px;">MECHANIC NAME &amp; ID</th>
        <th style="width:110px;">DESIGNATION</th>
        <th style="width:95px;text-align:right;">ENGINE OIL</th>
        <th style="width:90px;text-align:right;">ROUTINE</th>
        <th style="width:85px;text-align:right;">ENGINE</th>
        <th style="width:95px;text-align:right;">ACCIDENTS</th>
        <th style="width:115px;text-align:right;">WITHOUT PARTS</th>
        <th style="width:90px;text-align:right;">TOTAL</th>
      </tr>
      ${matrixRecords
        .map(
          (r, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td style="font-weight:bold;">${escapeHtml(r.mechanic)}</td>
          <td>${escapeHtml(r.designation)}</td>
          <td style="text-align:right;">${r.engine_oil}</td>
          <td style="text-align:right;">${r.routine}</td>
          <td style="text-align:right;">${r.engine}</td>
          <td style="text-align:right;">${r.accidents}</td>
          <td style="text-align:right;">${r.without_parts}</td>
          <td style="text-align:right;font-weight:bold;background:#ecfdf5;color:#065f46;">${r.total}</td>
        </tr>
      `
        )
        .join('')}
      ${
        matrixTotals
          ? `
        <tr class="total-row">
          <td colspan="2">${escapeHtml(matrixTotals.label)}</td>
          <td>${escapeHtml(matrixTotals.monthStr)}</td>
          <td style="text-align:right;">${matrixTotals.engine_oil}</td>
          <td style="text-align:right;">${matrixTotals.routine}</td>
          <td style="text-align:right;">${matrixTotals.engine}</td>
          <td style="text-align:right;">${matrixTotals.accidents}</td>
          <td style="text-align:right;">${matrixTotals.without_parts}</td>
          <td style="text-align:right;">${sumTotal}</td>
        </tr>
      `
          : ''
      }
    `;
  }

  const colCount = viewMode === '1_mechanic' ? 5 : 9;
  const htmlDoc = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="UTF-8" />
<style>
  body { font-family: Calibri, Arial, sans-serif; color: #111827; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #cbd5e1; padding: 7px 10px; font-size: 11pt; vertical-align: middle; }
  th { background-color: #14532d; color: #ffffff; font-weight: bold; font-size: 10pt; text-align: left; }
  .banner { background-color: #1ea74d; color: #ffffff; font-size: 16pt; font-weight: bold; text-align: center; padding: 14px; border: 1px solid #14532d; }
  .sub-banner { background-color: #f0fdf4; color: #14532d; font-size: 10.5pt; font-weight: bold; text-align: center; padding: 6px; border: 1px solid #bbf7d0; }
  .section-bar { background-color: #f1f5f9; color: #0f172a; font-weight: bold; font-size: 10pt; letter-spacing: 0.5px; }
  .meta-label { background-color: #f8fafc; font-weight: bold; color: #475569; font-size: 10pt; }
  .meta-val { font-weight: bold; color: #0f172a; }
  .total-row td { background-color: #fef3c7; color: #78350f; font-weight: bold; border-top: 2px solid #0f172a; border-bottom: 2px solid #0f172a; }
</style>
</head>
<body>
  <table>
    <tr><td colspan="${colCount}" class="banner">ADVANCE AUTO MOTOR TRADING</td></tr>
    <tr><td colspan="${colCount}" class="sub-banner">Official Workshop Performance Report &bull; ${escapeHtml(selectedMonth)}</td></tr>
    <tr><td colspan="${colCount}" style="height:8px;border:none;"></td></tr>
    ${bodyRowsHtml}
  </table>
</body>
</html>`;

  const blob = new Blob([htmlDoc], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const filename = `Advance_Auto_${filePrefix}_${selectedMonth.replace(/\s+/g, '_')}.xls`;
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

const A4FormSheet: React.FC<{
  logoSrc: string;
  viewMode: PerformanceReportViewMode;
  selectedMonth: string;
  selectedTeam: 'Team A' | 'Team B';
  currentMetrics: MechanicPerformanceMetrics | null;
  matrixRecords: MechanicPerformanceMetrics[];
  matrixTotals: PerformanceMatrixTotals | null;
  isPrintPortal?: boolean;
}> = ({
  logoSrc,
  viewMode,
  selectedMonth,
  selectedTeam,
  currentMetrics,
  matrixRecords,
  matrixTotals,
  isPrintPortal = false,
}) => {
  const [logoError, setLogoError] = useState(false);
  const generatedDate = useMemo(() => formatGeneratedDate(), []);
  const docRef = useMemo(() => buildDocReference(selectedMonth, viewMode), [selectedMonth, viewMode]);

  const singleRows = useMemo(() => {
    if (!currentMetrics) return [];
    const total = currentMetrics.total || 0;
    return [
      {
        sn: '01',
        code: 'ENGINE OIL -',
        criteria: 'Service with parts • Item is Engine Oil (1L)',
        count: currentMetrics.engine_oil,
        share: formatPercentage(currentMetrics.engine_oil, total),
        barColor: 'bg-[#1ea74d]',
      },
      {
        sn: '02',
        code: 'ROUTINE',
        criteria: "Service with parts • Type contains 'routine'",
        count: currentMetrics.routine,
        share: formatPercentage(currentMetrics.routine, total),
        barColor: 'bg-emerald-600',
      },
      {
        sn: '03',
        code: 'ENGINE',
        criteria: "Service with parts • Type contains 'engine'",
        count: currentMetrics.engine,
        share: formatPercentage(currentMetrics.engine, total),
        barColor: 'bg-red-600',
      },
      {
        sn: '04',
        code: 'ACCIDENTS',
        criteria: "Service with parts • Type contains 'accident'",
        count: currentMetrics.accidents,
        share: formatPercentage(currentMetrics.accidents, total),
        barColor: 'bg-pink-500',
      },
      {
        sn: '05',
        code: 'SERVICE WITHOUT PARTS',
        criteria: 'Service without parts table • Unique Bike repairs',
        count: currentMetrics.without_parts,
        share: formatPercentage(currentMetrics.without_parts, total),
        barColor: 'bg-purple-600',
      },
    ];
  }, [currentMetrics]);

  const maxSingleCount = useMemo(() => {
    if (!currentMetrics) return 1;
    return Math.max(
      1,
      currentMetrics.engine_oil,
      currentMetrics.routine,
      currentMetrics.engine,
      currentMetrics.accidents,
      currentMetrics.without_parts
    );
  }, [currentMetrics]);

  const scopeLabel =
    viewMode === '1_mechanic'
      ? 'Individual Mechanic Report'
      : viewMode === 'team_wise'
      ? `${selectedTeam} (${selectedTeam === 'Team A' ? 'Shift A' : 'Shift B'}) Matrix`
      : 'All Workshop Mechanics Matrix';

  const matrixTotalSum =
    matrixTotals?.total ?? matrixRecords.reduce((acc, r) => acc + (r.total || 0), 0);

  return (
    <div
      className={`relative bg-white text-neutral-900 border border-neutral-800 flex flex-col justify-between overflow-hidden ${
        isPrintPortal
          ? 'w-full min-h-[275mm] p-[8mm]'
          : 'w-[210mm] min-h-[297mm] p-[11mm] shadow-2xl mx-auto'
      }`}
    >
      {/* Centered Semi-Transparent Logo Watermark */}
      {!logoError && (
        <div
          className={`pointer-events-none flex items-center justify-center z-0 ${
            isPrintPortal ? 'a4-watermark-print-fixed' : 'absolute inset-0'
          }`}
          aria-hidden="true"
        >
          <img
            src={logoSrc}
            alt=""
            onError={() => setLogoError(true)}
            className="w-[118mm] h-[118mm] object-contain opacity-[0.075] mix-blend-multiply select-none"
          />
        </div>
      )}

      {/* Top & Main Content Wrapper (Above Watermark) */}
      <div className="relative z-10 space-y-4">
        {/* Official Garage Letterhead Header */}
        <header className="flex items-center justify-between gap-4 pb-3.5 border-b-2 border-[#1ea74d]">
          <div className="flex items-center gap-3.5">
            {!logoError && (
              <img
                src={logoSrc}
                alt="Advance Auto Motor Trading"
                onError={() => setLogoError(true)}
                className="w-16 h-16 object-contain mix-blend-multiply shrink-0"
              />
            )}
            <div>
              <h1 className="text-[20px] font-black tracking-tight text-neutral-950 uppercase leading-none">
                Advance Auto Motor Trading
              </h1>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#1ea74d] mt-1">
                Workshop Mechanic Performance Form
              </p>
              <p className="text-[9.5px] font-medium text-neutral-500 mt-0.5">
                Official Service Operations Record &bull; Duplicate-Controlled Repairs Audit
              </p>
            </div>
          </div>

          {/* Form Control Metadata Box */}
          <div className="border border-neutral-400 bg-white/85 text-[9.5px] min-w-[168px] shrink-0">
            <div className="grid grid-cols-[64px_1fr] border-b border-neutral-300">
              <span className="px-2 py-1 bg-neutral-100 font-bold text-neutral-600 uppercase border-r border-neutral-300">
                Form Ref
              </span>
              <span className="px-2 py-1 font-mono font-bold text-neutral-900">
                {docRef}
              </span>
            </div>
            <div className="grid grid-cols-[64px_1fr] border-b border-neutral-300">
              <span className="px-2 py-1 bg-neutral-100 font-bold text-neutral-600 uppercase border-r border-neutral-300">
                Period
              </span>
              <span className="px-2 py-1 font-bold text-neutral-900">
                {selectedMonth}
              </span>
            </div>
            <div className="grid grid-cols-[64px_1fr]">
              <span className="px-2 py-1 bg-neutral-100 font-bold text-neutral-600 uppercase border-r border-neutral-300">
                Issued
              </span>
              <span className="px-2 py-1 font-mono text-neutral-800">
                {generatedDate}
              </span>
            </div>
          </div>
        </header>

        {/* Form Identification & Summary Block */}
        <section className="a4-no-break">
          <div className="bg-neutral-900 text-white text-[9.5px] font-extrabold uppercase tracking-[0.12em] px-3 py-1.5">
            Section 1 &mdash; Report Particulars
          </div>

          {viewMode === '1_mechanic' && currentMetrics ? (
            <div className="grid grid-cols-3 border-x border-b border-neutral-400 bg-white/80 text-[11px]">
              <div className="p-2.5 border-r border-b border-neutral-300 col-span-2">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                  Mechanic Name &amp; Employee ID
                </span>
                <span className="font-extrabold text-[13px] text-neutral-950 mt-0.5 block">
                  {currentMetrics.mechanic}
                </span>
              </div>
              <div className="p-2.5 border-b border-neutral-300 bg-emerald-50/75">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-emerald-800">
                  Total Repairs Completed
                </span>
                <span className="font-mono font-black text-[17px] text-[#147a37] leading-tight mt-0.5 block tabular-nums">
                  {currentMetrics.total} Repairs
                </span>
              </div>

              <div className="p-2.5 border-r border-neutral-300">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                  Assigned Shift / Team
                </span>
                <span className="font-bold text-neutral-900 mt-0.5 block">
                  {currentMetrics.shift}
                </span>
              </div>
              <div className="p-2.5 border-r border-neutral-300">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                  Designation
                </span>
                <span className="font-bold text-neutral-900 mt-0.5 block">
                  {currentMetrics.designation || 'Mechanic'}
                </span>
              </div>
              <div className="p-2.5">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                  Evaluation Month
                </span>
                <span className="font-bold text-neutral-900 mt-0.5 block">
                  {currentMetrics.month}
                </span>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 border-x border-b border-neutral-400 bg-white/80 text-[11px]">
              <div className="p-2.5 border-r border-b border-neutral-300 col-span-2">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                  Report Scope
                </span>
                <span className="font-extrabold text-[13px] text-neutral-950 mt-0.5 block">
                  {scopeLabel}
                </span>
              </div>
              <div className="p-2.5 border-b border-neutral-300 bg-emerald-50/75">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-emerald-800">
                  Monthly Performance Total
                </span>
                <span className="font-mono font-black text-[17px] text-[#147a37] leading-tight mt-0.5 block tabular-nums">
                  {matrixTotalSum} Repairs
                </span>
              </div>

              <div className="p-2.5 border-r border-neutral-300">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                  Evaluation Period
                </span>
                <span className="font-bold text-neutral-900 mt-0.5 block">
                  {selectedMonth}
                </span>
              </div>
              <div className="p-2.5 border-r border-neutral-300">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                  Technicians Evaluated
                </span>
                <span className="font-mono font-bold text-neutral-900 mt-0.5 block tabular-nums">
                  {matrixRecords.length} Mechanics
                </span>
              </div>
              <div className="p-2.5">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                  Audit Control
                </span>
                <span className="font-bold text-neutral-900 mt-0.5 block">
                  Duplicate-Controlled
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Section 2: Performance Breakdown Table */}
        <section>
          <div className="bg-neutral-900 text-white text-[9.5px] font-extrabold uppercase tracking-[0.12em] px-3 py-1.5">
            Section 2 &mdash;{' '}
            {viewMode === '1_mechanic'
              ? 'Duplicate-Controlled Service Breakdown'
              : `Performance Matrix (${matrixRecords.length} Technicians)`}
          </div>

          {viewMode === '1_mechanic' && currentMetrics ? (
            <>
              <table className="a4-form-table w-full border-collapse border-x border-b border-neutral-400 bg-white/80 text-[11px]">
                <thead>
                  <tr className="bg-neutral-100 border-b border-neutral-400 text-[9.5px] font-extrabold uppercase tracking-wider text-neutral-700">
                    <th className="py-2 px-2.5 text-center border-r border-neutral-300 w-10">S/N</th>
                    <th className="py-2 px-3 text-left border-r border-neutral-300 w-44">Repair Category</th>
                    <th className="py-2 px-3 text-left border-r border-neutral-300">Criteria &amp; Data Source</th>
                    <th className="py-2 px-3 text-right border-r border-neutral-300 w-24">Repairs</th>
                    <th className="py-2 px-3 text-right w-20">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {singleRows.map((row) => (
                    <tr key={row.sn} className="border-b border-neutral-300">
                      <td className="py-2.5 px-2.5 text-center font-mono text-neutral-500 border-r border-neutral-300 tabular-nums">
                        {row.sn}
                      </td>
                      <td className="py-2.5 px-3 font-extrabold text-neutral-900 border-r border-neutral-300">
                        {row.code}
                      </td>
                      <td className="py-2.5 px-3 text-neutral-600 border-r border-neutral-300">
                        {row.criteria}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-neutral-950 border-r border-neutral-300 tabular-nums">
                        {row.count}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-neutral-700 tabular-nums">
                        {row.share}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-emerald-50/90 border-t-2 border-neutral-800 font-black text-neutral-950">
                    <td colSpan={3} className="py-2.5 px-3 text-right uppercase tracking-wider text-[10px] border-r border-neutral-300">
                      Total Repairs Completed ({currentMetrics.month})
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[13px] text-[#147a37] border-r border-neutral-300 tabular-nums">
                      {currentMetrics.total}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#147a37] tabular-nums">
                      100.0%
                    </td>
                  </tr>
                </tfoot>
              </table>

              {/* Section 3 for Single Mechanic: Clean Distribution Strip */}
              <div className="mt-4 a4-no-break">
                <div className="bg-neutral-900 text-white text-[9.5px] font-extrabold uppercase tracking-[0.12em] px-3 py-1.5">
                  Section 3 &mdash; Category Distribution Profile
                </div>
                <div className="border-x border-b border-neutral-400 bg-white/80 p-3.5 space-y-2.5">
                  {singleRows.map((row) => {
                    const widthPct = currentMetrics.total > 0 ? Math.max(2, (row.count / maxSingleCount) * 100) : 0;
                    return (
                      <div key={row.sn} className="grid grid-cols-[155px_1fr_72px] items-center gap-3 text-[10.5px]">
                        <span className="font-bold text-neutral-800 truncate">{row.code}</span>
                        <div className="h-3.5 bg-neutral-100 border border-neutral-300 overflow-hidden">
                          <div
                            className={`h-full ${row.barColor}`}
                            style={{ width: `${row.count > 0 ? widthPct : 0}%` }}
                          />
                        </div>
                        <span className="font-mono font-bold text-right text-neutral-900 tabular-nums">
                          {row.count} ({row.share})
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <table className="a4-form-table w-full border-collapse border-x border-b border-neutral-400 bg-white/80 text-[10px]">
              <thead>
                <tr className="bg-neutral-100 border-b border-neutral-400 text-[8.5px] font-extrabold uppercase tracking-wider text-neutral-700">
                  <th className="py-2 px-1.5 text-center border-r border-neutral-300 w-7">#</th>
                  <th className="py-2 px-2 text-left border-r border-neutral-300">Mechanic Name</th>
                  <th className="py-2 px-2 text-left border-r border-neutral-300 w-20">Role</th>
                  <th className="py-2 px-1.5 text-right border-r border-neutral-300 w-16">Eng. Oil</th>
                  <th className="py-2 px-1.5 text-right border-r border-neutral-300 w-14">Routine</th>
                  <th className="py-2 px-1.5 text-right border-r border-neutral-300 w-14">Engine</th>
                  <th className="py-2 px-1.5 text-right border-r border-neutral-300 w-16">Accid.</th>
                  <th className="py-2 px-1.5 text-right border-r border-neutral-300 w-16">No Parts</th>
                  <th className="py-2 px-2 text-right w-14 bg-emerald-50 text-emerald-900">Total</th>
                </tr>
              </thead>
              <tbody>
                {matrixRecords.map((rec, idx) => (
                  <tr key={rec.mechanic} className="border-b border-neutral-300">
                    <td className="py-1.5 px-1.5 text-center font-mono text-neutral-500 border-r border-neutral-300 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-1.5 px-2 font-bold text-neutral-900 border-r border-neutral-300">
                      {rec.mechanic}
                    </td>
                    <td className="py-1.5 px-2 text-neutral-600 border-r border-neutral-300">
                      {rec.designation}
                    </td>
                    <td className="py-1.5 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {rec.engine_oil}
                    </td>
                    <td className="py-1.5 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {rec.routine}
                    </td>
                    <td className="py-1.5 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {rec.engine}
                    </td>
                    <td className="py-1.5 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {rec.accidents}
                    </td>
                    <td className="py-1.5 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {rec.without_parts}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-extrabold text-[#147a37] bg-emerald-50/60 tabular-nums">
                      {rec.total}
                    </td>
                  </tr>
                ))}
              </tbody>
              {matrixTotals && (
                <tfoot>
                  <tr className="bg-amber-50/95 border-t-2 border-neutral-800 font-black text-neutral-950">
                    <td colSpan={2} className="py-2 px-2 text-left uppercase text-[9.5px] border-r border-neutral-300">
                      {matrixTotals.label}
                    </td>
                    <td className="py-2 px-2 font-mono text-[9.5px] border-r border-neutral-300">
                      {matrixTotals.monthStr}
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {matrixTotals.engine_oil}
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {matrixTotals.routine}
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {matrixTotals.engine}
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {matrixTotals.accidents}
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono border-r border-neutral-300 tabular-nums">
                      {matrixTotals.without_parts}
                    </td>
                    <td className="py-2 px-2 text-right font-mono font-black text-[#147a37] tabular-nums">
                      {matrixTotalSum}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}
        </section>
      </div>

      {/* Bottom Official Remarks & Sign-Off Block */}
      <footer className="relative z-10 pt-5 mt-6 a4-no-break space-y-4">
        <div className="border border-neutral-400 bg-white/80 p-2.5">
          <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
            Management / Supervisor Remarks
          </span>
          <div className="h-7 border-b border-dashed border-neutral-300" />
          <div className="h-5 border-b border-dashed border-neutral-300" />
        </div>

        <div className="grid grid-cols-3 gap-5 pt-2 text-[9.5px]">
          <div className="border-t border-neutral-700 pt-1.5">
            <span className="block font-extrabold text-neutral-900 uppercase">Prepared By</span>
            <span className="block text-neutral-500 mt-0.5">Workshop Administration &bull; Date: ________</span>
          </div>
          <div className="border-t border-neutral-700 pt-1.5">
            <span className="block font-extrabold text-neutral-900 uppercase">Verified By</span>
            <span className="block text-neutral-500 mt-0.5">Shift Supervisor &bull; Date: ________</span>
          </div>
          <div className="border-t border-neutral-700 pt-1.5">
            <span className="block font-extrabold text-neutral-900 uppercase">Approved By</span>
            <span className="block text-neutral-500 mt-0.5">Operations Management &bull; Date: ________</span>
          </div>
        </div>

        <div className="pt-2 border-t border-neutral-300 flex items-center justify-between text-[8.5px] font-semibold text-neutral-500 uppercase tracking-wider">
          <span>Advance Auto Motor Trading &bull; Official Performance Record</span>
          <span>Form {docRef} &bull; A4 Portrait Standard</span>
        </div>
      </footer>
    </div>
  );
};

export const PerformanceA4ReportModal: React.FC<PerformanceA4ReportModalProps> = ({
  isOpen,
  onClose,
  viewMode,
  selectedMonth,
  selectedTeam,
  currentMetrics,
  matrixRecords,
  matrixTotals,
  onToast,
}) => {
  const [downloadingHtml, setDownloadingHtml] = useState(false);
  const logoSrc = useMemo(() => getLogoSource(), [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      document.body.classList.remove('printing-a4-report');
      return;
    }

    document.body.classList.add('printing-a4-report');
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.classList.remove('printing-a4-report');
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handlePrintA4 = () => {
    document.body.classList.add('printing-a4-report');
    window.print();
  };

  const handleDownloadStandaloneHtml = async () => {
    setDownloadingHtml(true);
    try {
      const embeddedLogo = await resolveLogoAsDataUrl(logoSrc);
      const docRef = buildDocReference(selectedMonth, viewMode);
      const generatedDate = formatGeneratedDate();
      const scopeLabel =
        viewMode === '1_mechanic'
          ? 'Individual Mechanic Report'
          : viewMode === 'team_wise'
          ? `${selectedTeam} (${selectedTeam === 'Team A' ? 'Shift A' : 'Shift B'}) Matrix`
          : 'All Workshop Mechanics Matrix';

      let section1Html = '';
      let section2Html = '';
      let fileTag = 'performance';

      if (viewMode === '1_mechanic' && currentMetrics) {
        fileTag = currentMetrics.mechanic.replace(/[^a-zA-Z0-9_-]/g, '_');
        const total = currentMetrics.total || 0;
        const rows = [
          { sn: '01', code: 'ENGINE OIL -', criteria: 'Service with parts • Item is Engine Oil (1L)', count: currentMetrics.engine_oil, color: '#1ea74d' },
          { sn: '02', code: 'ROUTINE', criteria: "Service with parts • Type contains 'routine'", count: currentMetrics.routine, color: '#059669' },
          { sn: '03', code: 'ENGINE', criteria: "Service with parts • Type contains 'engine'", count: currentMetrics.engine, color: '#dc2626' },
          { sn: '04', code: 'ACCIDENTS', criteria: "Service with parts • Type contains 'accident'", count: currentMetrics.accidents, color: '#ec4899' },
          { sn: '05', code: 'SERVICE WITHOUT PARTS', criteria: 'Service without parts table • Unique Bike repairs', count: currentMetrics.without_parts, color: '#9333ea' },
        ];
        const maxC = Math.max(1, ...rows.map((r) => r.count));

        section1Html = `
          <div class="meta-grid">
            <div class="meta-cell span-2">
              <div class="meta-label">Mechanic Name &amp; Employee ID</div>
              <div class="meta-value lg">${escapeHtml(currentMetrics.mechanic)}</div>
            </div>
            <div class="meta-cell highlight">
              <div class="meta-label">Total Repairs Completed</div>
              <div class="meta-value total">${total} Repairs</div>
            </div>
            <div class="meta-cell">
              <div class="meta-label">Assigned Shift / Team</div>
              <div class="meta-value">${escapeHtml(currentMetrics.shift)}</div>
            </div>
            <div class="meta-cell">
              <div class="meta-label">Designation</div>
              <div class="meta-value">${escapeHtml(currentMetrics.designation || 'Mechanic')}</div>
            </div>
            <div class="meta-cell">
              <div class="meta-label">Evaluation Month</div>
              <div class="meta-value">${escapeHtml(currentMetrics.month)}</div>
            </div>
          </div>`;

        section2Html = `
          <div class="section-head">Section 2 &mdash; Duplicate-Controlled Service Breakdown</div>
          <table>
            <thead>
              <tr>
                <th style="width:42px;text-align:center;">S/N</th>
                <th style="width:170px;">Repair Category</th>
                <th>Criteria &amp; Data Source</th>
                <th style="width:85px;text-align:right;">Repairs</th>
                <th style="width:70px;text-align:right;">Share</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                <tr>
                  <td style="text-align:center;color:#6b7280;" class="mono">${r.sn}</td>
                  <td style="font-weight:800;">${escapeHtml(r.code)}</td>
                  <td style="color:#4b5563;">${escapeHtml(r.criteria)}</td>
                  <td style="text-align:right;font-weight:700;" class="mono">${r.count}</td>
                  <td style="text-align:right;" class="mono">${formatPercentage(r.count, total)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
            <tfoot>
              <tr class="total-foot">
                <td colspan="3" style="text-align:right;text-transform:uppercase;font-size:10px;">Total Repairs Completed (${escapeHtml(currentMetrics.month)})</td>
                <td style="text-align:right;color:#147a37;font-size:13px;" class="mono">${total}</td>
                <td style="text-align:right;color:#147a37;" class="mono">100.0%</td>
              </tr>
            </tfoot>
          </table>
          <div class="section-head" style="margin-top:14px;">Section 3 &mdash; Category Distribution Profile</div>
          <div class="dist-box">
            ${rows
              .map((r) => {
                const w = total > 0 && r.count > 0 ? Math.max(2, (r.count / maxC) * 100) : 0;
                return `
                <div class="dist-row">
                  <div class="dist-name">${escapeHtml(r.code)}</div>
                  <div class="dist-track"><div class="dist-fill" style="width:${w.toFixed(1)}%;background:${r.color};"></div></div>
                  <div class="dist-val mono">${r.count} (${formatPercentage(r.count, total)})</div>
                </div>`;
              })
              .join('')}
          </div>`;
      } else {
        fileTag = viewMode === 'team_wise' ? selectedTeam.replace(/\s+/g, '_') : 'All_Mechanics';
        const matrixSum =
          matrixTotals?.total ?? matrixRecords.reduce((acc, r) => acc + (r.total || 0), 0);

        section1Html = `
          <div class="meta-grid">
            <div class="meta-cell span-2">
              <div class="meta-label">Report Scope</div>
              <div class="meta-value lg">${escapeHtml(scopeLabel)}</div>
            </div>
            <div class="meta-cell highlight">
              <div class="meta-label">Monthly Performance Total</div>
              <div class="meta-value total">${matrixSum} Repairs</div>
            </div>
            <div class="meta-cell">
              <div class="meta-label">Evaluation Period</div>
              <div class="meta-value">${escapeHtml(selectedMonth)}</div>
            </div>
            <div class="meta-cell">
              <div class="meta-label">Technicians Evaluated</div>
              <div class="meta-value mono">${matrixRecords.length} Mechanics</div>
            </div>
            <div class="meta-cell">
              <div class="meta-label">Audit Control</div>
              <div class="meta-value">Duplicate-Controlled</div>
            </div>
          </div>`;

        section2Html = `
          <div class="section-head">Section 2 &mdash; Performance Matrix (${matrixRecords.length} Technicians)</div>
          <table class="matrix">
            <thead>
              <tr>
                <th style="width:28px;text-align:center;">#</th>
                <th>Mechanic Name</th>
                <th style="width:76px;">Role</th>
                <th style="width:60px;text-align:right;">Eng. Oil</th>
                <th style="width:54px;text-align:right;">Routine</th>
                <th style="width:52px;text-align:right;">Engine</th>
                <th style="width:54px;text-align:right;">Accid.</th>
                <th style="width:62px;text-align:right;">No Parts</th>
                <th style="width:54px;text-align:right;background:#ecfdf5;color:#065f46;">Total</th>
              </tr>
            </thead>
            <tbody>
              ${matrixRecords
                .map(
                  (rec, idx) => `
                <tr>
                  <td style="text-align:center;color:#6b7280;" class="mono">${idx + 1}</td>
                  <td style="font-weight:700;">${escapeHtml(rec.mechanic)}</td>
                  <td style="color:#4b5563;">${escapeHtml(rec.designation)}</td>
                  <td style="text-align:right;" class="mono">${rec.engine_oil}</td>
                  <td style="text-align:right;" class="mono">${rec.routine}</td>
                  <td style="text-align:right;" class="mono">${rec.engine}</td>
                  <td style="text-align:right;" class="mono">${rec.accidents}</td>
                  <td style="text-align:right;" class="mono">${rec.without_parts}</td>
                  <td style="text-align:right;font-weight:800;color:#147a37;background:#f0fdf4;" class="mono">${rec.total}</td>
                </tr>`
                )
                .join('')}
            </tbody>
            ${
              matrixTotals
                ? `
            <tfoot>
              <tr class="amber-foot">
                <td colspan="2" style="text-transform:uppercase;font-size:9.5px;">${escapeHtml(matrixTotals.label)}</td>
                <td class="mono" style="font-size:9.5px;">${escapeHtml(matrixTotals.monthStr)}</td>
                <td style="text-align:right;" class="mono">${matrixTotals.engine_oil}</td>
                <td style="text-align:right;" class="mono">${matrixTotals.routine}</td>
                <td style="text-align:right;" class="mono">${matrixTotals.engine}</td>
                <td style="text-align:right;" class="mono">${matrixTotals.accidents}</td>
                <td style="text-align:right;" class="mono">${matrixTotals.without_parts}</td>
                <td style="text-align:right;color:#147a37;" class="mono">${matrixSum}</td>
              </tr>
            </tfoot>`
                : ''
            }
          </table>`;
      }

      const standaloneHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Advance Auto Motor Trading - ${escapeHtml(docRef)}</title>
<style>
  @page { size: A4 portrait; margin: 8mm 10mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; background: #e5e7eb; font-family: 'Segoe UI', Arial, sans-serif; color: #111827; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .a4-sheet { position: relative; width: 210mm; min-height: 297mm; margin: 0 auto; padding: 11mm; background: #ffffff; border: 1.5px solid #1f2937; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.12); }
  .watermark { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; z-index: 0; }
  .watermark img { width: 118mm; height: 118mm; object-fit: contain; opacity: 0.075; mix-blend-mode: multiply; }
  .content { position: relative; z-index: 1; }
  .header { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding-bottom: 12px; border-bottom: 2.5px solid #1ea74d; margin-bottom: 14px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand img { width: 62px; height: 62px; object-fit: contain; mix-blend-mode: multiply; }
  .brand h1 { margin: 0; font-size: 20px; font-weight: 900; text-transform: uppercase; letter-spacing: -0.02em; }
  .brand .sub { margin: 3px 0 0; font-size: 11px; font-weight: 800; color: #1ea74d; text-transform: uppercase; letter-spacing: 0.14em; }
  .brand .note { margin: 2px 0 0; font-size: 9.5px; color: #6b7280; }
  .doc-box { border: 1px solid #9ca3af; font-size: 9.5px; min-width: 170px; background: rgba(255,255,255,0.88); }
  .doc-row { display: grid; grid-template-columns: 64px 1fr; border-bottom: 1px solid #d1d5db; }
  .doc-row:last-child { border-bottom: none; }
  .doc-k { background: #f3f4f6; padding: 4px 7px; font-weight: 700; text-transform: uppercase; color: #4b5563; border-right: 1px solid #d1d5db; }
  .doc-v { padding: 4px 7px; font-weight: 700; }
  .section-head { background: #111827; color: #ffffff; font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.12em; padding: 6px 10px; }
  .meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); border-left: 1px solid #9ca3af; border-right: 1px solid #9ca3af; border-bottom: 1px solid #9ca3af; background: rgba(255,255,255,0.82); margin-bottom: 14px; }
  .meta-cell { padding: 8px 10px; border-right: 1px solid #d1d5db; border-bottom: 1px solid #d1d5db; }
  .meta-cell:nth-child(3n), .meta-cell.highlight { border-right: none; }
  .meta-cell:nth-last-child(-n+3) { border-bottom: none; }
  .meta-cell.span-2 { grid-column: span 2; }
  .meta-cell.highlight { background: rgba(236,253,245,0.8); }
  .meta-label { font-size: 8.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #6b7280; }
  .meta-value { font-size: 11px; font-weight: 700; margin-top: 2px; }
  .meta-value.lg { font-size: 13px; font-weight: 800; }
  .meta-value.total { font-size: 16px; font-weight: 900; color: #147a37; font-family: ui-monospace, monospace; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; border-left: 1px solid #9ca3af; border-right: 1px solid #9ca3af; border-bottom: 1px solid #9ca3af; background: rgba(255,255,255,0.82); font-size: 11px; }
  table.matrix { font-size: 10px; }
  th { background: #f3f4f6; border-bottom: 1px solid #9ca3af; border-right: 1px solid #d1d5db; padding: 7px 8px; text-align: left; font-size: 9px; font-weight: 800; text-transform: uppercase; color: #374151; }
  td { border-bottom: 1px solid #d1d5db; border-right: 1px solid #d1d5db; padding: 7px 8px; }
  th:last-child, td:last-child { border-right: none; }
  .total-foot td { background: rgba(236,253,245,0.92); border-top: 2px solid #1f2937; border-bottom: none; font-weight: 900; padding: 8px; }
  .amber-foot td { background: rgba(254,243,199,0.95); border-top: 2px solid #1f2937; border-bottom: none; font-weight: 900; padding: 7px 8px; }
  .dist-box { border: 1px solid #9ca3af; border-top: none; background: rgba(255,255,255,0.82); padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .dist-row { display: grid; grid-template-columns: 155px 1fr 78px; align-items: center; gap: 10px; font-size: 10.5px; }
  .dist-name { font-weight: 700; }
  .dist-track { height: 13px; background: #f3f4f6; border: 1px solid #d1d5db; }
  .dist-fill { height: 100%; }
  .dist-val { text-align: right; font-weight: 700; }
  .footer { position: relative; z-index: 1; margin-top: 20px; }
  .remarks { border: 1px solid #9ca3af; background: rgba(255,255,255,0.82); padding: 8px 10px; margin-bottom: 16px; }
  .remarks-line { height: 22px; border-bottom: 1px dashed #d1d5db; }
  .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; font-size: 9.5px; }
  .sig-box { border-top: 1px solid #374151; padding-top: 5px; }
  .sig-title { font-weight: 800; text-transform: uppercase; }
  .sig-sub { color: #6b7280; margin-top: 2px; }
  .doc-end { margin-top: 12px; padding-top: 6px; border-top: 1px solid #d1d5db; display: flex; justify-content: space-between; font-size: 8.5px; font-weight: 600; color: #6b7280; text-transform: uppercase; letter-spacing: 0.06em; }
  @media print {
    body { padding: 0; background: #ffffff; }
    .a4-sheet { width: 100%; min-height: 275mm; padding: 8mm; border: 1.5px solid #1f2937; box-shadow: none; }
    .watermark { position: fixed; }
    thead { display: table-header-group; }
    tr, .footer, .meta-grid { break-inside: avoid; page-break-inside: avoid; }
  }
</style>
</head>
<body>
  <div class="a4-sheet">
    <div class="watermark"><img src="${embeddedLogo}" alt="" /></div>
    <div class="content">
      <div class="header">
        <div class="brand">
          <img src="${embeddedLogo}" alt="Advance Auto Motor Trading" />
          <div>
            <h1>Advance Auto Motor Trading</h1>
            <p class="sub">Workshop Mechanic Performance Form</p>
            <p class="note">Official Service Operations Record &bull; Duplicate-Controlled Repairs Audit</p>
          </div>
        </div>
        <div class="doc-box">
          <div class="doc-row"><span class="doc-k">Form Ref</span><span class="doc-v mono">${escapeHtml(docRef)}</span></div>
          <div class="doc-row"><span class="doc-k">Period</span><span class="doc-v">${escapeHtml(selectedMonth)}</span></div>
          <div class="doc-row"><span class="doc-k">Issued</span><span class="doc-v mono">${escapeHtml(generatedDate)}</span></div>
        </div>
      </div>
      <div class="section-head">Section 1 &mdash; Report Particulars</div>
      ${section1Html}
      ${section2Html}
    </div>
    <div class="footer">
      <div class="remarks">
        <div class="meta-label">Management / Supervisor Remarks</div>
        <div class="remarks-line"></div>
        <div class="remarks-line"></div>
      </div>
      <div class="sigs">
        <div class="sig-box"><div class="sig-title">Prepared By</div><div class="sig-sub">Workshop Administration &bull; Date: ________</div></div>
        <div class="sig-box"><div class="sig-title">Verified By</div><div class="sig-sub">Shift Supervisor &bull; Date: ________</div></div>
        <div class="sig-box"><div class="sig-title">Approved By</div><div class="sig-sub">Operations Management &bull; Date: ________</div></div>
      </div>
      <div class="doc-end">
        <span>Advance Auto Motor Trading &bull; Official Performance Record</span>
        <span>Form ${escapeHtml(docRef)} &bull; A4 Portrait Standard</span>
      </div>
    </div>
  </div>
</body>
</html>`;

      const blob = new Blob([standaloneHtml], { type: 'text/html;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Advance_Auto_A4_Form_${fileTag}_${selectedMonth.replace(/\s+/g, '_')}.html`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onToast?.('Printable A4 HTML form downloaded');
    } finally {
      setDownloadingHtml(false);
    }
  };

  return (
    <>
      {/* Modal Overlay Preview */}
      <div className="fixed inset-0 z-50 bg-neutral-950/75 backdrop-blur-xs flex flex-col">
        {/* Top Action Bar */}
        <div className="bg-white border-b border-neutral-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4 text-[#1ea74d]" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-neutral-900">
                A4 Performance Form Preview
              </h3>
              <p className="text-[11px] text-neutral-500">
                Advance Auto Motor Trading &bull; A4 Portrait (210mm &times; 297mm)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadStandaloneHtml}
              disabled={downloadingHtml}
              className="px-3.5 py-2 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
            >
              <FileDown className="w-4 h-4 text-emerald-600" />
              <span className="hidden sm:inline">
                {downloadingHtml ? 'Preparing Form...' : 'Save A4 Form (.html)'}
              </span>
            </button>

            <button
              type="button"
              onClick={handlePrintA4}
              className="px-4 py-2 rounded-xl bg-[#1ea74d] hover:bg-[#178a3e] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Save A4 PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close A4 Form Preview"
              className="p-2 rounded-xl text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable A4 Paper Viewport */}
        <div className="flex-1 overflow-auto p-4 sm:p-8 bg-neutral-200/80">
          <A4FormSheet
            logoSrc={logoSrc}
            viewMode={viewMode}
            selectedMonth={selectedMonth}
            selectedTeam={selectedTeam}
            currentMetrics={currentMetrics}
            matrixRecords={matrixRecords}
            matrixTotals={matrixTotals}
          />
        </div>
      </div>

      {/* Dedicated Root Print Portal (Rendered cleanly edge-to-edge on A4 Print) */}
      {createPortal(
        <div id="a4-performance-print-portal">
          <A4FormSheet
            logoSrc={logoSrc}
            viewMode={viewMode}
            selectedMonth={selectedMonth}
            selectedTeam={selectedTeam}
            currentMetrics={currentMetrics}
            matrixRecords={matrixRecords}
            matrixTotals={matrixTotals}
            isPrintPortal
          />
        </div>,
        document.body
      )}
    </>
  );
};
