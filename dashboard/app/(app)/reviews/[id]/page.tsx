'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { getReview } from '@/lib/api/reviews';
import { getProject } from '@/lib/api/projects';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import type { Project, ReviewDetail } from '@/lib/types';
import { ReviewActions } from '@/components/reviews/ReviewActions';
import {
  AuthenticatedAudio,
  AuthenticatedImage,
  AuthenticatedVideo,
} from '@/components/assets/AuthenticatedMedia';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { ReviewStatusBadge } from '@/components/ui/StatusBadge';

function availableId(
  asset: { available: true; assetId: string } | { available: false; reason: string } | undefined,
): string | null {
  if (!asset || !('available' in asset) || !asset.available) return null;
  return asset.assetId;
}

export default function ReviewDetailPage() {
  const params = useParams<{ id: string }>();
  const { handleAuthFailure } = useAuth();
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await getReview(params.id);
      const nextProject = await getProject(next.review.projectId);
      setDetail(next);
      setProject(nextProject);
      setError(null);
    } catch (err) {
      if (handleAuthFailure(err)) return;
      setError(userFacingMessage(err));
    } finally {
      setLoading(false);
    }
  }, [handleAuthFailure, params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <Spinner label="Loading review package…" />;
  if (error) return <ErrorState message={error} />;
  if (!detail) return <ErrorState message="Review not found." />;

  const { review, package: pkg, history, renderedAsset } = detail;
  const renderedId = availableId(pkg.video.rendered) ?? renderedAsset?.id ?? null;
  const musicId = availableId(pkg.audio.backgroundMusic);
  const subtitleAsset = pkg.subtitles.asset;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Review v{review.version}</h1>
          <p className="page-subtitle">
            <Link href={`/jobs/${review.jobId}`}>Job</Link> ·{' '}
            <Link href={`/projects/${review.projectId}`}>Project</Link>
          </p>
        </div>
        <ReviewStatusBadge status={review.status} />
      </div>

      <section className="panel">
        <h2 className="panel-title">Final video</h2>
        {pkg.video.isMockFixture ? <Badge tone="warning">Mock fixture</Badge> : null}
        {renderedId ? (
          <div className="video-frame" style={{ marginTop: '0.75rem' }}>
            <AuthenticatedVideo assetId={renderedId} />
          </div>
        ) : (
          <EmptyState
            title="Rendered video unavailable"
            detail={'available' in pkg.video.rendered && !pkg.video.rendered.available
              ? pkg.video.rendered.reason
              : undefined}
          />
        )}
        <div className="stat-grid" style={{ marginTop: '1rem' }}>
          <div className="stat-card">
            <div className="stat-label">Duration</div>
            <div className="stat-value" style={{ fontSize: '1.1rem' }}>
              {pkg.video.durationSeconds ?? '—'}s
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Resolution</div>
            <div className="stat-value" style={{ fontSize: '1.1rem' }}>
              {pkg.video.width && pkg.video.height
                ? `${pkg.video.width}×${pkg.video.height}`
                : '—'}
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-label">FPS</div>
            <div className="stat-value" style={{ fontSize: '1.1rem' }}>
              {pkg.video.fps ?? '—'}
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Audio / subs</div>
            <div className="stat-value" style={{ fontSize: '1.1rem' }}>
              {pkg.video.hasAudio === null ? '—' : pkg.video.hasAudio ? 'Audio' : 'No audio'}
              {' · '}
              {pkg.video.hasSubtitleStream === null
                ? '—'
                : pkg.video.hasSubtitleStream
                  ? 'Subs'
                  : 'No subs'}
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <h2 className="panel-title">Content</h2>
        <div className="form-grid">
          <div>
            <div className="muted">Title</div>
            <div>{pkg.content.title ?? '—'}</div>
          </div>
          <div>
            <div className="muted">Topic</div>
            <div>{pkg.content.topic ?? '—'}</div>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <div className="muted">Description</div>
            <div>{pkg.content.description ?? '—'}</div>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <div className="muted">Hashtags</div>
            <div>
              {pkg.content.hashtags?.length ? pkg.content.hashtags.join(' ') : '—'}
            </div>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <div className="muted">Script</div>
            <pre style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{pkg.content.script ?? '—'}</pre>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <div className="muted">Scene plan</div>
            <pre style={{ whiteSpace: 'pre-wrap', margin: 0, overflowX: 'auto' }}>
              {pkg.content.scenePlan ? JSON.stringify(pkg.content.scenePlan, null, 2) : '—'}
            </pre>
          </div>
        </div>
      </section>

      <section className="panel">
        <h2 className="panel-title">Source assets</h2>
        <h3 className="muted">Scene images</h3>
        <div className="media-grid">
          {pkg.content.sceneImages.length === 0 ? <EmptyState title="No scene images" /> : null}
          {pkg.content.sceneImages.map((asset) => (
            <article key={asset.assetId} className="media-card">
              <AuthenticatedImage assetId={asset.assetId} alt={asset.filename} />
              <div className="media-meta">{asset.filename}</div>
            </article>
          ))}
        </div>
        <h3 className="muted">Scene videos</h3>
        <div className="media-grid">
          {pkg.content.sceneVideos.length === 0 ? <EmptyState title="No scene videos" /> : null}
          {pkg.content.sceneVideos.map((asset) => (
            <article key={asset.assetId} className="media-card">
              <AuthenticatedVideo assetId={asset.assetId} />
              <div className="media-meta">{asset.filename}</div>
            </article>
          ))}
        </div>
        <h3 className="muted">Voiceovers</h3>
        <div className="media-grid">
          {pkg.audio.voiceovers.length === 0 ? <EmptyState title="No voiceovers" /> : null}
          {pkg.audio.voiceovers.map((asset) => (
            <article key={asset.assetId} className="media-card">
              <div style={{ padding: '0.75rem' }}>
                <AuthenticatedAudio assetId={asset.assetId} />
              </div>
              <div className="media-meta">{asset.filename}</div>
            </article>
          ))}
        </div>
        <h3 className="muted">Music</h3>
        {musicId ? (
          <AuthenticatedAudio assetId={musicId} />
        ) : (
          <EmptyState
            title="No music asset"
            detail={
              'available' in pkg.audio.backgroundMusic && !pkg.audio.backgroundMusic.available
                ? pkg.audio.backgroundMusic.reason
                : undefined
            }
          />
        )}
        <h3 className="muted">Subtitles</h3>
        {'available' in subtitleAsset && subtitleAsset.available ? (
          <p>
            {subtitleAsset.filename} ({pkg.subtitles.format ?? 'unknown format'})
          </p>
        ) : (
          <EmptyState
            title="No subtitle file"
            detail={
              'available' in subtitleAsset && !subtitleAsset.available
                ? subtitleAsset.reason
                : undefined
            }
          />
        )}
      </section>

      {pkg.warnings.length > 0 ? (
        <section className="panel">
          <h2 className="panel-title">Warnings</h2>
          <ul>
            {pkg.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="panel">
        <h2 className="panel-title">Review actions</h2>
        <ReviewActions
          review={review}
          membershipRole={project?.membershipRole}
          onUpdated={load}
        />
      </section>

      <section className="panel">
        <h2 className="panel-title">Review history</h2>
        {history.length === 0 ? (
          <EmptyState title="No history entries" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>From → To</th>
                  <th>Actor</th>
                  <th>Notes</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.action}</td>
                    <td>
                      {entry.previousStatus ?? '—'} → {entry.newStatus}
                    </td>
                    <td className="muted">{entry.actorId ?? '—'}</td>
                    <td>{entry.notes ?? '—'}</td>
                    <td className="muted">{new Date(entry.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
