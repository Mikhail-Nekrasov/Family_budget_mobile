import { View } from 'react-native';

import { useBudgetAuth } from '@/components/budget-auth';
import { Initials } from '@/components/groups/user-avatar';

export function OperationAuthorBadge({ id, name }: { id?: number | null; name?: string | null }) {
  const { user } = useBudgetAuth();
  if (id == null || !user || String(id) === user.userId) return null;
  return (
    <View style={{ position: 'absolute', top: -4, left: -4 }}>
      <Initials name={name ?? ''} userId={id} size={23} />
    </View>
  );
}
