import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, FileDown, CheckCircle2 } from 'lucide-react';

export interface OilHistoryExportRow {
  formattedDate: string;
  bikeNumber: string;
  formattedKm: string;
  formattedNextKm: string;
  kmDriven: string;
  kmDrivenNum: number;
  displayRemarks: string;
}

interface OilHistoryA4ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  bikeNo: string;
  selectedYear: number;
  rows: OilHistoryExportRow[];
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
  return new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildOilDocRef(bikeNo: string, year: number): string {
  const cleanBike = (bikeNo || 'BIKE').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toUpperCase();
  return `AAT-OIL-${cleanBike || 'BIKE'}-${year}`;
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

function getLatestRowSummary(rows: OilHistoryExportRow[]) {
  const latest = rows.length > 0 ? rows[rows.length - 1] : null;
  const onTimeCount = rows.filter((r) => r.kmDrivenNum <= 3000).length;
  const exceeded3000To4000Count = rows.filter(
    (r) => r.kmDrivenNum > 3000 && r.kmDrivenNum <= 4000
  ).length;
  const exceeded4000Count = rows.filter((r) => r.kmDrivenNum > 4000).length;
  return {
    latestDate: latest?.formattedDate || '-',
    latestKm: latest?.formattedKm && latest.formattedKm !== '-' ? `${latest.formattedKm} KM` : '-',
    onTimeCount,
    exceeded3000To4000Count,
    exceeded4000Count,
  };
}

export function downloadOilHistoryStyledExcel(
  bikeNo: string,
  selectedYear: number,
  rows: OilHistoryExportRow[]
): string {
  const cleanBike = (bikeNo || 'bike').replace(/[^a-zA-Z0-9_-]/g, '_');
  const docRef = buildOilDocRef(bikeNo, selectedYear);
  const generatedDate = formatGeneratedDate();
  const summary = getLatestRowSummary(rows);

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
  .overdue-hi { background-color: #fecaca; color: #7f1d1d; font-weight: bold; }
  .overdue-md { background-color: #fee2e2; color: #991b1b; font-weight: bold; }
  .overdue-sm { background-color: #fef2f2; color: #b91c1c; font-weight: bold; }
</style>
</head>
<body>
  <table>
    <tr><td colspan="7" class="banner">ADVANCE AUTO MOTOR TRADING</td></tr>
    <tr><td colspan="7" class="sub-banner">Bike Oil Change Service History &bull; Bike #${escapeHtml(bikeNo)} &bull; Year ${selectedYear}</td></tr>
    <tr><td colspan="7" style="height:8px;border:none;"></td></tr>
    <tr><td colspan="7" class="section-bar">VEHICLE &amp; OIL SERVICE SUMMARY</td></tr>
    <tr>
      <td class="meta-label">Bike Number</td>
      <td colspan="2" class="meta-val">#${escapeHtml(bikeNo)}</td>
      <td class="meta-label">Form Reference</td>
      <td colspan="3" class="meta-val">${escapeHtml(docRef)}</td>
    </tr>
    <tr>
      <td class="meta-label">Reporting Year</td>
      <td colspan="2" class="meta-val">${selectedYear}</td>
      <td class="meta-label">Total Records</td>
      <td colspan="3" class="meta-val">${rows.length} Oil Changes &bull; Generated ${escapeHtml(generatedDate)}</td>
    </tr>
    <tr>
      <td class="meta-label">Latest Change</td>
      <td colspan="2" class="meta-val">${escapeHtml(summary.latestDate)}${summary.latestKm !== '-' ? ` (${escapeHtml(summary.latestKm)})` : ''}</td>
      <td class="meta-label">On Time (&le; 3,000 KM)</td>
      <td colspan="3" class="meta-val" style="color:#147a37;">${summary.onTimeCount} ${summary.onTimeCount === 1 ? 'Time' : 'Times'}</td>
    </tr>
    <tr>
      <td class="meta-label">Exceeded (&gt;3,000 - 4,000)</td>
      <td colspan="2" class="meta-val" style="color:${summary.exceeded3000To4000Count > 0 ? '#c2410c' : '#147a37'};">${summary.exceeded3000To4000Count} ${summary.exceeded3000To4000Count === 1 ? 'Time' : 'Times'}</td>
      <td class="meta-label">Exceeded (&gt; 4,000)</td>
      <td colspan="3" class="meta-val" style="color:${summary.exceeded4000Count > 0 ? '#b91c1c' : '#147a37'};">${summary.exceeded4000Count} ${summary.exceeded4000Count === 1 ? 'Time' : 'Times'}</td>
    </tr>
    <tr><td colspan="7" style="height:10px;border:none;"></td></tr>
    <tr>
      <th style="width:48px;text-align:center;">S/N</th>
      <th style="width:120px;">Date</th>
      <th style="width:110px;">Bike No.</th>
      <th style="width:120px;text-align:right;">Kilometer</th>
      <th style="width:130px;text-align:right;">Next Oil Change</th>
      <th style="width:130px;text-align:right;">KM Driven</th>
      <th style="width:240px;">Remarks</th>
    </tr>
    ${rows
      .map((r, idx) => {
        const rowClass =
          r.kmDrivenNum > 4000
            ? 'overdue-hi'
            : r.kmDrivenNum > 3300
            ? 'overdue-md'
            : r.kmDrivenNum > 3000
            ? 'overdue-sm'
            : '';
        return `
      <tr class="${rowClass}">
        <td style="text-align:center;">${idx + 1}</td>
        <td>${escapeHtml(r.formattedDate)}</td>
        <td style="font-weight:bold;">${escapeHtml(r.bikeNumber)}</td>
        <td style="text-align:right;">${escapeHtml(r.formattedKm)}</td>
        <td style="text-align:right;">${escapeHtml(r.formattedNextKm)}</td>
        <td style="text-align:right;font-weight:bold;">${escapeHtml(r.kmDriven)}</td>
        <td>${escapeHtml(r.displayRemarks)}</td>
      </tr>`;
      })
      .join('')}
  </table>
</body>
</html>`;

  const blob = new Blob([htmlDoc], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const filename = `Advance_Auto_Oil_History_${cleanBike}_${selectedYear}.xls`;
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function downloadOilHistoryCSV(
  bikeNo: string,
  selectedYear: number,
  rows: OilHistoryExportRow[]
): string {
  const cleanBike = (bikeNo || 'bike').replace(/[^a-zA-Z0-9_-]/g, '_');
  const lines: string[] = [
    `Advance Auto Motor Trading - Oil Change Service History`,
    `Bike No.,${bikeNo}`,
    `Year,${selectedYear}`,
    `Total Records,${rows.length}`,
    '',
    'S/N,Date,Bike No.,Kilometer,Next Oil Change,KM Driven,Remarks',
  ];

  rows.forEach((r, idx) => {
    const csvSafe = (val: string) => `"${String(val).replace(/"/g, '""')}"`;
    lines.push(
      [
        idx + 1,
        csvSafe(r.formattedDate),
        csvSafe(r.bikeNumber),
        csvSafe(r.formattedKm),
        csvSafe(r.formattedNextKm),
        csvSafe(r.kmDriven),
        csvSafe(r.displayRemarks),
      ].join(',')
    );
  });

  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const filename = `Advance_Auto_Oil_History_${cleanBike}_${selectedYear}.csv`;
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function downloadOilHistoryJSON(
  bikeNo: string,
  selectedYear: number,
  rows: OilHistoryExportRow[]
): string {
  const cleanBike = (bikeNo || 'bike').replace(/[^a-zA-Z0-9_-]/g, '_');
  const payload = {
    company: 'Advance Auto Motor Trading',
    reportType: 'Oil Change Service History',
    bikeNo,
    year: selectedYear,
    totalRecords: rows.length,
    records: rows.map((r, idx) => ({
      sn: idx + 1,
      date: r.formattedDate,
      bikeNumber: r.bikeNumber,
      kilometer: r.formattedKm,
      nextOilChange: r.formattedNextKm,
      kmDriven: r.kmDriven,
      kmDrivenNumeric: r.kmDrivenNum,
      remarks: r.displayRemarks,
    })),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const filename = `Advance_Auto_Oil_History_${cleanBike}_${selectedYear}.json`;
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

const OilA4FormSheet: React.FC<{
  logoSrc: string;
  bikeNo: string;
  selectedYear: number;
  rows: OilHistoryExportRow[];
  isPrintPortal?: boolean;
}> = ({ logoSrc, bikeNo, selectedYear, rows, isPrintPortal = false }) => {
  const [logoError, setLogoError] = useState(false);
  const generatedDate = useMemo(() => formatGeneratedDate(), []);
  const docRef = useMemo(() => buildOilDocRef(bikeNo, selectedYear), [bikeNo, selectedYear]);
  const summary = useMemo(() => getLatestRowSummary(rows), [rows]);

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

      {/* Main Content */}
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
                Bike Oil Change Service History Form
              </p>
              <p className="text-[9.5px] font-medium text-neutral-500 mt-0.5">
                Official Maintenance Log &bull; Mileage Interval &amp; Next Service Audit
              </p>
            </div>
          </div>

          {/* Document Control Metadata Box */}
          <div className="border border-neutral-400 bg-white/85 text-[9.5px] min-w-[172px] shrink-0">
            <div className="grid grid-cols-[62px_1fr] border-b border-neutral-300">
              <span className="px-2 py-1 bg-neutral-100 font-bold text-neutral-600 uppercase border-r border-neutral-300">
                Form Ref
              </span>
              <span className="px-2 py-1 font-mono font-bold text-neutral-900">
                {docRef}
              </span>
            </div>
            <div className="grid grid-cols-[62px_1fr] border-b border-neutral-300">
              <span className="px-2 py-1 bg-neutral-100 font-bold text-neutral-600 uppercase border-r border-neutral-300">
                Year
              </span>
              <span className="px-2 py-1 font-mono font-bold text-neutral-900">
                {selectedYear}
              </span>
            </div>
            <div className="grid grid-cols-[62px_1fr]">
              <span className="px-2 py-1 bg-neutral-100 font-bold text-neutral-600 uppercase border-r border-neutral-300">
                Issued
              </span>
              <span className="px-2 py-1 font-mono text-neutral-800">
                {generatedDate}
              </span>
            </div>
          </div>
        </header>

        {/* Section 1: Vehicle & Service Particulars */}
        <section className="a4-no-break">
          <div className="bg-neutral-900 text-white text-[9.5px] font-extrabold uppercase tracking-[0.12em] px-3 py-1.5">
            Section 1 &mdash; Vehicle &amp; Oil Service Particulars
          </div>

          <div className="grid grid-cols-3 border-x border-b border-neutral-400 bg-white/80 text-[11px]">
            <div className="p-2.5 border-r border-b border-neutral-300">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                Bike / Plate Number
              </span>
              <span className="font-mono font-black text-[15px] text-neutral-950 mt-0.5 block">
                #{bikeNo}
              </span>
            </div>
            <div className="p-2.5 border-r border-b border-neutral-300">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                Latest Change
              </span>
              <span className="font-bold text-[13px] text-neutral-950 mt-0.5 block">
                {summary.latestDate}
              </span>
              {summary.latestKm !== '-' && (
                <span className="font-mono text-[9.5px] text-neutral-500 block tabular-nums">
                  {summary.latestKm}
                </span>
              )}
            </div>
            <div className="p-2.5 border-b border-neutral-300 bg-emerald-50/75">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-emerald-800">
                Total Oil Changes ({selectedYear})
              </span>
              <span className="font-mono font-black text-[16px] text-[#147a37] leading-tight mt-0.5 block tabular-nums">
                {rows.length} {rows.length === 1 ? 'Record' : 'Records'}
              </span>
            </div>

            <div className="p-2.5 border-r border-neutral-300">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                On Time (&le; 3,000 KM)
              </span>
              <span className="font-mono font-extrabold text-[13px] text-[#147a37] mt-0.5 block tabular-nums">
                {summary.onTimeCount} {summary.onTimeCount === 1 ? 'Time' : 'Times'}
              </span>
            </div>
            <div className="p-2.5 border-r border-neutral-300">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                Exceeded (&gt;3,000 - 4,000)
              </span>
              <span
                className={`font-mono font-extrabold text-[13px] mt-0.5 block tabular-nums ${
                  summary.exceeded3000To4000Count > 0 ? 'text-orange-700' : 'text-[#147a37]'
                }`}
              >
                {summary.exceeded3000To4000Count}{' '}
                {summary.exceeded3000To4000Count === 1 ? 'Time' : 'Times'}
              </span>
            </div>
            <div className="p-2.5">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                Exceeded &gt; 4,000
              </span>
              <span
                className={`font-mono font-extrabold text-[13px] mt-0.5 block tabular-nums ${
                  summary.exceeded4000Count > 0 ? 'text-red-700' : 'text-[#147a37]'
                }`}
              >
                {summary.exceeded4000Count}{' '}
                {summary.exceeded4000Count === 1 ? 'Time' : 'Times'}
              </span>
            </div>
          </div>
        </section>

        {/* Section 2: Chronological Oil Change Records Table */}
        <section>
          <div className="bg-neutral-900 text-white text-[9.5px] font-extrabold uppercase tracking-[0.12em] px-3 py-1.5">
            Section 2 &mdash; Oil Change Service Log ({rows.length} Entries)
          </div>

          <table className="a4-form-table w-full border-collapse border-x border-b border-neutral-400 bg-white/80 text-[10.5px]">
            <thead>
              <tr className="bg-neutral-100 border-b border-neutral-400 text-[9px] font-extrabold uppercase tracking-wider text-neutral-700">
                <th className="py-2 px-2 text-center border-r border-neutral-300 w-9">S/N</th>
                <th className="py-2 px-2.5 text-left border-r border-neutral-300 w-24">Date</th>
                <th className="py-2 px-2.5 text-left border-r border-neutral-300 w-20">Bike No.</th>
                <th className="py-2 px-2.5 text-right border-r border-neutral-300 w-24">Kilometer</th>
                <th className="py-2 px-2.5 text-right border-r border-neutral-300 w-28">Next Oil Change</th>
                <th className="py-2 px-2.5 text-right border-r border-neutral-300 w-28">KM Driven</th>
                <th className="py-2 px-2.5 text-left">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const isHighOver = row.kmDrivenNum > 4000;
                const isMedOver = row.kmDrivenNum > 3300 && row.kmDrivenNum <= 4000;
                const isLowOver = row.kmDrivenNum > 3000 && row.kmDrivenNum <= 3300;
                const rowBg = isHighOver
                  ? 'bg-red-100/90'
                  : isMedOver
                  ? 'bg-red-50/95'
                  : isLowOver
                  ? 'bg-red-50/60'
                  : idx % 2 === 1
                  ? 'bg-neutral-50/60'
                  : 'bg-white/60';
                const kmTextClass =
                  row.kmDrivenNum > 3000 ? 'text-red-800 font-black' : 'text-neutral-900 font-bold';

                return (
                  <tr key={idx} className={`border-b border-neutral-300 ${rowBg}`}>
                    <td className="py-1.5 px-2 text-center font-mono text-neutral-500 border-r border-neutral-300 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </td>
                    <td className="py-1.5 px-2.5 font-medium text-neutral-900 border-r border-neutral-300 whitespace-nowrap">
                      {row.formattedDate}
                    </td>
                    <td className="py-1.5 px-2.5 font-mono font-bold text-neutral-900 border-r border-neutral-300 whitespace-nowrap">
                      {row.bikeNumber}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-neutral-900 border-r border-neutral-300 tabular-nums whitespace-nowrap">
                      {row.formattedKm}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-neutral-800 border-r border-neutral-300 tabular-nums whitespace-nowrap">
                      {row.formattedNextKm}
                    </td>
                    <td className={`py-1.5 px-2.5 text-right font-mono border-r border-neutral-300 tabular-nums whitespace-nowrap ${kmTextClass}`}>
                      {row.kmDriven}
                    </td>
                    <td className="py-1.5 px-2.5 text-neutral-700">
                      {row.displayRemarks}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>

      {/* Bottom Official Remarks & Sign-Off Block */}
      <footer className="relative z-10 pt-5 mt-6 a4-no-break space-y-4">
        <div className="border border-neutral-400 bg-white/80 p-2.5">
          <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
            Workshop / Fleet Manager Remarks
          </span>
          <div className="h-6 border-b border-dashed border-neutral-300" />
          <div className="h-5 border-b border-dashed border-neutral-300" />
        </div>

        <div className="grid grid-cols-3 gap-5 pt-2 text-[9.5px]">
          <div className="border-t border-neutral-700 pt-1.5">
            <span className="block font-extrabold text-neutral-900 uppercase">Prepared By</span>
            <span className="block text-neutral-500 mt-0.5">Service Desk &bull; Date: ________</span>
          </div>
          <div className="border-t border-neutral-700 pt-1.5">
            <span className="block font-extrabold text-neutral-900 uppercase">Verified By</span>
            <span className="block text-neutral-500 mt-0.5">Workshop Supervisor &bull; Date: ________</span>
          </div>
          <div className="border-t border-neutral-700 pt-1.5">
            <span className="block font-extrabold text-neutral-900 uppercase">Approved By</span>
            <span className="block text-neutral-500 mt-0.5">Operations Management &bull; Date: ________</span>
          </div>
        </div>

        <div className="pt-2 border-t border-neutral-300 flex items-center justify-between text-[8.5px] font-semibold text-neutral-500 uppercase tracking-wider">
          <span>Advance Auto Motor Trading &bull; Official Oil History Record</span>
          <span>Form {docRef} &bull; A4 Portrait Standard</span>
        </div>
      </footer>
    </div>
  );
};

export const OilHistoryA4ReportModal: React.FC<OilHistoryA4ReportModalProps> = ({
  isOpen,
  onClose,
  bikeNo,
  selectedYear,
  rows,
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
      const docRef = buildOilDocRef(bikeNo, selectedYear);
      const generatedDate = formatGeneratedDate();
      const summary = getLatestRowSummary(rows);
      const cleanBike = (bikeNo || 'bike').replace(/[^a-zA-Z0-9_-]/g, '_');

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
  .doc-box { border: 1px solid #9ca3af; font-size: 9.5px; min-width: 172px; background: rgba(255,255,255,0.88); }
  .doc-row { display: grid; grid-template-columns: 62px 1fr; border-bottom: 1px solid #d1d5db; }
  .doc-row:last-child { border-bottom: none; }
  .doc-k { background: #f3f4f6; padding: 4px 7px; font-weight: 700; text-transform: uppercase; color: #4b5563; border-right: 1px solid #d1d5db; }
  .doc-v { padding: 4px 7px; font-weight: 700; }
  .section-head { background: #111827; color: #ffffff; font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.12em; padding: 6px 10px; }
  .meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); border-left: 1px solid #9ca3af; border-right: 1px solid #9ca3af; border-bottom: 1px solid #9ca3af; background: rgba(255,255,255,0.82); margin-bottom: 14px; }
  .meta-cell { padding: 8px 10px; border-right: 1px solid #d1d5db; border-bottom: 1px solid #d1d5db; }
  .meta-cell:nth-child(3n) { border-right: none; }
  .meta-cell:nth-last-child(-n+3) { border-bottom: none; }
  .meta-cell.highlight { background: rgba(236,253,245,0.8); }
  .meta-label { font-size: 8.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #6b7280; }
  .meta-value { font-size: 11px; font-weight: 700; margin-top: 2px; }
  .meta-value.total { font-size: 15px; font-weight: 900; color: #147a37; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; border-left: 1px solid #9ca3af; border-right: 1px solid #9ca3af; border-bottom: 1px solid #9ca3af; background: rgba(255,255,255,0.82); font-size: 10.5px; }
  th { background: #f3f4f6; border-bottom: 1px solid #9ca3af; border-right: 1px solid #d1d5db; padding: 6px 8px; text-align: left; font-size: 9px; font-weight: 800; text-transform: uppercase; color: #374151; }
  td { border-bottom: 1px solid #d1d5db; border-right: 1px solid #d1d5db; padding: 6px 8px; }
  th:last-child, td:last-child { border-right: none; }
  tr.over-hi td { background: rgba(254, 226, 226, 0.9); }
  tr.over-md td { background: rgba(254, 242, 242, 0.95); }
  .over-km { color: #991b1b; font-weight: 900; }
  .footer { position: relative; z-index: 1; margin-top: 20px; }
  .remarks { border: 1px solid #9ca3af; background: rgba(255,255,255,0.82); padding: 8px 10px; margin-bottom: 16px; }
  .remarks-line { height: 20px; border-bottom: 1px dashed #d1d5db; }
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
            <p class="sub">Bike Oil Change Service History Form</p>
            <p class="note">Official Maintenance Log &bull; Mileage Interval &amp; Next Service Audit</p>
          </div>
        </div>
        <div class="doc-box">
          <div class="doc-row"><span class="doc-k">Form Ref</span><span class="doc-v mono">${escapeHtml(docRef)}</span></div>
          <div class="doc-row"><span class="doc-k">Year</span><span class="doc-v mono">${selectedYear}</span></div>
          <div class="doc-row"><span class="doc-k">Issued</span><span class="doc-v mono">${escapeHtml(generatedDate)}</span></div>
        </div>
      </div>

      <div class="section-head">Section 1 &mdash; Vehicle &amp; Oil Service Particulars</div>
      <div class="meta-grid">
        <div class="meta-cell">
          <div class="meta-label">Bike / Plate Number</div>
          <div class="meta-value mono" style="font-size:15px;font-weight:900;">#${escapeHtml(bikeNo)}</div>
        </div>
        <div class="meta-cell">
          <div class="meta-label">Latest Change</div>
          <div class="meta-value" style="font-size:13px;font-weight:800;">${escapeHtml(summary.latestDate)}</div>
          ${summary.latestKm !== '-' ? `<div class="mono" style="font-size:9.5px;color:#6b7280;">${escapeHtml(summary.latestKm)}</div>` : ''}
        </div>
        <div class="meta-cell highlight">
          <div class="meta-label">Total Oil Changes (${selectedYear})</div>
          <div class="meta-value total mono">${rows.length} ${rows.length === 1 ? 'Record' : 'Records'}</div>
        </div>
        <div class="meta-cell">
          <div class="meta-label">On Time (&le; 3,000 KM)</div>
          <div class="meta-value mono" style="font-size:13px;font-weight:800;color:#147a37;">${summary.onTimeCount} ${summary.onTimeCount === 1 ? 'Time' : 'Times'}</div>
        </div>
        <div class="meta-cell">
          <div class="meta-label">Exceeded (&gt;3,000 - 4,000)</div>
          <div class="meta-value mono" style="font-size:13px;font-weight:800;color:${summary.exceeded3000To4000Count > 0 ? '#c2410c' : '#147a37'};">${summary.exceeded3000To4000Count} ${summary.exceeded3000To4000Count === 1 ? 'Time' : 'Times'}</div>
        </div>
        <div class="meta-cell">
          <div class="meta-label">Exceeded &gt; 4,000</div>
          <div class="meta-value mono" style="font-size:13px;font-weight:800;color:${summary.exceeded4000Count > 0 ? '#b91c1c' : '#147a37'};">${summary.exceeded4000Count} ${summary.exceeded4000Count === 1 ? 'Time' : 'Times'}</div>
        </div>
      </div>

      <div class="section-head">Section 2 &mdash; Oil Change Service Log (${rows.length} Entries)</div>
      <table>
        <thead>
          <tr>
            <th style="width:36px;text-align:center;">S/N</th>
            <th style="width:88px;">Date</th>
            <th style="width:76px;">Bike No.</th>
            <th style="width:86px;text-align:right;">Kilometer</th>
            <th style="width:98px;text-align:right;">Next Oil Change</th>
            <th style="width:98px;text-align:right;">KM Driven</th>
            <th>Remarks</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map((r, idx) => {
              const cls = r.kmDrivenNum > 3300 ? 'over-hi' : r.kmDrivenNum > 3000 ? 'over-md' : '';
              return `
            <tr class="${cls}">
              <td style="text-align:center;color:#6b7280;" class="mono">${String(idx + 1).padStart(2, '0')}</td>
              <td style="white-space:nowrap;">${escapeHtml(r.formattedDate)}</td>
              <td style="font-weight:700;white-space:nowrap;" class="mono">${escapeHtml(r.bikeNumber)}</td>
              <td style="text-align:right;white-space:nowrap;" class="mono">${escapeHtml(r.formattedKm)}</td>
              <td style="text-align:right;white-space:nowrap;" class="mono">${escapeHtml(r.formattedNextKm)}</td>
              <td style="text-align:right;white-space:nowrap;" class="mono ${r.kmDrivenNum > 3000 ? 'over-km' : ''}">${escapeHtml(r.kmDriven)}</td>
              <td>${escapeHtml(r.displayRemarks)}</td>
            </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
    <div class="footer">
      <div class="remarks">
        <div class="meta-label">Workshop / Fleet Manager Remarks</div>
        <div class="remarks-line"></div>
        <div class="remarks-line"></div>
      </div>
      <div class="sigs">
        <div class="sig-box"><div class="sig-title">Prepared By</div><div class="sig-sub">Service Desk &bull; Date: ________</div></div>
        <div class="sig-box"><div class="sig-title">Verified By</div><div class="sig-sub">Workshop Supervisor &bull; Date: ________</div></div>
        <div class="sig-box"><div class="sig-title">Approved By</div><div class="sig-sub">Operations Management &bull; Date: ________</div></div>
      </div>
      <div class="doc-end">
        <span>Advance Auto Motor Trading &bull; Official Oil History Record</span>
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
      link.download = `Advance_Auto_Oil_A4_Form_${cleanBike}_${selectedYear}.html`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onToast?.('Printable A4 Oil History form downloaded');
    } finally {
      setDownloadingHtml(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 bg-neutral-950/75 backdrop-blur-xs flex flex-col">
        <div className="bg-white border-b border-neutral-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4 text-[#1ea74d]" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-neutral-900">
                A4 Oil History Form Preview
              </h3>
              <p className="text-[11px] text-neutral-500">
                Advance Auto Motor Trading &bull; Bike #{bikeNo} &bull; A4 Portrait (210mm &times; 297mm)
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
              aria-label="Close A4 Oil History Preview"
              className="p-2 rounded-xl text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4 sm:p-8 bg-neutral-200/80">
          <OilA4FormSheet
            logoSrc={logoSrc}
            bikeNo={bikeNo}
            selectedYear={selectedYear}
            rows={rows}
          />
        </div>
      </div>

      {createPortal(
        <div id="a4-performance-print-portal">
          <OilA4FormSheet
            logoSrc={logoSrc}
            bikeNo={bikeNo}
            selectedYear={selectedYear}
            rows={rows}
            isPrintPortal
          />
        </div>,
        document.body
      )}
    </>
  );
};
