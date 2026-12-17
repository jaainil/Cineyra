import { Easing, cubicBezier } from 'react-native-reanimated';

/** Strong ease-out for entering and press feedback. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** On-screen movement between two states. */
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
/** iOS sheet curve for rising panels. */
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);

/** CSS equivalents for Reanimated CSS transitions and keyframes. */
export const CSS_EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
export const CSS_EASE_IN_OUT = cubicBezier(0.77, 0, 0.175, 1);

export const DURATION = {
  press: 120,
  state: 180,
  enter: 250,
  exit: 200,
  move: 220,
} as const;

/** Spring configs use Apple's designer parameters (duration + dampingRatio). */
export const SPRING = {
  settle: { duration: 400, dampingRatio: 1 },
  snap: { duration: 300, dampingRatio: 0.8 },
} as const;
