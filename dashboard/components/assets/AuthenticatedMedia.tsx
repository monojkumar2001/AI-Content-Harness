'use client';

import { useAuthenticatedMediaUrl } from '@/hooks/useAuthenticatedMediaUrl';

export function AuthenticatedImage({
  assetId,
  alt,
  className,
}: {
  assetId: string;
  alt: string;
  className?: string;
}) {
  const { url, loading, error } = useAuthenticatedMediaUrl(assetId);
  if (loading) return <div className="loading-state">Loading image…</div>;
  if (error || !url) return <div className="error-state">{error ?? 'Unavailable'}</div>;
  return <img src={url} alt={alt} className={className} />;
}

export function AuthenticatedVideo({
  assetId,
  className,
  poster,
}: {
  assetId: string;
  className?: string;
  poster?: string;
}) {
  const { url, loading, error } = useAuthenticatedMediaUrl(assetId);
  if (loading) return <div className="loading-state">Loading video…</div>;
  if (error || !url) return <div className="error-state">{error ?? 'Unavailable'}</div>;
  return <video src={url} controls playsInline className={className} poster={poster} />;
}

export function AuthenticatedAudio({ assetId }: { assetId: string }) {
  const { url, loading, error } = useAuthenticatedMediaUrl(assetId);
  if (loading) return <div className="loading-state">Loading audio…</div>;
  if (error || !url) return <div className="error-state">{error ?? 'Unavailable'}</div>;
  return <audio src={url} controls />;
}
