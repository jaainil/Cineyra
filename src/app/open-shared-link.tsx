import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { AuthButton } from '@/components/ui/auth-page';
import { DiscoveryInput, DiscoveryScreen, discoveryStyles } from '@/components/ui/discovery-screen';
import { parseSharedLink, sharedRoute } from '@/lib/shared-links';

export default function OpenSharedLink() {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  return (
    <DiscoveryScreen title="Open a shared link">
      <Text style={discoveryStyles.body}>Paste the Cineyra link you received before installing the app, or reopen the original message.</Text>
      <DiscoveryInput label="Cineyra link" value={value} onChangeText={(text) => { setValue(text); setError(''); }}
        autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={2048}
        placeholder="https://cineyar.altctrlai.com/s/movie/550" />
      {error ? <Text accessibilityLiveRegion="polite" style={discoveryStyles.error}>{error}</Text> : null}
      <AuthButton label="Open link" disabled={!value.trim()} onPress={() => {
        const target = parseSharedLink(value);
        if (!target) { setError('That is not a valid Cineyra shared link.'); return; }
        router.replace(sharedRoute(target));
      }} />
    </DiscoveryScreen>
  );
}
