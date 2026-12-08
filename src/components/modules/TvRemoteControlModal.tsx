import React, { useState, useRef } from 'react';
import { 
  X, 
  Play, 
  Pause, 
  SkipBack, 
  SkipForward, 
  Volume1, 
  Volume2, 
  Square, 
  CheckCircle2
} from 'lucide-react';
import { sendPlaybackCommand, PlaybackCommandType } from '../../services/firebaseYoutubeService';

interface TvRemoteControlModalProps {
  isOpen: boolean;
  onClose: () => void;
  isPlaying?: boolean;
  currentVideo?: { url: string; videoId: string; title?: string };
  onStopVideoAndShowQueue?: () => void;
}

export const TvRemoteControlModal: React.FC<TvRemoteControlModalProps> = ({
  isOpen,
  onClose,
  isPlaying = true,
  currentVideo,
  onStopVideoAndShowQueue,
}) => {
  const [feedback, setFeedback] = useState<string | null>(null);
  const holdTimerRef = useRef<any>(null);
  const isHoldingRef = useRef<boolean>(false);

  if (!isOpen) return null;

  const showActionFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => {
      setFeedback(null);
    }, 1800);
  };

  const handleCommand = async (cmd: PlaybackCommandType, delta: number = 10, label?: string) => {
    try {
      await sendPlaybackCommand(cmd, delta, currentVideo);
      showActionFeedback(label || `${cmd} sent to TVs`);
    } catch (err) {
      showActionFeedback('Failed to broadcast command');
    }
  };

  // Hold / long-press for -10s FAST_REWIND
  const handlePrevStart = () => {
    isHoldingRef.current = false;
    holdTimerRef.current = setTimeout(() => {
      isHoldingRef.current = true;
      handleCommand('FAST_REWIND', 10, 'Rewind -10s sent to TV');
    }, 450);
  };

  const handlePrevEnd = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (!isHoldingRef.current) {
      handleCommand('PREV', 0, 'Previous Video');
    }
    isHoldingRef.current = false;
  };

  // Hold / long-press for +10s FAST_FORWARD
  const handleNextStart = () => {
    isHoldingRef.current = false;
    holdTimerRef.current = setTimeout(() => {
      isHoldingRef.current = true;
      handleCommand('FAST_FORWARD', 10, 'Forward +10s sent to TV');
    }, 450);
  };

  const handleNextEnd = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (!isHoldingRef.current) {
      handleCommand('NEXT', 0, 'Next Video');
    }
    isHoldingRef.current = false;
  };

  const handleStopVideo = async () => {
    await handleCommand('STOP', 0, 'STOP sent • Returning TV to Queue');
    if (onStopVideoAndShowQueue) {
      onStopVideoAndShowQueue();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-2xs transition-all"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-3xl p-5 sm:p-6 shadow-2xl border-2 border-emerald-500 max-w-sm w-full select-none relative animate-in fade-in zoom-in-95 duration-150"
        role="dialog"
        aria-label="TV Remote Control"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full inline-block ${isPlaying ? 'bg-emerald-500 animate-pulse' : 'bg-neutral-400'}`} />
            <h3 className="font-bold text-neutral-900 text-base tracking-tight">
              TV Remote Control
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full hover:bg-neutral-100 flex items-center justify-center text-neutral-400 hover:text-neutral-700 transition-colors cursor-pointer"
            title="Close Remote Control"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Temporary Feedback Notification */}
        {feedback && (
          <div className="mb-3 px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-semibold flex items-center gap-1.5 justify-center shadow-2xs">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        <div className="space-y-3">
          {/* Row 1: Play & Pause */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleCommand('PLAY', 0, 'PLAY sent to TV')}
              className="py-3 px-4 bg-[#10b981] hover:bg-[#059669] active:scale-[0.98] text-white font-bold rounded-2xl text-sm transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-white" />
              <span>Play</span>
            </button>

            <button
              type="button"
              onClick={() => handleCommand('PAUSE', 0, 'PAUSE sent to TV')}
              className="py-3 px-4 bg-[#f59e0b] hover:bg-[#d97706] active:scale-[0.98] text-white font-bold rounded-2xl text-sm transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <Pause className="w-4 h-4 fill-white" />
              <span>Pause</span>
            </button>
          </div>

          {/* Row 2: Prev & Next (with Hold: -10s / +10s) */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onMouseDown={handlePrevStart}
              onMouseUp={handlePrevEnd}
              onTouchStart={handlePrevStart}
              onTouchEnd={handlePrevEnd}
              className="py-2 px-3 bg-white hover:bg-neutral-50 active:scale-[0.98] border border-neutral-200 rounded-2xl flex flex-col items-center justify-center cursor-pointer transition-all shadow-2xs"
            >
              <div className="flex items-center gap-1.5 text-sm font-bold text-neutral-800">
                <SkipBack className="w-3.5 h-3.5 fill-neutral-800" />
                <span>Prev</span>
              </div>
              <span className="text-[10px] text-amber-500 font-bold mt-0.5">
                Hold: -10s
              </span>
            </button>

            <button
              type="button"
              onMouseDown={handleNextStart}
              onMouseUp={handleNextEnd}
              onTouchStart={handleNextStart}
              onTouchEnd={handleNextEnd}
              className="py-2 px-3 bg-white hover:bg-neutral-50 active:scale-[0.98] border border-neutral-200 rounded-2xl flex flex-col items-center justify-center cursor-pointer transition-all shadow-2xs"
            >
              <div className="flex items-center gap-1.5 text-sm font-bold text-neutral-800">
                <span>Next</span>
                <SkipForward className="w-3.5 h-3.5 fill-neutral-800" />
              </div>
              <span className="text-[10px] text-amber-500 font-bold mt-0.5">
                Hold: +10s
              </span>
            </button>
          </div>

          {/* Row 3: Direct -10s Rewind & +10s Forward */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleCommand('FAST_REWIND', 10, 'Rewind -10s sent to TV')}
              className="py-2.5 px-3 bg-white hover:bg-neutral-50 active:scale-[0.98] border border-neutral-200 rounded-2xl text-xs font-bold text-neutral-800 flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-2xs"
            >
              <SkipBack className="w-3.5 h-3.5 text-neutral-700" />
              <span>Rewind -10s</span>
            </button>

            <button
              type="button"
              onClick={() => handleCommand('FAST_FORWARD', 10, 'Forward +10s sent to TV')}
              className="py-2.5 px-3 bg-white hover:bg-neutral-50 active:scale-[0.98] border border-neutral-200 rounded-2xl text-xs font-bold text-neutral-800 flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-2xs"
            >
              <span>Forward +10s</span>
              <SkipForward className="w-3.5 h-3.5 text-neutral-700" />
            </button>
          </div>

          {/* Row 4: TV Vol - and TV Vol + */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleCommand('VOLUME_DOWN', 0, 'TV Volume Decreased')}
              className="py-3 px-3 bg-white hover:bg-neutral-50 active:scale-[0.98] border border-neutral-200 rounded-2xl text-xs font-bold text-neutral-800 flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-2xs"
            >
              <Volume1 className="w-4 h-4 text-neutral-700" />
              <span>Vol -</span>
            </button>

            <button
              type="button"
              onClick={() => handleCommand('VOLUME_UP', 0, 'TV Volume Increased')}
              className="py-3 px-3 bg-white hover:bg-neutral-50 active:scale-[0.98] border border-neutral-200 rounded-2xl text-xs font-bold text-neutral-800 flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-2xs"
            >
              <Volume2 className="w-4 h-4 text-neutral-700" />
              <span>Vol +</span>
            </button>
          </div>

          {/* Row 5: Wide Red Button: Stop Video & Show Queue */}
          <button
            type="button"
            onClick={handleStopVideo}
            className="w-full py-3 px-4 bg-[#ef4444] hover:bg-[#dc2626] active:scale-[0.99] text-white font-bold rounded-2xl text-sm transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Square className="w-3.5 h-3.5 fill-white" />
            <span>Stop Video &amp; Show Queue</span>
          </button>
        </div>
      </div>
    </div>
  );
};
