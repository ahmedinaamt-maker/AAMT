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
  | 'drop-bounce'
  | 'flip-diag-a'
  | 'flip-diag-b'
  | 'hinge-top'
  | 'hinge-bottom'
  | 'hinge-right'
  | 'book-turn'
  | 'card-deal'
  | 'snap-left'
  | 'snap-right'
  | 'glide-diag-up'
  | 'glide-diag-down'
  | 'zoom-out-settle'
  | 'zoom-in-punch'
  | 'stretch-x'
  | 'stretch-y'
  | 'squash-pop'
  | 'skew-whip-x'
  | 'skew-whip-y'
  | 'roll-cw'
  | 'roll-ccw'
  | 'spiral-in'
  | 'pendulum-swing'
  | 'carousel-arc'
  | 'origami-fold'
  | 'curtain-wipe-x'
  | 'curtain-wipe-y'
  | 'iris-circle'
  | 'diamond-wipe'
  | 'split-center-x'
  | 'split-center-y'
  | 'slats-blind'
  | 'zoom-blur-out'
  | 'tilt-blur'
  | 'fade-pure'
  | 'lift-shadow'
  | 'glide-curve-up'
  | 'glide-curve-down'
  | 'float-sway'
  | 'pop-elastic'
  | 'flip-double';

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
  'flip-diag-a',
  'flip-diag-b',
  'hinge-top',
  'hinge-bottom',
  'hinge-right',
  'book-turn',
  'card-deal',
  'snap-left',
  'snap-right',
  'glide-diag-up',
  'glide-diag-down',
  'zoom-out-settle',
  'zoom-in-punch',
  'stretch-x',
  'stretch-y',
  'squash-pop',
  'skew-whip-x',
  'skew-whip-y',
  'roll-cw',
  'roll-ccw',
  'spiral-in',
  'pendulum-swing',
  'carousel-arc',
  'origami-fold',
  'curtain-wipe-x',
  'curtain-wipe-y',
  'iris-circle',
  'diamond-wipe',
  'split-center-x',
  'split-center-y',
  'slats-blind',
  'zoom-blur-out',
  'tilt-blur',
  'fade-pure',
  'lift-shadow',
  'glide-curve-up',
  'glide-curve-down',
  'float-sway',
  'pop-elastic',
  'flip-double',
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
