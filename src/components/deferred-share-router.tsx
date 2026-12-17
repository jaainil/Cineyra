import { requireOptionalNativeModule } from 'expo';
import { router, usePathname, useRootNavigationState } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef } from 'react';
import { Linking, Platform } from 'react-native';
import { parseInstallReferrer, sharedRoute } from '@/lib/shared-links';

type ReferrerModule = { getReferrer(): Promise<string | null> };
const KEY = 'cineyra.deferred-share.v1';
let attempted = false;

/** Play Store only. A directly opened link or user navigation takes priority. */
export function DeferredShareRouter() {
  const rootKey = useRootNavigationState()?.key;
  const pathname = usePathname();
  const currentPath = useRef(pathname);
  useEffect(() => { currentPath.current = pathname; }, [pathname]);
  useEffect(() => {
    if (!rootKey || Platform.OS !== 'android' || attempted) return;
    attempted = true;
    let active = true;
    let explicitLink = false;
    const listener = Linking.addEventListener('url', () => { explicitLink = true; });
    void (async () => {
      try {
        const initial = await Linking.getInitialURL();
        if (initial || currentPath.current !== '/') return;
        if (await SecureStore.getItemAsync(KEY)) return;
        const native = requireOptionalNativeModule<ReferrerModule>('CineyraInstallReferrer');
        if (!native) return;
        const referrer = await native.getReferrer();
        if (!active) return;
        const target = referrer ? parseInstallReferrer(referrer) : null;
        // The install referrer is consumed once, even when it contains no Cineyra link.
        await SecureStore.setItemAsync(KEY, '1');
        if (active && !explicitLink && currentPath.current === '/' && target) {
          router.replace(sharedRoute(target));
        }
      } catch {
        // Transient Play errors retry on the next process launch; never block Home.
      }
    })();
    return () => { active = false; listener.remove(); };
  }, [rootKey]);
  return null;
}
