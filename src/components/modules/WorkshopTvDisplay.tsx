import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Check, 
  Calendar, 
  Pencil, 
  ChevronLeft, 
  ChevronRight, 
  Volume2, 
  VolumeX, 
  Wrench,
  Clock,
  Sparkles,
  Tv,
  Play,
  Pause
} from 'lucide-react';
import { ReadyBikeItem, ActiveBikeItem, InServicingBikeItem } from './ServiceQueueManager';
import { 
  subscribeToActiveQueue, 
  subscribeToInProgress, 
  subscribeToReadyForPickup,
  subscribeToTvAnnouncements 
} from '../../services/firebaseQueueService';
import {
  subscribeToYoutubePlaylist,
  updatePlaybackStateInRtdb,
  YoutubePlaylistItem,
  YoutubePlaylistNodeData,
  YoutubePlaybackCommand,
} from '../../services/firebaseYoutubeService';

export type TvSwitchAnimationType = 'flip3d' | 'slide' | 'morph';

interface WorkshopTvDisplayProps {
  readyBikes: ReadyBikeItem[];
  inServicingBikes?: InServicingBikeItem[];
  activeQueue: ActiveBikeItem[];
  onExit: () => void;
  soundEnabled?: boolean;
}

interface SpotlightAnimationState {
  bikeNumber: string;
  targetView: 'ready' | 'in_progress';
  phase: 'rising-start' | 'rising' | 'spotlight' | 'landing';
  arrivedTime?: string;
  readyTime?: string;
  serviceStartTime?: string;
}

