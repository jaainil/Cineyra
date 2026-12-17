import { requireOptionalNativeModule } from 'expo';
import * as Linking from 'expo-linking';
import { router, usePathname, useRootNavigationState } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { parseInstallReferrer, targetPath } from '@/lib/shared-links';

const referrerModule = Platform.OS === 'android'
  ? requireOptionalNativeModule<{ readReferrer(): Promise<string | null> }>('CineyraInstallReferrer')
  : null;
const consumedKey = 'cineyra.install-referrer.v1';

export function DeferredShareLink() {
  const root = useRootNavigationState();
  const ready = !!root?.key;
  const pathname = usePathname();
  const currentPath = useRef(pathname);
  const started = useRef(false);
  useEffect(() => { currentPath.current = pathname; }, [pathname]);

  useEffect(() => {
    if (!ready || !referrerModule || started.current) return;
    started.current = true;
    const module = referrerModule;
    let cancelled = false;
    let receivedLink = false;
    const subscription = Linking.addEventListener('url', () => { receivedLink = true; });
    async function restore() {
      try {
        if (await SecureStore.getItemAsync(consumedKey)) return;
        const initial = await Linking.getInitialURL();
        if (initial || receivedLink || currentPath.current !== '/') {
          await SecureStore.setItemAsync(consumedKey, '1');
          return;
        }
        const referrer = await module.readReferrer();
        if (cancelled) return;
        const target = referrer ? parseInstallReferrer(referrer) : null;
        // Consume once, even for an organic install; never override a newer link.
        await SecureStore.setItemAsync(consumedKey, '1');
        if (!cancelled && !receivedLink && currentPath.current === '/' && target) {
          router.push(targetPath(target));
        }
      } catch {
        // Play Store temporarily unavailable: retry on a later cold launch.
      }
    }
    void restore();
    return () => {
      cancelled = true;
      subscription.remove();
      started.current = false;
    };
  }, [ready]);
  return null;
}
