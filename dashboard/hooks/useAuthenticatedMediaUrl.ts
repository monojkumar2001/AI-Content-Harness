'use client';

import { useEffect, useState } from 'react';
import { fetchAssetBlob } from '@/lib/api/assets';
import { userFacingMessage } from '@/lib/api/errors';

/**
 * Fetches an asset with Bearer auth and exposes a blob object URL.
 * Required because <video>/<img> cannot send Authorization headers.
 */
export function useAuthenticatedMediaUrl(assetId: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!assetId) {
      setUrl(null);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);
    setUrl(null);

    void (async () => {
      try {
        const blob = await fetchAssetBlob(assetId, controller.signal);
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(userFacingMessage(err));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => {
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [assetId]);

  return { url, loading, error };
}
