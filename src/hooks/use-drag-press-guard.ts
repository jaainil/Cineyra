import { useRef } from 'react';

/**
 * On web, letting go after a drag still fires a press on the element where the
 * drag began. Call `markDragEnd` when a drag ends; wrap presses in `guard`.
 */
export function useDragPressGuard() {
  const endedAt = useRef(0);
  return {
    markDragEnd: () => {
      endedAt.current = Date.now();
    },
    guard: (press: () => void) => {
      if (Date.now() - endedAt.current > 250) press();
    },
  };
}