export const WorkshopTvDisplay: React.FC<WorkshopTvDisplayProps> = ({
  readyBikes: initialReadyBikes,
  inServicingBikes: initialInProgressBikes = [],
  activeQueue: initialActiveQueue,
  onExit,
  soundEnabled = true,
}) => {
  const dedupeByBike = <T extends { bikeNumber: string }>(list: T[]): T[] => {
    const seen = new Set<string>();
    return list.filter((item) => {
      const clean = item.bikeNumber.replace(/^#/, '').trim();
      if (!clean || seen.has(clean)) return false;
      seen.add(clean);
      return true;
    });
  };

  // 1. Live synchronized collections driven incrementally by Firestore granular listeners
  const [liveReadyBikes, setLiveReadyBikes] = useState<ReadyBikeItem[]>([]);
  const [liveInProgressBikes, setLiveInProgressBikes] = useState<InServicingBikeItem[]>([]);
  const [liveActiveQueue, setLiveActiveQueue] = useState<ActiveBikeItem[]>([]);

  // Hydration settle tracker so initial onSnapshot burst does not falsely announce existing ready bikes
  const isReadyHydratedRef = useRef<boolean>(false);
  const readyHydrationTimerRef = useRef<any>(null);
  const prevLastAnnouncedMillisRef = useRef<Map<string, number>>(new Map());
  const triggerAnimationRef = useRef<
    ((bikeNumber: string, targetView: 'ready' | 'in_progress', details?: { arrivedTime?: string; readyTime?: string; serviceStartTime?: string }) => void) | null
  >(null);

  // Direct Granular Firestore listeners so TV remains live even in standalone fullscreen
  useEffect(() => {
    const sortActive = (list: ActiveBikeItem[]) =>
      dedupeByBike([...list].sort((a, b) => (a.arrivedTimestamp || 0) - (b.arrivedTimestamp || 0)));

    const sortProgress = (list: InServicingBikeItem[]) =>
      dedupeByBike(
        [...list].sort((a, b) => {
          const startDiff = (a.serviceStartTimestamp || a.arrivedTimestamp || 0) - (b.serviceStartTimestamp || b.arrivedTimestamp || 0);
          if (startDiff !== 0) return startDiff;
          return (a.arrivedTimestamp || 0) - (b.arrivedTimestamp || 0);
        })
      );

    const sortReady = (list: ReadyBikeItem[]) =>
      dedupeByBike([...list].sort((a, b) => (a.readyTimestamp || 0) - (b.readyTimestamp || 0)));

    const scheduleReadyHydrated = (delay = 700) => {
      if (isReadyHydratedRef.current) return;
      if (readyHydrationTimerRef.current) clearTimeout(readyHydrationTimerRef.current);
      readyHydrationTimerRef.current = setTimeout(() => {
        isReadyHydratedRef.current = true;
      }, delay);
    };
    scheduleReadyHydrated(900);

    const unsubActive = subscribeToActiveQueue({
      onChildAdded: (r) => {
        const item: ActiveBikeItem = {
          id: r.id,
          bikeNumber: r.bikeNumber,
          arrivedTime: r.arrivalTime,
          arrivedTimestamp: r.entryTimeMillis,
          status: r.status,
          date: r.date,
          jobCardId: r.jobCardId,
        };
        if (isReadyHydratedRef.current) {
          onQueueActivityInterruptRef.current?.();
        }
        setLiveActiveQueue((prev) => sortActive([...prev.filter((b) => b.id !== item.id && b.bikeNumber !== item.bikeNumber), item]));
      },
      onChildChanged: (r) => {
        const item: ActiveBikeItem = {
          id: r.id,
          bikeNumber: r.bikeNumber,
          arrivedTime: r.arrivalTime,
          arrivedTimestamp: r.entryTimeMillis,
          status: r.status,
          date: r.date,
          jobCardId: r.jobCardId,
        };
        if (isReadyHydratedRef.current) {
          onQueueActivityInterruptRef.current?.();
        }
        setLiveActiveQueue((prev) => {
          const exists = prev.some((b) => b.id === item.id || b.bikeNumber === item.bikeNumber);
          return sortActive(exists ? prev.map((b) => (b.id === item.id || b.bikeNumber === item.bikeNumber ? item : b)) : [...prev, item]);
        });
      },
      onChildRemoved: (id, bikeNumber) => {
        const clean = bikeNumber?.replace(/^#/, '').trim();
        if (isReadyHydratedRef.current) {
          onQueueActivityInterruptRef.current?.();
        }
        setLiveActiveQueue((prev) => prev.filter((b) => b.id !== id && (!clean || b.bikeNumber !== clean)));
      },
    });

    const unsubProgress = subscribeToInProgress({
      onChildAdded: (r) => {
        const item: InServicingBikeItem = {
          id: r.id,
          bikeNumber: r.bikeNumber,
          arrivedTime: r.arrivalTime,
          serviceStartTime: r.serviceStartTime,
          arrivedTimestamp: r.entryTimeMillis,
          serviceStartTimestamp: r.serviceStartTimeMillis || r.entryTimeMillis,
          date: r.date,
          status: r.status,
          jobCardId: r.jobCardId,
          pushedBack: r.pushedBack,
          silent: r.silent,
        };
        if (isReadyHydratedRef.current) {
          onQueueActivityInterruptRef.current?.();
        }
        setLiveInProgressBikes((prev) => sortProgress([...prev.filter((b) => b.id !== item.id && b.bikeNumber !== item.bikeNumber), item]));
      },
      onChildChanged: (r) => {
        const item: InServicingBikeItem = {
          id: r.id,
          bikeNumber: r.bikeNumber,
          arrivedTime: r.arrivalTime,
          serviceStartTime: r.serviceStartTime,
          arrivedTimestamp: r.entryTimeMillis,
          serviceStartTimestamp: r.serviceStartTimeMillis || r.entryTimeMillis,
          date: r.date,
          status: r.status,
          jobCardId: r.jobCardId,
          pushedBack: r.pushedBack,
          silent: r.silent,
        };
        if (isReadyHydratedRef.current) {
          onQueueActivityInterruptRef.current?.();
        }
        setLiveInProgressBikes((prev) => {
          const exists = prev.some((b) => b.id === item.id || b.bikeNumber === item.bikeNumber);
          return sortProgress(exists ? prev.map((b) => (b.id === item.id || b.bikeNumber === item.bikeNumber ? item : b)) : [...prev, item]);
        });
      },
      onChildRemoved: (id, bikeNumber) => {
        const clean = bikeNumber?.replace(/^#/, '').trim();
        if (isReadyHydratedRef.current) {
          onQueueActivityInterruptRef.current?.();
        }
        setLiveInProgressBikes((prev) => prev.filter((b) => b.id !== id && (!clean || b.bikeNumber !== clean)));
      },
    });

    const unsubReady = subscribeToReadyForPickup({
      onChildAdded: (r) => {
        scheduleReadyHydrated(500);
        if (r.lastAnnouncedMillis) {
          prevLastAnnouncedMillisRef.current.set(r.id, r.lastAnnouncedMillis);
        }
        const item: ReadyBikeItem = {
          id: r.id,
          bikeNumber: r.bikeNumber,
          arrivedTime: r.arrivalTime,
          readyTime: r.completionTime,
          arrivedTimestamp: r.entryTimeMillis,
          readyTimestamp: r.readyTimeMillis || r.completionTimeMillis || r.entryTimeMillis,
          date: r.date,
          status: r.status,
          jobCardId: r.jobCardId,
        };
        if (isReadyHydratedRef.current) {
          onQueueActivityInterruptRef.current?.();
        }
        setLiveReadyBikes((prev) => sortReady([...prev.filter((b) => b.id !== item.id && b.bikeNumber !== item.bikeNumber), item]));
      },
      onChildChanged: (r) => {
        const prevAnn = prevLastAnnouncedMillisRef.current.get(r.id) || 0;
        if (r.lastAnnouncedMillis && r.lastAnnouncedMillis > prevAnn) {
          prevLastAnnouncedMillisRef.current.set(r.id, r.lastAnnouncedMillis);
          const lastFired = recentlyAnnouncedRef.current.get(`ready_${r.bikeNumber}`) || 0;
          if (isReadyHydratedRef.current && Date.now() - lastFired > 2500) {
            recentlyAnnouncedRef.current.set(`ready_${r.bikeNumber}`, Date.now());
            onQueueActivityInterruptRef.current?.();
            triggerAnimationRef.current?.(r.bikeNumber, 'ready', {
              arrivedTime: r.arrivalTime,
              readyTime: r.completionTime,
            });
          }
        } else if (isReadyHydratedRef.current) {
          onQueueActivityInterruptRef.current?.();
        }
        const item: ReadyBikeItem = {
          id: r.id,
          bikeNumber: r.bikeNumber,
          arrivedTime: r.arrivalTime,
          readyTime: r.completionTime,
          arrivedTimestamp: r.entryTimeMillis,
          readyTimestamp: r.readyTimeMillis || r.completionTimeMillis || r.entryTimeMillis,
          date: r.date,
          status: r.status,
          jobCardId: r.jobCardId,
        };
        setLiveReadyBikes((prev) => {
          const exists = prev.some((b) => b.id === item.id || b.bikeNumber === item.bikeNumber);
          return sortReady(exists ? prev.map((b) => (b.id === item.id || b.bikeNumber === item.bikeNumber ? item : b)) : [...prev, item]);
        });
      },
      onChildRemoved: (id, bikeNumber) => {
        prevLastAnnouncedMillisRef.current.delete(id);
        const clean = bikeNumber?.replace(/^#/, '').trim();
        if (isReadyHydratedRef.current) {
          onQueueActivityInterruptRef.current?.();
        }
        setLiveReadyBikes((prev) => prev.filter((b) => b.id !== id && (!clean || b.bikeNumber !== clean)));
      },
    });

    return () => {
      if (readyHydrationTimerRef.current) clearTimeout(readyHydrationTimerRef.current);
      unsubActive();
      unsubProgress();
      unsubReady();
      animationTimersRef.current.forEach((t) => clearTimeout(t));
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // 2. Dual-View Mode State: 'ready' (READY FOR PICKUP) vs 'in_progress' (IN SERVICING)
  const [viewMode, setViewMode] = useState<'ready' | 'in_progress'>('ready');

  // 3. 30-Second Rotation & Animations State
  const [animationType, setAnimationType] = useState<TvSwitchAnimationType>('flip3d');
  const [isTransitioning, setIsTransitioning] = useState<boolean>(false);

  // Button 3D coin flip trigger on screen view changes and exit
  const [btnFlipKey, setBtnFlipKey] = useState<number>(0);
  const [isBtnExiting, setIsBtnExiting] = useState<boolean>(false);

  // Trigger 3D flip animation on the button whenever the TV viewMode switches
  useEffect(() => {
    setBtnFlipKey((prev) => prev + 1);
  }, [viewMode]);

  // Animation modes rotation order
  const animationList: TvSwitchAnimationType[] = ['flip3d', 'slide', 'morph'];

  // 4. Perfect 3-Phase Animation State
  const [spotlight, setSpotlight] = useState<SpotlightAnimationState | null>(null);
  const [shockwave, setShockwave] = useState<{ targetView: 'ready' | 'in_progress'; active: boolean } | null>(null);
  const [justLandedBikeId, setJustLandedBikeId] = useState<string | null>(null);
  const [soundMuted, setSoundMuted] = useState<boolean>(!soundEnabled);
  const soundMutedRef = useRef<boolean>(soundMuted);
  useEffect(() => {
    soundMutedRef.current = soundMuted;
  }, [soundMuted]);

  // 5. 2-Hour Filter for Ready Bikes on TV screen & Sizing
  const [nowTicker, setNowTicker] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setNowTicker(Date.now());
    }, 30000); // Ticker every 30 seconds to automatically drop bikes older than 2 hours
    return () => clearInterval(timer);
  }, []);

  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
  // Ready bikes displayed on TV only for the last 2 hours
  const displayReadyBikes = useMemo(() => {
    const cutoff = nowTicker - TWO_HOURS_MS;
    return liveReadyBikes.filter((bike) => {
      const ts =
        typeof bike.readyTimestamp === 'number' && !isNaN(bike.readyTimestamp) && bike.readyTimestamp > 0
          ? bike.readyTimestamp
          : typeof bike.arrivedTimestamp === 'number' && !isNaN(bike.arrivedTimestamp) && bike.arrivedTimestamp > 0
          ? bike.arrivedTimestamp
          : Date.now();
      return ts >= cutoff;
    });
  }, [liveReadyBikes, nowTicker]);

  // Up to 6 bikes in a single row by shrinking cards
  const itemsPerPage = 6;
  const rawItems = viewMode === 'ready' ? displayReadyBikes : liveInProgressBikes;
  // While a bike is animating in spotlight, hide it from the top grid shelf so it does NOT duplicate or pop early!
  const currentItems = spotlight
    ? rawItems.filter((item) => item.bikeNumber !== spotlight.bikeNumber)
    : rawItems;
  const totalPages = Math.max(1, Math.ceil(currentItems.length / itemsPerPage));
  const [currentPage, setCurrentPage] = useState<number>(0);

  // Reset page if out of bounds on view switch
  useEffect(() => {
    setCurrentPage(0);
  }, [viewMode]);

  // Active SpeechSynthesis utterance reference to prevent Chromium garbage collection
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  // Refs for tracking previous lists to reliably detect bike transitions
  const prevActiveNumbersRef = useRef<Set<string>>(new Set());
  const prevProgressNumbersRef = useRef<Set<string>>(new Set());
  const prevReadyNumbersRef = useRef<Set<string>>(new Set());
  const recentlyAnnouncedRef = useRef<Map<string, number>>(new Map());
  const suppressedNumbersRef = useRef<Set<string>>(new Set());
  const isInitialMount = useRef<boolean>(true);
  const animationTimersRef = useRef<any[]>([]);

  // Listen for broadcast suppression events (e.g., bike pushed back to in_progress)
  useEffect(() => {
    const handleSuppress = (e: any) => {
      const bikeNo = e?.detail?.bikeNumber;
      if (bikeNo) {
        const clean = String(bikeNo).replace(/^#/, '').trim();
        suppressedNumbersRef.current.add(clean);
        recentlyAnnouncedRef.current.set(`progress_${clean}`, Date.now() + 600000);
      }
    };

    window.addEventListener('aat-suppress-announcement', handleSuppress);
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel('aat_tv_announcements');
      bc.onmessage = (ev) => {
        if (ev?.data?.type === 'suppress' && ev.data.bikeNumber) {
          const clean = String(ev.data.bikeNumber).replace(/^#/, '').trim();
          suppressedNumbersRef.current.add(clean);
          recentlyAnnouncedRef.current.set(`progress_${clean}`, Date.now() + 600000);
        }
      };
    } catch (e) {
      // BroadcastChannel optional
    }

    return () => {
      window.removeEventListener('aat-suppress-announcement', handleSuppress);
      if (bc) bc.close();
    };
  }, []);

  // Audio synthesizer & chime helper
  const playChime = (type: 'ready' | 'in_progress') => {
    if (soundMutedRef.current) return;
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === 'ready') {
        // High melodious chime
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
        osc.frequency.setValueAtTime(880.00, audioCtx.currentTime + 0.12); // A5
        gain.gain.setValueAtTime(0.25, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.45);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.5);
      } else {
        // Tech workshop alert tone
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440.00, audioCtx.currentTime); // A4
        osc.frequency.setValueAtTime(659.25, audioCtx.currentTime + 0.12); // E5
        gain.gain.setValueAtTime(0.22, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.45);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.5);
      }
    } catch {
      // AudioContext unavailable
    }
  };

