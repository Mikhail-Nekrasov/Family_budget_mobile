import * as Apple from 'expo-apple-authentication';
import { Platform } from 'react-native';
import type { LocalProfile } from './api-auth';

// A linked Apple account does not imply that this session was opened with Apple.
export async function consentRevoked(local: LocalProfile | null, notified = false) {
  if (Platform.OS !== 'ios' || !local?.appleUser) return false;
  try {
    const state = await Apple.getCredentialStateAsync(local.appleUser);
    return state === Apple.AppleAuthenticationCredentialState.REVOKED ||
      // Expo also returns NOT_FOUND on some lookup failures. Require corroboration.
      (state === Apple.AppleAuthenticationCredentialState.NOT_FOUND && (notified || local.token === null));
  } catch {
    // A failed lookup isn't evidence of revocation.
    return false;
  }
}

export function observeConsent(check: () => void) {
  if (Platform.OS !== 'ios') return;
  const subscription = Apple.addRevokeListener(check);
  return () => subscription.remove();
}
