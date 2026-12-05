import * as Crypto from 'expo-crypto';

/**
 * React Native (and Expo Go) does not expose the Web Crypto global that
 * `@neon/auth` expects at module load time (`crypto.randomUUID()`). Install the
 * small surface the auth client uses before it is imported.
 */
type CryptoGlobal = {
  randomUUID?: () => string;
  getRandomValues?: (array: ArrayBufferView) => ArrayBufferView;
};

const globalObject = globalThis as typeof globalThis & { crypto?: CryptoGlobal };

if (!globalObject.crypto) {
  Object.defineProperty(globalObject, 'crypto', {
    configurable: true,
    enumerable: true,
    value: {},
  });
}

const webCrypto = globalObject.crypto;

if (webCrypto && typeof webCrypto.randomUUID !== 'function') {
  Object.defineProperty(webCrypto, 'randomUUID', {
    configurable: true,
    value: () => Crypto.randomUUID(),
  });
}

if (webCrypto && typeof webCrypto.getRandomValues !== 'function') {
  Object.defineProperty(webCrypto, 'getRandomValues', {
    configurable: true,
    value: (array: ArrayBufferView) => Crypto.getRandomValues(array as Uint8Array),
  });
}