// Helper to spell out each digit of bike number (e.g. 35783 -> "three, five, seven, eight, three")
const formatBikeNumberToWords = (bikeNumber: string): string => {
  const digitWords: Record<string, string> = {
    '0': 'zero',
    '1': 'one',
    '2': 'two',
    '3': 'three',
    '4': 'four',
    '5': 'five',
    '6': 'six',
    '7': 'seven',
    '8': 'eight',
    '9': 'nine',
  };

  return bikeNumber
    .split('')
    .map((char) => digitWords[char] || char)
    .join(', ');
};

  // Pre-load voices for SpeechSynthesis
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    }
  }, []);

  const playVoiceAnnouncement = (text: string, onComplete: () => void) => {
    if (soundMutedRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setTimeout(onComplete, 3500);
      return;
    }

    try {
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }

      const utterance = new SpeechSynthesisUtterance(text);
      activeUtteranceRef.current = utterance;
      
      // Slower, clear, natural pace for single digit pronunciation (0.78)
      utterance.rate = 0.78;
      utterance.pitch = 1.05;
      utterance.volume = 1;

      // Select realistic female voice from available browser voices
      const voices = window.speechSynthesis.getVoices();
      if (voices && voices.length > 0) {
        const preferredFemaleKeywords = [
          'samantha', 'karen', 'victoria', 'zira', 'jenny', 'aria', 'female',
          'google us english', 'google uk english female', 'moira', 'tessa', 
          'ava', 'serena', 'susan', 'allison', 'catherine', 'hazel', 'stephanie',
          'en-us-neural2-f', 'en-us-wavenet-f', 'f0', 'f1', 'female'
        ];

        const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
        let selectedVoice: SpeechSynthesisVoice | null = null;

        for (const kw of preferredFemaleKeywords) {
          const match = enVoices.find((v) => v.name.toLowerCase().includes(kw));
          if (match) {
            selectedVoice = match;
            break;
          }
        }

        if (!selectedVoice) {
          selectedVoice = voices.find(
            (v) => v.name.toLowerCase().includes('female') || v.name.toLowerCase().includes('woman')
          ) || null;
        }

        if (!selectedVoice && enVoices.length > 0) {
          selectedVoice = enVoices[0];
        }

        if (selectedVoice) {
          utterance.voice = selectedVoice;
        }
      }

      let called = false;
      const finish = () => {
        if (!called) {
          called = true;
          activeUtteranceRef.current = null;
          onComplete();
        }
      };

      utterance.onend = finish;
      utterance.onerror = finish;

      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }

      window.speechSynthesis.speak(utterance);

      // Safe fallback timeout matching speech text length
      const estimatedDurationMs = Math.max(5000, Math.min(12000, text.length * 90));
      setTimeout(finish, estimatedDurationMs);
    } catch {
      setTimeout(onComplete, 3500);
    }
  };

  // Trigger the Perfect 3-Phase Animation
  const triggerThreePhaseAnimation = (
    bikeNumber: string,
    targetView: 'ready' | 'in_progress',
    details?: { arrivedTime?: string; readyTime?: string; serviceStartTime?: string }
  ) => {
    // Clear any previous running animation timers
    animationTimersRef.current.forEach((t) => clearTimeout(t));
    animationTimersRef.current = [];

    // 0. Automatically switch display to target view immediately!
    setViewMode(targetView);

    // Play initial sound chime
    playChime(targetView);

    // Phase 1 (Rising Upward - starting position):
    setSpotlight({
      bikeNumber,
      targetView,
      phase: 'rising-start',
      arrivedTime: details?.arrivedTime || 'Just now',
      readyTime: details?.readyTime || 'Just now',
      serviceStartTime: details?.serviceStartTime || 'Just now',
    });

    // Smoothly animate towards center spotlight over 750ms
    const t1 = setTimeout(() => {
      setSpotlight((prev) => (prev ? { ...prev, phase: 'rising' } : null));
    }, 40);
    animationTimersRef.current.push(t1);

    // Phase 2: Center Spotlight (at 790ms)
    const t2 = setTimeout(() => {
      setSpotlight((prev) => (prev ? { ...prev, phase: 'spotlight' } : null));

      const spokenDigits = formatBikeNumberToWords(bikeNumber);

      const announcement =
        targetView === 'ready'
          ? `Attention please! Bike number ${spokenDigits} is ready. I repeat, bike number ${spokenDigits} is ready.`
          : `Bike number ${spokenDigits} has entered the workshop and is now in servicing.`;

      playVoiceAnnouncement(announcement, () => {
        // Phase 3: Graceful Landing (750ms glide into top shelf section)
        setSpotlight((prev) => (prev ? { ...prev, phase: 'landing' } : null));

        const t3 = setTimeout(() => {
          // Landing finished: trigger celebratory shockwave ripple & highlight
          setSpotlight(null);
          setShockwave({ targetView, active: true });
          setJustLandedBikeId(bikeNumber);

          // Clear shockwave and highlight after animation
          const t4 = setTimeout(() => {
            setShockwave(null);
          }, 1200);
          const t5 = setTimeout(() => {
            setJustLandedBikeId(null);
          }, 4000);
          animationTimersRef.current.push(t4, t5);
        }, 750);
        animationTimersRef.current.push(t3);
      });
    }, 790);
    animationTimersRef.current.push(t2);
  };

  // 7. Auto-detect real-time bike transitions from Cloud Firestore collections
  useEffect(() => {
    if (isInitialMount.current || !isReadyHydratedRef.current) {
      isInitialMount.current = false;
      // Populate initial numbers without firing animations during initial child hydration
      prevActiveNumbersRef.current = new Set(liveActiveQueue.map((b) => b.bikeNumber));
      prevProgressNumbersRef.current = new Set(liveInProgressBikes.map((b) => b.bikeNumber));
      prevReadyNumbersRef.current = new Set(liveReadyBikes.map((b) => b.bikeNumber));
      return;
    }

    const prevReady = prevReadyNumbersRef.current;
    const now = Date.now();

    // Any bike leaving Ready is immediately suppressed for in_progress announcements
    for (const readyBikeNo of prevReady) {
      if (!liveReadyBikes.some((b) => b.bikeNumber === readyBikeNo)) {
        suppressedNumbersRef.current.add(readyBikeNo);
        recentlyAnnouncedRef.current.set(`progress_${readyBikeNo}`, now + 600000);
      }
    }

    // Detect: Bike newly marked READY FOR PICKUP (Customers waiting)
    const newlyReadyBike = liveReadyBikes.find((b) => {
      const key = `ready_${b.bikeNumber}`;
      const lastAnnounced = recentlyAnnouncedRef.current.get(key) || 0;
      const isSuppressed = suppressedNumbersRef.current.has(b.bikeNumber);
      return !prevReady.has(b.bikeNumber) && !isSuppressed && now - lastAnnounced > 8000;
    });

    if (newlyReadyBike) {
      recentlyAnnouncedRef.current.set(`ready_${newlyReadyBike.bikeNumber}`, now);
      triggerThreePhaseAnimation(newlyReadyBike.bikeNumber, 'ready', {
        arrivedTime: newlyReadyBike.arrivedTime,
        readyTime: newlyReadyBike.readyTime,
      });
    }

    // Update sets for next update
    prevActiveNumbersRef.current = new Set(liveActiveQueue.map((b) => b.bikeNumber));
    prevProgressNumbersRef.current = new Set(liveInProgressBikes.map((b) => b.bikeNumber));
    prevReadyNumbersRef.current = new Set(liveReadyBikes.map((b) => b.bikeNumber));
  }, [liveActiveQueue, liveInProgressBikes, liveReadyBikes]);

  triggerAnimationRef.current = triggerThreePhaseAnimation;

  // 7b. Listen for explicit broadcast TV announcements triggered by the Bell icon (web app & mobile app)
  useEffect(() => {
    const unsub = subscribeToTvAnnouncements((announcement) => {
      if (!announcement || !announcement.bikeNumber) return;

      const targetView = announcement.targetView || 'ready';
      // Update recentlyAnnouncedRef with current timestamp so auto-detector does not duplicate
      recentlyAnnouncedRef.current.set(`${targetView}_${announcement.bikeNumber}`, Date.now());

      // Interrupt idle YouTube playback cleanly back to Service Queue
      onQueueActivityInterruptRef.current?.();

      // Instantly switch view mode and execute full 3-phase visual & audio announcement
      triggerAnimationRef.current?.(announcement.bikeNumber, targetView, {
        arrivedTime: announcement.arrivedTime,
        readyTime: announcement.readyTime,
        serviceStartTime: announcement.serviceStartTime,
      });
    });

    return () => {
      unsub();
    };
  }, []);

  // 7c. YouTube TV Idle Auto-Play, Remote Command Listener (seq deduplicated) & 10-Min Continuous Playback Cycle
  const [ytPlaylist, setYtPlaylist] = useState<YoutubePlaylistItem[]>([]);
  const [ytIdleTimeoutSecs, setYtIdleTimeoutSecs] = useState<number>(120);
  const [ytIdleEnabled, setYtIdleEnabled] = useState<boolean>(true);
  const [isVideoActive, setIsVideoActive] = useState<boolean>(false);
  const [isVideoPaused, setIsVideoPaused] = useState<boolean>(false);
  const [playingVideoIndex, setPlayingVideoIndex] = useState<number>(0);
  const [manualOverrideVideo, setManualOverrideVideo] = useState<{ videoId: string; url: string; title?: string } | null>(null);
  const [remoteToast, setRemoteToast] = useState<string | null>(null);

  const ytPlaylistRef = useRef<YoutubePlaylistItem[]>([]);
  const ytIdleTimeoutSecsRef = useRef<number>(120);
  const ytIdleEnabledRef = useRef<boolean>(true);
  const isVideoActiveRef = useRef<boolean>(false);
  const isVideoPausedRef = useRef<boolean>(false);
  const playingVideoIndexRef = useRef<number>(0);
  const spotlightRef = useRef<SpotlightAnimationState | null>(null);

  const lastQueueActivityRef = useRef<number>(Date.now());
  const videoPlaybackStartedAtRef = useRef<number>(0);
  const videoPositionRef = useRef<number>(0);
  const lastIframeTimeReportRef = useRef<number>(0);
  const videoVolumeRef = useRef<number>(80);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);

  const hasInitializedCmdSeqRef = useRef<boolean>(false);
  const lastHandledCmdSeqRef = useRef<number>(0);
  const onQueueActivityInterruptRef = useRef<(() => void) | null>(null);

  useEffect(() => { ytPlaylistRef.current = ytPlaylist; }, [ytPlaylist]);
  useEffect(() => { ytIdleTimeoutSecsRef.current = ytIdleTimeoutSecs; }, [ytIdleTimeoutSecs]);
  useEffect(() => { ytIdleEnabledRef.current = ytIdleEnabled; }, [ytIdleEnabled]);
  useEffect(() => { isVideoActiveRef.current = isVideoActive; }, [isVideoActive]);
  useEffect(() => { isVideoPausedRef.current = isVideoPaused; }, [isVideoPaused]);
  useEffect(() => { playingVideoIndexRef.current = playingVideoIndex; }, [playingVideoIndex]);
  useEffect(() => { spotlightRef.current = spotlight; }, [spotlight]);

  const showRemoteBanner = (msg: string) => {
    setRemoteToast(msg);
    setTimeout(() => {
      setRemoteToast((curr) => (curr === msg ? null : curr));
    }, 2500);
  };

  const postYoutubeCommand = (func: string, args: any[] = []) => {
    try {
      const win = ytIframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
    } catch {
      // ignore cross-origin postMessage errors
    }
  };

  const startYoutubePlayback = (index: number, override?: { videoId: string; url: string; title?: string }) => {
    const list = ytPlaylistRef.current;
    const item = override || list[index] || list[0];
    if (!item) return;

    const clampedIdx = override
      ? Math.max(0, list.findIndex((v) => v.videoId === override.videoId))
      : list.length > 0
      ? ((index % list.length) + list.length) % list.length
      : 0;

    setManualOverrideVideo(override || null);
    setPlayingVideoIndex(clampedIdx);
    playingVideoIndexRef.current = clampedIdx;
    setIsVideoActive(true);
    isVideoActiveRef.current = true;
    setIsVideoPaused(false);
    isVideoPausedRef.current = false;

    videoPlaybackStartedAtRef.current = Date.now();
    videoPositionRef.current = 0;

    updatePlaybackStateInRtdb({
      isPlaying: true,
      currentVideoId: item.videoId,
      currentUrl: item.url,
      positionSeconds: 0,
      volume: videoVolumeRef.current,
    }).catch(() => {});
  };

  const stopYoutubePlaybackAndShowQueue = (syncRtdb: boolean = true) => {
    const wasActive = isVideoActiveRef.current;
    if (wasActive) {
      postYoutubeCommand('pauseVideo');
    }
    setIsVideoActive(false);
    isVideoActiveRef.current = false;
    setIsVideoPaused(false);
    isVideoPausedRef.current = false;
    setManualOverrideVideo(null);
    videoPositionRef.current = 0;
    lastQueueActivityRef.current = Date.now();

    if (syncRtdb) {
      updatePlaybackStateInRtdb({
        isPlaying: false,
        currentVideoId: '',
        currentUrl: '',
        positionSeconds: 0,
      }).catch(() => {});
    }
  };

  // Wire queue & announcement interrupt handler
  onQueueActivityInterruptRef.current = () => {
    lastQueueActivityRef.current = Date.now();
    if (isVideoActiveRef.current) {
      stopYoutubePlaybackAndShowQueue(true);
    }
  };

  const executeRemoteCommand = (cmd: YoutubePlaybackCommand, list: YoutubePlaylistItem[]) => {
    const action = (cmd.command || cmd.action || 'NONE').toUpperCase();
    const delta = typeof cmd.delta === 'number' && cmd.delta > 0 ? cmd.delta : 10;

    switch (action) {
      case 'PLAY': {
        if (cmd.videoId || cmd.url) {
          const matchIdx = list.findIndex(
            (v) => (cmd.videoId && v.videoId === cmd.videoId) || (cmd.url && v.url === cmd.url)
          );
          if (matchIdx !== -1) {
            if (isVideoActiveRef.current && playingVideoIndexRef.current === matchIdx && isVideoPausedRef.current) {
              setIsVideoPaused(false);
              isVideoPausedRef.current = false;
              postYoutubeCommand('playVideo');
              updatePlaybackStateInRtdb({
                isPlaying: true,
                currentVideoId: list[matchIdx].videoId,
                currentUrl: list[matchIdx].url,
                positionSeconds: Math.round(videoPositionRef.current),
              }).catch(() => {});
            } else {
              startYoutubePlayback(matchIdx);
            }
          } else if (cmd.videoId) {
            startYoutubePlayback(0, {
              videoId: cmd.videoId,
              url: cmd.url || `https://www.youtube.com/watch?v=${cmd.videoId}`,
            });
          }
        } else if (isVideoActiveRef.current && isVideoPausedRef.current) {
          setIsVideoPaused(false);
          isVideoPausedRef.current = false;
          postYoutubeCommand('playVideo');
          const cur = list[playingVideoIndexRef.current] || list[0];
          if (cur) {
            updatePlaybackStateInRtdb({
              isPlaying: true,
              currentVideoId: cur.videoId,
              currentUrl: cur.url,
              positionSeconds: Math.round(videoPositionRef.current),
            }).catch(() => {});
          }
        } else if (list.length > 0) {
          startYoutubePlayback(playingVideoIndexRef.current);
        }
        showRemoteBanner('Remote: PLAY');
        break;
      }
      case 'PAUSE': {
        if (isVideoActiveRef.current) {
          setIsVideoPaused(true);
          isVideoPausedRef.current = true;
          postYoutubeCommand('pauseVideo');
          const cur = list[playingVideoIndexRef.current] || list[0];
          updatePlaybackStateInRtdb({
            isPlaying: false,
            currentVideoId: cur?.videoId || '',
            currentUrl: cur?.url || '',
            positionSeconds: Math.round(videoPositionRef.current),
          }).catch(() => {});
          showRemoteBanner('Remote: PAUSE');
        }
        break;
      }
      case 'STOP': {
        stopYoutubePlaybackAndShowQueue(true);
        showRemoteBanner('Remote: STOP • Queue Shown');
        break;
      }
      case 'NEXT': {
        if (list.length > 0) {
          const nextIdx = (playingVideoIndexRef.current + 1) % list.length;
          startYoutubePlayback(nextIdx);
          showRemoteBanner(`Remote: Next Video (#${nextIdx + 1})`);
        }
        break;
      }
      case 'PREV': {
        if (list.length > 0) {
          const prevIdx = (playingVideoIndexRef.current - 1 + list.length) % list.length;
          startYoutubePlayback(prevIdx);
          showRemoteBanner(`Remote: Previous Video (#${prevIdx + 1})`);
        }
        break;
      }
      case 'FAST_FORWARD':
      case 'SEEK': {
        if (isVideoActiveRef.current) {
          const nextPos = Math.max(0, Math.round(videoPositionRef.current + delta));
          videoPositionRef.current = nextPos;
          postYoutubeCommand('seekTo', [nextPos, true]);
          updatePlaybackStateInRtdb({ positionSeconds: nextPos }).catch(() => {});
          showRemoteBanner(`Remote: +${delta}s Forward`);
        }
        break;
      }
      case 'FAST_REWIND': {
        if (isVideoActiveRef.current) {
          const nextPos = Math.max(0, Math.round(videoPositionRef.current - delta));
          videoPositionRef.current = nextPos;
          postYoutubeCommand('seekTo', [nextPos, true]);
          updatePlaybackStateInRtdb({ positionSeconds: nextPos }).catch(() => {});
          showRemoteBanner(`Remote: -${delta}s Rewind`);
        }
        break;
      }
      case 'VOLUME_UP':
      case 'VOL_UP': {
        const nextVol = Math.min(100, videoVolumeRef.current + 15);
        videoVolumeRef.current = nextVol;
        if (isVideoActiveRef.current) {
          postYoutubeCommand('unMute');
          postYoutubeCommand('setVolume', [nextVol]);
          updatePlaybackStateInRtdb({ volume: nextVol }).catch(() => {});
        }
        showRemoteBanner(`Volume: ${nextVol}%`);
        break;
      }
      case 'VOLUME_DOWN':
      case 'VOL_DOWN': {
        const nextVol = Math.max(0, videoVolumeRef.current - 15);
        videoVolumeRef.current = nextVol;
        if (isVideoActiveRef.current) {
          postYoutubeCommand('setVolume', [nextVol]);
          updatePlaybackStateInRtdb({ volume: nextVol }).catch(() => {});
        }
        showRemoteBanner(`Volume: ${nextVol}%`);
        break;
      }
      default:
        break;
    }
  };

  // Lifecycle-scoped RTDB listener ('TV_DISPLAY' tag) + clean unmount reset
  useEffect(() => {
    const unsubscribe = subscribeToYoutubePlaylist(
      (data: YoutubePlaylistNodeData) => {
        const list = data.playlist || [];
        setYtPlaylist(list);
        ytPlaylistRef.current = list;
        setYtIdleTimeoutSecs(Math.max(10, data.idle_timeout_seconds || 120));
        ytIdleTimeoutSecsRef.current = Math.max(10, data.idle_timeout_seconds || 120);
        setYtIdleEnabled(data.idle_enabled !== false);
        ytIdleEnabledRef.current = data.idle_enabled !== false;

        // If playlist became empty while playing, cleanly return to queue
        if (list.length === 0 && isVideoActiveRef.current) {
          stopYoutubePlaybackAndShowQueue(true);
        }

        // Handle playback_command with monotonic seq deduplication
        const cmd = data.playback_command;
        if (!hasInitializedCmdSeqRef.current) {
          hasInitializedCmdSeqRef.current = true;
          lastHandledCmdSeqRef.current = cmd?.seq || 0;
        } else if (cmd && cmd.seq > 0 && cmd.seq !== lastHandledCmdSeqRef.current) {
          lastHandledCmdSeqRef.current = cmd.seq;
          executeRemoteCommand(cmd, list);
        }
      },
      undefined,
      'TV_DISPLAY'
    );

    return () => {
      unsubscribe();
      if (isVideoActiveRef.current) {
        updatePlaybackStateInRtdb({
          isPlaying: false,
          currentVideoId: '',
          currentUrl: '',
          positionSeconds: 0,
        }).catch(() => {});
      }
    };
  }, []);

  // Listen for YouTube IFrame postMessage telemetry (accurate position + auto-advance on end)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!event.data || typeof event.data !== 'string') return;
      if (!event.origin.includes('youtube.com') && !event.origin.includes('youtube-nocookie.com')) {
        return;
      }
      try {
        const parsed = JSON.parse(event.data);
        if (parsed?.event === 'infoDelivery' && parsed?.info) {
          if (typeof parsed.info.currentTime === 'number') {
            videoPositionRef.current = parsed.info.currentTime;
            lastIframeTimeReportRef.current = Date.now();
          }
          if (parsed.info.playerState === 0 && isVideoActiveRef.current) {
            // Video ended -> loop or advance to next video in playlist
            const list = ytPlaylistRef.current;
            if (list.length > 0) {
              const nextIdx = (playingVideoIndexRef.current + 1) % list.length;
              startYoutubePlayback(nextIdx);
            } else {
              stopYoutubePlaybackAndShowQueue(true);
            }
          }
        }
      } catch {
        // ignore non-JSON postMessages
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Idle timeout & 5-minute continuous playback cycle ticker
  useEffect(() => {
    const FIVE_MINUTES_MS = 5 * 60 * 1000;
    const interval = setInterval(() => {
      const now = Date.now();

      if (!isVideoActiveRef.current) {
        // On Service Queue: flip to Video #1 if idle timeout exceeded
        if (
          ytIdleEnabledRef.current &&
          spotlightRef.current === null &&
          ytPlaylistRef.current.length > 0 &&
          now - lastQueueActivityRef.current >= ytIdleTimeoutSecsRef.current * 1000
        ) {
          startYoutubePlayback(0);
        }
      } else {
        // Currently in video playback mode
        if (!isVideoPausedRef.current && now - lastIframeTimeReportRef.current > 2500) {
          videoPositionRef.current += 1;
        }
        // After 5 minutes continuous playback with no queue updates, locally return to Queue without extra RTDB writes
        if (now - videoPlaybackStartedAtRef.current >= FIVE_MINUTES_MS) {
          stopYoutubePlaybackAndShowQueue(false);
          showRemoteBanner('Returning briefly to Service Queue • Restarting idle timer');
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  const activeYoutubeItem =
    manualOverrideVideo || ytPlaylist[playingVideoIndex] || ytPlaylist[0] || null;
  const activeYoutubeEmbedUrl = useMemo(() => {
    if (!isVideoActive || !activeYoutubeItem?.videoId) return '';
    const originParam =
      typeof window !== 'undefined' && window.location?.origin
        ? `&origin=${encodeURIComponent(window.location.origin)}`
        : '';
    return `https://www.youtube.com/embed/${activeYoutubeItem.videoId}?enablejsapi=1&autoplay=1&rel=0&playsinline=1&mute=${
      soundMuted ? 1 : 0
    }${originParam}`;
  }, [isVideoActive, activeYoutubeItem?.videoId, soundMuted]);

  // 8. 30-Second Automatic Flipping with 3 Random Animation Types
  useEffect(() => {
    if (spotlight !== null) return;

    const timer = setInterval(() => {
      // Pick random animation from ['flip3d', 'slide', 'morph']
      const randomAnim = animationList[Math.floor(Math.random() * animationList.length)];
      setAnimationType(randomAnim);

      // Step 1: Trigger Exit Animation
      setIsTransitioning(true);

      setTimeout(() => {
        // Step 2: Switch view mode midway through transition
        setViewMode((m) => (m === 'ready' ? 'in_progress' : 'ready'));
      }, 320);

      setTimeout(() => {
        // Step 3: End transition
        setIsTransitioning(false);
      }, 680);
    }, 30000);

    return () => clearInterval(timer);
  }, [spotlight]);

  // Manual View Switcher with Random Animation
  const handleManualSwitchView = (newMode: 'ready' | 'in_progress') => {
    if (newMode === viewMode) return;
    const randomAnim = animationList[Math.floor(Math.random() * animationList.length)];
    setAnimationType(randomAnim);
    setIsTransitioning(true);
    setTimeout(() => {
      setViewMode(newMode);
    }, 320);
    setTimeout(() => {
      setIsTransitioning(false);
    }, 680);
  };

  // Compute CSS classes based on active animation type
  const getTransitionStyle = () => {
    if (!isTransitioning) {
      if (animationType === 'flip3d') {
        return { animation: 'tv-flip-in 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) forwards' };
      }
      if (animationType === 'slide') {
        return { animation: 'tv-slide-in 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards' };
      }
      return { animation: 'tv-morph-in 0.4s ease-out forwards' };
    } else {
      if (animationType === 'flip3d') {
        return { animation: 'tv-flip-out 0.35s cubic-bezier(0.4, 0, 0.6, 1) forwards' };
      }
      if (animationType === 'slide') {
        return { animation: 'tv-slide-out 0.35s cubic-bezier(0.4, 0, 0.6, 1) forwards' };
      }
      return { animation: 'tv-morph-out 0.35s ease-in forwards' };
    }
  };

  // Sized items for current page (up to 6 bikes in a row)
  const pagedItems = currentItems.slice(
    currentPage * itemsPerPage,
    currentPage * itemsPerPage + itemsPerPage
  );

  return (
    <div className="fixed inset-0 z-50 bg-[#f8fafc] text-neutral-900 flex flex-col select-none overflow-y-auto font-sans">
      {/* BACKGROUND AMBIENT GLOW */}
      <div 
        className={`fixed inset-0 pointer-events-none transition-opacity duration-1000 ${
          viewMode === 'ready' 
            ? 'bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-emerald-100/60 via-transparent to-transparent' 
            : 'bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-rose-100/60 via-transparent to-transparent'
        }`}
      />

      {/* MAIN CONTAINER */}
      <main className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-8 flex-1 flex flex-col gap-6">
        {/* 1. TOP DUAL-VIEW SECTION: "READY FOR PICKUP" OR "IN PROGRESS" */}
        <div className="relative">
          {/* Shockwave Ripple Animation Container when a card gracefully lands */}
          {shockwave && shockwave.active && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-30">
              <div 
                className="w-48 h-48 rounded-full"
                style={{
                  animation: shockwave.targetView === 'ready' 
                    ? 'shockwave-emerald 1.1s cubic-bezier(0.1, 0.8, 0.2, 1) forwards' 
                    : 'shockwave-rose 1.1s cubic-bezier(0.1, 0.8, 0.2, 1) forwards'
                }}
              />
            </div>
          )}

          {/* FLIPPING / SLIDING / MORPHING TOP CONTAINER */}
          <div 
            style={getTransitionStyle()}
            className={`rounded-3xl p-5 sm:p-6 transition-all shadow-xs ${
              viewMode === 'ready'
                ? 'bg-[#f0fdf4] border-2 border-[#166534]'
                : 'bg-[#fff5f7] border-2 border-[#e11d48]'
            }`}
          >
            {/* Header Row with Title on Left and Dual Switcher Pills on Right */}
            <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
              {/* Left side: Icon + Title */}
              <div className="flex items-center gap-3">
                {viewMode === 'ready' ? (
                  <div className="w-8 h-8 rounded-full bg-[#166534] text-white flex items-center justify-center shrink-0 shadow-xs">
                    <Check className="w-5 h-5 stroke-[3]" />
                  </div>
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#be123c] text-white flex items-center justify-center shrink-0 shadow-xs">
                    <Wrench className="w-4 h-4 stroke-[2.5]" />
                  </div>
                )}

                <div>
                  <h2 
                    className={`text-base sm:text-lg lg:text-xl font-black tracking-wider uppercase ${
                      viewMode === 'ready' ? 'text-[#166534]' : 'text-[#be123c]'
                    }`}
                  >
                    {viewMode === 'ready' ? 'READY FOR PICKUP' : 'IN SERVICING'}
                  </h2>
                  <p className="text-[11px] text-neutral-500 font-mono">
                    {viewMode === 'ready' 
                      ? 'Firestore: ready_for_pickup • Ready for customer pickup' 
                      : 'Firestore: in_progress • Under active service on workshop bays'}
                  </p>
                </div>
              </div>

              {/* Right side: Switcher Buttons + Sound Mute/Unmute */}
              <div className="flex items-center gap-2">
                {/* IN PROGRESS Button */}
                <button
                  type="button"
                  onClick={() => handleManualSwitchView('in_progress')}
                  className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black tracking-wider uppercase transition-all flex items-center gap-2 cursor-pointer shadow-xs ${
                    viewMode === 'in_progress'
                      ? 'bg-[#be123c] text-white border-2 border-[#be123c]'
                      : 'bg-white text-[#be123c] border border-rose-200 hover:bg-rose-50'
                  }`}
                >
                  <Wrench className="w-4 h-4 stroke-[2.5]" />
                  <span>IN PROGRESS</span>
                </button>

                {/* READY Button with Red Notification Badge */}
                <button
                  type="button"
                  onClick={() => handleManualSwitchView('ready')}
                  className={`relative px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black tracking-wider uppercase transition-all flex items-center gap-2 cursor-pointer shadow-xs ${
                    viewMode === 'ready'
                      ? 'bg-[#166534] text-white border-2 border-[#166534]'
                      : 'bg-white text-[#166534] border border-emerald-200 hover:bg-emerald-50'
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>READY</span>
                  {liveReadyBikes.length > 0 && (
                    <span className="bg-[#dc2626] text-white text-[10px] font-black rounded-full px-1.5 py-0.2 min-w-[18px] h-[18px] flex items-center justify-center shadow-xs">
                      {liveReadyBikes.length}
                    </span>
                  )}
                </button>

                {/* Pagination Controls if > 6 bikes */}
                {totalPages > 1 && (
                  <div className="flex items-center gap-1 ml-1 bg-white border border-neutral-200 p-0.5 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => (p === 0 ? totalPages - 1 : p - 1))}
                      className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-600 cursor-pointer"
                      title="Previous page"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10px] font-mono font-bold px-1 text-neutral-500">
                      {currentPage + 1}/{totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => (p + 1) % totalPages)}
                      className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-600 cursor-pointer"
                      title="Next page"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Discreet Sound Mute/Unmute */}
                <button
                  type="button"
                  onClick={() => setSoundMuted((m) => !m)}
                  className={`p-2 rounded-xl border transition-colors cursor-pointer shadow-xs ml-1 ${
                    soundMuted
                      ? 'bg-white border-neutral-200 text-neutral-400 hover:text-neutral-600'
                      : viewMode === 'ready'
                      ? 'bg-white border-emerald-300 text-[#166534] hover:bg-emerald-50'
                      : 'bg-white border-rose-300 text-[#be123c] hover:bg-rose-50'
                  }`}
                  title={soundMuted ? 'Unmute voice announcements' : 'Mute voice announcements'}
                >
                  {soundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* SIZED CARDS GRID: UP TO 6 BIKES IN A ROW */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 transition-all duration-300">
              {pagedItems.length === 0 ? (
                <div 
                  className={`col-span-full py-8 px-4 text-center text-sm sm:text-base font-semibold ${
                    viewMode === 'ready' ? 'text-[#166534]' : 'text-[#be123c]'
                  }`}
                >
                  {viewMode === 'ready'
                    ? 'No vehicles currently ready for pickup'
                    : 'No bikes currently in service. Bikes moved from queue will appear here.'}
                </div>
              ) : (
                pagedItems.map((item) => {
                  const isReady = viewMode === 'ready';
                  const readyItem = item as ReadyBikeItem;
                  const inProgressItem = item as InServicingBikeItem;
                  const isJustLanded = justLandedBikeId === item.bikeNumber;

                  return (
                    <div
                      key={item.id}
                      className={`relative rounded-2xl p-4 bg-white border-2 shadow-xs flex flex-col justify-between transition-all duration-300 min-h-[110px] ${
                        isReady ? 'border-[#166534]' : 'border-[#be123c]'
                      } ${
                        isJustLanded
                          ? isReady
                            ? 'ring-4 ring-emerald-500 shadow-emerald-500/50 scale-105'
                            : 'ring-4 ring-rose-500 shadow-rose-500/50 scale-105'
                          : ''
                      }`}
                    >
                      <div 
                        className={`text-2xl sm:text-3xl font-black tracking-tight ${
                          isReady ? 'text-[#166534]' : 'text-[#be123c]'
                        }`}
                      >
                        #{item.bikeNumber}
                      </div>

                      <div className="space-y-1 text-xs font-mono mt-2">
                        <div className="flex items-center gap-1.5 text-neutral-600 truncate">
                          <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          <span className="truncate">Queued: {item.arrivedTime}</span>
                        </div>

                        {isReady ? (
                          <div className="flex items-center gap-1.5 text-[#166534] font-bold truncate">
                            <Check className="w-3.5 h-3.5 text-[#166534] stroke-[3] shrink-0" />
                            <span className="truncate">Ready: {readyItem.readyTime}</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-[#be123c] font-bold truncate">
                            <Wrench className="w-3.5 h-3.5 text-[#be123c] stroke-[2.5] shrink-0" />
                            <span className="truncate">Started: {inProgressItem.serviceStartTime}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* 2. LOWER SECTION: WAITING IN QUEUE (FIRST-IN, FIRST-SERVED ORDER) */}
        <section className="flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <h3 className="text-xs sm:text-sm font-black tracking-wider uppercase text-neutral-900">
                WAITING IN QUEUE (FIRST-IN, FIRST-SERVED ORDER)
              </h3>
              <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono">
                {liveActiveQueue.length} IN QUEUE
              </span>
            </div>

            <span className="text-[11px] text-neutral-400 font-mono">
              Live Realtime Queue
            </span>
          </div>

          {/* Active Queue Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3 items-start content-start">
            {liveActiveQueue.length === 0 ? (
              <div className="col-span-full py-12 text-center text-neutral-400 text-xs sm:text-sm italic bg-white rounded-2xl border border-neutral-200/90 shadow-xs">
                No bikes currently waiting in active queue
              </div>
            ) : (
              liveActiveQueue.map((bike, index) => (
                <div
                  key={bike.id}
                  id={`queue-card-${bike.bikeNumber}`}
                  className="border border-neutral-200/90 bg-white hover:border-emerald-400 rounded-2xl p-4 shadow-xs hover:shadow-md flex flex-col justify-between transition-all min-h-[125px]"
                >
                  <div>
                    {/* Badge Row */}
                    <div className="flex items-center justify-between gap-1 mb-2">
                      <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded-md font-mono">
                        #{index + 1} QUEUE
                      </span>
                      <span className="bg-amber-50 text-amber-700 border border-amber-200 text-[9px] font-bold px-1.5 py-0.5 rounded-md uppercase">
                        {bike.status || 'QUEUED'}
                      </span>
                    </div>

                    {/* Bike Number */}
                    <div className="text-2xl sm:text-3xl font-black text-neutral-900 tracking-tight my-1">
                      #{bike.bikeNumber}
                    </div>
                  </div>

                  {/* Arrival Date & Time */}
                  <div className="text-[11px] text-neutral-500 font-medium flex items-center gap-1.5 font-mono mt-2 pt-2 border-t border-neutral-100">
                    <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <span className="truncate">{bike.date ? `${bike.date} • ${bike.arrivedTime}` : bike.arrivedTime}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </main>

      {/* 3. PERFECT 3-PHASE ANIMATION OVERLAY */}
      {spotlight && (
        <div className="fixed inset-0 z-50 flex items-center justify-center select-none pointer-events-auto">
          {/* Dimmed Background Overlay with Warm Radial Halo */}
          <div 
            className="absolute inset-0 bg-black/75 backdrop-blur-xs transition-opacity duration-700"
            style={{
              background: spotlight.targetView === 'ready'
                ? 'radial-gradient(circle at center, rgba(16, 185, 129, 0.35) 0%, rgba(245, 158, 11, 0.18) 40%, rgba(0, 0, 0, 0.82) 75%)'
                : 'radial-gradient(circle at center, rgba(225, 29, 72, 0.4) 0%, rgba(190, 18, 60, 0.22) 40%, rgba(0, 0, 0, 0.82) 75%)'
            }}
          />

          {/* Animated Card Container with GPU-accelerated graphicsLayer interpolation */}
          <div 
            className="relative z-10 flex flex-col items-center"
            style={{
              willChange: 'transform, opacity',
              transform:
                spotlight.phase === 'rising-start'
                  ? spotlight.targetView === 'in_progress'
                    ? 'translateY(280px) scale(0.75)'
                    : 'translateY(-140px) scale(0.85)'
                  : spotlight.phase === 'rising'
                  ? 'translateY(0) scale(1.2)'
                  : spotlight.phase === 'spotlight'
                  ? 'translateY(0) scale(1.2)'
                  : 'translateY(-220px) scale(0.9)',
              opacity:
                spotlight.phase === 'rising-start'
                  ? 0.7
                  : spotlight.phase === 'landing'
                  ? 0.85
                  : 1,
              transition:
                spotlight.phase === 'rising-start'
                  ? 'none'
                  : 'transform 750ms cubic-bezier(0.16, 1, 0.3, 1), opacity 750ms ease-out',
              animation:
                spotlight.phase === 'spotlight' ? 'breathing-pulse 2.2s infinite ease-in-out' : undefined,
            }}
          >
            {/* The Floating Spotlight Card */}
            <div 
              className={`w-72 sm:w-80 rounded-3xl p-5 shadow-2xl text-white border-2 ${
                spotlight.targetView === 'ready'
                  ? 'bg-gradient-to-br from-[#06200d] to-[#0a3a18] border-emerald-400 shadow-emerald-500/40'
                  : 'bg-gradient-to-br from-[#2b0813] to-[#4c0519] border-rose-400 shadow-rose-500/40'
              }`}
            >
              {/* Header Label with Target Destination */}
              <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3">
                <div className="flex items-center gap-2">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center font-black ${
                    spotlight.targetView === 'ready' ? 'bg-emerald-400 text-neutral-950' : 'bg-rose-500 text-white'
                  }`}>
                    {spotlight.targetView === 'ready' ? (
                      <Check className="w-5 h-5 stroke-[3]" />
                    ) : (
                      <Wrench className="w-5 h-5 stroke-[2.5]" />
                    )}
                  </div>
                  <span className={`text-xs font-black tracking-wider uppercase ${
                    spotlight.targetView === 'ready' ? 'text-emerald-300' : 'text-rose-300'
                  }`}>
                    {spotlight.targetView === 'ready' ? 'READY FOR PICKUP' : 'NOW IN SERVICING'}
                  </span>
                </div>

                {/* Animated Equalizer Bars */}
                <div className="flex items-end gap-1 h-6">
                  <span className="w-1 bg-emerald-400 rounded-full" style={{ animation: 'eq-dance-1 0.7s infinite ease-in-out' }} />
                  <span className="w-1 bg-rose-400 rounded-full" style={{ animation: 'eq-dance-2 0.8s infinite ease-in-out' }} />
                  <span className="w-1 bg-amber-400 rounded-full" style={{ animation: 'eq-dance-3 0.6s infinite ease-in-out' }} />
                  <span className="w-1 bg-emerald-400 rounded-full" style={{ animation: 'eq-dance-4 0.9s infinite ease-in-out' }} />
                  <span className="w-1 bg-rose-400 rounded-full" style={{ animation: 'eq-dance-5 0.75s infinite ease-in-out' }} />
                </div>
              </div>

              {/* Huge Bike Number */}
              <div className="py-2 text-center">
                <span className="text-[10px] font-bold tracking-widest text-neutral-400 uppercase font-mono block">
                  VEHICLE NUMBER
                </span>
                <div className="text-4xl sm:text-5xl font-black tracking-tight text-white mt-1">
                  #{spotlight.bikeNumber}
                </div>
              </div>

              {/* Status Meta */}
              <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between text-xs font-mono text-neutral-300">
                <span>In: {spotlight.arrivedTime}</span>
                <span className={`font-bold ${spotlight.targetView === 'ready' ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {spotlight.targetView === 'ready' ? 'STATUS: READY' : 'STATUS: IN SERVICING'}
                </span>
              </div>
            </div>

            {/* Announcement Subtitle */}
            <div className="mt-4 px-4 py-2 rounded-2xl bg-black/70 border border-white/20 text-xs font-mono text-neutral-200 flex items-center gap-2 backdrop-blur-md max-w-lg text-center shadow-lg">
              <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0 animate-spin" style={{ animationDuration: '4s' }} />
              <span className="leading-snug">
                {spotlight.targetView === 'ready'
                  ? `Attention please! Bike number ${spotlight.bikeNumber} is ready. I repeat, bike number ${spotlight.bikeNumber} is ready.`
                  : `Bike number ${spotlight.bikeNumber} has entered the workshop and is now in servicing.`}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 3b. FULLSCREEN YOUTUBE VIDEO IDLE/REMOTE PLAYER OVERLAY */}
      {isVideoActive && activeYoutubeItem && (
        <div className="fixed inset-0 z-40 bg-black flex flex-col">
          {/* Embedded YouTube Player */}
          <iframe
            ref={ytIframeRef}
            key={activeYoutubeItem.videoId}
            src={activeYoutubeEmbedUrl}
            title={activeYoutubeItem.title || 'Workshop TV YouTube Player'}
            className="w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            onLoad={() => {
              // Subscribe to YouTube iframe events & initialize volume
              try {
                const win = ytIframeRef.current?.contentWindow;
                if (win) {
                  win.postMessage(JSON.stringify({ event: 'listening' }), '*');
                  postYoutubeCommand('setVolume', [videoVolumeRef.current]);
                }
              } catch {
                // ignore
              }
            }}
          />

          {/* Top-left unobtrusive status & return pill */}
          <div className="fixed top-4 left-4 z-50 flex items-center gap-2">
            <button
              type="button"
              onClick={() => stopYoutubePlaybackAndShowQueue(true)}
              className="px-3.5 py-2 rounded-full bg-black/75 hover:bg-black/90 text-white border border-white/20 backdrop-blur-md text-xs font-bold flex items-center gap-2 cursor-pointer shadow-lg transition-all"
            >
              <Tv className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                {isVideoPaused ? 'PAUSED' : 'PLAYING'} #{playingVideoIndex + 1} &bull; Return to Queue
              </span>
            </button>
          </div>

          {/* Remote Command Toast inside Video Mode */}
          {remoteToast && (
            <div className="fixed top-4 right-4 z-50 px-3.5 py-2 rounded-full bg-emerald-950/90 text-emerald-100 border border-emerald-400/50 text-xs font-bold shadow-lg flex items-center gap-2 backdrop-blur-md">
              {isVideoPaused ? <Pause className="w-3.5 h-3.5 text-amber-400" /> : <Play className="w-3.5 h-3.5 text-emerald-400 fill-emerald-400" />}
              <span>{remoteToast}</span>
            </div>
          )}
        </div>
      )}

      {/* Remote Command Toast when on Queue View */}
      {!isVideoActive && remoteToast && (
        <div className="fixed top-4 right-4 z-50 px-3.5 py-2 rounded-full bg-neutral-900/90 text-white border border-emerald-400/50 text-xs font-bold shadow-lg flex items-center gap-2 backdrop-blur-md">
          <Tv className="w-3.5 h-3.5 text-emerald-400" />
          <span>{remoteToast}</span>
        </div>
      )}

      {/* 4. FLOATING ADMIN BUTTON (At exact same position & geometry as the TV button in ServiceQueueManager) */}
      <div className="fixed bottom-5 right-3 sm:right-4 z-50 flex flex-col items-center [perspective:800px]">
        <button
          key={btnFlipKey}
          type="button"
          onClick={() => {
            setIsBtnExiting(true);
            if (isVideoActiveRef.current) {
              stopYoutubePlaybackAndShowQueue(true);
            }
            setTimeout(() => {
              onExit();
            }, 260);
          }}
          className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#1ea74d] hover:bg-[#168a3f] active:scale-95 shadow-xl shadow-emerald-950/40 flex flex-col items-center justify-center text-white cursor-pointer border-2 border-emerald-300/40 hover:brightness-105 transition-all ${
            isBtnExiting ? 'animate-btn-flip-exit' : 'animate-btn-flip-in'
          }`}
          title="Return to Admin Management Portal"
        >
          <Pencil className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.2] text-white" />
          <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-white mt-0.5">
            ADMIN
          </span>
        </button>
      </div>
    </div>
  );
};
