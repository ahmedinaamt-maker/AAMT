import React, { useState, useEffect, useMemo } from 'react';
import { 
  Users, 
  Plus, 
  ShieldCheck, 
  Clock, 
  Search, 
  RefreshCw, 
  CheckCircle2, 
  ArrowRightLeft, 
  UserCheck, 
  X, 
  Check, 
  AlertCircle,
  FileText,
  Sliders,
  Send,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Wrench
} from 'lucide-react';
import { StaffMember } from '../../types';
import { 
  FirebaseStaffItem, 
  FirebaseShiftTimings,
  subscribeToFirebaseStaff, 
  fetchFirebaseStaff, 
  updateFirebaseStaffShift, 
  saveFirebaseStaffMember,
  subscribeToFirebaseShiftTimings,
  fetchFirebaseShiftTimings,
  saveFirebaseShiftTimings
} from '../../services/firebaseStaffService';

interface StaffManagementProps {
  staffList?: StaffMember[];
  onAddStaff?: (member: StaffMember) => void;
  onUpdateStatus?: (id: string, status: StaffMember['status']) => void;
}

type StaffViewTab = 'directory' | 'teams';

export const StaffManagement: React.FC<StaffManagementProps> = ({
  staffList = [],
  onAddStaff,
  onUpdateStatus,
}) => {
  // Primary view tabs: 'directory' and 'teams'
  const [activeTab, setActiveTab] = useState<StaffViewTab>('directory');

  // Firebase Realtime Database node "staff" state
  const [staffData, setStaffData] = useState<FirebaseStaffItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDesignation, setFilterDesignation] = useState('All');
  const [showAddModal, setShowAddModal] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Shift Timings & Rider Notes state (linked to RTDB node: shift_timings)
  const [shiftTimings, setShiftTimings] = useState<FirebaseShiftTimings>({
    shift_a_timing: '08:00 am - 06:00 pm',
    shift_b_timing: '03:00 am - 01:00 am',
    friday_prayer_note: 'We are closed during Friday prayer time.',
  });
  const [editShiftATiming, setEditShiftATiming] = useState('08:00 am - 06:00 pm');
  const [editShiftBTiming, setEditShiftBTiming] = useState('03:00 am - 01:00 am');
  const [editFridayPrayerNote, setEditFridayPrayerNote] = useState('We are closed during Friday prayer time.');
  const [showTimingsEditor, setShowTimingsEditor] = useState(true);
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
        setTimingsSaveSuccess(false);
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

  // Team Separation: Split in two parts (Team A and Team B)
  const teamAStaff = useMemo(() => {
    return staffData.filter((item) => {
      const matchTeam = item.team === 'Team A';
      if (!matchTeam) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        item.name.toLowerCase().includes(q) ||
        item.cleanName.toLowerCase().includes(q) ||
        item.designation.toLowerCase().includes(q) ||
        item.empCode.includes(q)
      );
    });
  }, [staffData, searchQuery]);

  const teamBStaff = useMemo(() => {
    return staffData.filter((item) => {
      const matchTeam = item.team === 'Team B';
      if (!matchTeam) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        item.name.toLowerCase().includes(q) ||
        item.cleanName.toLowerCase().includes(q) ||
        item.designation.toLowerCase().includes(q) ||
        item.empCode.includes(q)
      );
    });
  }, [staffData, searchQuery]);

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

  // Designation Badge Styling
  const getDesignationBadge = (role: string) => {
    const r = role.toLowerCase();
    if (r.includes('supervisor')) {
      return 'bg-blue-50 text-blue-700 border-blue-200/80';
    }
    if (r.includes('admin')) {
      return 'bg-purple-50 text-purple-700 border-purple-200/80';
    }
    if (r.includes('storekeeper')) {
      return 'bg-amber-50 text-amber-800 border-amber-200/80';
    }
    if (r.includes('cleaner')) {
      return 'bg-teal-50 text-teal-700 border-teal-200/80';
    }
    return 'bg-emerald-50 text-[#1ea74d] border-emerald-200/80';
  };

  return (
    <div className="space-y-6">
      {/* 1. Advance Auto Signature Green Header Card (Matching Appointment Desk) */}
      <div className="bg-gradient-to-r from-[#1ea74d] via-[#199443] to-[#147a37] border border-emerald-400/40 rounded-2xl p-5 shadow-lg shadow-emerald-950/15 text-white space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white shadow-inner shrink-0">
              <Users className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-md shadow-xs">
                  ADVANCE AUTO
                </span>
                <h2 className="text-xl font-bold text-white tracking-tight">Staff Management</h2>
              </div>
              <p className="text-xs text-emerald-100/90 mt-1">
                Workshop technician rosters, Shift A &amp; Shift B split allocation, and live Realtime Database roster
              </p>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2.5 bg-amber-400 hover:bg-amber-300 text-neutral-950 font-bold text-xs rounded-xl transition-all shadow-md shadow-black/10 flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Add Staff Member</span>
            </button>
          </div>
        </div>

        {/* 2. Primary Tabs Row: "Staff Directory" & "Teams" (Separated in two parts) */}
        <div className="pt-3 border-t border-emerald-400/30 flex items-center justify-start">
          <div className="flex items-center p-1 bg-emerald-950/60 backdrop-blur-xs rounded-xl border border-emerald-400/30 max-w-fit flex-wrap gap-1">
            {/* Staff Directory Button */}
            <button
              type="button"
              onClick={() => setActiveTab('directory')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'directory'
                  ? 'bg-amber-400 text-neutral-950 shadow-md'
                  : 'text-emerald-100 hover:text-white hover:bg-white/10'
              }`}
            >
              <Users className="w-3.5 h-3.5 stroke-[2.2]" />
              <span>Staff Directory</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full font-bold ${
                  activeTab === 'directory'
                    ? 'bg-neutral-950 text-amber-400'
                    : 'bg-emerald-900/80 text-emerald-200'
                }`}
              >
                {staffData.length}
              </span>
            </button>

            {/* Teams Button */}
            <button
              type="button"
              onClick={() => setActiveTab('teams')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'teams'
                  ? 'bg-amber-400 text-neutral-950 shadow-md'
                  : 'text-emerald-100 hover:text-white hover:bg-white/10'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 stroke-[2.2]" />
              <span>Teams</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full font-bold ${
                  activeTab === 'teams'
                    ? 'bg-neutral-950 text-amber-400'
                    : 'bg-emerald-900/80 text-emerald-200'
                }`}
              >
                Team A &amp; Team B
              </span>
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

        {activeTab === 'directory' && (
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
        )}
      </div>

      {/* ========================================================================= */}
      {/* DIRECTORY VIEW: Team Shift Timings + Special Rider Notes + Staff Roster   */}
      {/* ========================================================================= */}
      {activeTab === 'directory' && (
        <div className="space-y-6">
          
          {/* 1. Team's Shift Timings & Rider Special Notes Configuration Panel */}
          <div className="bg-white border border-neutral-200 rounded-3xl p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-100">
              <div className="flex items-center gap-2.5">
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

              <button
                type="button"
                onClick={() => setShowTimingsEditor(!showTimingsEditor)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  showTimingsEditor 
                    ? 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 border border-neutral-300' 
                    : 'bg-[#1ea74d] hover:bg-[#188a3f] text-white shadow-xs'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>{showTimingsEditor ? 'Hide Editor' : 'Edit Shift Timings & Notes'}</span>
                {showTimingsEditor ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Quick Overview Summary Chips (Always Visible) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Team A Timing chip */}
              <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-2xl p-3.5 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#1ea74d]" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d]">
                      Team A Shift Timing
                    </span>
                  </div>
                  <span className="text-sm font-black font-mono text-neutral-900 block mt-1">
                    {shiftTimings.shift_a_timing || '08:00 am - 06:00 pm'}
                  </span>
                  <span className="text-[10px] text-neutral-500 font-medium">Linked: shift_a_timing</span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white text-emerald-800 border border-emerald-200 font-bold shadow-2xs">
                  Shift A
                </span>
              </div>

              {/* Team B Timing chip */}
              <div className="bg-blue-50/60 border border-blue-200/80 rounded-2xl p-3.5 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-600" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-blue-700">
                      Team B Shift Timing
                    </span>
                  </div>
                  <span className="text-sm font-black font-mono text-neutral-900 block mt-1">
                    {shiftTimings.shift_b_timing || '03:00 am - 01:00 am'}
                  </span>
                  <span className="text-[10px] text-neutral-500 font-medium">Linked: shift_b_timing</span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white text-blue-800 border border-blue-200 font-bold shadow-2xs">
                  Shift B
                </span>
              </div>

              {/* Special Rider Notice chip */}
              <div className="bg-amber-50/70 border border-amber-200/90 rounded-2xl p-3.5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black uppercase tracking-wider text-amber-800 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                      <span>Rider App Live Note</span>
                    </span>
                    <span className="text-[9px] font-mono text-amber-800 bg-white px-1.5 py-0.2 rounded border border-amber-200 font-bold shadow-2xs">
                      friday_prayer_note
                    </span>
                  </div>
                  <p className="text-xs font-bold text-neutral-900 mt-1 line-clamp-2 italic">
                    &ldquo;{shiftTimings.friday_prayer_note || 'We are closed during Friday prayer time.'}&rdquo;
                  </p>
                </div>
              </div>
            </div>

            {/* Editable Form (Linked to node shift_timings & shift_timings/friday_prayer_note) */}
            {showTimingsEditor && (
              <form onSubmit={handleSaveShiftTimings} className="pt-2 border-t border-neutral-100 space-y-4 animate-in fade-in duration-150">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Team A Timing Field */}
                  <div className="space-y-2 bg-emerald-50/30 p-4 rounded-2xl border border-emerald-200/70">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#1ea74d]" />
                        <span>Team A Shift Timing</span>
                      </label>
                    </div>

                    <input
                      type="text"
                      value={editShiftATiming}
                      onChange={(e) => setEditShiftATiming(e.target.value)}
                      placeholder="e.g. 08:00 am - 06:00 pm"
                      className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-xs font-mono font-bold text-neutral-900 focus:outline-none focus:border-[#1ea74d] shadow-2xs"
                    />

                    {/* Presets */}
                    <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                      <span className="text-[10px] text-neutral-400 font-semibold">Presets:</span>
                      {['08:00 am - 06:00 pm', '08:00 am - 04:30 pm', '07:30 am - 05:30 pm'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setEditShiftATiming(preset)}
                          className="text-[10px] bg-white hover:bg-emerald-50 px-2 py-0.5 rounded-md border border-neutral-200 text-neutral-700 font-mono hover:text-[#1ea74d] cursor-pointer transition-colors"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Team B Timing Field */}
                  <div className="space-y-2 bg-blue-50/30 p-4 rounded-2xl border border-blue-200/70">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                        <span>Team B Shift Timing</span>
                      </label>
                    </div>

                    <input
                      type="text"
                      value={editShiftBTiming}
                      onChange={(e) => setEditShiftBTiming(e.target.value)}
                      placeholder="e.g. 03:00 am - 01:00 am"
                      className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-xs font-mono font-bold text-neutral-900 focus:outline-none focus:border-blue-600 shadow-2xs"
                    />

                    {/* Presets */}
                    <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                      <span className="text-[10px] text-neutral-400 font-semibold">Presets:</span>
                      {['03:00 am - 01:00 am', '03:00 pm - 01:00 am', '02:00 pm - 11:30 pm'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setEditShiftBTiming(preset)}
                          className="text-[10px] bg-white hover:bg-blue-50 px-2 py-0.5 rounded-md border border-neutral-200 text-neutral-700 font-mono hover:text-blue-700 cursor-pointer transition-colors"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Special Notes for Riders Field (Linked to node shift_timings/friday_prayer_note) */}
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

                  {/* Preset Quick Chips */}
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

                  {/* Live Mobile Rider Preview */}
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

                {/* Form Action Buttons */}
                <div className="flex items-center justify-end gap-3 pt-2">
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
            )}
          </div>

          {/* 2. Staff Member Cards Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
                <span>All Enrolled Staff Members</span>
                <span className="text-xs font-medium text-neutral-400">({filteredDirectory.length} Total)</span>
              </h3>
              <span className="text-xs text-neutral-500 font-medium">
                Live Roster from <strong>Realtime Database</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredDirectory.map((member) => (
                <div
                  key={member.key}
                  className="bg-white border border-neutral-200 hover:border-emerald-300 rounded-2xl p-4 shadow-2xs transition-all hover:shadow-xs space-y-3 flex flex-col justify-between"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                          member.team === 'Team A' 
                            ? 'bg-emerald-50 border border-emerald-200 text-[#1ea74d]' 
                            : 'bg-blue-50 border border-blue-200 text-blue-700'
                        }`}>
                          <Wrench className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-neutral-900">{member.name}</h4>
                          <span className="text-xs text-neutral-500 block mt-0.5">{member.designation}</span>
                        </div>
                      </div>

                      <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                        member.team === 'Team A'
                          ? 'bg-emerald-100 text-[#1ea74d]'
                          : 'bg-blue-100 text-blue-700'
                      }`}>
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
                      <div className="flex items-center justify-between text-neutral-600">
                        <span>Weekly Day Off:</span>
                        <strong className="font-semibold text-neutral-900">{member.weeklyOff}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-neutral-100 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-neutral-400">
                      Status: On Duty
                    </span>

                    <button
                      type="button"
                      onClick={() => handleToggleTeam(member)}
                      className="text-xs font-bold text-[#1ea74d] hover:text-[#188a3f] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3 h-3" />
                      <span>Switch to {member.team === 'Team A' ? 'Team B' : 'Team A'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SCREEN SEPARATED IN TWO PARTS: ONE HALF FOR TEAM A & OTHER HALF FOR TEAM B */}
      {/* ========================================================================= */}
      {activeTab === 'teams' && (
        <div className="space-y-4">
          {/* Special Rider Note Announcement Bar across Teams View */}
          {shiftTimings.friday_prayer_note && (
            <div className="bg-amber-50 border border-amber-200/90 rounded-2xl p-3.5 flex items-center justify-between gap-3 text-xs shadow-2xs">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-4 h-4 text-amber-700" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 block">
                    Rider App Special Note
                  </span>
                  <p className="font-semibold text-neutral-800 mt-0.5">
                    &ldquo;{shiftTimings.friday_prayer_note}&rdquo;
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('directory');
                  setShowTimingsEditor(true);
                }}
                className="px-3 py-1 bg-white hover:bg-amber-100/60 text-amber-900 border border-amber-300 rounded-xl font-bold text-[11px] shrink-0 transition-colors cursor-pointer"
              >
                Configure Timings &amp; Notes
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* ======================= HALF 1: TEAM A ======================= */}
            <div className="space-y-4">
              {/* Team A Header Banner */}
              <div className="bg-gradient-to-br from-emerald-50 via-white to-emerald-50/40 border border-emerald-200/90 rounded-2xl p-4 sm:p-5 shadow-xs flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-black uppercase tracking-wider bg-[#1ea74d] text-white shadow-2xs">
                      TEAM A
                    </span>
                    <span className="text-xs font-bold text-neutral-700">
                      Shift A Schedule
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <Clock className="w-3.5 h-3.5 text-[#1ea74d]" />
                    <span className="text-xs font-black font-mono text-[#1ea74d]">
                      {shiftTimings.shift_a_timing || '08:00 am - 06:00 pm'}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-500 font-medium">
                    Morning Workshop Intake &amp; Bay Maintenance
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <span className="text-2xl font-black font-mono text-[#1ea74d] block">
                    {teamAStaff.length}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block -mt-0.5">
                    Members
                  </span>
                </div>
              </div>

              {/* Team A Staff List */}
              {teamAStaff.length === 0 ? (
                <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-2 shadow-2xs">
                  <Users className="w-6 h-6 text-neutral-300 mx-auto" />
                  <p className="text-xs font-semibold text-neutral-500">No staff members in Team A matching query.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {teamAStaff.map((member) => (
                    <div
                      key={member.key}
                      className="bg-white border border-neutral-200 hover:border-emerald-300 rounded-2xl p-4 shadow-2xs transition-all hover:shadow-xs flex flex-col justify-between gap-3 group"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-[#1ea74d] font-bold text-sm shrink-0">
                            <Wrench className="w-4 h-4 text-[#1ea74d]" />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-neutral-900 group-hover:text-[#1ea74d] transition-colors">
                              {member.name}
                            </h4>
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${getDesignationBadge(member.designation)}`}>
                                {member.designation}
                              </span>
                              <span className="text-[10px] font-medium text-neutral-400 flex items-center gap-1 font-mono">
                                <Clock className="w-3 h-3" />
                                <span>{shiftTimings.shift_a_timing || member.shift}</span>
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Weekly Off Badge */}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          member.weeklyOff !== 'None' 
                            ? 'bg-neutral-100 text-neutral-700 border-neutral-200' 
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}>
                          Off: {member.weeklyOff}
                        </span>
                      </div>

                      {/* Footer Row: Details & Transfer to Team B */}
                      <div className="pt-2 border-t border-neutral-100 flex items-center justify-between gap-2 text-xs">
                        <span className="text-[11px] text-neutral-400 font-medium">
                          Workshop Bay Deployment
                        </span>

                        <button
                          type="button"
                          onClick={() => handleToggleTeam(member)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-600 hover:text-blue-700 bg-neutral-50 hover:bg-blue-50 px-2.5 py-1 rounded-lg border border-neutral-200 hover:border-blue-200 transition-colors cursor-pointer active:scale-95"
                          title="Reassign this member to Team B"
                        >
                          <ArrowRightLeft className="w-3 h-3" />
                          <span>Move to Team B</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ======================= HALF 2: TEAM B ======================= */}
            <div className="space-y-4">
              {/* Team B Header Banner */}
              <div className="bg-gradient-to-br from-blue-50/70 via-white to-blue-50/30 border border-blue-200/90 rounded-2xl p-4 sm:p-5 shadow-xs flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-black uppercase tracking-wider bg-blue-600 text-white shadow-2xs">
                      TEAM B
                    </span>
                    <span className="text-xs font-bold text-neutral-700">
                      Shift B Schedule
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <Clock className="w-3.5 h-3.5 text-blue-600" />
                    <span className="text-xs font-black font-mono text-blue-700">
                      {shiftTimings.shift_b_timing || '03:00 am - 01:00 am'}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-500 font-medium">
                    Evening Quick Turnaround &amp; Bay Operations
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <span className="text-2xl font-black font-mono text-blue-700 block">
                    {teamBStaff.length}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block -mt-0.5">
                    Members
                  </span>
                </div>
              </div>

              {/* Team B Staff List */}
              {teamBStaff.length === 0 ? (
                <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-2 shadow-2xs">
                  <Users className="w-6 h-6 text-neutral-300 mx-auto" />
                  <p className="text-xs font-semibold text-neutral-500">No staff members in Team B matching query.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {teamBStaff.map((member) => (
                    <div
                      key={member.key}
                      className="bg-white border border-neutral-200 hover:border-blue-300 rounded-2xl p-4 shadow-2xs transition-all hover:shadow-xs flex flex-col justify-between gap-3 group"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200/70 flex items-center justify-center text-blue-700 font-bold text-sm shrink-0">
                            <Wrench className="w-4 h-4 text-blue-600" />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-neutral-900 group-hover:text-blue-700 transition-colors">
                              {member.name}
                            </h4>
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${getDesignationBadge(member.designation)}`}>
                                {member.designation}
                              </span>
                              <span className="text-[10px] font-medium text-neutral-400 flex items-center gap-1 font-mono">
                                <Clock className="w-3 h-3" />
                                <span>{shiftTimings.shift_b_timing || member.shift}</span>
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Weekly Off Badge */}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          member.weeklyOff !== 'None' 
                            ? 'bg-neutral-100 text-neutral-700 border-neutral-200' 
                            : 'bg-blue-50 text-blue-800 border-blue-200'
                        }`}>
                          Off: {member.weeklyOff}
                        </span>
                      </div>

                      {/* Footer Row: Details & Transfer to Team A */}
                      <div className="pt-2 border-t border-neutral-100 flex items-center justify-between gap-2 text-xs">
                        <span className="text-[11px] text-neutral-400 font-medium">
                          Workshop Bay Deployment
                        </span>

                        <button
                          type="button"
                          onClick={() => handleToggleTeam(member)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-600 hover:text-[#1ea74d] bg-neutral-50 hover:bg-emerald-50 px-2.5 py-1 rounded-lg border border-neutral-200 hover:border-emerald-200 transition-colors cursor-pointer active:scale-95"
                          title="Reassign this member to Team A"
                        >
                          <ArrowRightLeft className="w-3 h-3" />
                          <span>Move to Team A</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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
                    <option value="None">None</option>
                    <option value="Friday">Friday</option>
                    <option value="Saturday">Saturday</option>
                    <option value="Thursday">Thursday</option>
                    <option value="Sunday">Sunday</option>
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
    </div>
  );
};
