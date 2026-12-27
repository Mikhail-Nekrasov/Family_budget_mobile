export async function sendInviteLink(
  create: () => Promise<{ url: string }>,
  copy: (url: string) => Promise<boolean>,
  share: (url: string) => Promise<unknown>,
) {
  const { url } = await create();
  if (!/^https:\/\/pandabudget\.app\/invite#[\w-]{43}$/.test(url)) throw Error('Invalid link');
  let copied = false;
  try { copied = await copy(url); } catch { /* Sharing is still possible. */ }
  try {
    await share(url);
    return { copied, opened: true };
  } catch {
    return { copied, opened: false };
  }
}
