import { useEffect, useState } from 'react';
import { createRefreshIndicator } from '@/services/budget-upload-scheduler';

export function useManualRefresh() {
  const [refreshing, setRefreshing] = useState(false);
  const [indicator] = useState(() => createRefreshIndicator(setRefreshing));
  useEffect(() => () => indicator.dispose(), [indicator]);
  return { refreshing, indicator };
}
