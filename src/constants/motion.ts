import { Easing, css, cubicBezier } from 'react-native-reanimated';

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

/** Shared Reanimated CSS transitions for state flips. */
export const transitions = css.create({
  /** Fill and border of a surface that turns on or off. */
  surface: {
    transitionProperty: ['backgroundColor', 'borderColor'],
    transitionDuration: DURATION.state,
    transitionTimingFunction: CSS_EASE_OUT,
  },
  /** Label colour, kept in step with the surface behind it. */
  label: {
    transitionProperty: 'color',
    transitionDuration: DURATION.state,
    transitionTimingFunction: CSS_EASE_OUT,
  },
  /** On-screen travel, e.g. a selection pill. */
  move: {
    transitionProperty: 'transform',
    transitionDuration: DURATION.move,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});
