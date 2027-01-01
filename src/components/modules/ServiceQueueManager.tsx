import React, { useState, useEffect, useMemo } from 'react';
import { 
  Layers, 
  Plus, 
  CheckCircle2, 
  Check, 
  Clock, 
  Calendar, 
  Bell, 
  X, 
  ArrowRight, 
  Trash2, 
  RefreshCw, 
  Volume2, 
  VolumeX, 
  Maximize2,
  Sparkles,
  CheckCheck,
  Loader2,
  Wrench,
  RotateCcw,
  AlertCircle
} from 'lucide-react';
import { signInAnonymously } from 'firebase/auth';
import { auth } from '../../lib/firebase';
import { ServiceQueueItem } from '../../types';
import { YouTubeTVPlaylist } from './YouTubeTVPlaylist';
import { WorkshopTvDisplay } from './WorkshopTvDisplay';
import { ServicedTodayDialog } from './ServicedTodayDialog';
import {
  ScreenTransitionId,
  TransitionPhase,
  pickRandomTransition,
  getTransitionClass,
} from '../../utils/screenTransitions';
import {
  subscribeToFirebaseAuth,
  getCurrentFirebaseAuthUser,
} from '../../services/firebaseAuthUserService';
import {
  DashboardStatsManager,
  TodayServicedStats,
} from '../../services/dashboardStatsManager';
import {
  subscribeToActiveQueue,
  fetchActiveQueue,
  addBikeToActiveQueue,
  removeBikeFromActiveQueue,
  updateBikeStatusInActiveQueue,
  updateBikeArrivalTimeInActiveQueue,
  FirebaseActiveQueueRecord,
  subscribeToInProgress,
  fetchInProgressQueue,
  addBikeToInProgress,
  removeBikeFromInProgress,
  FirebaseInProgressBikeRecord,
  subscribeToReadyForPickup,
  fetchReadyForPickup,
  addBikeToReadyForPickup,
  removeBikeFromReadyForPickup,
  clearAllReadyForPickup,
  FirebaseReadyBikeRecord,
  formatQueueDate,
  formatQueueTime,
  broadcastTvAnnouncement,
  appendVisitToBikeHistory,
} from '../../services/firebaseQueueService';

interface ServiceQueueManagerProps {
  queueItems?: ServiceQueueItem[];
  onAdvanceStage?: (itemId: string) => void;
  onAddJobCard?: (item: ServiceQueueItem) => void;
  onRequireLogin?: () => void;
}

export interface ReadyBikeItem {
  id: string;
  bikeNumber: string;
  arrivedTime: string;
  readyTime: string;
  arrivedTimestamp: number;
  readyTimestamp: number;
  jobCardId?: string;
  date?: string;
  status?: string;
  serviceStartTime?: string;
  serviceStartTimeMillis?: number;
}

export interface ActiveBikeItem {
  id: string;
  bikeNumber: string;
  arrivedTime: string;
  arrivedTimestamp: number;
  jobCardId?: string;
  status: 'Waiting' | 'In Service' | string;
  date?: string;
  notes?: string;
  queueOrder?: number;
}

export interface InServicingBikeItem {
  id: string;
  bikeNumber: string;
  arrivedTime: string;
  serviceStartTime: string;
  arrivedTimestamp: number;
  serviceStartTimestamp: number;
  jobCardId?: string;
  date?: string;
  status?: string;
  notes?: string;
  pushedBack?: boolean;
  silent?: boolean;
}

function sortActiveQueueItems(list: ActiveBikeItem[]): ActiveBikeItem[] {
  const sorted = [...list].sort((a, b) => {
    if (typeof a.queueOrder === 'number' && typeof b.queueOrder === 'number') {
      return a.queueOrder - b.queueOrder;
    }
    if (typeof a.queueOrder === 'number') return -1;
    if (typeof b.queueOrder === 'number') return 1;
    return a.arrivedTimestamp - b.arrivedTimestamp;
  });
  const seen = new Set<string>();
  return sorted.filter((item) => {
    if (seen.has(item.bikeNumber)) return false;
    seen.add(item.bikeNumber);
    return true;
  });
}

