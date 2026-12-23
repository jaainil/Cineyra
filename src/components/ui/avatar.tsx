import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '@/constants/tokens';
import { initials } from '@/lib/format';

const AVATAR_COLORS = ['#51412B', '#553831', '#344653', '#35483A', '#494053'];

function colorFor(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

type AvatarProps = {
  name: string;
  uri?: string | null;
  size?: number;
  seed?: string;
};

export function Avatar({ name, uri, size = 38, seed }: AvatarProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const dimensions = { width: size, height: size, borderRadius: size / 2 };

  if (uri && failedUri !== uri) {
    return (
      <Image
        source={{ uri }}
        style={[styles.avatar, dimensions]}
        contentFit="cover"
        transition={200}
        accessibilityRole="image"
        accessibilityLabel={name}
        onError={() => setFailedUri(uri)}
      />
    );
  }

  const background = colorFor(seed ?? name);
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={name}
      style={[styles.avatar, dimensions, { backgroundColor: background }]}>
      <Text style={[styles.initial, { fontSize: size * 0.36 }]}>{initials(name) || '?'}</Text>
    </View>
  );
}

export function SignedOutAvatar({ size = 38 }: { size?: number }) {
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="Signed out"
      style={[
        styles.avatar,
        styles.signedOut,
        { width: size, height: size, borderRadius: size / 2 },
      ]}>
      <Ionicons name="person" size={size * 0.46} color={colors.textFaint} />
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  initial: {
    color: colors.text,
    fontFamily: fonts.bold,
    letterSpacing: 0.2,
  },
  signedOut: {
    backgroundColor: colors.panelRaised,
  },
});
