// The fragment stays out of website requests and access logs.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    const url = new URL(path, 'https://pandabudget.app');
    const web = url.origin === 'https://pandabudget.app' && url.pathname === '/invite';
    const app = url.protocol === 'familybudgetmobile:' && url.hostname === 'invite';
    if (!web && !app) return path;
    const token = url.hash.slice(1);
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? '/invite?token=' + token : '/invite';
  } catch {
    return '/';
  }
}
