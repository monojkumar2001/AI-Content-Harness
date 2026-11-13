'use client';

import { useRef, useState } from 'react';
import { uploadProjectVideo } from '@/lib/api/videos';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import type { Asset } from '@/lib/types';
import { useToast } from '@/hooks/useToast';
import { AuthenticatedVideo } from '../assets/AuthenticatedMedia';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';

export function VideoUploadPanel({
  projectId,
  videos,
  canUpload,
  onUploaded,
}: {
  projectId: string;
  videos: Asset[];
  canUpload: boolean;
  onUploaded: () => Promise<void> | void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { handleAuthFailure } = useAuth();
  const { push } = useToast();
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file || !canUpload) return;
    setBusy(true);
    try {
      await uploadProjectVideo(projectId, file);
      push('Video uploaded', 'success');
      await onUploaded();
    } catch (err) {
      if (handleAuthFailure(err)) return;
      push(userFacingMessage(err), 'error');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <section className="panel">
      <div className="page-header" style={{ marginBottom: '0.75rem' }}>
        <h2 className="panel-title" style={{ margin: 0 }}>
          Uploaded source videos
        </h2>
        {canUpload ? (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="video/mp4,.mp4"
              hidden
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
            <Button disabled={busy} onClick={() => inputRef.current?.click()}>
              {busy ? 'Uploading…' : 'Upload Video'}
            </Button>
          </>
        ) : null}
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        MP4 only, max 100MB. Clips must be videos you own — they are used by the japanese-vocab pipeline.
      </p>
      {videos.length === 0 ? (
        <EmptyState title="No uploaded videos" detail="Upload an MP4 to use as a Bundai source clip." />
      ) : (
        <div className="media-grid">
          {videos.map((video) => (
            <article key={video.id} className="media-card">
              <AuthenticatedVideo assetId={video.id} />
              <div className="media-meta">
                <strong>{video.originalFilename}</strong>
                <div className="muted">
                  {typeof video.metadata?.durationSeconds === 'number'
                    ? `${video.metadata.durationSeconds.toFixed(1)}s`
                    : 'source video'}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
