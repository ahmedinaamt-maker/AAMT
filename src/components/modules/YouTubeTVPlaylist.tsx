import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Plus,
  Link2,
  Clock,
  Check,
  Trash2,
  Tv,
  Radio,
  AlertCircle,
  CheckCircle2,
  Film,
  ChevronUp,
  ChevronDown,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  Timer,
} from 'lucide-react';
import {
  subscribeToYoutubePlaylist,
  updateIdleTimeoutInRtdb,
  updateIdleTimeoutSecondsInRtdb,
  savePlaylistToRtdb,
  deleteVideoFromRtdb,
  extractYouTubeVideoId,
  generatePlaylistItemId,
  readCachedYoutubePrefs,
  YoutubePlaylistItem,
  TWELVE_HOURS_MS,
} from '../../services/firebaseYoutubeService';
import { TvRemoteControlModal } from './TvRemoteControlModal';

export type PlaylistItem = YoutubePlaylistItem;

interface YouTubeTVPlaylistProps {
  onBack: () => void;
  onLaunchTvDisplay?: () => void;
}

const QUICK_PRESETS: { label: string; seconds: number; minutesValue: number }[] = [
  { label: '30s Test', seconds: 30, minutesValue: 1 },
  { label: '1 min', seconds: 60, minutesValue: 1 },
  { label: '2 min', seconds: 120, minutesValue: 2 },
  { label: '5 min', seconds: 300, minutesValue: 5 },
];

function formatAddedTime(addedAt: number): string {
  try {
    return new Date(addedAt).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Just now';
  }
}

function formatExpiryRemaining(addedAt: number, nowMs: number): {
  label: string;
  isExpired: boolean;
} {
  const expiresAt = addedAt + TWELVE_HOURS_MS;
  const remainingMs = expiresAt - nowMs;
  if (remainingMs <= 0) {
    return { label: 'Expired', isExpired: true };
  }
  const totalMins = Math.floor(remainingMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours > 0) {
    return { label: `Expires in ${hours}h ${mins}m`, isExpired: false };
  }
  return { label: `Expires in ${Math.max(1, mins)}m`, isExpired: false };
}

