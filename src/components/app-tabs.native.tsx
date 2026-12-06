import { NativeTabs } from 'expo-router/native-tabs';
import { Platform, PlatformColor } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/constants/tokens';
import { scrollTabToTop } from '@/lib/tab-scroll';

const isIOS = Platform.OS === 'ios';
const isAndroid = Platform.OS === 'android';
const inactiveColor = isIOS ? PlatformColor('secondaryLabel') : colors.textSecondary;

export default function AppTabs() {
  const { top, left, right } = useSafeAreaInsets();
  // Android's tab navigator provides the bottom inset only.
  const androidContentInsets = isAndroid
    ? { paddingTop: top, paddingLeft: left, paddingRight: right }
    : undefined;

  return (
    <NativeTabs
      backBehavior="initialRoute"
      sidebarAdaptable
      backgroundColor={colors.panel}
      blurEffect="systemChromeMaterial"
      disableTransparentOnScrollEdge
      tintColor={colors.gold}
      iconColor={{ default: inactiveColor, selected: colors.gold }}
      labelStyle={{
        default: { color: inactiveColor },
        selected: { color: isIOS ? colors.gold : colors.text },
      }}
      indicatorColor="#362B18"
      rippleColor="rgba(233,182,76,0.18)"
      labelVisibilityMode="labeled"
      screenListeners={({ navigation, route }) => ({
        tabPress: () => {
          // Android's native scroll lookup can miss wrapped lists.
          if (isAndroid && navigation.isFocused()) scrollTabToTop(route.name);
        },
      })}>
      {/* The Home artwork extends behind the iOS status bar; its list handles its own insets. */}
      <NativeTabs.Trigger
        name="index"
        disableAutomaticContentInsets={isIOS}
        disableScrollToTop={isAndroid}>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="discover"
        contentStyle={androidContentInsets}
        disableScrollToTop={isAndroid}>
        <NativeTabs.Trigger.Icon sf={{ default: 'safari', selected: 'safari.fill' }} md="explore" />
        <NativeTabs.Trigger.Label>Discover</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="library"
        contentStyle={androidContentInsets}
        disableScrollToTop={isAndroid}>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'bookmark', selected: 'bookmark.fill' }}
          md="bookmark"
        />
        <NativeTabs.Trigger.Label>Library</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="feed"
        contentStyle={androidContentInsets}
        disableScrollToTop={isAndroid}>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'bubble.left.and.bubble.right', selected: 'bubble.left.and.bubble.right.fill' }}
          md="forum"
        />
        <NativeTabs.Trigger.Label>The Reel</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="profile"
        contentStyle={androidContentInsets}
        disableScrollToTop={isAndroid}>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'person.crop.circle', selected: 'person.crop.circle.fill' }}
          md="account_circle"
        />
        <NativeTabs.Trigger.Label>Profile</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
