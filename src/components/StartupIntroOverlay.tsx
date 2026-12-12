import React, { useEffect, useRef, useState } from 'react';
import { BRAND_LOGO_URL } from '../assets/brandLogo';

interface StartupIntroOverlayProps {
  isDarkTheme?: boolean;
  mode?: 'dock' | 'fade-center';
  onComplete: () => void;
}

interface DockMetrics {
  dx: number;
  dy: number;
  shrinkScale: number;
  targetSize: number;
}

const DEFAULT_FALLBACK_DURATION_MS = 4600;
const HARD_SAFETY_TIMEOUT_MS = 12000;
const DOCK_TRANSITION_MS = 720;
const FADE_CENTER_SKIP_MS = 420;
const SELF_DOCK_CROSSFADE_MS = 120;

export const StartupIntroOverlay: React.FC<StartupIntroOverlayProps> = ({
  isDarkTheme = false,
  mode = 'dock',
  onComplete,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const dockingStartedRef = useRef(false);
  const waitTimerRef = useRef<number | null>(null);
  const dockFinishTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);

  const [cacheBust] = useState(() => Date.now());
  const [phase, setPhase] = useState<'playing' | 'docking'>('playing');
  const [dockActive, setDockActive] = useState(false);
  const [iframeOwnsBackdrop, setIframeOwnsBackdrop] = useState(false);
  const [selfDocked, setSelfDocked] = useState(false);
  const [selfDockFadeOut, setSelfDockFadeOut] = useState(false);
  const [centerSkipFade, setCenterSkipFade] = useState(false);
  const [dockMetrics, setDockMetrics] = useState<DockMetrics>({
    dx: 0,
    dy: 0,
    shrinkScale: 0.3,
    targetSize: 160,
  });

  const clearAllTimers = () => {
    if (waitTimerRef.current !== null) {
      window.clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }
    if (dockFinishTimerRef.current !== null) {
      window.clearTimeout(dockFinishTimerRef.current);
      dockFinishTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  };

  const revealTargetLogoSmoothly = () => {
    const targetEl = document.querySelector<HTMLElement>('[data-brand-logo-target="true"]');
    if (targetEl) {
      targetEl.style.transition = 'opacity 180ms ease-out';
      targetEl.style.opacity = '1';
    }
  };

  const finishSelfDocked = () => {
    if (dockingStartedRef.current) return;
    dockingStartedRef.current = true;
    clearAllTimers();

    if (mode === 'fade-center') {
      const pageEl = document.querySelector<HTMLElement>('[data-app-page-layer="true"]');
      if (pageEl) {
        pageEl.style.transition = '';
        pageEl.style.opacity = '';
      }
      onComplete();
      return;
    }

    const targetEl = document.querySelector<HTMLElement>('[data-brand-logo-target="true"]');
    if (targetEl) {
      targetEl.style.opacity = '1';
    }

    setSelfDocked(true);
    setPhase('docking');

    window.requestAnimationFrame(() => {
      setSelfDockFadeOut(true);
    });

    dockFinishTimerRef.current = window.setTimeout(() => {
      if (targetEl) {
        targetEl.style.opacity = '';
        targetEl.style.transition = '';
      }
      onComplete();
    }, SELF_DOCK_CROSSFADE_MS);
  };

  const startDocking = () => {
    if (dockingStartedRef.current) return;
    dockingStartedRef.current = true;
    clearAllTimers();

    const targetEl =
      mode === 'dock'
        ? document.querySelector<HTMLElement>('[data-brand-logo-target="true"]')
        : null;

    if (!targetEl || mode === 'fade-center') {
      try {
        const doc = iframeRef.current?.contentDocument;
        if (doc) {
          doc.body.style.backgroundColor = 'transparent';
          const shadow = doc.getElementById('stageShadow');
          const gleam = doc.getElementById('stageGleam');
          const stageEl = doc.getElementById('stage');
          if (shadow) shadow.style.opacity = '0';
          if (gleam) gleam.style.opacity = '0';
          if (stageEl) {
            stageEl.style.filter = 'none';
            stageEl.style.transformStyle = 'flat';
          }
        }
      } catch {
        // ignore cross-origin restrictions
      }

      const pageEl = document.querySelector<HTMLElement>('[data-app-page-layer="true"]');
      setCenterSkipFade(true);
      setPhase('docking');
      window.requestAnimationFrame(() => {
        if (pageEl) {
          pageEl.style.transition = `opacity ${FADE_CENTER_SKIP_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`;
          pageEl.style.opacity = '1';
        }
        setDockActive(true);
      });
      dockFinishTimerRef.current = window.setTimeout(() => {
        if (pageEl) {
          pageEl.style.transition = '';
          pageEl.style.opacity = '';
        }
        onComplete();
      }, FADE_CENTER_SKIP_MS);
      return;
    }

    // Measure the center brand logo on screen so Skip/fallback glides cleanly into it
    let dx = 0;
    let dy = 0;
    let targetSize = 160;

    const rect = targetEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const viewportCenterX = window.innerWidth / 2;
      const viewportCenterY = window.innerHeight / 2;
      const targetCenterX = rect.left + rect.width / 2;
      const targetCenterY = rect.top + rect.height / 2;
      dx = targetCenterX - viewportCenterX;
      dy = targetCenterY - viewportCenterY;
      targetSize = rect.width;
    }

    const shrinkScale = Math.max(0.22, Math.min(0.55, targetSize / 260));
    setDockMetrics({ dx, dy, shrinkScale, targetSize });
    setPhase('docking');

    // Commit initial frame first so CSS transitions animate smoothly to target coordinates
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setDockActive(true);
      });
    });

    dockFinishTimerRef.current = window.setTimeout(() => {
      onComplete();
    }, DOCK_TRANSITION_MS);
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      onComplete();
      return;
    }

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'intro-reveal-target') {
        revealTargetLogoSmoothly();
        return;
      }
      if (event.data?.type === 'intro-fade-progress' && typeof event.data.progress === 'number') {
        const pageEl = document.querySelector<HTMLElement>('[data-app-page-layer="true"]');
        if (pageEl) {
          pageEl.style.opacity = String(Math.max(0, Math.min(1, event.data.progress)));
        }
        return;
      }
      if (
        event.data === 'intro-complete' ||
        event.data?.type === 'intro-complete'
      ) {
        if (event.data?.docked === true) {
          finishSelfDocked();
        } else {
          startDocking();
        }
      }
    };

    window.addEventListener('message', handleMessage);

    safetyTimerRef.current = window.setTimeout(() => {
      startDocking();
    }, HARD_SAFETY_TIMEOUT_MS);

    return () => {
      window.removeEventListener('message', handleMessage);
      clearAllTimers();
    };
  }, []);

  const handleIframeLoad = () => {
    if (dockingStartedRef.current) return;

    let detectedDuration = DEFAULT_FALLBACK_DURATION_MS;

    try {
      const doc = iframeRef.current?.contentDocument;
      if (!doc || (!doc.body?.innerHTML?.trim() && !doc.head?.innerHTML?.trim())) {
        onComplete();
        return;
      }

      const bodyBg = doc.defaultView?.getComputedStyle(doc.body).backgroundColor || '';
      const hasOpaqueBodyBg =
        bodyBg !== '' &&
        bodyBg !== 'transparent' &&
        bodyBg !== 'rgba(0, 0, 0, 0)';
      if (hasOpaqueBodyBg) {
        setIframeOwnsBackdrop(true);
      }

      // 1. Check explicit duration metadata or attribute in user's HTML file
      const metaContent = doc
        .querySelector('meta[name="intro-duration"]')
        ?.getAttribute('content');
      const attrDuration =
        doc.documentElement?.getAttribute('data-duration') ||
        doc.body?.getAttribute('data-duration');
      const explicitMs = Number(metaContent || attrDuration);

      if (Number.isFinite(explicitMs) && explicitMs >= 300 && explicitMs <= 15000) {
        detectedDuration = explicitMs;
      } else if (typeof doc.getAnimations === 'function') {
        // 2. Auto-detect longest finite CSS/Web animation duration
        const animations = doc.getAnimations();
        let maxEnd = 0;
        for (const anim of animations) {
          const timing = anim.effect?.getComputedTiming();
          if (
            timing &&
            timing.iterations !== Infinity &&
            typeof timing.endTime === 'number' &&
            Number.isFinite(timing.endTime) &&
            timing.endTime > maxEnd &&
            timing.endTime <= 12000
          ) {
            maxEnd = timing.endTime;
          }
        }
        if (maxEnd > 0) {
          detectedDuration = Math.max(1200, Math.min(10000, maxEnd + 140));
        }
      }
    } catch {
      detectedDuration = DEFAULT_FALLBACK_DURATION_MS;
    }

    if (waitTimerRef.current !== null) {
      window.clearTimeout(waitTimerRef.current);
    }
    waitTimerRef.current = window.setTimeout(() => {
      startDocking();
    }, detectedDuration);
  };

  const introSrc = `${import.meta.env.BASE_URL}intro-animation.html?v=${cacheBust}&mode=${mode}`;
  const hideBackdrop = iframeOwnsBackdrop || dockActive || selfDocked || centerSkipFade;

  return (
    <div
      className={`fixed inset-0 z-[100] overflow-hidden ${
        phase === 'docking' ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      aria-label="Starting animation"
    >
      {/* Solid Backdrop for initial load or transparent intro HTML */}
      <div
        className={`absolute inset-0 transition-opacity duration-300 ease-out pointer-events-none ${
          isDarkTheme ? 'bg-neutral-950' : 'bg-white'
        } ${hideBackdrop ? 'opacity-0' : 'opacity-100'}`}
      />

      {/* User-Editable HTML Starting Animation Frame */}
      <div
        className="absolute inset-0 flex items-center justify-center will-change-transform"
        style={
          selfDocked
            ? {
                opacity: selfDockFadeOut ? 0 : 1,
                transition: `opacity ${SELF_DOCK_CROSSFADE_MS}ms ease-out`,
              }
            : centerSkipFade
            ? {
                opacity: dockActive ? 0 : 1,
                transition: `opacity ${FADE_CENTER_SKIP_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`,
              }
            : {
                transform: dockActive
                  ? `translate3d(${dockMetrics.dx}px, ${dockMetrics.dy}px, 0) scale(${dockMetrics.shrinkScale})`
                  : 'translate3d(0px, 0px, 0) scale(1)',
                opacity: dockActive ? 0 : 1,
                transition:
                  'transform 660ms cubic-bezier(0.22, 1, 0.36, 1), opacity 520ms ease-out',
              }
        }
      >
        <iframe
          ref={iframeRef}
          src={introSrc}
          onLoad={handleIframeLoad}
          title="Startup Logo Reveal Animation"
          className="w-full h-full border-0 bg-transparent"
          sandbox="allow-scripts allow-same-origin"
        />
      </div>

      {/* Final Logo Landing Token: glides cleanly into the center logo spot when docking */}
      {phase === 'docking' && !selfDocked && !centerSkipFade && (
        <img
          src={BRAND_LOGO_URL}
          alt="Advance Auto Motor Trading"
          className="fixed object-contain select-none pointer-events-none will-change-transform"
          style={{
            width: `${dockMetrics.targetSize}px`,
            height: `${dockMetrics.targetSize}px`,
            left: '50%',
            top: '50%',
            marginLeft: `${-dockMetrics.targetSize / 2}px`,
            marginTop: `${-dockMetrics.targetSize / 2}px`,
            transform: dockActive
              ? `translate3d(${dockMetrics.dx}px, ${dockMetrics.dy}px, 0) scale(1)`
              : 'translate3d(0px, 0px, 0) scale(1.45)',
            opacity: dockActive ? 1 : 0,
            transition:
              'transform 680ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out',
          }}
        />
      )}

      {/* Subtle Skip Control while animation plays */}
      {phase === 'playing' && (
        <button
          type="button"
          onClick={startDocking}
          className={`fixed bottom-6 right-6 z-10 px-3.5 py-1.5 rounded-full text-[11px] font-semibold tracking-wide transition-all cursor-pointer ${
            isDarkTheme
              ? 'bg-white/10 hover:bg-white/20 text-neutral-300 border border-white/15'
              : 'bg-neutral-900/5 hover:bg-neutral-900/10 text-neutral-500 border border-neutral-200/80'
          }`}
        >
          Skip
        </button>
      )}
    </div>
  );
};
