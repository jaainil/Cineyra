import { useSyncExternalStore } from 'react';
import { Dimensions } from 'react-native';

// Render the same compact layout on the server and on the first client pass.
// The browser's actual dimensions take over as soon as hydration finishes.
const serverViewport = { width: 390, height: 844, scale: 1, fontScale: 1 };
const getServerViewport = () => serverViewport;
const getViewport = () => Dimensions.get('window');

function subscribe(onChange: () => void) {
  const subscription = Dimensions.addEventListener('change', onChange);
  return () => subscription.remove();
}

export function useLayoutDimensions() {
  return useSyncExternalStore(subscribe, getViewport, getServerViewport);
}