export const YouTubeTVPlaylist: React.FC<YouTubeTVPlaylistProps> = ({
  onBack,
  onLaunchTvDisplay,
}) => {
  const initialCache = useMemo(() => readCachedYoutubePrefs(), []);

  // 1. YouTube URL Input
  const [urlInput, setUrlInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // 2. Playlist State (Max 5 URLs) - hydrated from local cache then synced with Firebase RTDB
  const [playlist, setPlaylist] = useState<YoutubePlaylistItem[]>(initialCache.playlist);

  // 3. Idle Timeout Duration (RTDB committed state & local scroll wheel state)
  const [idleMinutes, setIdleMinutes] = useState<number>(initialCache.idle_timeout_minutes);
  const [idleSeconds, setIdleSeconds] = useState<number>(initialCache.idle_timeout_seconds);
  const [wheelMinutes, setWheelMinutes] = useState<number>(initialCache.idle_timeout_minutes);
  const [idleEnabled, setIdleEnabled] = useState<boolean>(initialCache.idle_enabled);
  const [isConfirmSpinning, setIsConfirmSpinning] = useState<boolean>(false);

  // 4. Live Playback State from youtube_playlist/playback_state
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playingVideoId, setPlayingVideoId] = useState<string>('');
  const [showControlsModal, setShowControlsModal] = useState<boolean>(false);
  const [nowTicker, setNowTicker] = useState<number>(() => Date.now());

  // Expiry countdown ticker (every 60s)
  useEffect(() => {
    const interval = setInterval(() => {
      setNowTicker(Date.now());
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  // Lifecycle-scoped Realtime Database subscription ('YOUTUBE_ADMIN' tag)
  useEffect(() => {
    const unsubscribe = subscribeToYoutubePlaylist(
      (data) => {
        setPlaylist(data.playlist || []);
        setIdleMinutes(data.idle_timeout_minutes);
        setIdleSeconds(data.idle_timeout_seconds);
        setWheelMinutes(data.idle_timeout_minutes);
        setIdleEnabled(data.idle_enabled);

        if (data.playback_state) {
          setIsPlaying(Boolean(data.playback_state.isPlaying));
          setPlayingVideoId(data.playback_state.currentVideoId || '');
        } else {
          setIsPlaying(false);
          setPlayingVideoId('');
        }
      },
      undefined,
      'YOUTUBE_ADMIN'
    );

    return () => {
      unsubscribe();
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  // Current playing item or Video #1 default
  const activeVideo = useMemo(() => {
    if (playingVideoId) {
      const found = playlist.find((item) => item.videoId === playingVideoId);
      if (found) return found;
    }
    return playlist[0] || null;
  }, [playlist, playingVideoId]);

  const currentTimeoutBadgeLabel = useMemo(() => {
    if (idleSeconds < 60) {
      return `${idleSeconds}s`;
    }
    const mins = Math.round(idleSeconds / 60);
    return `${mins} ${mins === 1 ? 'Min' : 'Mins'}`;
  }, [idleSeconds]);

  // Add YouTube Video to Playlist and sync to RTDB (max 5 URLs, duplicate check)
  const handleAddVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    setInputError(null);

    if (playlist.length >= 5) {
      setInputError('Maximum 5 playlist URLs allowed. Remove one to add another.');
      return;
    }

    const videoId = extractYouTubeVideoId(urlInput);
    if (!videoId) {
      setInputError(
        'Please enter a valid YouTube link (watch?v=, youtu.be/, /shorts/, /live/, /embed/) or 11-character ID.'
      );
      return;
    }

    if (playlist.some((p) => p.videoId === videoId)) {
      setInputError('This YouTube video is already in the playlist.');
      return;
    }

    const now = Date.now();
    const normalizedUrl = urlInput.trim().includes('youtu')
      ? urlInput.trim()
      : `https://www.youtube.com/watch?v=${videoId}`;

    const newItem: YoutubePlaylistItem = {
      id: generatePlaylistItemId(),
      url: normalizedUrl,
      videoId,
      title: `Workshop Video #${playlist.length + 1} (${videoId})`,
      duration: 0,
      addedAt: now,
      order: playlist.length,
    };

    const nextPlaylist = [...playlist, newItem].map((item, idx) => ({
      ...item,
      order: idx,
    }));

    setPlaylist(nextPlaylist);
    setUrlInput('');
    showToast(
      nextPlaylist.length === 1
        ? `Video #1 added • Auto-plays on TV idle`
        : `Video #${nextPlaylist.length} added to playlist queue`
    );

    const res = await savePlaylistToRtdb(nextPlaylist);
    if (!res.success) {
      showToast('Warning: Failed to sync playlist to Realtime Database');
    }
  };

  // Reorder playlist helpers for Videos #2 - #5
  const handleReorder = async (newOrder: YoutubePlaylistItem[], toastText: string) => {
    const normalized = newOrder.map((item, idx) => ({ ...item, order: idx }));
    setPlaylist(normalized);
    showToast(toastText);
    const res = await savePlaylistToRtdb(normalized);
    if (!res.success) {
      showToast('Failed to sync playlist order to Realtime Database');
    }
  };

  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    const copy = [...playlist];
    [copy[index - 1], copy[index]] = [copy[index], copy[index - 1]];
    handleReorder(copy, `Moved video to position #${index}`);
  };

  const handleMoveDown = (index: number) => {
    if (index >= playlist.length - 1) return;
    const copy = [...playlist];
    [copy[index], copy[index + 1]] = [copy[index + 1], copy[index]];
    handleReorder(copy, `Moved video to position #${index + 2}`);
  };

  const handleMoveToSecond = (index: number) => {
    if (index <= 1 || index >= playlist.length) return;
    const copy = [...playlist];
    const [target] = copy.splice(index, 1);
    copy.splice(1, 0, target);
    handleReorder(copy, `Moved video to Up Next (#2)`);
  };

  // Remove Video from Playlist (auto-issues STOP if currently playing)
  const handleRemoveVideo = async (item: YoutubePlaylistItem) => {
    const isItemPlaying = isPlaying && playingVideoId === item.videoId;
    const optimisticRemaining = playlist
      .filter((p) => p.id !== item.id && p.videoId !== item.videoId)
      .map((p, idx) => ({ ...p, order: idx }));

    setPlaylist(optimisticRemaining);
    if (isItemPlaying || optimisticRemaining.length === 0) {
      setIsPlaying(false);
      setPlayingVideoId('');
    }

    showToast(
      isItemPlaying
        ? 'Removed active video & sent STOP command to TV'
        : 'Video removed from playlist'
    );

    const res = await deleteVideoFromRtdb(item.id, playlist);
    if (!res.success) {
      showToast('Failed to sync deletion with Realtime Database');
    }
  };

  // Commit wheel minutes via the Green Rotating Sphere Checkmark Confirm Pill
  const handleConfirmWheelTimeout = async () => {
    setIsConfirmSpinning(true);
    setTimeout(() => setIsConfirmSpinning(false), 650);

    const clamped = Math.min(120, Math.max(1, wheelMinutes));
    setWheelMinutes(clamped);
    setIdleMinutes(clamped);
    setIdleSeconds(clamped * 60);
    setIdleEnabled(true);

    const res = await updateIdleTimeoutInRtdb(clamped, true);
    if (res.success) {
      showToast(`Idle timeout set to ${clamped} ${clamped === 1 ? 'min' : 'mins'} in RTDB`);
    } else {
      showToast('Failed to save idle timeout to Realtime Database');
    }
  };

  // Quick Presets (immediately write timeout in seconds to RTDB)
  const handleQuickPreset = async (seconds: number, label: string) => {
    const displayMins = Math.min(120, Math.max(1, Math.round(seconds / 60)));
    setIdleSeconds(seconds);
    setIdleMinutes(displayMins);
    setWheelMinutes(displayMins);
    setIdleEnabled(true);

    const res = await updateIdleTimeoutSecondsInRtdb(seconds, true);
    if (res.success) {
      showToast(`Quick Preset applied: ${label} (${seconds}s)`);
    } else {
      showToast('Failed to save preset to Realtime Database');
    }
  };

  // Scroll wheel adjustment (01 - 120 minutes)
  const adjustWheelMinutes = (delta: number) => {
    setWheelMinutes((prev) => Math.min(120, Math.max(1, prev + delta)));
  };

  const handleWheelScroll = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.deltaY > 0) {
      adjustWheelMinutes(1);
    } else if (e.deltaY < 0) {
      adjustWheelMinutes(-1);
    }
  };

  const wheelOffsetHasPendingChange =
    wheelMinutes * 60 !== idleSeconds || !idleEnabled;

  return (
    <div className="space-y-6 w-full pb-20 relative">
      {/* 1. ADVANCE AUTO SIGNATURE GREEN HEADER (Matching Service Queue Manager) */}
      <div className="bg-gradient-to-r from-[#1ea74d] via-[#199443] to-[#147a37] border border-emerald-400/40 rounded-2xl p-5 shadow-lg shadow-emerald-950/15 text-white space-y-4 sm:min-h-[128px] flex flex-col justify-center">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {/* Back Arrow matching frosted header tile */}
            <button
              type="button"
              onClick={onBack}
              className="w-10 h-10 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white shadow-inner shrink-0 transition-all cursor-pointer active:scale-95"
              title="Back to Service Queue Manager"
            >
              <ArrowLeft className="w-5 h-5 stroke-[2.4]" />
            </button>

            {/* YouTube Icon Tile */}
            <div className="w-10 h-10 rounded-xl bg-white/95 border border-white/40 flex items-center justify-center shadow-sm shrink-0">
              <svg className="w-6 h-6" viewBox="0 0 24 24">
                <path
                  fill="#FF0000"
                  d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
                />
                <path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
              </svg>
            </div>

            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#1ea74d] bg-white px-2.5 py-0.5 rounded-md shadow-xs">
                  ADVANCE AUTO
                </span>
                <h2 className="text-xl font-bold text-white tracking-tight">
                  YouTube TV Playlist
                </h2>
              </div>
              <p className="text-xs text-emerald-100/90 mt-1">
                TV Video &amp; Remote Admin Controller &bull; Realtime Sync
              </p>
            </div>
          </div>

          {/* A. Top-Right Status Pill (TV IDLE / TV PLAYING) -> Click switches straight to TV Display mode */}
          <div className="flex items-center gap-2.5 sm:gap-3 self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => {
                if (onLaunchTvDisplay) {
                  onLaunchTvDisplay();
                } else {
                  showToast('TV Display launcher not connected');
                }
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-extrabold transition-all cursor-pointer active:scale-95 ${
                isPlaying
                  ? 'bg-white text-emerald-950 border-2 border-emerald-200 shadow-lg shadow-black/10 hover:bg-emerald-50'
                  : 'bg-white/15 hover:bg-white/25 backdrop-blur-xs text-white border border-white/30 shadow-inner'
              }`}
              title="Click to switch straight to TV Display mode"
            >
              <Tv className={`w-3.5 h-3.5 ${isPlaying ? 'text-[#1ea74d]' : 'text-white'}`} />
              <span
                className={`w-2 h-2 rounded-full ${
                  isPlaying ? 'bg-[#1ea74d] animate-pulse' : 'bg-emerald-200/80'
                }`}
              />
              <span className="tracking-wide uppercase">
                {isPlaying ? 'TV PLAYING' : 'TV IDLE'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Toast Alert */}
      {toastMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs rounded-xl font-medium flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{toastMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="cursor-pointer text-neutral-400 hover:text-neutral-700"
          >
            &times;
          </button>
        </div>
      )}

      {/* 2. 2-COLUMN ADMIN CONTROLLER GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Add YouTube Video Card & Active Playlist Queue */}
        <div className="lg:col-span-7 space-y-6">
          {/* B. CARD 1: ADD YOUTUBE VIDEO (X / 5 URLs) */}
          <div className="bg-white border border-emerald-300/70 rounded-2xl p-6 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1ea74d] uppercase tracking-wide">
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path
                    fill="#FF0000"
                    d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
                  />
                  <path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                </svg>
                <span>ADD YOUTUBE VIDEO</span>
              </div>

              <span className="px-3 py-1 rounded-full text-xs font-bold border border-emerald-300 bg-emerald-50 text-emerald-700 shadow-2xs">
                {playlist.length} / 5 URLs
              </span>
            </div>

            <form onSubmit={handleAddVideo} className="space-y-4">
              <div className="flex items-center gap-3 px-4 py-3.5 border border-neutral-300 rounded-xl bg-white focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all">
                <Link2 className="w-4 h-4 text-[#1ea74d] shrink-0" />
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    if (inputError) setInputError(null);
                  }}
                  placeholder="YouTube URL (watch?v=, youtu.be/, /shorts/, /live/, /embed/) or ID"
                  className="w-full text-sm text-neutral-800 placeholder-neutral-400 focus:outline-none"
                />
              </div>

              {inputError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{inputError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={playlist.length >= 5}
                className="w-full py-3.5 bg-[#1ea74d] hover:bg-[#168a3f] disabled:bg-neutral-300 disabled:cursor-not-allowed active:scale-[0.99] text-white font-bold rounded-xl text-sm transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>Add to Playlist Queue</span>
              </button>
            </form>
          </div>

          {/* CARD 2: ACTIVE PLAYLIST QUEUE (#1 - #5) */}
          <div className="bg-white border border-emerald-300/70 rounded-2xl p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-[#1ea74d] uppercase tracking-wide">
                  ACTIVE PLAYLIST QUEUE
                </h3>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Video #1 auto-plays on TV idle &bull; Items #2&ndash;#5 queue in order
                </p>
              </div>

              <span className="px-3 py-1 rounded-full text-xs font-bold border border-emerald-300 bg-emerald-50 text-emerald-700 shadow-2xs">
                {playlist.length} / 5 Active
              </span>
            </div>

            {playlist.length === 0 ? (
              <div className="border border-neutral-200/80 rounded-2xl p-10 text-center bg-white">
                <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-600 shadow-2xs">
                  <Film className="w-6 h-6 stroke-[1.8]" />
                </div>
                <h4 className="text-sm font-bold text-neutral-900">
                  No Active Videos in Playlist
                </h4>
                <p className="text-xs text-neutral-400 mt-1 max-w-sm mx-auto leading-relaxed">
                  Add up to 5 YouTube links above. Video #1 automatically plays on the TV Display once the idle timeout expires.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {playlist.map((item, index) => {
                  const isFirst = index === 0;
                  const isThisPlayingLive =
                    isPlaying &&
                    (playingVideoId
                      ? playingVideoId === item.videoId
                      : isFirst);
                  const expiry = formatExpiryRemaining(item.addedAt, nowTicker);
                  const addedClock = formatAddedTime(item.addedAt);

                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-xl border flex flex-col gap-3 transition-all ${
                        isThisPlayingLive
                          ? 'border-emerald-500 bg-emerald-50/70 shadow-xs'
                          : isFirst
                          ? 'border-emerald-300 bg-emerald-50/25'
                          : 'border-neutral-200 bg-white hover:border-neutral-300'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {/* Queue Position Badge */}
                          <div
                            className={`w-7 h-7 rounded-lg font-black text-xs flex items-center justify-center shrink-0 ${
                              isThisPlayingLive
                                ? 'bg-[#1ea74d] text-white'
                                : isFirst
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : 'bg-neutral-100 text-neutral-700'
                            }`}
                          >
                            #{index + 1}
                          </div>

                          {/* Thumbnail */}
                          <div className="w-16 h-10 rounded-lg overflow-hidden bg-black shrink-0 relative">
                            <img
                              src={`https://img.youtube.com/vi/${item.videoId}/hqdefault.jpg`}
                              alt="YouTube Thumbnail"
                              className="w-full h-full object-cover"
                              onError={(e: any) => {
                                e.target.src =
                                  'https://images.unsplash.com/photo-1558981806-ec527fa84c39?w=200&auto=format&fit=crop';
                              }}
                            />
                            {isThisPlayingLive && (
                              <span className="absolute bottom-1 right-1 w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-bold text-neutral-900 truncate max-w-[200px]">
                                {item.title}
                              </span>

                              {/* Video #1 Status Badge: Live vs Idle Auto-play */}
                              {isThisPlayingLive ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-[#1ea74d] text-white shadow-2xs animate-pulse">
                                  THIS VIDEO IS BEING PLAYED
                                </span>
                              ) : isFirst ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                  Auto-Plays on TV Idle
                                </span>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 mt-0.5 font-mono flex-wrap">
                              <span>Added {addedClock}</span>
                              <span>&bull;</span>
                              <span
                                className={
                                  expiry.isExpired
                                    ? 'text-rose-600 font-semibold'
                                    : 'text-neutral-500'
                                }
                              >
                                {expiry.label}
                              </span>
                              <span>&bull;</span>
                              <span className="text-neutral-400">ID: {item.videoId}</span>
                            </div>
                          </div>
                        </div>

                        {/* Actions: Reorder (#2-#5) + Delete */}
                        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto flex-wrap">
                          {/* Reorder arrows for Videos #2 - #5 */}
                          {!isFirst && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleMoveUp(index)}
                                className="p-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-100 text-neutral-700 transition-colors cursor-pointer"
                                title="Move Up"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleMoveDown(index)}
                                disabled={index === playlist.length - 1}
                                className="p-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-100 disabled:opacity-35 disabled:cursor-not-allowed text-neutral-700 transition-colors cursor-pointer"
                                title="Move Down"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>

                              {index > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleMoveToSecond(index)}
                                  className="px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold flex items-center gap-0.5 transition-colors cursor-pointer"
                                  title="Move directly to #2 (Up Next)"
                                >
                                  <ChevronsUp className="w-3 h-3" />
                                  <span>To #2</span>
                                </button>
                              )}
                            </>
                          )}

                          {/* Delete (auto-issues STOP if currently playing) */}
                          <button
                            type="button"
                            onClick={() => handleRemoveVideo(item)}
                            className="p-1.5 text-neutral-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete video (stops TV playback automatically if playing)"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: C. IDLE TIMEOUT Card */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-emerald-300/70 rounded-2xl p-6 shadow-xs relative">
            {/* Top row with Current Timeout Badge */}
            <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1ea74d] uppercase tracking-wide">
                <Clock className="w-4 h-4 text-[#1ea74d]" />
                <span>IDLE TIMEOUT</span>
              </div>

              <span className="px-3 py-1 rounded-full text-xs font-extrabold border border-emerald-300 bg-emerald-50 text-emerald-800 shadow-2xs">
                Current: {currentTimeoutBadgeLabel}
              </span>
            </div>

            <p className="text-xs text-neutral-500 leading-relaxed">
              When the Service Queue has no updates for this period, the TV automatically flips to YouTube Video #1. Any queue update or announcement immediately returns to the queue.
            </p>

            {/* Quick Presets Row */}
            <div className="mt-4">
              <span className="text-[11px] font-bold text-neutral-500 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                <Timer className="w-3.5 h-3.5 text-emerald-600" />
                <span>Quick Presets</span>
              </span>
              <div className="grid grid-cols-4 gap-2">
                {QUICK_PRESETS.map((preset) => {
                  const isActivePreset = idleSeconds === preset.seconds && idleEnabled;
                  return (
                    <button
                      key={preset.seconds}
                      type="button"
                      onClick={() => handleQuickPreset(preset.seconds, preset.label)}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer active:scale-95 ${
                        isActivePreset
                          ? 'bg-[#1ea74d] text-white border-[#168a3f] shadow-xs'
                          : 'bg-neutral-50 hover:bg-emerald-50 text-neutral-700 hover:text-emerald-800 border-neutral-200 hover:border-emerald-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interactive Scroll Wheel (01 - 120 Mins) + Green Rotating Sphere Checkmark Confirm Pill */}
            <div
              onWheel={handleWheelScroll}
              className="mt-4 text-center bg-neutral-50/70 rounded-2xl border border-neutral-200/80 p-4"
            >
              <span className="block text-xs font-bold text-neutral-500 mb-2">
                Scroll Wheel (01 &ndash; 120 Mins):
              </span>

              {/* Drum Numbers Picker */}
              <div className="flex flex-col items-center justify-center space-y-1 select-none">
                <button
                  type="button"
                  onClick={() => adjustWheelMinutes(-2)}
                  disabled={wheelMinutes <= 1}
                  className="text-xs text-neutral-300 font-semibold cursor-pointer hover:text-neutral-500 disabled:opacity-30 transition-colors"
                >
                  {String(Math.max(1, wheelMinutes - 2)).padStart(2, '0')}
                </button>

                <button
                  type="button"
                  onClick={() => adjustWheelMinutes(-1)}
                  disabled={wheelMinutes <= 1}
                  className="text-sm text-neutral-400 font-bold cursor-pointer hover:text-neutral-700 disabled:opacity-30 transition-colors"
                >
                  {String(Math.max(1, wheelMinutes - 1)).padStart(2, '0')}
                </button>

                <div className="w-40 py-1.5 my-1 border-y-2 border-emerald-500 text-emerald-700 font-black text-2xl flex items-center justify-center gap-1.5 bg-white rounded-lg shadow-2xs">
                  <span>{String(wheelMinutes).padStart(2, '0')}</span>
                  <span className="text-sm tracking-wider font-extrabold">MINS</span>
                </div>

                <button
                  type="button"
                  onClick={() => adjustWheelMinutes(1)}
                  disabled={wheelMinutes >= 120}
                  className="text-sm text-neutral-400 font-bold cursor-pointer hover:text-neutral-700 disabled:opacity-30 transition-colors"
                >
                  {String(Math.min(120, wheelMinutes + 1)).padStart(2, '0')}
                </button>

                <button
                  type="button"
                  onClick={() => adjustWheelMinutes(2)}
                  disabled={wheelMinutes >= 120}
                  className="text-xs text-neutral-300 font-semibold cursor-pointer hover:text-neutral-500 disabled:opacity-30 transition-colors"
                >
                  {String(Math.min(120, wheelMinutes + 2)).padStart(2, '0')}
                </button>
              </div>

              {/* Stepper helper buttons */}
              <div className="flex items-center justify-center gap-3 mt-3">
                <button
                  type="button"
                  onClick={() => adjustWheelMinutes(-1)}
                  disabled={wheelMinutes <= 1}
                  className="p-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-100 disabled:opacity-40 text-neutral-700 cursor-pointer transition-colors shadow-2xs"
                  title="Decrease 1 Minute"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] text-neutral-500 font-medium">
                  Scroll or tap to adjust
                </span>
                <button
                  type="button"
                  onClick={() => adjustWheelMinutes(1)}
                  disabled={wheelMinutes >= 120}
                  className="p-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-100 disabled:opacity-40 text-neutral-700 cursor-pointer transition-colors shadow-2xs"
                  title="Increase 1 Minute"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Confirm Pill with Green Rotating 3D Sphere Checkmark */}
              <div className="mt-4 flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleConfirmWheelTimeout}
                  className={`px-4 h-11 rounded-full flex items-center justify-center gap-2.5 border-2 transition-all cursor-pointer shadow-md active:scale-95 ${
                    wheelOffsetHasPendingChange
                      ? 'bg-emerald-950 border-emerald-400 text-white hover:bg-emerald-900'
                      : 'bg-emerald-900 border-emerald-500 text-white hover:bg-emerald-800'
                  }`}
                  title="Commit selected minutes to Realtime Database"
                >
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-white shadow-inner bg-gradient-to-br from-emerald-400 to-emerald-600 transition-transform duration-500 ${
                      isConfirmSpinning ? '[transform:rotateY(360deg)_scale(1.15)]' : ''
                    }`}
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                  </div>
                  <span className="text-xs font-extrabold tracking-wide uppercase pr-1">
                    Confirm {String(wheelMinutes).padStart(2, '0')}m Timeout
                  </span>
                </button>
                <span className="text-[10px] text-neutral-400 font-medium">
                  5-minute continuous playback automatically cycles back to queue
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* D. FLOATING CONTROLS BUTTON (Green Remote Overlay) */}
      <div className="fixed bottom-5 right-4 z-40">
        <button
          type="button"
          onClick={() => setShowControlsModal(true)}
          className="px-5 py-3.5 rounded-full bg-[#1ea74d] hover:bg-[#168a3f] active:scale-95 text-white font-black text-xs uppercase tracking-wider shadow-xl shadow-emerald-950/30 border-2 border-emerald-300/60 flex items-center gap-2 cursor-pointer transition-all"
          title="Open Floating TV Remote Controls"
        >
          <Radio className="w-4 h-4 animate-pulse" />
          <span>Controls</span>
        </button>
      </div>

      {/* TV Remote Control Modal */}
      <TvRemoteControlModal
        isOpen={showControlsModal}
        onClose={() => setShowControlsModal(false)}
        isPlaying={isPlaying}
        currentVideo={activeVideo || undefined}
        onStopVideoAndShowQueue={() => {
          setShowControlsModal(false);
          if (onLaunchTvDisplay) {
            onLaunchTvDisplay();
          }
        }}
      />
    </div>
  );
};