function extractTimeInputValue(item: ActiveBikeItem): string {
  const raw = String(item.arrivedTime || '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (match) {
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const meridiem = match[3]?.toUpperCase();
    if (meridiem === 'PM' && hours < 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
    if (!Number.isNaN(hours) && !Number.isNaN(minutes) && hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    }
  }
  const d = new Date(item.arrivedTimestamp || Date.now());
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function buildUpdatedArrivalTimestamp(
  item: ActiveBikeItem,
  hhmm: string
): { entryTimeMillis: number; arrivalTime: string; date: string } | null {
  const parts = hhmm.trim().match(/^(\d{2}):(\d{2})$/);
  if (!parts) return null;
  const hours = parseInt(parts[1], 10);
  const minutes = parseInt(parts[2], 10);
  if (Number.isNaN(hours) || Number.isNaN(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }

  let baseDate = new Date(item.arrivedTimestamp && !Number.isNaN(item.arrivedTimestamp) ? item.arrivedTimestamp : Date.now());
  if (item.date) {
    const parsedDayMs = Date.parse(item.date);
    if (!Number.isNaN(parsedDayMs)) {
      const parsedDay = new Date(parsedDayMs);
      baseDate = new Date(parsedDay.getFullYear(), parsedDay.getMonth(), parsedDay.getDate());
    }
  }
  baseDate.setHours(hours, minutes, 0, 0);

  return {
    entryTimeMillis: baseDate.getTime(),
    arrivalTime: formatQueueTime(baseDate),
    date: item.date || formatQueueDate(baseDate),
  };
}

export const ServiceQueueManager: React.FC<ServiceQueueManagerProps> = ({
  queueItems = [],
  onAdvanceStage,
  onAddJobCard,
  onRequireLogin,
}) => {
  // 1. Bike Number Input
  const [bikeNoInput, setBikeNoInput] = useState('');

  // 2. Serviced Today Popup State (Click-to-load on demand, 0 reads until tapped)
  const [showServicedTodayDialog, setShowServicedTodayDialog] = useState(false);
  const [servicedTodayStats, setServicedTodayStats] = useState<TodayServicedStats | null>(null);
  const [servicedTodayLoading, setServicedTodayLoading] = useState(false);
  const [servicedTodayError, setServicedTodayError] = useState<string | null>(null);
  const dialogSessionRef = React.useRef(0);

  // 3. 30-day average turnaround metrics state (daily cached via dashboard_stats_cache + rolling_30_days)
  const [avgTurnaround, setAvgTurnaround] = useState<string>('--');
  const [thirtyDayBikeCount, setThirtyDayBikeCount] = useState<number>(0);

  // 4. In Servicing Bikes (Live synchronized with Firestore collection "in_progress")
  const [inServicingBikes, setInServicingBikes] = useState<InServicingBikeItem[]>([]);

  // 5. Ready For Pickup Bikes (Live synchronized with Firestore collection "ready_for_pickup")
  const [readyBikes, setReadyBikes] = useState<ReadyBikeItem[]>([]);

  // 6. Active Service Queue (Live synchronized with Firestore collection "active_queue")
  const [activeQueue, setActiveQueue] = useState<ActiveBikeItem[]>([]);

  // Purge any stale legacy localStorage records so ghost bikes or mock counters never resurrect
  useEffect(() => {
    try {
      localStorage.removeItem('aat_sq_in_servicing');
      localStorage.removeItem('aat_sq_ready_bikes');
      localStorage.removeItem('aat_sq_active_queue');
      localStorage.removeItem('aat_sq_serviced_today');
      localStorage.removeItem('aat_sq_history');
    } catch {
      // ignore
    }
  }, []);

  // 7. Ready Bikes Modal / Overlay View
  const [showReadyModal, setShowReadyModal] = useState<boolean>(false);

  // 8. Notification & Sound State
  const [notifyingBikeNumber, setNotifyingBikeNumber] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // 8b. Delete Confirmation Modal State (for IN SERVICING and ACTIVE SERVICE QUEUE)
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{
    source: 'in_servicing' | 'active_queue';
    bikeId: string;
    bikeNumber: string;
  } | null>(null);
  const [isRemovingBike, setIsRemovingBike] = useState(false);

  // 9. YouTube TV Playlist & TV Display View Modes + 3D Flip Transition
  type DashboardFlipPhase =
    | 'idle'
    | 'out-to-yt'
    | 'in-to-yt'
    | 'out-to-queue'
    | 'in-to-queue'
    | 'out-to-tv'
    | 'in-to-tv'
    | 'out-from-tv'
    | 'in-from-tv';
  const [showYouTubePlaylist, setShowYouTubePlaylist] = useState(false);
  const [showTvDisplay, setShowTvDisplay] = useState(false);
  const [flipPhase, setFlipPhase] = useState<DashboardFlipPhase>('idle');
  const flipTimerRef = React.useRef<number | null>(null);
  const [queueTransition, setQueueTransition] = useState<ScreenTransitionId>('flip-y');
  const queueTransitionRef = React.useRef<ScreenTransitionId>('flip-y');
  const pickNextQueueTransition = () => {
    const next = pickRandomTransition(queueTransitionRef.current);
    queueTransitionRef.current = next;
    setQueueTransition(next);
  };

  useEffect(() => {
    document.body.dataset.tvMode = showTvDisplay ? 'true' : 'false';
    return () => {
      document.body.dataset.tvMode = 'false';
    };
  }, [showTvDisplay]);

  useEffect(() => {
    return () => {
      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
      }
    };
  }, []);

  const handleFlipToYoutube = () => {
    if (flipPhase !== 'idle' || showYouTubePlaylist) return;
    if (flipTimerRef.current !== null) window.clearTimeout(flipTimerRef.current);
    pickNextQueueTransition();
    setFlipPhase('out-to-yt');
    flipTimerRef.current = window.setTimeout(() => {
      setShowYouTubePlaylist(true);
      setFlipPhase('in-to-yt');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      flipTimerRef.current = window.setTimeout(() => {
        setFlipPhase('idle');
        flipTimerRef.current = null;
      }, 360);
    }, 210);
  };

  const handleFlipBackToQueue = () => {
    if (flipPhase !== 'idle' || !showYouTubePlaylist) return;
    if (flipTimerRef.current !== null) window.clearTimeout(flipTimerRef.current);
    pickNextQueueTransition();
    setFlipPhase('out-to-queue');
    flipTimerRef.current = window.setTimeout(() => {
      setShowYouTubePlaylist(false);
      setFlipPhase('in-to-queue');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      flipTimerRef.current = window.setTimeout(() => {
        setFlipPhase('idle');
        flipTimerRef.current = null;
      }, 360);
    }, 210);
  };

  const handleFlipToTvDisplay = () => {
    if (flipTimerRef.current !== null) window.clearTimeout(flipTimerRef.current);
    pickNextQueueTransition();
    setFlipPhase('out-to-tv');
    flipTimerRef.current = window.setTimeout(() => {
      setShowYouTubePlaylist(false);
      setShowTvDisplay(true);
      setFlipPhase('in-to-tv');
      window.scrollTo({ top: 0 });
      flipTimerRef.current = window.setTimeout(() => {
        setFlipPhase('idle');
        flipTimerRef.current = null;
      }, 360);
    }, 210);
  };

  const handleFlipExitTvDisplay = () => {
    if (flipTimerRef.current !== null) window.clearTimeout(flipTimerRef.current);
    pickNextQueueTransition();
    setFlipPhase('out-from-tv');
    flipTimerRef.current = window.setTimeout(() => {
      setShowTvDisplay(false);
      setFlipPhase('in-from-tv');
      window.scrollTo({ top: 0 });
      flipTimerRef.current = window.setTimeout(() => {
        setFlipPhase('idle');
        flipTimerRef.current = null;
      }, 360);
    }, 210);
  };

  // 10. Toast Feedback & Notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // 11. Cloud Firestore active_queue live sync state & Firebase Auth lifecycle
  const [firestoreConnected, setFirestoreConnected] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAddingBike, setIsAddingBike] = useState(false);
  const [authStatus, setAuthStatus] = useState<{ ready: boolean; uid: string | null }>(() => {
    const existing = getCurrentFirebaseAuthUser();
    return { ready: Boolean(existing), uid: existing?.uid || null };
  });
  const [firestoreSyncError, setFirestoreSyncError] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState(0);
  const attemptedAnonAuthRef = React.useRef(false);

  // Track Firebase Authentication hydration so Firestore listeners attach/re-attach with active auth
  useEffect(() => {
    const unsubAuth = subscribeToFirebaseAuth((fbUser) => {
      setAuthStatus({ ready: true, uid: fbUser?.uid || null });
      if (fbUser) {
        setFirestoreSyncError(null);
      }
    });
    return () => {
      unsubAuth();
    };
  }, []);

  const handleFirestoreSubscriptionError = React.useCallback((colName: string, err: any) => {
    console.warn(`Firestore subscription error on ${colName}:`, err);
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    const isPermissionError =
      code === 'permission-denied' || msg.toLowerCase().includes('permission');

    if (isPermissionError && !getCurrentFirebaseAuthUser() && !attemptedAnonAuthRef.current) {
      attemptedAnonAuthRef.current = true;
      signInAnonymously(auth)
        .then(() => {
          setFirestoreSyncError(null);
          setSyncNonce((n) => n + 1);
        })
        .catch(() => {
          setFirestoreSyncError(
            'Cloud Firestore requires an active login session in this preview window. Please sign in again to load the live queue.'
          );
        });
      return;
    }

    if (isPermissionError) {
      setFirestoreSyncError(
        'Cloud Firestore permission denied for this session. Click "Sign In Again" or "Retry Sync".'
      );
    } else {
      setFirestoreSyncError(
        `Unable to sync live queue (${err?.message || 'connection interrupted'}).`
      );
    }
  }, []);

  // 12. Invisible triple-click time editor state (Active Queue cards)
  const timeClickTrackerRef = React.useRef<{ itemId: string; count: number; lastTs: number }>({
    itemId: '',
    count: 0,
    lastTs: 0,
  });
  const [timeEditTarget, setTimeEditTarget] = useState<ActiveBikeItem | null>(null);
  const [editTimeValue, setEditTimeValue] = useState('');
  const [isSavingEditedTime, setIsSavingEditedTime] = useState(false);

  // Live Granular Subscription to Cloud Firestore collection "active_queue"
  useEffect(() => {
    if (!authStatus.ready) return;

    const mapActive = (r: FirebaseActiveQueueRecord): ActiveBikeItem => {
      const clean = r.bikeNumber.replace(/^#/, '').trim();
      return {
        id: r.id,
        bikeNumber: clean,
        arrivedTime: r.arrivalTime,
        arrivedTimestamp: r.entryTimeMillis,
        status: r.status || 'QUEUED',
        date: r.date,
        jobCardId: r.jobCardId || `JC-${clean}`,
        notes: r.notes || '',
        queueOrder: r.queueOrder,
      };
    };

    const unsubscribe = subscribeToActiveQueue(
      {
        onConnected: () => {
          setFirestoreConnected(true);
          setFirestoreSyncError(null);
        },
        onListChange: (records) => {
          setActiveQueue(sortActiveQueueItems(records.map(mapActive).filter((b) => Boolean(b.bikeNumber))));
          setFirestoreConnected(true);
          setFirestoreSyncError(null);
        },
      },
      (err) => {
        handleFirestoreSubscriptionError('active_queue', err);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [authStatus.ready, authStatus.uid, syncNonce, handleFirestoreSubscriptionError]);

  // Live Granular Subscription to Cloud Firestore collection "in_progress"
  useEffect(() => {
    if (!authStatus.ready) return;

    const mapProgress = (r: FirebaseInProgressBikeRecord): InServicingBikeItem => {
      const clean = r.bikeNumber.replace(/^#/, '').trim();
      return {
        id: r.id,
        bikeNumber: clean,
        arrivedTime: r.arrivalTime,
        serviceStartTime: r.serviceStartTime,
        arrivedTimestamp: r.entryTimeMillis,
        serviceStartTimestamp: r.serviceStartTimeMillis || r.entryTimeMillis,
        date: r.date,
        status: r.status || 'IN SERVICING',
        jobCardId: r.jobCardId || `JC-${clean}`,
        notes: r.notes || '',
        pushedBack: r.pushedBack,
        silent: r.silent,
      };
    };

    const sortProgress = (list: InServicingBikeItem[]) => {
      const sorted = [...list].sort((a, b) => {
        const startDiff = (a.serviceStartTimestamp || a.arrivedTimestamp || 0) - (b.serviceStartTimestamp || b.arrivedTimestamp || 0);
        if (startDiff !== 0) return startDiff;
        return (a.arrivedTimestamp || 0) - (b.arrivedTimestamp || 0);
      });
      const seen = new Set<string>();
      return sorted.filter((item) => {
        if (seen.has(item.bikeNumber)) return false;
        seen.add(item.bikeNumber);
        return true;
      });
    };

    const unsubscribe = subscribeToInProgress(
      {
        onConnected: () => {
          setFirestoreConnected(true);
          setFirestoreSyncError(null);
        },
        onListChange: (records) => {
          setInServicingBikes(sortProgress(records.map(mapProgress).filter((b) => Boolean(b.bikeNumber))));
          setFirestoreConnected(true);
          setFirestoreSyncError(null);
        },
      },
      (err) => {
        handleFirestoreSubscriptionError('in_progress', err);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [authStatus.ready, authStatus.uid, syncNonce, handleFirestoreSubscriptionError]);

  // Live Granular Subscription to Cloud Firestore collection "ready_for_pickup"
  useEffect(() => {
    if (!authStatus.ready) return;

    const mapReady = (r: FirebaseReadyBikeRecord): ReadyBikeItem => {
      const clean = r.bikeNumber.replace(/^#/, '').trim();
      return {
        id: r.id,
        bikeNumber: clean,
        arrivedTime: r.arrivalTime,
        readyTime: r.completionTime,
        arrivedTimestamp: r.entryTimeMillis,
        readyTimestamp: r.readyTimeMillis || r.completionTimeMillis,
        date: r.date,
        status: r.status,
        jobCardId: r.jobCardId,
        serviceStartTime: r.serviceStartTime,
        serviceStartTimeMillis: r.serviceStartTimeMillis,
      };
    };

    const sortReady = (list: ReadyBikeItem[]) => {
      const sorted = [...list].sort((a, b) => {
        const diff = (a.readyTimestamp || 0) - (b.readyTimestamp || 0);
        if (diff !== 0) return diff;
        return (a.arrivedTimestamp || 0) - (b.arrivedTimestamp || 0);
      });
      const seen = new Set<string>();
      return sorted.filter((item) => {
        if (seen.has(item.bikeNumber)) return false;
        seen.add(item.bikeNumber);
        return true;
      });
    };

    const unsubscribe = subscribeToReadyForPickup(
      {
        onConnected: () => {
          setFirestoreConnected(true);
          setFirestoreSyncError(null);
        },
        onListChange: (records) => {
          setReadyBikes(sortReady(records.map(mapReady).filter((b) => Boolean(b.bikeNumber))));
          setFirestoreConnected(true);
          setFirestoreSyncError(null);
        },
      },
      (err) => {
        handleFirestoreSubscriptionError('ready_for_pickup', err);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [authStatus.ready, authStatus.uid, syncNonce, handleFirestoreSubscriptionError]);

  // Load 30-day rolling average turnaround using daily local cache & Qatar UTC+3 midnight rollover
  // Zero real-time listeners; performs 0 Firestore reads if today's date is already cached locally.
  useEffect(() => {
    if (!authStatus.ready) return;
    let active = true;
    DashboardStatsManager.loadManagementRolling30DayAvgIfNeeded()
      .then((res) => {
        if (!active) return;
        setAvgTurnaround(res.formattedAvg);
        setThirtyDayBikeCount(res.totalCompletedCount);
      })
      .catch((err) => {
        console.warn('Failed to load management rolling 30-day avg:', err);
      });

    return () => {
      active = false;
    };
  }, [authStatus.ready, authStatus.uid, syncNonce]);

  // On-demand SERVICED TODAY dialog opener (1 single .get() read when tapped)
  const handleOpenServicedTodayDialog = async () => {
    const sessionId = ++dialogSessionRef.current;
    setShowServicedTodayDialog(true);
    setServicedTodayLoading(true);
    setServicedTodayError(null);
    setServicedTodayStats(null);

    try {
      const stats = await DashboardStatsManager.fetchTodayServicedStatsOnDemand();
      if (sessionId !== dialogSessionRef.current) return;
      setServicedTodayStats(stats);
    } catch (err: any) {
      if (sessionId !== dialogSessionRef.current) return;
      setServicedTodayError(err?.message || 'Failed to load today serviced stats from Firestore');
    } finally {
      if (sessionId === dialogSessionRef.current) {
        setServicedTodayLoading(false);
      }
    }
  };

  // Reset SERVICED TODAY popup state back to unloaded on close
  const clearTodayServicedStatsDialogState = () => {
    dialogSessionRef.current += 1;
    setShowServicedTodayDialog(false);
    setServicedTodayStats(null);
    setServicedTodayLoading(false);
    setServicedTodayError(null);
  };

  // Force manual refresh from Cloud Firestore (active_queue, in_progress & ready_for_pickup)
  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const [queueRecords, inProgressRecords, readyRecords] = await Promise.all([
        fetchActiveQueue(),
        fetchInProgressQueue(),
        fetchReadyForPickup(),
      ]);

      const mappedQueue: ActiveBikeItem[] = sortActiveQueueItems(
        queueRecords.map((r) => ({
          id: r.id,
          bikeNumber: r.bikeNumber,
          arrivedTime: r.arrivalTime,
          arrivedTimestamp: r.entryTimeMillis,
          status: r.status || 'QUEUED',
          date: r.date,
          jobCardId: r.jobCardId || `JC-${r.bikeNumber}`,
          notes: r.notes || '',
          queueOrder: r.queueOrder,
        }))
      );

      const mappedInProgress: InServicingBikeItem[] = inProgressRecords.map((r) => ({
        id: r.id,
        bikeNumber: r.bikeNumber,
        arrivedTime: r.arrivalTime,
        serviceStartTime: r.serviceStartTime,
        arrivedTimestamp: r.entryTimeMillis,
        serviceStartTimestamp: r.serviceStartTimeMillis || r.entryTimeMillis,
        date: r.date,
        status: r.status || 'IN SERVICING',
        jobCardId: r.jobCardId || `JC-${r.bikeNumber}`,
        notes: r.notes || '',
      }));

      const mappedReady: ReadyBikeItem[] = readyRecords.map((r) => ({
        id: r.id,
        bikeNumber: r.bikeNumber,
        arrivedTime: r.arrivalTime,
        readyTime: r.completionTime,
        arrivedTimestamp: r.entryTimeMillis,
        readyTimestamp: r.readyTimeMillis || r.completionTimeMillis,
        date: r.date,
        status: r.status,
        jobCardId: r.jobCardId,
      }));

      setActiveQueue(mappedQueue);
      setInServicingBikes(mappedInProgress);
      setReadyBikes(mappedReady);
      setFirestoreConnected(true);
      showToast(`Synced ${queueRecords.length} waiting, ${inProgressRecords.length} servicing & ${readyRecords.length} ready bikes from Firestore`);
    } catch (err: any) {
      showToast('Failed to refresh from Cloud Firestore');
    } finally {
      setIsSyncing(false);
    }
  };

  // Zero background local persistence for dashboard stats metrics (handled by dashboard_stats_cache)

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  };

  // Helper for current formatted time (e.g. "10:26 PM")
  const formatCurrentTime = () => {
    return new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  // Deduplicated and sorted arrays (oldest started first, newcomers after for IN SERVICING)
  const displayInServicingBikes = useMemo(() => {
    const seen = new Set<string>();
    const sorted = [...inServicingBikes].sort((a, b) => {
      const startDiff = (a.serviceStartTimestamp || a.arrivedTimestamp || 0) - (b.serviceStartTimestamp || b.arrivedTimestamp || 0);
      if (startDiff !== 0) return startDiff;
      return (a.arrivedTimestamp || 0) - (b.arrivedTimestamp || 0);
    });
    return sorted.filter((b) => {
      const clean = b.bikeNumber.replace(/^#/, '').trim();
      if (!clean || seen.has(clean)) return false;
      seen.add(clean);
      return true;
    });
  }, [inServicingBikes]);

  const displayActiveQueue = useMemo(() => {
    return sortActiveQueueItems(activeQueue);
  }, [activeQueue]);

  const displayReadyBikes = useMemo(() => {
    const seen = new Set<string>();
    const sorted = [...readyBikes].sort((a, b) => {
      const diff = (a.readyTimestamp || 0) - (b.readyTimestamp || 0);
      if (diff !== 0) return diff;
      return (a.arrivedTimestamp || 0) - (b.arrivedTimestamp || 0);
    });
    return sorted.filter((b) => {
      const clean = b.bikeNumber.replace(/^#/, '').trim();
      if (!clean || seen.has(clean)) return false;
      seen.add(clean);
      return true;
    });
  }, [readyBikes]);

  // Add Bike to Service Queue & Write to Firestore collection "active_queue"
  const handleQuickAddBike = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNumber = bikeNoInput.trim().replace(/^#/, '');
    if (!cleanNumber) {
      showToast('Please enter a valid bike number');
      return;
    }

    // Check if this vehicle is already in active queue, servicing, or ready
    if (activeQueue.some((b) => b.bikeNumber === cleanNumber)) {
      showToast(`Bike #${cleanNumber} is already in the active queue!`);
      return;
    }
    if (inServicingBikes.some((b) => b.bikeNumber === cleanNumber)) {
      showToast(`Bike #${cleanNumber} is currently under service on bays!`);
      return;
    }
    if (readyBikes.some((b) => b.bikeNumber === cleanNumber)) {
      showToast(`Bike #${cleanNumber} is already marked READY for pickup!`);
      return;
    }

    setIsAddingBike(true);
    try {
      const res = await addBikeToActiveQueue(cleanNumber, 'QUEUED');
      if (res.success && res.item) {
        // Optimistically add to active queue with strict deduplication
        setActiveQueue((prev) => {
          if (prev.some((b) => b.id === res.item!.id || b.bikeNumber === cleanNumber)) return prev;
          return [
            {
              id: res.item!.id,
              bikeNumber: res.item!.bikeNumber,
              arrivedTime: res.item!.arrivalTime,
              arrivedTimestamp: res.item!.entryTimeMillis,
              status: res.item!.status,
              date: res.item!.date,
              jobCardId: res.item!.jobCardId,
            },
            ...prev,
          ];
        });
        setBikeNoInput('');
        showToast(`Bike #${cleanNumber} added to live active_queue in Firestore!`);

        // If parent handler exists, also inform it
        if (onAddJobCard) {
          onAddJobCard({
            id: res.item.id,
            jobCardNumber: `JC-${cleanNumber}`,
            vehiclePlate: `BIKE-${cleanNumber}`,
            vehicleModel: `Advance Delivery Bike #${cleanNumber}`,
            customerName: `Rider #${cleanNumber}`,
            customerPhone: '+974 50 000 000',
            stage: 'intake',
            priority: 'Normal',
            assignedTechnician: 'Express Bay Tech',
            bayAllocated: 'Express Bay',
            partsRequired: ['Standard Inspection'],
            laborHoursEst: 0.5,
            intakeTimestamp: res.item.arrivalTime,
            costEstimate: 0,
          });
        }
      } else {
        showToast(res.error || 'Failed to add bike to active_queue');
      }
    } catch (err: any) {
      showToast(err?.message || 'Error adding bike');
    } finally {
      setIsAddingBike(false);
    }
  };

  // Remove bike directly from active queue (and from Firestore)
  const handleRemoveActiveBike = async (bikeId: string) => {
    const target = activeQueue.find((b) => b.id === bikeId);
    try {
      await removeBikeFromActiveQueue(bikeId);
      setActiveQueue((prev) => prev.filter((b) => b.id !== bikeId && (target ? b.bikeNumber !== target.bikeNumber : true)));
      showToast(target ? `Bike #${target.bikeNumber} removed from active_queue` : 'Bike removed');
    } catch (err: any) {
      showToast('Failed to remove bike from Cloud Firestore');
    }
  };

  // Toggle status between QUEUED and IN SERVICE in Firestore
  const handleToggleBikeStatus = async (bikeId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'IN SERVICE' ? 'QUEUED' : 'IN SERVICE';
    try {
      await updateBikeStatusInActiveQueue(bikeId, nextStatus);
      setActiveQueue((prev) =>
        prev.map((b) => (b.id === bikeId ? { ...b, status: nextStatus } : b))
      );
      showToast(`Status updated to ${nextStatus}`);
    } catch (err) {
      showToast('Failed to update bike status');
    }
  };

  // Hidden triple-click trigger on Active Queue card time
  const handleTimeSpanClick = (e: React.MouseEvent<HTMLElement>, item: ActiveBikeItem) => {
    const now = Date.now();
    const prev = timeClickTrackerRef.current;
    const nextCount = prev.itemId === item.id && now - prev.lastTs <= 650 ? prev.count + 1 : 1;
    timeClickTrackerRef.current = { itemId: item.id, count: nextCount, lastTs: now };

    if (e.detail >= 3 || nextCount >= 3) {
      timeClickTrackerRef.current = { itemId: '', count: 0, lastTs: 0 };
      if (typeof window !== 'undefined') {
        window.getSelection()?.removeAllRanges();
      }
      setTimeEditTarget(item);
      setEditTimeValue(extractTimeInputValue(item));
    }
  };

  const editedTimePreview = useMemo(() => {
    if (!timeEditTarget || !editTimeValue) return null;
    const updated = buildUpdatedArrivalTimestamp(timeEditTarget, editTimeValue);
    if (!updated) return null;
    const simulatedQueue = sortActiveQueueItems(
      activeQueue.map((b) =>
        b.id === timeEditTarget.id
          ? {
              ...b,
              arrivedTime: updated.arrivalTime,
              arrivedTimestamp: updated.entryTimeMillis,
              date: updated.date,
              queueOrder: undefined,
            }
          : b
      )
    );
    const newPosition = simulatedQueue.findIndex((b) => b.id === timeEditTarget.id) + 1;
    return {
      ...updated,
      newPosition: newPosition > 0 ? newPosition : 1,
    };
  }, [timeEditTarget, editTimeValue, activeQueue]);

  const handleSaveEditedTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!timeEditTarget || isSavingEditedTime) return;
    const updated = buildUpdatedArrivalTimestamp(timeEditTarget, editTimeValue);
    if (!updated) {
      showToast('Please enter a valid time');
      return;
    }

    const target = timeEditTarget;
    const previousSnapshot = activeQueue;
    setIsSavingEditedTime(true);

    // Optimistic update: clear queueOrder so it immediately lands in its chronological slot
    setActiveQueue((prev) =>
      sortActiveQueueItems(
        prev.map((b) =>
          b.id === target.id
            ? {
                ...b,
                arrivedTime: updated.arrivalTime,
                arrivedTimestamp: updated.entryTimeMillis,
                date: updated.date,
                queueOrder: undefined,
              }
            : b
        )
      )
    );

    try {
      const res = await updateBikeArrivalTimeInActiveQueue(
        target.id,
        updated.entryTimeMillis,
        updated.arrivalTime,
        updated.date
      );
      if (!res.success) {
        setActiveQueue(previousSnapshot);
        showToast(res.error || 'Failed to update queue time');
      } else {
        setTimeEditTarget(null);
        showToast(`Bike #${target.bikeNumber} time updated to ${updated.arrivalTime}`);
      }
    } catch (err) {
      setActiveQueue(previousSnapshot);
      showToast('Failed to update queue time in Cloud Firestore');
    } finally {
      setIsSavingEditedTime(false);
    }
  };

  // 1. Mark bike in active queue as "Servicing" (moves from Firestore active_queue -> in_progress)
  const handleMarkServicing = async (bikeId: string) => {
    const target = activeQueue.find((b) => b.id === bikeId);
    if (!target) return;

    const now = Date.now();
    const serviceStartTimeStr = formatCurrentTime();

    const servicingItem: InServicingBikeItem = {
      id: target.id,
      bikeNumber: target.bikeNumber,
      arrivedTime: target.arrivedTime,
      serviceStartTime: serviceStartTimeStr,
      arrivedTimestamp: target.arrivedTimestamp,
      serviceStartTimestamp: now,
      jobCardId: target.jobCardId,
      date: target.date,
      status: 'IN SERVICING',
    };

    // Remove from Firestore active_queue
    try {
      await removeBikeFromActiveQueue(bikeId);
    } catch (err) {
      console.warn('Failed to remove from Firestore active_queue:', err);
    }

    // Add to Firestore in_progress
    try {
      await addBikeToInProgress({
        id: target.id,
        bikeNumber: target.bikeNumber,
        arrivalTime: target.arrivedTime,
        serviceStartTime: serviceStartTimeStr,
        serviceStartTimeMillis: now,
        entryTimeMillis: target.arrivedTimestamp,
        date: target.date || formatQueueDate(new Date(now)),
        status: 'IN SERVICING',
        jobCardId: target.jobCardId,
      });
    } catch (err) {
      console.warn('Failed to add to Firestore in_progress:', err);
    }

    // Strictly remove from active queue and append/sort inServicingBikes (oldest started first, newcomers after)
    setActiveQueue((prev) => prev.filter((b) => b.id !== bikeId && b.bikeNumber !== target.bikeNumber));
    setInServicingBikes((prev) => {
      const merged = [
        ...prev.filter((b) => b.id !== bikeId && b.bikeNumber !== target.bikeNumber),
        servicingItem,
      ];
      return merged.sort((a, b) => {
        const startDiff = (a.serviceStartTimestamp || a.arrivedTimestamp || 0) - (b.serviceStartTimestamp || b.arrivedTimestamp || 0);
        if (startDiff !== 0) return startDiff;
        return (a.arrivedTimestamp || 0) - (b.arrivedTimestamp || 0);
      });
    });
    showToast(`Bike #${target.bikeNumber} moved to IN SERVICING at ${serviceStartTimeStr}`);
  };

  // 2. Remove bike from IN SERVICING (and from Firestore in_progress)
  const handleRemoveInServicingBike = async (bikeId: string) => {
    const target = inServicingBikes.find((b) => b.id === bikeId);
    try {
      await removeBikeFromInProgress(bikeId);
      setInServicingBikes((prev) => prev.filter((b) => b.id !== bikeId && (target ? b.bikeNumber !== target.bikeNumber : true)));
      showToast(target ? `Bike #${target.bikeNumber} removed from in_progress` : 'Bike removed');
    } catch (err: any) {
      showToast('Failed to remove bike from in_progress in Firestore');
    }
  };

  // Confirm delete from popup for IN SERVICING or ACTIVE SERVICE QUEUE
  const handleConfirmRemoveBike = async () => {
    if (!confirmDeleteTarget || isRemovingBike) return;
    setIsRemovingBike(true);
    try {
      if (confirmDeleteTarget.source === 'in_servicing') {
        await handleRemoveInServicingBike(confirmDeleteTarget.bikeId);
      } else {
        await handleRemoveActiveBike(confirmDeleteTarget.bikeId);
      }
      setConfirmDeleteTarget(null);
    } finally {
      setIsRemovingBike(false);
    }
  };

  // 3. Mark Bike from IN SERVICING as Ready (removes from Firestore in_progress -> adds to ready_for_pickup)
  const handleMarkReadyFromServicing = async (bikeId: string) => {
    const target = inServicingBikes.find((b) => b.id === bikeId);
    if (!target) return;

    const now = Date.now();
    const readyTimeStr = formatCurrentTime();

    const readyItem: ReadyBikeItem = {
      id: target.id,
      bikeNumber: target.bikeNumber,
      arrivedTime: target.arrivedTime,
      readyTime: readyTimeStr,
      arrivedTimestamp: target.arrivedTimestamp,
      readyTimestamp: now,
      jobCardId: target.jobCardId,
      date: target.date,
      status: 'READY',
      serviceStartTime: target.serviceStartTime,
      serviceStartTimeMillis: target.serviceStartTimestamp,
    };

    // Remove from Firestore in_progress
    try {
      await removeBikeFromInProgress(bikeId);
    } catch (err) {
      console.warn('Failed to remove from Firestore in_progress:', err);
    }

    // Add to Firestore ready_for_pickup
    try {
      await addBikeToReadyForPickup({
        id: target.id,
        bikeNumber: target.bikeNumber,
        arrivalTime: target.arrivedTime,
        completionTime: readyTimeStr,
        completionTimeMillis: now,
        readyTimeMillis: now,
        entryTimeMillis: target.arrivedTimestamp,
        date: target.date || formatQueueDate(new Date(now)),
        status: 'READY',
        jobCardId: target.jobCardId,
        serviceStartTime: target.serviceStartTime,
        serviceStartTimeMillis: target.serviceStartTimestamp,
      });
    } catch (err) {
      console.warn('Failed to add to Firestore ready_for_pickup:', err);
    }

    // Atomically record bike ready turnaround in dashboard_stats/today_stats (Qatar UTC+3)
    DashboardStatsManager.recordBikeReadyInTodayStats({
      bikeNumber: target.bikeNumber,
      readyAtMillis: now,
      enteredAtMillis: target.arrivedTimestamp || now,
    }).catch((err) => {
      console.warn('Failed to record bike ready in dashboard_stats/today_stats:', err);
    });

    // Strictly remove from in-servicing and append/sort ready bikes (oldest ready time on top, newcomers after)
    setInServicingBikes((prev) => prev.filter((b) => b.id !== bikeId && b.bikeNumber !== target.bikeNumber));
    setReadyBikes((prev) => {
      const merged = [
        ...prev.filter((b) => b.id !== bikeId && b.bikeNumber !== target.bikeNumber),
        readyItem,
      ];
      return merged.sort((a, b) => {
        const diff = (a.readyTimestamp || 0) - (b.readyTimestamp || 0);
        if (diff !== 0) return diff;
        return (a.arrivedTimestamp || 0) - (b.arrivedTimestamp || 0);
      });
    });
    showToast(`Bike #${target.bikeNumber} marked READY FOR PICKUP at ${readyTimeStr}`);

    // Trigger audible chime if sound enabled
    if (soundEnabled) {
      try {
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
        osc.frequency.setValueAtTime(880.00, audioCtx.currentTime + 0.15); // A5
        gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.4);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.45);
      } catch (err) {
        // audio context optional
      }
    }
  };

  // Direct Mark Ready fallback (for legacy or direct transition from active queue)
  const handleMarkReady = async (bikeId: string) => {
    await handleMarkServicing(bikeId);
  };

  // Push Bike Back to IN PROGRESS / In Servicing (if mistakenly marked ready)
  const handlePushBackToInProgress = async (bike: ReadyBikeItem) => {
    const now = Date.now();
    // Preserve old original queue arrival time
    const oldQueueTime = bike.arrivedTime || (bike.arrivedTimestamp ? formatQueueTime(new Date(bike.arrivedTimestamp)) : formatCurrentTime());
    const oldQueueTimestamp = bike.arrivedTimestamp || now;
    // Preserve serviceStartTime if recorded, or fall back to old queue time
    const serviceStartTimeStr = bike.serviceStartTime || oldQueueTime;
    const serviceStartTimeMillis = bike.serviceStartTimeMillis || oldQueueTimestamp;

    // Suppress announcement across all TV displays (both web and standalone)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('aat-suppress-announcement', {
          detail: { bikeNumber: bike.bikeNumber },
        })
      );
      try {
        const bc = new BroadcastChannel('aat_tv_announcements');
        bc.postMessage({ type: 'suppress', bikeNumber: bike.bikeNumber });
        setTimeout(() => bc.close(), 1000);
      } catch (e) {
        // BroadcastChannel optional
      }
    }

    // 1. Remove from Firestore ready_for_pickup
    try {
      await removeBikeFromReadyForPickup(bike.id);
    } catch (err) {
      console.warn('Failed to remove from ready_for_pickup:', err);
    }

    // 2. Add back to Firestore in_progress with old queue time & silent/pushedBack flags
    try {
      await addBikeToInProgress({
        id: bike.id,
        bikeNumber: bike.bikeNumber,
        arrivalTime: oldQueueTime,
        serviceStartTime: serviceStartTimeStr,
        entryTimeMillis: oldQueueTimestamp,
        serviceStartTimeMillis: serviceStartTimeMillis,
        date: bike.date || formatQueueDate(new Date(oldQueueTimestamp)),
        status: 'IN SERVICING',
        jobCardId: bike.jobCardId || `JC-${bike.bikeNumber}`,
        pushedBack: true,
        silent: true,
      });
    } catch (err) {
      console.warn('Failed to add back to in_progress:', err);
    }

    // 3. Update local state immediately
    setReadyBikes((prev) => prev.filter((b) => b.id !== bike.id && b.bikeNumber !== bike.bikeNumber));

    const inServicingItem: InServicingBikeItem = {
      id: bike.id,
      bikeNumber: bike.bikeNumber,
      arrivedTime: oldQueueTime,
      serviceStartTime: serviceStartTimeStr,
      arrivedTimestamp: oldQueueTimestamp,
      serviceStartTimestamp: serviceStartTimeMillis,
      jobCardId: bike.jobCardId || `JC-${bike.bikeNumber}`,
      date: bike.date || formatQueueDate(new Date(oldQueueTimestamp)),
      status: 'IN SERVICING',
      pushedBack: true,
      silent: true,
    };

    setInServicingBikes((prev) => [
      inServicingItem,
      ...prev.filter((b) => b.id !== bike.id && b.bikeNumber !== bike.bikeNumber),
    ]);

    showToast(`Bike #${bike.bikeNumber} moved back to IN PROGRESS (Queued: ${oldQueueTime})`);
  };

  // Push Bike from IN SERVICING back to ACTIVE SERVICE QUEUE at position #1
  const handlePushBackToActiveQueue = async (bike: InServicingBikeItem) => {
    const now = Date.now();
    const originalQueueTime = bike.arrivedTime || (bike.arrivedTimestamp ? formatQueueTime(new Date(bike.arrivedTimestamp)) : formatCurrentTime());
    const originalTimestamp = bike.arrivedTimestamp || now;

    // Calculate priority entry millis so it's earlier than all existing active bikes
    const minEntryMillis = activeQueue.length > 0
      ? Math.min(...activeQueue.map((b) => b.arrivedTimestamp || Date.now()))
      : now;
    const priorityEntryMillis = minEntryMillis - 1000;

    // Suppress announcements across TV displays
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('aat-suppress-announcement', {
          detail: { bikeNumber: bike.bikeNumber },
        })
      );
      try {
        const bc = new BroadcastChannel('aat_tv_announcements');
        bc.postMessage({ type: 'suppress', bikeNumber: bike.bikeNumber });
        setTimeout(() => bc.close(), 1000);
      } catch (e) {
        // BroadcastChannel optional
      }
    }

    // 1. Remove from Firestore in_progress
    try {
      await removeBikeFromInProgress(bike.id);
    } catch (err) {
      console.warn('Failed to remove from in_progress:', err);
    }

    // 2. Add back to Firestore active_queue at position #1 with original arrival time
    try {
      await addBikeToActiveQueue({
        id: bike.id,
        bikeNumber: bike.bikeNumber,
        arrivalTime: originalQueueTime,
        date: bike.date || formatQueueDate(new Date(originalTimestamp)),
        entryTimeMillis: priorityEntryMillis,
        status: 'QUEUED',
        jobCardId: bike.jobCardId || `JC-${bike.bikeNumber}`,
        queueOrder: 1,
        originalArrivalTimestamp: originalTimestamp,
      });
    } catch (err) {
      console.warn('Failed to add back to active_queue:', err);
    }

    // 3. Remove from inServicing state
    setInServicingBikes((prev) => prev.filter((b) => b.id !== bike.id && b.bikeNumber !== bike.bikeNumber));

    // 4. Prepend to activeQueue state at position #1
    const activeItem: ActiveBikeItem = {
      id: bike.id,
      bikeNumber: bike.bikeNumber,
      arrivedTime: originalQueueTime,
      arrivedTimestamp: priorityEntryMillis,
      status: 'QUEUED',
      date: bike.date || formatQueueDate(new Date(originalTimestamp)),
      jobCardId: bike.jobCardId || `JC-${bike.bikeNumber}`,
      queueOrder: 1,
    };

    setActiveQueue((prev) => [
      activeItem,
      ...prev.filter((b) => b.id !== bike.id && b.bikeNumber !== bike.bikeNumber),
    ]);

    showToast(`Bike #${bike.bikeNumber} moved back to Active Queue at position #1 (Queued: ${originalQueueTime})`);
  };

  // Mark Single Ready Bike as Picked (removes from Firestore ready_for_pickup)
  const handleMarkPicked = async (bikeId: string) => {
    const target = readyBikes.find((b) => b.id === bikeId);
    if (!target) return;

    const now = Date.now();
    const pickupTimeStr = formatCurrentTime();
    const durationMinutes = Math.max(1, Math.round((now - (target.arrivedTimestamp || now)) / 60000));

    // Remove from Firestore ready_for_pickup
    try {
      await removeBikeFromReadyForPickup(bikeId);
    } catch (err) {
      console.warn('Failed to remove from ready_for_pickup:', err);
    }

    // Remove from local ready list
    setReadyBikes((prev) => prev.filter((b) => b.id !== bikeId && b.bikeNumber !== target.bikeNumber));

    // Persist to Firestore collection bike_visit_history/{bikeNumber} (pruning visits > 90 days)
    try {
      await appendVisitToBikeHistory({
        id: target.id || `visit-${now}`,
        bikeNumber: target.bikeNumber,
        arrivalTime: target.arrivedTime,
        completionTime: target.readyTime || pickupTimeStr,
        pickupTime: pickupTimeStr,
        date: target.date || formatQueueDate(new Date(now)),
        durationMinutes,
        entryTimeMillis: target.arrivedTimestamp || now,
        completionTimeMillis: target.readyTimestamp || now,
        pickupTimeMillis: now,
        status: 'PICKED',
        jobCardId: target.jobCardId,
      });
    } catch (e) {
      console.warn('Failed to persist to Firestore bike_visit_history:', e);
    }

    showToast(`Bike #${target.bikeNumber} marked as Picked up! Removed from ready_for_pickup.`);
  };

  // Mark All Ready Bikes as Picked (clears Firestore collection ready_for_pickup)
  const handleAllPicked = async () => {
    if (readyBikes.length === 0) return;

    const count = readyBikes.length;
    const now = Date.now();
    const pickupTimeStr = formatCurrentTime();
    const snapshotReadyBikes = [...readyBikes];

    // Clear Firestore collection ready_for_pickup
    try {
      await clearAllReadyForPickup();
    } catch (err) {
      console.warn('Failed to clear ready_for_pickup in Firestore:', err);
    }

    // Persist all to Firestore collection bike_visit_history/{bikeNumber}
    await Promise.all(
      snapshotReadyBikes.map(async (target, idx) => {
        try {
          const dur = Math.max(1, Math.round((now - (target.arrivedTimestamp || now)) / 60000));
          await appendVisitToBikeHistory({
            id: target.id || `visit-${now}-${idx}`,
            bikeNumber: target.bikeNumber,
            arrivalTime: target.arrivedTime,
            completionTime: target.readyTime || pickupTimeStr,
            pickupTime: pickupTimeStr,
            date: target.date || formatQueueDate(new Date(now)),
            durationMinutes: dur,
            entryTimeMillis: target.arrivedTimestamp || now,
            completionTimeMillis: target.readyTimestamp || now,
            pickupTimeMillis: now,
            status: 'PICKED',
            jobCardId: target.jobCardId,
          });
        } catch (e) {
          console.warn('Failed to persist bulk visit history to Firestore:', e);
        }
      })
    );

    setReadyBikes([]);
    showToast(`All ${count} bikes marked as Picked! Cleared from live ready_for_pickup.`);
  };

  // Send Alert / Bell Notification for a bike -> Triggers TV announcement across web and mobile
  const handleSendNotification = async (bike: ReadyBikeItem) => {
    setNotifyingBikeNumber(bike.bikeNumber);
    setTimeout(() => {
      setNotifyingBikeNumber((curr) => (curr === bike.bikeNumber ? null : curr));
    }, 2500);

    try {
      const res = await broadcastTvAnnouncement({
        bikeId: bike.id,
        bikeNumber: bike.bikeNumber,
        targetView: 'ready',
        arrivedTime: bike.arrivedTime,
        readyTime: bike.readyTime,
        triggerSource: 'bell_click',
      });
      if (!res.success) {
        showToast(`Broadcast failed: ${res.error || 'Firestore permission or network error'}`);
        return;
      }
      showToast(`📢 TV Announcement triggered! Bike #${bike.bikeNumber} is being announced on the TV screen.`);
    } catch (err: any) {
      showToast(`Broadcast failed: ${err?.message || 'Network error'}`);
    }
  };

  const mappedFlipPhase: TransitionPhase =
    flipPhase === 'out-to-yt' || flipPhase === 'out-to-tv'
      ? 'out-forward'
      : flipPhase === 'in-to-yt' || flipPhase === 'in-to-tv'
      ? 'in-forward'
      : flipPhase === 'out-to-queue' || flipPhase === 'out-from-tv'
      ? 'out-back'
      : flipPhase === 'in-to-queue' || flipPhase === 'in-from-tv'
      ? 'in-back'
      : 'idle';

  const flipAnimationClass = getTransitionClass(queueTransition, mappedFlipPhase);

  if (showTvDisplay) {
    return (
      <div className={flipPhase !== 'idle' ? 'dashboard-flip-stage overflow-x-hidden' : ''}>
        <div className={flipAnimationClass}>
          <WorkshopTvDisplay
            readyBikes={displayReadyBikes}
            inServicingBikes={displayInServicingBikes}
            activeQueue={displayActiveQueue}
            onExit={handleFlipExitTvDisplay}
            soundEnabled={soundEnabled}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={flipPhase !== 'idle' ? 'dashboard-flip-stage overflow-x-hidden' : ''}>
      <div className={flipAnimationClass}>
        {showYouTubePlaylist ? (
          <YouTubeTVPlaylist
            onBack={handleFlipBackToQueue}
            onLaunchTvDisplay={handleFlipToTvDisplay}
          />
        ) : (
          <div className="space-y-6 w-full pb-20 relative">
            {/* 1. Advance Auto Signature Green Top Header */}
            <div className="bg-gradient-to-r from-[#1ea74d] via-[#199443] to-[#147a37] border border-emerald-400/40 rounded-2xl p-4 sm:p-5 shadow-lg shadow-emerald-950/15 text-white space-y-3 sm:space-y-4 sm:min-h-[128px] flex flex-col justify-center">
              <div className="flex flex-row items-center justify-between gap-3 sm:gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white shadow-inner shrink-0">
                    <Layers className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-md shadow-xs">
                        ADVANCE AUTO
                      </span>
                      <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight truncate">Service Queue Manager</h2>
                    </div>
                    <p className="text-xs text-emerald-100/90 mt-1 line-clamp-2 sm:line-clamp-none">
                      Fast bike intake, live workshop queue tracking, ready pickup dispatch, and turnaround telemetry
                    </p>
                  </div>
                </div>

                {/* Right Header Action: YouTube Button */}
                <div className="flex items-center gap-2.5 shrink-0 self-center">
                  <button
                    type="button"
                    onClick={handleFlipToYoutube}
                    className={`hover:opacity-90 active:scale-95 transition-all cursor-pointer shrink-0 rounded-xl p-1 shadow-sm ${
                      flipPhase === 'out-to-yt' ? 'scale-90 opacity-80' : ''
                    }`}
                    title="YouTube TV Playlist & Remote Controls"
                  >
                    <svg className="w-11 h-8 sm:w-14 sm:h-10" viewBox="0 0 24 24">
                      <path
                        fill="#FF0000"
                        d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 12 0 12 0s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
                      />
                      <path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>

      {/* Firestore Auth / Sync Error Alert */}
      {firestoreSyncError && (
        <div className="p-3.5 bg-amber-50 border border-amber-300 text-amber-900 text-xs rounded-xl font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start sm:items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>{firestoreSyncError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setFirestoreSyncError(null);
                setSyncNonce((n) => n + 1);
                handleManualSync();
              }}
              className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-bold text-xs cursor-pointer transition-colors"
            >
              Retry Sync
            </button>
            {onRequireLogin && (
              <button
                type="button"
                onClick={onRequireLogin}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer transition-colors"
              >
                Sign In Again
              </button>
            )}
          </div>
        </div>
      )}

      {/* Toast Alert */}
      {toastMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs rounded-xl font-medium flex items-center justify-between shadow-xs transition-all">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{toastMessage}</span>
          </div>
          <button onClick={() => setToastMessage(null)} className="cursor-pointer text-neutral-400 hover:text-neutral-700">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. SECTION 1: SERVICED TODAY BUTTON & DISPLAY-ONLY AVG TURNAROUND CARD */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 items-stretch">
        {/* Left Button: SERVICED TODAY (Click-to-Load On Demand Popup) */}
        <button
          type="button"
          onClick={handleOpenServicedTodayDialog}
          className="rounded-2xl p-3.5 sm:p-5 bg-white border border-emerald-300/80 hover:border-emerald-400 active:scale-[0.98] flex items-center justify-center transition-all cursor-pointer min-h-[92px] sm:min-h-[116px] shadow-2xs hover:shadow-xs text-center"
        >
          <span className="text-xs sm:text-sm font-bold text-[#1ea74d] uppercase tracking-wide">
            SERVICED TODAY
          </span>
        </button>

        {/* Right Display-Only Card: AVG TURNAROUND (Daily Cached 30-Day Rolling Average) */}
        <div className="rounded-2xl p-3.5 sm:p-5 bg-white border border-sky-300/80 flex flex-col justify-between text-left min-h-[92px] sm:min-h-[116px] shadow-2xs select-none">
          <div className="flex items-center justify-between w-full gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold text-sky-500 uppercase tracking-wide truncate">
              AVG TURNAROUND
            </span>
            <Calendar className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-500 stroke-[2.2] shrink-0" />
          </div>
          <div className="my-1 sm:my-2">
            <span className="text-2xl sm:text-3xl font-black text-neutral-900 tracking-tight tabular-nums">
              {avgTurnaround}
            </span>
          </div>
          <span className="text-[11px] sm:text-xs text-neutral-500 font-medium truncate">
            30-day avg &bull; {thirtyDayBikeCount} {thirtyDayBikeCount === 1 ? 'bike' : 'bikes'}
          </span>
        </div>
      </div>

      <div className="space-y-6">
          {/* 4. SECTION 3: ADD BIKE TO SERVICE QUEUE (Matching screenshot image_a1d8f917.png) */}
          <div className="bg-white border border-emerald-300/70 rounded-2xl p-4 sm:p-6 shadow-xs">
            <div className="flex items-center gap-2 text-[#1ea74d] font-bold text-xs tracking-wider uppercase mb-1.5">
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>ADD BIKE TO SERVICE QUEUE</span>
            </div>
            <p className="text-xs text-neutral-500 mb-3.5 sm:mb-5 leading-relaxed">
              Enter bike number only. Date and arrival time will be auto-captured instantly.
            </p>

            <form onSubmit={handleQuickAddBike} className="flex flex-col sm:flex-row gap-2.5 sm:gap-3">
              <input
                type="text"
                placeholder="Bike No."
                value={bikeNoInput}
                onChange={(e) => setBikeNoInput(e.target.value)}
                className="w-full sm:flex-1 px-4 py-3 rounded-xl border border-neutral-300 text-base sm:text-sm font-semibold text-neutral-900 focus:outline-none focus:border-[#1ea74d] focus:ring-1 focus:ring-[#1ea74d] transition-all"
              />
              <button
                type="submit"
                disabled={isAddingBike}
                className="px-6 py-3 bg-[#1ea74d] hover:bg-[#168a3f] active:scale-[0.99] disabled:opacity-60 text-white font-bold rounded-xl text-sm transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                {isAddingBike ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Adding...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 stroke-[3]" />
                    <span>Add to Queue</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* 5. SECTION 4: IN SERVICING AREA (Matching IN SERVICING theme) */}
          <div className="bg-[#fff5f7] border-2 border-[#e11d48] rounded-3xl p-5 sm:p-6 shadow-sm relative transition-all">
            {/* Top row */}
            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="w-8 h-8 rounded-full bg-[#be123c] text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Wrench className="w-4 h-4 stroke-[2.5]" />
                </div>
                <span className="text-sm sm:text-base font-black tracking-wider uppercase text-[#be123c]">
                  IN SERVICING ({displayInServicingBikes.length})
                </span>
                {displayInServicingBikes.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#be123c] bg-white border border-rose-200 px-2.5 py-0.5 rounded-full shadow-2xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#e11d48] animate-ping" />
                    Live on Bays
                  </span>
                )}
              </div>
            </div>

            {/* List / Row of In Servicing Bikes */}
            {displayInServicingBikes.length === 0 ? (
              <div className="py-8 px-4 text-center text-[#be123c] text-xs sm:text-sm font-semibold bg-white rounded-2xl border-2 border-dashed border-rose-200 shadow-xs">
                No bikes currently in service. Click &ldquo;Servicing&rdquo; on any bike in the active queue below to start.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {displayInServicingBikes.map((bike) => (
                  <div
                    key={bike.id}
                    className="bg-white border-2 border-[#be123c] rounded-2xl p-4 flex flex-col justify-between gap-3 shadow-xs hover:shadow-md transition-all"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xl font-black text-[#be123c] tracking-tight flex items-center gap-1.5">
                          <span>#{bike.bikeNumber}</span>
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-rose-50 text-[#be123c] border border-rose-200 font-mono uppercase">
                            BAY
                          </span>
                        </div>
                        <div className="text-xs font-mono mt-2 space-y-1">
                          <div className="flex items-center gap-1.5 text-neutral-600 truncate">
                            <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                            <span className="truncate">Queued: {bike.arrivedTime}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[#be123c] font-bold truncate">
                            <Wrench className="w-3.5 h-3.5 text-[#be123c] stroke-[2.5] shrink-0" />
                            <span className="truncate">Started: {bike.serviceStartTime}</span>
                          </div>
                          {bike.date && (
                            <div className="text-[10px] text-neutral-400 font-mono pl-5">
                              {bike.date}
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteTarget({
                            source: 'in_servicing',
                            bikeId: bike.id,
                            bikeNumber: bike.bikeNumber,
                          })
                        }
                        className="p-1.5 text-neutral-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="Remove from in_progress"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Action buttons: To Queue (returns to #1 Queue) and Mark Ready */}
                    <div className="pt-2 border-t border-rose-100 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePushBackToActiveQueue(bike)}
                        className="px-2.5 py-2.5 bg-rose-50 hover:bg-rose-100 active:scale-95 text-[#be123c] border border-rose-200 hover:border-rose-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs shrink-0"
                        title={`Move Bike #${bike.bikeNumber} back to Active Queue at position #1`}
                      >
                        <RotateCcw className="w-3.5 h-3.5 stroke-[2.4]" />
                        <span>To Queue</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMarkReadyFromServicing(bike.id)}
                        className="flex-1 py-2.5 px-3 bg-[#166534] hover:bg-[#15803d] active:scale-95 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs"
                        title={`Mark Bike #${bike.bikeNumber} Ready for Pickup`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                        <span>Mark Ready</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 6. SECTION 5: ACTIVE SERVICE QUEUE */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold text-neutral-800 tracking-wider uppercase">
                  ACTIVE SERVICE QUEUE ({displayActiveQueue.length})
                </h3>
              </div>
              <span className="text-xs text-neutral-400 font-mono">
                First-In, First-Served
              </span>
            </div>

            {displayActiveQueue.length === 0 ? (
              <div className="bg-white border border-neutral-200/90 rounded-2xl p-12 text-center shadow-xs">
                <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-500 shadow-2xs">
                  <Check className="w-7 h-7 stroke-[3]" />
                </div>
                <h4 className="text-sm font-bold text-neutral-900">
                  Active queue is currently empty
                </h4>
                <p className="text-xs text-neutral-400 mt-1 max-w-xs mx-auto leading-relaxed">
                  Enter a bike number above to add it to the live service queue in Cloud Firestore.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {displayActiveQueue.map((item, index) => (
                  <div
                    key={item.id}
                    className="bg-white border border-neutral-200/90 hover:border-emerald-400 rounded-xl p-4 shadow-xs flex flex-col justify-between gap-3 transition-all hover:shadow-sm"
                  >
                    <div>
                      {/* Top badge row matching screenshot */}
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-mono">
                          #{index + 1} QUEUE
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleBikeStatus(item.id, item.status)}
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md border cursor-pointer uppercase transition-colors ${
                            item.status === 'IN SERVICE'
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                          title="Click to toggle status between QUEUED and IN SERVICE"
                        >
                          {item.status || 'QUEUED'}
                        </button>
                      </div>

                      {/* Bike Number */}
                      <div className="text-2xl font-black text-neutral-900 tracking-tight my-1">
                        #{item.bikeNumber}
                      </div>

                      {/* Arrival Date & Time (invisible triple-click on time opens editor) */}
                      <div className="text-xs text-neutral-500 font-mono flex items-center gap-1.5 mt-1">
                        <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        {item.date ? (
                          <span>
                            {item.date} &bull;{' '}
                            <span
                              onMouseDown={(e) => {
                                if (e.detail >= 2) e.preventDefault();
                              }}
                              onClick={(e) => handleTimeSpanClick(e, item)}
                            >
                              {item.arrivedTime}
                            </span>
                          </span>
                        ) : (
                          <span
                            onMouseDown={(e) => {
                              if (e.detail >= 2) e.preventDefault();
                            }}
                            onClick={(e) => handleTimeSpanClick(e, item)}
                          >
                            {item.arrivedTime}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Action buttons row */}
                    <div className="flex items-center justify-between pt-2 border-t border-neutral-100 mt-1">
                      <button
                        type="button"
                        onClick={() => handleMarkServicing(item.id)}
                        className="px-3.5 py-1.5 bg-[#be123c] hover:bg-[#9f1239] active:scale-95 text-white font-bold text-xs rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                        title={`Move Bike #${item.bikeNumber} to IN SERVICING bay`}
                      >
                        <Wrench className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Servicing</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteTarget({
                            source: 'active_queue',
                            bikeId: item.id,
                            bikeNumber: item.bikeNumber,
                          })
                        }
                        className="p-1.5 text-neutral-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="Remove from active queue"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

      {/* 8. FLOATING CONTROLS: UPPER READY BUTTON & LOWER TV BUTTON (EXACT MATCH WITH TV SCREEN ADMIN BUTTON) */}
      <div className="fixed bottom-5 right-3 sm:right-4 z-40 flex flex-col items-center gap-2.5 [perspective:800px]">
        {/* Upper: READY bike button */}
        <button
          type="button"
          onClick={() => setShowReadyModal(true)}
          className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 active:scale-95 shadow-xl shadow-emerald-950/30 flex flex-col items-center justify-center text-white cursor-pointer transition-all border-2 border-emerald-300/50 hover:brightness-105 relative"
          title="Open Ready for Pickup list"
        >
          {readyBikes.length > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1 rounded-full bg-rose-600 border-2 border-white text-white text-[10px] font-black flex items-center justify-center shadow-md animate-pulse">
              {readyBikes.length}
            </span>
          )}
          <CheckCircle2 className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.4]" />
          <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider mt-0.5">
            READY
          </span>
        </button>
      </div>

      {/* 9. DEDICATED READY FOR PICKUP MODAL / LAYOUT */}
      {showReadyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-3 sm:p-6 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] shadow-2xl flex flex-col overflow-hidden border border-emerald-200/90 animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="bg-[#f0fdf4] px-5 py-4 sm:px-6 sm:py-5 text-neutral-900 flex items-center justify-between border-b-2 border-[#166534]/30 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#166534] flex items-center justify-center text-white shadow-xs">
                  <Check className="w-6 h-6 stroke-[3]" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-lg font-black tracking-wide text-[#166534]">
                      READY FOR PICKUP
                    </h3>
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-[#166534] border border-emerald-300 font-mono">
                      {readyBikes.length} {readyBikes.length === 1 ? 'Bike' : 'Bikes'}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-600 mt-0.5">
                    Live Cloud Firestore status of bikes ready for customer collection
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {readyBikes.length > 0 && (
                  <button
                    type="button"
                    onClick={handleAllPicked}
                    className="px-3.5 py-1.5 bg-[#166534] hover:bg-[#15803d] active:scale-95 text-white font-bold text-xs rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
                    title="Mark all bikes as picked up"
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                    <span className="hidden sm:inline">All Picked</span>
                    <span>({readyBikes.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowReadyModal(false)}
                  className="w-9 h-9 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-200 flex items-center justify-center text-neutral-600 hover:text-neutral-900 transition-colors cursor-pointer"
                  title="Close modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 bg-neutral-50/50">
              {readyBikes.length === 0 ? (
                /* Blank Screen with Relevant Info */
                <div className="py-10 px-4 text-center max-w-lg mx-auto space-y-6">
                  <div className="w-20 h-20 rounded-full bg-emerald-50 border-2 border-emerald-100 flex items-center justify-center mx-auto text-emerald-600 shadow-inner">
                    <CheckCircle2 className="w-10 h-10 stroke-[2]" />
                  </div>

                  <div>
                    <h4 className="text-xl font-black text-neutral-900 tracking-tight">
                      No Bikes Currently Ready for Pickup
                    </h4>
                    <p className="text-xs sm:text-sm text-neutral-500 mt-2 leading-relaxed">
                      All serviced bikes have been collected. Once a bike in the <strong className="text-blue-700">IN SERVICING</strong> bay is marked ready, it will appear here and announce to the TV display.
                    </p>
                  </div>

                  {/* Workshop Live Status Telemetry */}
                  <div className="grid grid-cols-3 gap-3 pt-2">
                    <div className="bg-white border border-neutral-200/90 rounded-2xl p-3.5 text-center shadow-xs">
                      <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
                        Waiting in Queue
                      </span>
                      <span className="text-2xl font-black text-neutral-900 font-mono mt-0.5 block">
                        {displayActiveQueue.length}
                      </span>
                      <span className="text-[10px] text-neutral-400 font-mono">active_queue</span>
                    </div>

                    <div className="bg-white border border-blue-200/90 rounded-2xl p-3.5 text-center shadow-xs">
                      <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider block">
                        In Servicing
                      </span>
                      <span className="text-2xl font-black text-blue-900 font-mono mt-0.5 block">
                        {displayInServicingBikes.length}
                      </span>
                      <span className="text-[10px] text-blue-500 font-mono">in_progress</span>
                    </div>

                    <div className="bg-white border border-emerald-200/90 rounded-2xl p-3.5 text-center shadow-xs">
                      <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block">
                        Ready for Pickup
                      </span>
                      <span className="text-2xl font-black text-emerald-900 font-mono mt-0.5 block">
                        {displayReadyBikes.length}
                      </span>
                      <span className="text-[10px] text-emerald-500 font-mono">ready_for_pickup</span>
                    </div>
                  </div>

                  <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-2xl p-4 text-xs text-neutral-700 text-left flex items-start gap-3">
                    <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold text-emerald-950">Workshop Dispatch Flow:</p>
                      <p className="text-neutral-600 leading-relaxed">
                        1. Add Bike to queue &rarr; 2. Click <strong>Servicing</strong> to start on bay &rarr; 3. Click <strong>Mark Ready</strong> to move here &rarr; 4. Click <strong>Picked</strong> when collected.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowReadyModal(false)}
                    className="px-6 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer shadow-sm"
                  >
                    Close Screen
                  </button>
                </div>
              ) : (
                /* Ready Bikes Grid */
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {displayReadyBikes.map((bike) => (
                    <div
                      key={bike.id}
                      className="bg-white border-2 border-[#166534] rounded-2xl p-4 text-neutral-900 shadow-xs flex items-center justify-between gap-3 hover:shadow-md transition-all"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xl font-black text-[#166534] tracking-tight">
                            #{bike.bikeNumber}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-[#166534] border border-emerald-200 uppercase font-mono">
                            Ready
                          </span>
                        </div>
                        <div className="text-xs font-mono mt-1.5 space-y-0.5">
                          <div className="text-neutral-600">Queued: <span className="font-medium text-neutral-800">{bike.arrivedTime}</span></div>
                          <div className="text-[#166534] font-bold">Ready: <span>{bike.readyTime}</span></div>
                          {bike.date && <div className="text-[10px] text-neutral-400">{bike.date}</div>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        {/* Push back to IN PROGRESS (In Servicing) if marked ready by mistake */}
                        <button
                          type="button"
                          onClick={() => handlePushBackToInProgress(bike)}
                          title={`Push Bike #${bike.bikeNumber} back to IN PROGRESS (In Servicing)`}
                          className="px-2.5 sm:px-3 py-2 sm:py-2.5 bg-rose-50 hover:bg-rose-100 active:scale-95 text-[#be123c] border border-rose-200 hover:border-rose-300 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                        >
                          <RotateCcw className="w-3.5 h-3.5 stroke-[2.4]" />
                          <span className="hidden sm:inline">In Progress</span>
                          <span className="sm:hidden text-[11px]">Back</span>
                        </button>

                        {/* Notify Bell */}
                        <button
                          type="button"
                          onClick={() => handleSendNotification(bike)}
                          title="Trigger announcement on TV screen"
                          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer border shadow-2xs ${
                            notifyingBikeNumber === bike.bikeNumber
                              ? 'bg-amber-500 text-white border-amber-600 scale-110 shadow-md shadow-amber-500/30'
                              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200 hover:scale-105 active:scale-95'
                          }`}
                        >
                          <Bell
                            className={`w-4 h-4 transition-transform ${
                              notifyingBikeNumber === bike.bikeNumber
                                ? 'fill-white text-white animate-bounce'
                                : 'fill-emerald-600/20 text-emerald-700'
                            }`}
                          />
                        </button>

                        {/* Picked Button */}
                        <button
                          type="button"
                          onClick={() => handleMarkPicked(bike.id)}
                          className="px-4 py-2.5 bg-[#166534] hover:bg-[#15803d] active:scale-95 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                          title="Mark collected by customer"
                        >
                          <Check className="w-4 h-4 stroke-[3]" />
                          <span>Picked</span>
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

      {/* 10. SERVICED TODAY ON-DEMAND POPUP DIALOG */}
      <ServicedTodayDialog
        open={showServicedTodayDialog}
        loading={servicedTodayLoading}
        error={servicedTodayError}
        stats={servicedTodayStats}
        onClose={clearTodayServicedStatsDialogState}
      />

      {/* 11. REMOVE BIKE CONFIRMATION MODAL */}
      {confirmDeleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isRemovingBike) setConfirmDeleteTarget(null);
          }}
        >
          <div
            className="bg-white rounded-3xl p-6 shadow-2xl border border-neutral-100 max-w-md w-full space-y-4 animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-100">
                <Trash2 className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <h3 className="font-bold text-neutral-900 text-base">
                  Remove Bike #{confirmDeleteTarget.bikeNumber}
                </h3>
                <p className="text-xs text-neutral-500">
                  {confirmDeleteTarget.source === 'in_servicing'
                    ? 'From IN SERVICING list'
                    : 'From ACTIVE SERVICE QUEUE'}
                </p>
              </div>
            </div>

            <p className="text-xs text-neutral-600 leading-relaxed">
              Are you sure you want to remove bike{' '}
              <strong className="text-neutral-900">#{confirmDeleteTarget.bikeNumber}</strong> from{' '}
              <strong className="text-neutral-900">
                {confirmDeleteTarget.source === 'in_servicing'
                  ? 'IN SERVICING'
                  : 'ACTIVE SERVICE QUEUE'}
              </strong>
              ? This will remove it from the live queue and waiting area display.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTarget(null)}
                disabled={isRemovingBike}
                className="px-4 py-2.5 rounded-xl border border-neutral-200 text-neutral-700 text-xs font-bold hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRemoveBike}
                disabled={isRemovingBike}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-[0.98] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center gap-2 disabled:opacity-60"
              >
                {isRemovingBike ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Removing...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove Bike</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 12. HIDDEN TRIPLE-CLICK ARRIVAL TIME EDITOR POPUP */}
      {timeEditTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => {
            if (!isSavingEditedTime) setTimeEditTarget(null);
          }}
        >
          <form
            onSubmit={handleSaveEditedTime}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl p-4 shadow-2xl border border-neutral-200 w-full max-w-[300px] space-y-3.5 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-[#1ea74d] flex items-center justify-center border border-emerald-200 shrink-0">
                  <Clock className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-neutral-900 leading-tight">
                    #{timeEditTarget.bikeNumber}
                  </h3>
                  <p className="text-[11px] font-mono text-neutral-500">
                    {timeEditTarget.date || 'Edit Queue Time'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingEditedTime}
                onClick={() => setTimeEditTarget(null)}
                className="p-1 rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 cursor-pointer transition-colors disabled:opacity-50"
                aria-label="Close time editor"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="queue-card-time-input"
                className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600"
              >
                Arrival Time
              </label>
              <input
                id="queue-card-time-input"
                type="time"
                required
                autoFocus
                value={editTimeValue}
                onChange={(e) => setEditTimeValue(e.target.value)}
                className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-sm font-mono font-bold text-neutral-900 focus:outline-none focus:border-[#1ea74d]"
              />
              {editedTimePreview && (
                <div className="flex items-center justify-between text-[11px] font-mono px-2.5 py-1.5 rounded-lg bg-emerald-50/70 border border-emerald-200/70 text-emerald-900">
                  <span>{editedTimePreview.arrivalTime}</span>
                  <span className="font-bold">Queue #{editedTimePreview.newPosition}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTimeEditTarget(null)}
                disabled={isSavingEditedTime}
                className="px-3.5 py-2 rounded-xl border border-neutral-200 text-neutral-700 text-xs font-bold hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEditedTime || !editTimeValue}
                className="px-4 py-2 rounded-xl bg-[#1ea74d] hover:bg-[#188a3f] active:scale-[0.98] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
              >
                {isSavingEditedTime ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Update</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
          </div>
        )}
      </div>
    </div>
  );
};
