'use client';

import { useEffect, useRef } from 'react';

export function usePolling(
  enabled: boolean,
  intervalMs: number,
  callback: () => void | Promise<void>,
): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    if (!enabled || intervalMs <= 0) {
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        await callbackRef.current();
      } finally {
        if (!cancelled) {
          timer = setTimeout(() => {
            void tick();
          }, intervalMs);
        }
      }
    };

    void tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [enabled, intervalMs]);
}
