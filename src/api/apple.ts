import { ApiError } from './api-error';
import * as Apple from 'expo-apple-authentication';
import { apiRequest } from './api-client';

export async function appleCredential(headers: Record<string, string>) {
  const challenge = await apiRequest('/api/auth/apple/challenge', { method: 'POST', headers });
  if (!challenge || typeof challenge !== 'object' || !('nonce' in challenge) ||
      typeof challenge.nonce !== 'string') throw new Error('Missing Apple challenge');
  try {
    const credential = await Apple.signInAsync({
      requestedScopes: [Apple.AppleAuthenticationScope.EMAIL],
      nonce: challenge.nonce,
    });
    if (!credential.authorizationCode || !credential.identityToken) throw new Error('Missing Apple credential');
    return { code: credential.authorizationCode, token: credential.identityToken };
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'ERR_REQUEST_CANCELED') return null;
    throw new ApiError(503, 'APPLE_UNAVAILABLE');
  }
}
