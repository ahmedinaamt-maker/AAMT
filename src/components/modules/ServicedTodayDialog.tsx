import React from 'react';
import { CheckCircle2, Clock, Calendar, X, Loader2, AlertCircle, Bike } from 'lucide-react';
import {
  TodayServicedStats,
  formatQatarTimeFromMillis,
  formatTurnaroundDuration,
  getQatarDateKey,
} from '../../services/dashboardStatsManager';

interface ServicedTodayDialogProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  stats: TodayServicedStats | null;
  onClose: () => void;
}

export const ServicedTodayDialog: React.FC<ServicedTodayDialogProps> = ({
  open,
  loading,
  error,
  stats,
  onClose,
}) => {
  if (!open) return null;

  const qatarToday = stats?.date || getQatarDateKey();
  const completedCount = stats?.completedCount ?? 0;
  const bikes = stats?.bikesReadyToday ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-6 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-2xl w-full max-h-[88vh] shadow-2xl flex flex-col overflow-hidden border border-emerald-200/90 animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#f0fdf4] px-5 py-4 sm:px-6 sm:py-5 text-neutral-900 flex items-center justify-between border-b border-emerald-200 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#166534] flex items-center justify-center text-white shadow-xs shrink-0">
              <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-black tracking-wide text-[#166534]">
                  SERVICED TODAY
                </h3>
                {!loading && !error && (
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-[#166534] border border-emerald-300 font-mono">
                    {completedCount} {completedCount === 1 ? 'Bike' : 'Bikes'}
                  </span>
                )}
              </div>
              <p className="text-xs text-neutral-600 mt-0.5 flex items-center gap-1.5 font-mono">
                <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                <span>Qatar Date (UTC+3): {qatarToday}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-200 flex items-center justify-center text-neutral-600 hover:text-neutral-900 transition-colors cursor-pointer shrink-0"
            title="Close popup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 bg-neutral-50/50">
          {loading ? (
            <div className="py-14 flex flex-col items-center justify-center gap-3 text-neutral-500">
              <Loader2 className="w-8 h-8 animate-spin text-[#1ea74d]" />
              <p className="text-xs font-semibold">Loading today&apos;s serviced bikes...</p>
            </div>
          ) : error ? (
            <div className="py-10 px-4 text-center max-w-md mx-auto space-y-3">
              <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-600">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-neutral-900">Unable to load today&apos;s stats</h4>
              <p className="text-xs text-neutral-500 leading-relaxed">{error}</p>
            </div>
          ) : completedCount === 0 && bikes.length === 0 ? (
            <div className="py-12 px-4 text-center max-w-md mx-auto space-y-3">
              <div className="w-16 h-16 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto text-emerald-600">
                <Bike className="w-8 h-8" />
              </div>
              <h4 className="text-lg font-black text-neutral-900">0 bikes serviced today</h4>
              <p className="text-xs text-neutral-500 leading-relaxed">
                No bikes have been marked ready for pickup on {qatarToday} (Qatar Standard Time, UTC+3).
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="bg-white border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-4 shadow-2xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
                    Total Marked Ready Today
                  </span>
                  <span className="text-2xl font-black text-neutral-900 tabular-nums">
                    {completedCount} {completedCount === 1 ? 'Bike' : 'Bikes'}
                  </span>
                </div>
                {stats && stats.completedCount > 0 && (
                  <div className="text-right">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
                      Today&apos;s Avg Turnaround
                    </span>
                    <span className="text-lg font-black text-[#166534] tabular-nums">
                      {formatTurnaroundDuration(
                        Math.round(stats.totalTurnaroundMs / stats.completedCount / 60000),
                        stats.completedCount
                      )}
                    </span>
                  </div>
                )}
              </div>

              {/* Sorted List of Bikes Ready Today */}
              <div className="bg-white border border-neutral-200/90 rounded-2xl divide-y divide-neutral-100 overflow-hidden shadow-2xs">
                {bikes.map((entry, idx) => {
                  const turnaroundMins =
                    entry.readyAtMillis > 0 && entry.enteredAtMillis > 0
                      ? Math.max(
                          0,
                          Math.round((entry.readyAtMillis - entry.enteredAtMillis) / 60000)
                        )
                      : null;

                  return (
                    <div
                      key={`${entry.bikeNumber}-${entry.readyAtMillis}-${idx}`}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-neutral-50/70 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-200 text-[#166534] text-[11px] font-black font-mono flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-black text-neutral-900 tracking-tight">
                            #{entry.bikeNumber}
                          </div>
                          <div className="text-[11px] font-mono text-neutral-500 flex items-center gap-2 flex-wrap mt-0.5">
                            <span>Arrived: {formatQatarTimeFromMillis(entry.enteredAtMillis)}</span>
                            <span className="text-neutral-300">&bull;</span>
                            <span className="text-[#166534] font-semibold">
                              Ready: {formatQatarTimeFromMillis(entry.readyAtMillis)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {turnaroundMins !== null && (
                        <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-bold font-mono shrink-0">
                          <Clock className="w-3 h-3" />
                          <span>
                            {turnaroundMins < 60
                              ? `${turnaroundMins}m`
                              : `${Math.floor(turnaroundMins / 60)}h ${turnaroundMins % 60}m`}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-neutral-100 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
