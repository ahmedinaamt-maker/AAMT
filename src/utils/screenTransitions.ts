export type ScreenTransitionId =
  | 'flip-y'
  | 'flip-x'
  | 'slide-x'
  | 'slide-y'
  | 'zoom-pop'
  | 'swing-door'
  | 'tilt-glide'
  | 'blur-focus'
  | 'cube-turn'
  | 'drop-bounce';

export type TransitionPhase = 'idle' | 'out-forward' | 'in-forward' | 'out-back' | 'in-back';

export const SCREEN_TRANSITION_IDS: readonly ScreenTransitionId[] = [
  'flip-y',
  'flip-x',
  'slide-x',
  'slide-y',
  'zoom-pop',
  'swing-door',
  'tilt-glide',
  'blur-focus',
  'cube-turn',
  'drop-bounce',
] as const;

export function pickRandomTransition(previous?: ScreenTransitionId | null): ScreenTransitionId {
  const pool = previous
    ? SCREEN_TRANSITION_IDS.filter((id) => id !== previous)
    : SCREEN_TRANSITION_IDS;
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx];
}

export function getTransitionClass(
  transitionId: ScreenTransitionId,
  phase: TransitionPhase
): string {
  if (phase === 'idle') return '';
  return `animate-st-${transitionId}-${phase}`;
}

export function getResultEnterClass(transitionId: ScreenTransitionId): string {
  return `animate-st-${transitionId}-table-in`;
}
