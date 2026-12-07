import { useRouter } from 'expo-router';

import { GroupSummarySources } from '@/components/groups/group-summary-sources';

export default function SummarySourcesScreen() {
  const router = useRouter();

  return <GroupSummarySources onClose={() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }} />;
}
