import { Alert, Platform } from 'react-native';

type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
};

/**
 * Cross-platform confirmation prompt.
 *
 * `Alert.alert` is a no-op on react-native-web (an empty static method), so
 * any flow that gates execution behind Alert callbacks — account deletion,
 * discarding a draft — silently does nothing on web. This helper uses Alert
 * on native and window.confirm on web, and always resolves a boolean.
 */
export function confirmAction({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive,
}: ConfirmOptions): Promise<boolean> {
  if (Platform.OS === 'web') {
    const text = message ? `${title}\n\n${message}` : title;
    return Promise.resolve(
      typeof window !== 'undefined' ? window.confirm(text) : false,
    );
  }
  const { promise, resolve } = Promise.withResolvers<boolean>();
  Alert.alert(
    title,
    message,
    [
      { text: cancelLabel, style: 'cancel', onPress: () => resolve(false) },
      {
        text: confirmLabel,
        style: destructive ? 'destructive' : 'default',
        onPress: () => resolve(true),
      },
    ],
    { cancelable: true, onDismiss: () => resolve(false) },
  );
  return promise;
}
