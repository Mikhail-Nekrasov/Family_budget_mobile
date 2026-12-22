import { apiRequest } from '@/api/api-client';
import type { Retained } from '@/models/retained';

type Edit = {
  amount?: string; targetAmount?: string; title?: string; categorySyncId?: string;
  dateTime: string; description: string;
};

// Only the server can change a disclosed copy. Never enqueue it as a personal operation.
export async function correctRetained(scope: Retained, type: 'ENTRY' | 'TRANSFER',
  id: string, headers: Record<string, string>, edit?: Edit) {
  await apiRequest(`/api/groups/${scope.groupId}/shared-accounts/${scope.shareId}/retained/${type}/${id}`, {
    method: 'POST', headers,
    body: JSON.stringify({ version: scope.version, delete: !edit, ...edit }),
  });
}
