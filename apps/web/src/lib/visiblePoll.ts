/**
 * Poll only while the tab is in view (30 Nov, Railway right-sizing). A console left open in a
 * background tab kept the API awake all day, so QA's App Sleeping never slept and PROD paid for
 * requests nobody read. While hidden nothing is fetched; the moment the tab is shown again it
 * fetches at once, so a badge or the SOS bar is never stale when someone looks.
 * Returns a cleanup function for useEffect.
 */
export function pollWhileVisible(load: () => unknown, everyMs: number): () => void {
  if (typeof document === 'undefined') return () => {};
  let timer: number | null = null;
  const start = () => {
    if (timer === null) timer = window.setInterval(load, everyMs);
  };
  const stop = () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      stop();
    } else {
      load();
      start();
    }
  };
  load();
  if (document.visibilityState !== 'hidden') start();
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
