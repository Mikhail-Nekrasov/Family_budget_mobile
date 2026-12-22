import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

let offline = false;
let revision = 0;
let cleanup: (() => void) | undefined;
const listeners = new Set<() => void>();

function update(isConnected?: boolean, isInternetReachable?: boolean) {
  const next = isConnected === false || isInternetReachable === false;
  if (next === offline) return;
  offline = next;
  listeners.forEach((listener) => listener());
}

export function getOffline() {
  return offline;
}

export async function recheckNetwork() {
  const request = ++revision;
  const state = await getNetworkStateAsync();
  if (request === revision) update(state.isConnected, state.isInternetReachable);
  return offline;
}

export function subscribeToNetwork(listener: () => void) {
  listeners.add(listener);
  if (!cleanup) {
    const network = addNetworkStateListener((state) => {
      ++revision;
      update(state.isConnected, state.isInternetReachable);
    });
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void recheckNetwork().catch(() => undefined);
    });
    void recheckNetwork().catch(() => undefined);
    cleanup = () => {
      ++revision;
      app.remove();
      network.remove();
      cleanup = undefined;
    };
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) cleanup?.();
  };
}

export function useOffline() {
  return useSyncExternalStore(subscribeToNetwork, getOffline, () => false);
}
