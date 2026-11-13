'use client';

import type { Asset } from '@/lib/types';
import { EmptyState } from '../ui/EmptyState';
import { Badge } from '../ui/Badge';
import { AuthenticatedAudio, AuthenticatedImage, AuthenticatedVideo } from './AuthenticatedMedia';

function isMockFixture(asset: Asset): boolean {
  const meta = asset.metadata ?? {};
  return Boolean(meta.isMockFixture || meta.mockFixture || meta.is_mock_fixture);
}

export function AssetGallery({ assets }: { assets: Asset[] }) {
  if (assets.length === 0) {
    return <EmptyState title="No assets yet" />;
  }

  return (
    <div className="media-grid">
      {assets.map((asset) => {
        const mock = isMockFixture(asset);
        return (
          <article key={asset.id} className="media-card">
            {asset.fileType === 'image' ? (
              <AuthenticatedImage assetId={asset.id} alt={asset.originalFilename} />
            ) : asset.fileType === 'video' ? (
              <AuthenticatedVideo assetId={asset.id} />
            ) : asset.fileType === 'audio' ? (
              <div style={{ padding: '0.75rem' }}>
                <AuthenticatedAudio assetId={asset.id} />
              </div>
            ) : (
              <div className="media-meta muted">
                {asset.fileType} · {asset.mimeType}
              </div>
            )}
            <div className="media-meta">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                <strong style={{ wordBreak: 'break-word' }}>{asset.originalFilename}</strong>
                {mock ? <Badge tone="warning">Mock fixture</Badge> : null}
              </div>
              <div className="muted">
                {asset.fileType} · {(asset.fileSize / 1024).toFixed(1)} KB
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
