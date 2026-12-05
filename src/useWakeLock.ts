import { useEffect, useRef, useState } from 'react';

export function useWakeLock() {
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState('');
  const lock = useRef<WakeLockSentinel | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    async function acquire() {
      if (!('wakeLock' in navigator)) {
        setMessage('Keep-awake is unavailable in this browser. Your phone may dim normally.');
        return;
      }
      if (document.visibilityState !== 'visible') return;
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (disposed) { await sentinel.release(); return; }
        lock.current = sentinel;
        setMessage('Screen kept awake while this page is visible.');
        sentinel.addEventListener('release', () => {
          if (!disposed) setMessage('Screen lock released by the phone. It will retry when you return.');
        });
      } catch (error) {
        setMessage(`Keep-awake unavailable: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    void acquire();
    const visibility = () => { if (!lock.current || lock.current.released) void acquire(); };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', visibility);
      void lock.current?.release();
      lock.current = null;
    };
  }, [enabled]);
  return { enabled, setEnabled, message };
}
