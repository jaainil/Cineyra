import { Ionicons } from '@expo/vector-icons';
import { usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { scrollTabToTop } from '@/lib/tab-scroll';
import { colors, fonts, radius, spacing } from '@/constants/tokens';

const TABS: Record<
  string,
  { label: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }
> = {
  index: { label: 'Home', icon: 'home-outline', activeIcon: 'home' },
  discover: { label: 'Discover', icon: 'compass-outline', activeIcon: 'compass' },
  library: { label: 'Library', icon: 'bookmark-outline', activeIcon: 'bookmark' },
  feed: { label: 'The Reel', icon: 'chatbubbles-outline', activeIcon: 'chatbubbles' },
  profile: { label: 'Profile', icon: 'person-outline', activeIcon: 'person' },
};

// Structural subset of Expo Router's bottom tab bar props (SDK 58).
type TabBarProps = {
  state: {
    index: number;
    routes: { key: string; name: string; params?: object }[];
  };
  navigateToTab: (routeKey: string) => void;
  emitter?: any;
};

function routeMatchesPathname(routeName: string, pathname: string) {
  if (routeName === 'index') return pathname === '/';
  return pathname === `/${routeName}` || pathname.startsWith(`/${routeName}/`);
}

export function TabBar({ state, navigateToTab, emitter }: TabBarProps) {
  const insets = useSafeAreaInsets();
  // Focused styling must be identical during SSR and hydration. The
  // navigation state's index can lag the URL on the server, which flips
  // the active icon glyph (Ionicons) and caused hydration mismatches
  // (#418) on every tab screen. The pathname agrees on both sides.
  const pathname = usePathname();
  // Reserve the glyph's slot until the client can load the icon font.
  const [iconsReady, setIconsReady] = useState(false);
  /* eslint-disable react-hooks/set-state-in-effect -- keep icon-font glyphs out of server markup */
  useEffect(() => {
    setIconsReady(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const items = state.routes.map((route, index) => {
    const meta = TABS[route.name];
    if (!meta) return null;
    const focused = pathname
      ? routeMatchesPathname(route.name, pathname)
      : state.index === index;

    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        aria-selected={focused}
        accessibilityLabel={meta.label}
        onPress={() => {
          const event = emitter?.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (event?.defaultPrevented) return;
          if (!focused) {
            navigateToTab(route.key);
          } else if (focused) {
            // Re-pressing the active tab returns to the top of its list.
            scrollTabToTop(route.name);
          }
        }}
        onLongPress={() =>
          emitter?.emit({ type: 'tabLongPress', target: route.key })
        }
        style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
        <View style={[styles.iconFrame, focused && styles.iconActive]}>
          {iconsReady ? (
            <Ionicons
              name={focused ? meta.activeIcon : meta.icon}
              size={19}
              color={focused ? colors.gold : colors.textSecondary}
            />
          ) : null}
        </View>
        <Text maxFontSizeMultiplier={1.5} style={[styles.label, focused && styles.labelActive]}>
          {meta.label}
        </Text>
      </Pressable>
    );
  });

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, {
        bottom: Math.max(insets.bottom, 12),
        left: Math.max(insets.left, 12),
        right: Math.max(insets.right, 12),
      }]}>
      <View accessibilityRole="tablist" accessibilityLabel="Main navigation" style={styles.bar}>
        {items}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
  },
  bar: {
    flexDirection: 'row',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.xl,
    backgroundColor: '#19181A',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    boxShadow: '0 10px 32px rgba(0,0,0,0.55)',
  },
  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: 60,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  iconFrame: {
    width: 42,
    height: 28,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconActive: {
    backgroundColor: colors.goldTint,
    borderColor: colors.goldBorder,
  },
  label: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
    textAlign: 'center',
  },
  labelActive: {
    color: colors.gold,
    fontFamily: fonts.bold,
  },
  pressed: {
    opacity: 0.72,
  },
});
