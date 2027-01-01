import React, { useState, useEffect, useMemo } from 'react';
import { 
  Users, 
  Plus, 
  Clock, 
  Search, 
  RefreshCw, 
  CheckCircle2, 
  ArrowRightLeft, 
  UserCheck, 
  X, 
  Check, 
  AlertCircle,
  Sliders,
  Wrench,
  ChevronDown,
  Trash2,
  AlertTriangle
} from 'lucide-react';
import { StaffMember } from '../../types';
import { 
  FirebaseStaffItem, 
  FirebaseShiftTimings,
  subscribeToFirebaseStaff, 
  fetchFirebaseStaff, 
  updateFirebaseStaffShift, 
  updateFirebaseStaffWeeklyOff,
  saveFirebaseStaffMember,
  deleteFirebaseStaffMember,
  subscribeToFirebaseShiftTimings,
  fetchFirebaseShiftTimings,
  saveFirebaseShiftTimings
} from '../../services/firebaseStaffService';

const WEEKLY_OFF_OPTIONS = [
  'None',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

interface StaffManagementProps {
  staffList?: StaffMember[];
  onAddStaff?: (member: StaffMember) => void;
  onUpdateStatus?: (id: string, status: StaffMember['status']) => void;
}

export const StaffManagement: React.FC<StaffManagementProps> = ({
  staffList = [],
  onAddStaff,
  onUpdateStatus,
}) => {
  // Firebase Realtime Database node "staff" state
  const [staffData, setStaffData] = useState<FirebaseStaffItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDesignation, setFilterDesignation] = useState('All');
  const [showAddModal, setShowAddModal] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [savingWeeklyOffKey, setSavingWeeklyOffKey] = useState<string | null>(null);
  const [staffToDelete, setStaffToDelete] = useState<FirebaseStaffItem | null>(null);
  const [deletingStaffKey, setDeletingStaffKey] = useState<string | null>(null);

  // Shift Timings & Rider Notes state (linked to RTDB node: shift_timings)
  const [shiftTimings, setShiftTimings] = useState<FirebaseShiftTimings>({
    shift_a_timing: '08:00 am - 06:00 pm',
    shift_b_timing: '03:00 am - 01:00 am',
    friday_prayer_note: 'We are closed during Friday prayer time.',
  });
  const [editShiftATiming, setEditShiftATiming] = useState('08:00 am - 06:00 pm');
  const [editShiftBTiming, setEditShiftBTiming] = useState('03:00 am - 01:00 am');
  const [editFridayPrayerNote, setEditFridayPrayerNote] = useState('We are closed during Friday prayer time.');
  const [showTimingsEditor, setShowTimingsEditor] = useState(false);
  const [savingTimings, setSavingTimings] = useState(false);
  const [timingsSaveSuccess, setTimingsSaveSuccess] = useState(false);

  // Add Staff Form state
  const [formName, setFormName] = useState('');
  const [formDesignation, setFormDesignation] = useState('Mechanic');
  const [formShift, setFormShift] = useState<'Shift A' | 'Shift B'>('Shift A');
  const [formWeeklyOff, setFormWeeklyOff] = useState('Friday');
  const [formPhone, setFormPhone] = useState('');
  const [formSubmitting, setFormSubmitting] = useState(false);

  // Live subscription to Firebase RTDB node "staff"
  useEffect(() => {
    setLoading(true);
    const unsubscribe = subscribeToFirebaseStaff(
      (items) => {
        setStaffData(items);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('Staff RTDB sync error:', err);
        setError('Realtime Database connection notice: Could not load staff node.');
        setLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, []);

  // Live subscription to Firebase RTDB node "shift_timings"
  useEffect(() => {
    const unsubscribe = subscribeToFirebaseShiftTimings((data) => {
      if (data) {
        setShiftTimings(data);
        setEditShiftATiming(data.shift_a_timing || '08:00 am - 06:00 pm');
        setEditShiftBTiming(data.shift_b_timing || '03:00 am - 01:00 am');
        setEditFridayPrayerNote(data.friday_prayer_note || 'We are closed during Friday prayer time.');
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const loadStaffManual = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchFirebaseStaff();
      if (res.success) {
        setStaffData(res.staff);
      } else {
        setError(res.error || 'Failed to load staff list');
      }
    } catch (err: any) {
      setError(err?.message || 'Error communicating with RTDB');
    } finally {
      setLoading(false);
    }
  };

  // Reassign staff member between Team A (Shift A) and Team B (Shift B)
  const handleToggleTeam = async (member: FirebaseStaffItem) => {
    const targetShift = member.team === 'Team A' ? 'Shift B' : 'Shift A';
    const targetTeam = targetShift === 'Shift A' ? 'Team A' : 'Team B';

    // Optimistic UI update
    setStaffData((prev) =>
      prev.map((item) =>
        item.key === member.key
          ? {
              ...item,
              shift: targetShift,
              team: targetTeam,
            }
          : item
      )
    );

    setActionNotice(`${member.cleanName} moved to ${targetTeam}`);
    setTimeout(() => setActionNotice(null), 3000);

    try {
      await updateFirebaseStaffShift(member.key, targetShift);
    } catch (err) {
      console.error('Failed to update team shift in RTDB:', err);
      loadStaffManual();
    }
  };

  // Update staff member weekly day off in RTDB
  const handleUpdateWeeklyOff = async (member: FirebaseStaffItem, newWeeklyOff: string) => {
    const normalized = newWeeklyOff || 'None';
    if (normalized === member.weeklyOff) return;

    const previousWeeklyOff = member.weeklyOff;
    setSavingWeeklyOffKey(member.key);

    // Optimistic UI update
    setStaffData((prev) =>
      prev.map((item) =>
        item.key === member.key
          ? {
              ...item,
              weeklyOff: normalized,
            }
          : item
      )
    );

    try {
      await updateFirebaseStaffWeeklyOff(member.key, normalized);
      setActionNotice(
        normalized === 'None'
          ? `Cleared weekly day off for ${member.cleanName}`
          : `Weekly day off for ${member.cleanName} set to ${normalized}`
      );
      setTimeout(() => setActionNotice(null), 3000);
    } catch (err) {
      console.error('Failed to update weekly day off in RTDB:', err);
      setStaffData((prev) =>
        prev.map((item) =>
          item.key === member.key
            ? {
                ...item,
                weeklyOff: previousWeeklyOff,
              }
            : item
        )
      );
      setError('Failed to save weekly day off. Please try again.');
    } finally {
      setSavingWeeklyOffKey((prev) => (prev === member.key ? null : prev));
    }
  };

  // Save Shift Timings & Special Rider Notes to RTDB node "shift_timings"
  const handleSaveShiftTimings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSavingTimings(true);
    try {
      await saveFirebaseShiftTimings({
        shift_a_timing: editShiftATiming,
        shift_b_timing: editShiftBTiming,
        friday_prayer_note: editFridayPrayerNote,
      });

      setTimingsSaveSuccess(true);
      setActionNotice('Shift timings and rider notes saved to RTDB node "shift_timings"');
      setTimeout(() => {
        setShowTimingsEditor(false);
        setTimingsSaveSuccess(false);
      }, 750);
      setTimeout(() => {
        setActionNotice(null);
      }, 3500);
    } catch (err) {
      console.error('Failed to save shift timings to RTDB:', err);
    } finally {
      setSavingTimings(false);
    }
  };

  // Add new staff to RTDB
  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;

    setFormSubmitting(true);
    try {
      const exactName = formName.trim();

      await saveFirebaseStaffMember({
        name: exactName,
        designation: formDesignation,
        shift: formShift,
        weeklyOff: formWeeklyOff,
        phone: formPhone.trim(),
      });

      setShowAddModal(false);
      setFormName('');
      setFormPhone('');
      setActionNotice(`Added ${exactName} to ${formShift === 'Shift A' ? 'Team A' : 'Team B'}`);
      setTimeout(() => setActionNotice(null), 3500);
    } catch (err) {
      console.error('Failed to register staff member:', err);
    } finally {
      setFormSubmitting(false);
    }
  };

  // Permanently delete a staff member from RTDB
  const handleConfirmDeleteStaff = async () => {
    if (!staffToDelete) return;
    const member = staffToDelete;
    setDeletingStaffKey(member.key);

    try {
      await deleteFirebaseStaffMember(member.key);
      setStaffData((prev) => prev.filter((item) => item.key !== member.key));
      setStaffToDelete(null);
      setActionNotice(`Permanently deleted ${member.cleanName} from staff roster`);
      setTimeout(() => setActionNotice(null), 3500);
    } catch (err) {
      console.error('Failed to delete staff member from RTDB:', err);
      setError('Failed to delete staff member. Please try again.');
      setStaffToDelete(null);
      loadStaffManual();
    } finally {
      setDeletingStaffKey(null);
    }
  };

  // Overall Directory filter
  const filteredDirectory = useMemo(() => {
    return staffData.filter((item) => {
      const matchRole = filterDesignation === 'All' || item.designation.toLowerCase() === filterDesignation.toLowerCase();
      if (!matchRole) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        item.name.toLowerCase().includes(q) ||
        item.cleanName.toLowerCase().includes(q) ||
        item.designation.toLowerCase().includes(q) ||
        item.shift.toLowerCase().includes(q) ||
        item.empCode.includes(q)
      );
    });
  }, [staffData, searchQuery, filterDesignation]);

  const teamAStaff = useMemo(
    () => filteredDirectory.filter((item) => item.team === 'Team A'),
    [filteredDirectory]
  );

  const teamBStaff = useMemo(
    () => filteredDirectory.filter((item) => item.team === 'Team B'),
    [filteredDirectory]
  );

  const renderStaffCard = (member: FirebaseStaffItem) => (
    <div
      key={member.key}
      className={`bg-white border border-neutral-200 ${
        member.team === 'Team A' ? 'hover:border-[#cbbdb0]' : 'hover:border-[#a9bdd4]'
      } rounded-2xl p-4 shadow-2xs transition-all hover:shadow-xs space-y-3 flex flex-col justify-between`}
    >
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                member.team === 'Team A'
                  ? 'bg-[#f4f1ee] border border-[#ddd4cb] text-[#5c4d3e]'
                  : 'bg-[#eef3f8] border border-[#ccdae8] text-[#355070]'
              }`}
            >
              <Wrench className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-neutral-900">{member.name}</h4>
              <span className="text-xs text-neutral-500 block mt-0.5">{member.designation}</span>
            </div>
          </div>

          <span
            className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
              member.team === 'Team A'
                ? 'bg-[#efeae4] text-[#5c4d3e]'
                : 'bg-[#e6eef6] text-[#355070]'
            }`}
          >
            {member.team}
          </span>
        </div>

        <div className="bg-neutral-50 p-2.5 rounded-xl border border-neutral-100 text-xs space-y-1">
          <div className="flex items-center justify-between text-neutral-600">
            <span>Assigned Shift:</span>
            <strong className="font-semibold text-neutral-900">{member.shift}</strong>
          </div>
          <div className="flex items-center justify-between text-neutral-600">
            <span>Team Timing:</span>
            <strong className="font-mono text-neutral-800">
              {member.team === 'Team A' ? shiftTimings.shift_a_timing : shiftTimings.shift_b_timing}
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2 text-neutral-600 pt-0.5">
            <span>Weekly Day Off:</span>
            <div className="relative inline-flex items-center">
              <select
                aria-label={`Weekly day off for ${member.cleanName}`}
                value={WEEKLY_OFF_OPTIONS.includes(member.weeklyOff) ? member.weeklyOff : 'None'}
                disabled={savingWeeklyOffKey === member.key}
                onChange={(e) => handleUpdateWeeklyOff(member, e.target.value)}
                className={`appearance-none pr-6 pl-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer focus:outline-none ${
                  member.weeklyOff && member.weeklyOff !== 'None'
                    ? member.team === 'Team A'
                      ? 'bg-[#f4f1ee] border-[#d6cbc0] text-[#4f4236] hover:border-[#bfb1a3] focus:border-[#6b5b4b]'
                      : 'bg-[#eef3f8] border-[#c2d2e3] text-[#2e4766] hover:border-[#a3bad1] focus:border-[#3d5a80]'
                    : 'bg-white border-neutral-200 text-neutral-800 hover:border-neutral-300 focus:border-[#1ea74d]'
                } ${savingWeeklyOffKey === member.key ? 'opacity-60 cursor-wait' : ''}`}
              >
                {WEEKLY_OFF_OPTIONS.map((day) => (
                  <option key={day} value={day}>
                    {day === 'None' ? 'None (Add Day Off)' : day}
                  </option>
                ))}
              </select>
              {savingWeeklyOffKey === member.key ? (
                <RefreshCw className="w-3 h-3 text-[#1ea74d] animate-spin absolute right-1.5 pointer-events-none" />
              ) : (
                <ChevronDown className="w-3 h-3 text-neutral-400 absolute right-1.5 pointer-events-none" />
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="pt-2 border-t border-neutral-100 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setStaffToDelete(member)}
            disabled={deletingStaffKey === member.key}
            className="text-xs font-bold inline-flex items-center gap-1 px-2 py-1 -ml-1 rounded-lg text-rose-600 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-50"
            title={`Permanently delete ${member.cleanName}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete</span>
          </button>
          <span className="text-[11px] font-semibold text-neutral-400">On Duty</span>
        </div>

        <button
          type="button"
          onClick={() => handleToggleTeam(member)}
          className={`text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
            member.team === 'Team A'
              ? 'text-[#5c4d3e] hover:text-[#3f342a]'
              : 'text-[#355070] hover:text-[#243850]'
          }`}
        >
          <ArrowRightLeft className="w-3 h-3" />
          <span>Switch to {member.team === 'Team A' ? 'Team B' : 'Team A'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* 1. Advance Auto Signature Green Header Card (Matching Appointment Desk) */}
      <div className="bg-gradient-to-r from-[#1ea74d] via-[#199443] to-[#147a37] border border-emerald-400/40 rounded-2xl p-4 sm:p-5 shadow-lg shadow-emerald-950/15 text-white space-y-3 sm:space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white shadow-inner shrink-0">
              <Users className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-md shadow-xs">
                  ADVANCE AUTO
                </span>
                <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">Staff Management</h2>
              </div>
              <p className="text-xs text-emerald-100/90 mt-1">
                Workshop technician rosters, Shift A &amp; Shift B split allocation, and live Realtime Database roster
              </p>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <button
              onClick={() => setShowAddModal(true)}
              className="w-full sm:w-auto justify-center min-h-[44px] sm:min-h-0 px-4 py-2.5 bg-amber-400 hover:bg-amber-300 text-neutral-950 font-bold text-xs rounded-xl transition-all shadow-md shadow-black/10 flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Add Staff Member</span>
            </button>
          </div>
        </div>

        {/* 2. Staff Directory Tab Header & Edit Shift Timings Button */}
        <div className="pt-3 border-t border-emerald-400/30 flex items-center justify-start">
          <div className="flex items-center p-1 bg-emerald-950/60 backdrop-blur-xs rounded-xl border border-emerald-400/30 w-full sm:max-w-fit flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar gap-1">
            <div className="flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold bg-amber-400 text-neutral-950 shadow-md whitespace-nowrap shrink-0">
              <Users className="w-3.5 h-3.5 stroke-[2.2]" />
              <span>Staff Directory</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full font-bold bg-neutral-950 text-amber-400">
                {staffData.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowTimingsEditor(true)}
              className="flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold text-emerald-100 hover:text-white hover:bg-white/10 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sliders className="w-3.5 h-3.5 stroke-[2.2]" />
              <span>Edit Shift Timings</span>
            </button>
          </div>
        </div>
      </div>

      {/* Action Notification Toast */}
      {actionNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold px-4 py-2.5 rounded-xl flex items-center justify-between shadow-2xs animate-in fade-in slide-in-from-top-1 duration-150">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#1ea74d]" />
            <span>{actionNotice}</span>
          </div>
          <button onClick={() => setActionNotice(null)} className="text-emerald-600 hover:text-emerald-900 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* LEADING TEAMS BANNERS: TEAM A & TEAM B HERO SCHEDULE CARDS                */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-5">
        {/* Team A Hero Banner */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#5c5249] via-[#4a423b] to-[#3a332d] border border-[#73675c]/40 rounded-2xl p-4 sm:p-6 shadow-md shadow-stone-950/15 text-white flex items-center justify-between gap-3 sm:gap-4">
          <div className="pointer-events-none absolute -right-8 -top-10 w-36 h-36 rounded-full bg-white/6 blur-xs" />
          <div className="pointer-events-none absolute right-20 -bottom-12 w-28 h-28 rounded-full border border-white/10" />

          <div className="relative space-y-1.5 sm:space-y-2 min-w-0">
            <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
              <span className="px-2.5 sm:px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wider bg-white/95 text-[#4a423b] shadow-xs">
                TEAM A
              </span>
              <span className="text-xs sm:text-sm font-bold text-white/90 tracking-tight">Shift A Schedule</span>
            </div>

            <div className="inline-flex items-center gap-1.5 sm:gap-2 bg-black/25 border border-white/15 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl max-w-full">
              <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300/90 shrink-0" />
              <span className="text-xs sm:text-sm font-black font-mono text-white/95 tracking-tight truncate">
                {shiftTimings.shift_a_timing || '08:00 am - 06:00 pm'}
              </span>
            </div>

            <p className="text-[11px] sm:text-xs text-stone-200/85 font-medium">
              Morning Workshop Intake &amp; Bay Maintenance
            </p>
          </div>

          <div className="relative shrink-0 bg-white/10 backdrop-blur-xs border border-white/15 rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 text-center min-w-[74px] sm:min-w-[92px] shadow-inner">
            <span className="text-2xl sm:text-3xl font-black font-mono text-white leading-none block">
              {teamAStaff.length}
            </span>
            <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-widest text-stone-200/85 block mt-1 sm:mt-1.5">
              MEMBERS
            </span>
          </div>
        </div>

        {/* Team B Hero Banner */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#3d5a80] via-[#334c6e] to-[#283c57] border border-[#5b7ba3]/40 rounded-2xl p-4 sm:p-6 shadow-md shadow-slate-950/15 text-white flex items-center justify-between gap-3 sm:gap-4">
          <div className="pointer-events-none absolute -right-8 -top-10 w-36 h-36 rounded-full bg-white/6 blur-xs" />
          <div className="pointer-events-none absolute right-20 -bottom-12 w-28 h-28 rounded-full border border-white/10" />

          <div className="relative space-y-1.5 sm:space-y-2 min-w-0">
            <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
              <span className="px-2.5 sm:px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wider bg-white/95 text-[#2c4460] shadow-xs">
                TEAM B
              </span>
              <span className="text-xs sm:text-sm font-bold text-white/90 tracking-tight">Shift B Schedule</span>
            </div>

            <div className="inline-flex items-center gap-1.5 sm:gap-2 bg-black/25 border border-white/15 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl max-w-full">
              <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-200/90 shrink-0" />
              <span className="text-xs sm:text-sm font-black font-mono text-white/95 tracking-tight truncate">
                {shiftTimings.shift_b_timing || '03:00 am - 01:00 am'}
              </span>
            </div>

            <p className="text-[11px] sm:text-xs text-slate-200/85 font-medium">
              Evening Quick Turnaround &amp; Bay Operations
            </p>
          </div>

          <div className="relative shrink-0 bg-white/10 backdrop-blur-xs border border-white/15 rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 text-center min-w-[74px] sm:min-w-[92px] shadow-inner">
            <span className="text-2xl sm:text-3xl font-black font-mono text-white leading-none block">
              {teamBStaff.length}
            </span>
            <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-widest text-slate-200/85 block mt-1 sm:mt-1.5">
              MEMBERS
            </span>
          </div>
        </div>
      </div>

      {/* Filter / Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-neutral-200 shadow-2xs">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search staff by name, code, designation..."
            className="w-full pl-9 pr-8 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-[#1ea74d] transition-colors"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <span className="text-xs text-neutral-400 shrink-0 mr-1">Role:</span>
          {['All', 'Mechanic', 'Supervisor', 'Admin', 'Storekeeper', 'Cleaner'].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setFilterDesignation(r)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                filterDesignation === r
                  ? 'bg-[#1ea74d] text-white shadow-xs'
                  : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* DIRECTORY VIEW: Split Roster (Half Team A / Half Team B)                  */}
      {/* ========================================================================= */}
      <div className="space-y-6">
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 px-1">
              <h3 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
                <span>All Enrolled Staff Members</span>
                <span className="text-xs font-medium text-neutral-400">({filteredDirectory.length} Total)</span>
              </h3>
              <span className="text-[11px] sm:text-xs text-neutral-500 font-medium">
                Live Roster from <strong>Realtime Database</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* Half 1: Team A */}
              <div className="space-y-3">
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#f4f1ee] border border-[#ddd4cb]">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#5c5249]" />
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#4a423b]">
                      Team A Roster
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#5c5249] font-mono">
                    {teamAStaff.length} {teamAStaff.length === 1 ? 'Member' : 'Members'}
                  </span>
                </div>

                {teamAStaff.length === 0 ? (
                  <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-2 shadow-2xs">
                    <Users className="w-6 h-6 text-neutral-300 mx-auto" />
                    <p className="text-xs font-semibold text-neutral-500">
                      No staff members in Team A matching current filter.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">{teamAStaff.map(renderStaffCard)}</div>
                )}
              </div>

              {/* Half 2: Team B */}
              <div className="space-y-3">
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#eef3f8] border border-[#ccdae8]">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#3d5a80]" />
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#2c4460]">
                      Team B Roster
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#355070] font-mono">
                    {teamBStaff.length} {teamBStaff.length === 1 ? 'Member' : 'Members'}
                  </span>
                </div>

                {teamBStaff.length === 0 ? (
                  <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-2 shadow-2xs">
                    <Users className="w-6 h-6 text-neutral-300 mx-auto" />
                    <p className="text-xs font-semibold text-neutral-500">
                      No staff members in Team B matching current filter.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">{teamBStaff.map(renderStaffCard)}</div>
                )}
              </div>
            </div>
          </div>
      </div>

      {/* Add Staff Member Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-neutral-200 rounded-3xl max-w-md w-full p-6 shadow-2xl relative space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <button
              onClick={() => setShowAddModal(false)}
              className="absolute top-5 right-5 text-neutral-400 hover:text-neutral-700 p-1 rounded-full cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 pb-2 border-b border-neutral-100">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#1ea74d] flex items-center justify-center">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-neutral-900">Add Staff Member</h3>
                <p className="text-xs text-neutral-500">Enroll technician or staff member to the workshop roster</p>
              </div>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-neutral-700 font-bold mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. 316-MOHAMMAD AFTAB ALAM or Hamza Rguiguiche"
                  className="w-full px-3.5 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:outline-none focus:border-[#1ea74d]"
                />
                <span className="text-[10px] text-neutral-400 mt-1 block">
                  Must match the exact mechanic name in database for performance count.
                </span>
              </div>

              <div>
                <label className="block text-neutral-700 font-bold mb-1">Designation</label>
                <select
                  value={formDesignation}
                  onChange={(e) => setFormDesignation(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:outline-none focus:border-[#1ea74d]"
                >
                  <option value="Mechanic">Mechanic</option>
                  <option value="Supervisor">Supervisor</option>
                  <option value="Admin">Admin</option>
                  <option value="Storekeeper">Storekeeper</option>
                  <option value="Cleaner">Cleaner</option>
                  <option value="QC Inspector">QC Inspector</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-neutral-700 font-bold mb-1">Assigned Team / Shift</label>
                  <select
                    value={formShift}
                    onChange={(e) => setFormShift(e.target.value as 'Shift A' | 'Shift B')}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:outline-none focus:border-[#1ea74d]"
                  >
                    <option value="Shift A">Team A (Shift A)</option>
                    <option value="Shift B">Team B (Shift B)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-neutral-700 font-bold mb-1">Weekly Off</label>
                  <select
                    value={formWeeklyOff}
                    onChange={(e) => setFormWeeklyOff(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:outline-none focus:border-[#1ea74d]"
                  >
                    {WEEKLY_OFF_OPTIONS.map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-neutral-700 font-bold mb-1">Phone Number (Optional)</label>
                <input
                  type="text"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="e.g. +974 50..."
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:outline-none focus:border-[#1ea74d]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-neutral-600 hover:text-neutral-900 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2 bg-[#1ea74d] hover:bg-[#188a3f] text-white font-bold rounded-xl cursor-pointer shadow-xs transition-all active:scale-95 flex items-center gap-1.5"
                >
                  {formSubmitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Save to RTDB</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Shift Timings & Rider Special Notes Modal */}
      {showTimingsEditor && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-neutral-200 rounded-3xl max-w-2xl w-full p-6 shadow-2xl relative space-y-4 animate-in fade-in zoom-in-95 duration-150 my-8">
            <button
              type="button"
              onClick={() => {
                setEditShiftATiming(shiftTimings.shift_a_timing);
                setEditShiftBTiming(shiftTimings.shift_b_timing);
                setEditFridayPrayerNote(shiftTimings.friday_prayer_note);
                setShowTimingsEditor(false);
              }}
              className="absolute top-5 right-5 text-neutral-400 hover:text-neutral-700 p-1 rounded-full cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 pb-3 border-b border-neutral-100">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-[#1ea74d] flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <h3 className="text-base font-bold text-neutral-900">
                  Team Shift Timings &amp; Rider Special Notes
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Configure daily shift hours for Team A &amp; Team B, and broadcast special announcements visible in the Rider App
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveShiftTimings} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Team A Timing Field */}
                <div className="space-y-2 bg-[#f4f1ee]/70 p-4 rounded-2xl border border-[#ddd4cb]">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#5c5249]" />
                      <span>Team A Shift Timing</span>
                    </label>
                  </div>

                  <input
                    type="text"
                    value={editShiftATiming}
                    onChange={(e) => setEditShiftATiming(e.target.value)}
                    placeholder="e.g. 08:00 am - 06:00 pm"
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-xs font-mono font-bold text-neutral-900 focus:outline-none focus:border-[#5c5249] shadow-2xs"
                  />

                  <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                    <span className="text-[10px] text-neutral-400 font-semibold">Presets:</span>
                    {['08:00 am - 06:00 pm', '08:00 am - 04:30 pm', '07:30 am - 05:30 pm'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setEditShiftATiming(preset)}
                        className="text-[10px] bg-white hover:bg-[#efeae4] px-2 py-0.5 rounded-md border border-neutral-200 text-neutral-700 font-mono hover:text-[#4a423b] cursor-pointer transition-colors"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Team B Timing Field */}
                <div className="space-y-2 bg-[#eef3f8]/70 p-4 rounded-2xl border border-[#ccdae8]">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#3d5a80]" />
                      <span>Team B Shift Timing</span>
                    </label>
                  </div>

                  <input
                    type="text"
                    value={editShiftBTiming}
                    onChange={(e) => setEditShiftBTiming(e.target.value)}
                    placeholder="e.g. 03:00 am - 01:00 am"
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-xs font-mono font-bold text-neutral-900 focus:outline-none focus:border-[#3d5a80] shadow-2xs"
                  />

                  <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                    <span className="text-[10px] text-neutral-400 font-semibold">Presets:</span>
                    {['03:00 am - 01:00 am', '03:00 pm - 01:00 am', '02:00 pm - 11:30 pm'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setEditShiftBTiming(preset)}
                        className="text-[10px] bg-white hover:bg-[#e6eef6] px-2 py-0.5 rounded-md border border-neutral-200 text-neutral-700 font-mono hover:text-[#2c4460] cursor-pointer transition-colors"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Special Notes for Riders Field */}
              <div className="space-y-2.5 bg-amber-50/40 p-4 rounded-2xl border border-amber-200/90">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="text-xs font-bold text-neutral-900 flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-amber-600" />
                    <span>Special Notes for Riders</span>
                  </label>
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-100/80 px-2.5 py-0.5 rounded-full border border-amber-200">
                    Rider App Announcement Banner
                  </span>
                </div>

                <p className="text-[11px] text-neutral-600">
                  This note is retrieved and displayed directly inside the mobile rider app during appointment booking and service intake (e.g. Friday congregational prayer hours, special workshop notices).
                </p>

                <textarea
                  rows={2}
                  value={editFridayPrayerNote}
                  onChange={(e) => setEditFridayPrayerNote(e.target.value)}
                  placeholder="e.g. We are closed during Friday prayer time."
                  className="w-full px-3.5 py-2.5 bg-white border border-neutral-300 rounded-xl text-xs text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-[#1ea74d] shadow-2xs font-medium"
                />

                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <span className="text-[10px] font-bold text-neutral-500">Quick Templates:</span>
                  {[
                    'We are closed during Friday prayer time.',
                    'Workshop closed during Friday prayer (11:30 AM - 01:00 PM).',
                    'Closed during Friday congregational prayer. Reopening at 01:30 PM.',
                    'Normal workshop operations active today.',
                  ].map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setEditFridayPrayerNote(tpl)}
                      className="text-[10px] bg-white hover:bg-amber-100/70 px-2.5 py-1 rounded-lg border border-amber-200 text-amber-900 font-medium cursor-pointer transition-colors shadow-2xs"
                    >
                      {tpl}
                    </button>
                  ))}
                </div>

                <div className="bg-emerald-950 text-white p-3.5 rounded-xl flex items-center gap-3 text-xs shadow-xs mt-2 border border-emerald-900">
                  <div className="w-8 h-8 rounded-lg bg-amber-400 text-neutral-950 flex items-center justify-center font-black text-sm shrink-0">
                    !
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider block">
                      Rider App Live Banner Preview:
                    </span>
                    <p className="text-xs font-semibold text-emerald-50 mt-0.5">
                      {editFridayPrayerNote || 'No special notice active.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => {
                    setEditShiftATiming(shiftTimings.shift_a_timing);
                    setEditShiftBTiming(shiftTimings.shift_b_timing);
                    setEditFridayPrayerNote(shiftTimings.friday_prayer_note);
                    setShowTimingsEditor(false);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-neutral-500 hover:text-neutral-800 cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={savingTimings}
                  className="px-6 py-2.5 bg-[#1ea74d] hover:bg-[#188a3f] active:bg-[#147a37] text-white font-bold text-xs sm:text-sm rounded-xl shadow-md shadow-emerald-950/20 transition-all active:scale-95 cursor-pointer flex items-center gap-2"
                >
                  {savingTimings ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Saving to RTDB...</span>
                    </>
                  ) : timingsSaveSuccess ? (
                    <>
                      <Check className="w-4 h-4 stroke-[3]" />
                      <span>Saved to shift_timings!</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 stroke-[2.5]" />
                      <span>Save Shift Timings &amp; Rider Notes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Permanent Delete Staff Confirmation Modal */}
      {staffToDelete && (
        <div className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-500 border border-rose-500/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div className="space-y-1 flex-1 min-w-0">
                <h3 className="text-base font-bold text-neutral-900 leading-snug">
                  Delete Staff Member?
                </h3>
                <p className="text-xs text-neutral-500">
                  This action permanently removes this record from the database and cannot be undone.
                </p>
              </div>
            </div>

            <div className="rounded-xl p-3.5 text-xs bg-rose-500/10 border border-rose-500/30 text-neutral-800 space-y-1">
              <p className="font-bold text-neutral-900 text-sm break-words">
                {staffToDelete.name}
              </p>
              <p className="text-neutral-500">
                {staffToDelete.designation} • {staffToDelete.team} ({staffToDelete.shift})
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={deletingStaffKey === staffToDelete.key}
                onClick={() => setStaffToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 cursor-pointer transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingStaffKey === staffToDelete.key}
                onClick={handleConfirmDeleteStaff}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer transition-all active:scale-95 shadow-xs inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {deletingStaffKey === staffToDelete.key ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Permanently</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
