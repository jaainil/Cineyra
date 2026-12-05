import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { GlassContainer, GlassView } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { liquidGlassSupported } from '@/components/ui/glass-surface';
import { colors, fonts, radius } from '@/constants/tokens';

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

export function TabBar({ state, navigateToTab, emitter }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const glass = liquidGlassSupported();

  const items = state.routes.map((route, index) => {
    const meta = TABS[route.name];
    if (!meta) return null;
    const focused = state.index === index;

    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={focused ? { selected: true } : {}}
        accessibilityLabel={meta.label}
        onPress={() => {
          void Haptics.selectionAsync();
          const event = emitter?.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event?.defaultPrevented) {
            navigateToTab(route.key);
          }
        }}
        onLongPress={() =>
          emitter?.emit({ type: 'tabLongPress', target: route.key })
        }
        style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
        <Ionicons
          name={focused ? meta.activeIcon : meta.icon}
          size={21}
          color={focused ? colors.gold : colors.textFaint}
        />
        <Text style={[styles.label, focused && styles.labelActive]}>{meta.label}</Text>
        <View style={[styles.dot, focused && styles.dotActive]} />
      </Pressable>
    );
  });

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) + 6 }]}>
      {glass ? (
        <View style={[styles.bar, styles.barGlass]}>
          <GlassContainer spacing={8} pointerEvents="none" style={StyleSheet.absoluteFill}>
            <GlassView
              style={StyleSheet.absoluteFill}
              glassEffectStyle="regular"
              tintColor="rgba(18,18,23,0.42)"
            />
          </GlassContainer>
          {items}
        </View>
      ) : (
        <View style={styles.bar}>
          <BlurView intensity={45} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={styles.tint} />
          {items}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 62,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: 'rgba(15,15,20,0.9)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 18,
  },
  barGlass: {
    backgroundColor: 'transparent',
  },
  tint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(8,8,11,0.35)',
  },
  tab: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingTop: 4,
  },
  label: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 9,
    letterSpacing: 0.2,
  },
  labelActive: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  dot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'transparent',
    marginTop: 1,
  },
  dotActive: {
    backgroundColor: colors.gold,
  },
  pressed: {
    opacity: 0.65,
  },
});
