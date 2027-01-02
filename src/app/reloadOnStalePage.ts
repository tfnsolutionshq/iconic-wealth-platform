const KEY = 'iwh.reloadedAt';
const RETRY_AFTER_MS = 30_000;

/**
 * After a new version goes live, a tab opened before it asks for page files that
 * no longer exist. Refresh once to get the new version; if that doesn't help, the
 * error page is shown instead of refreshing forever.
 */
export function reloadOnStalePage() {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      const last = Number(sessionStorage.getItem(KEY) ?? 0);
      if (Date.now() - last < RETRY_AFTER_MS) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      return; // Without storage we can't tell whether we already refreshed.
    }
    event.preventDefault();
    window.location.reload();
  });
}
