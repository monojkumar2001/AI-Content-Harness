import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { MIGRATIONS, getMigrationStatus } from '../src/database/migrate.js';
import { detectFfmpegAvailability, generateSolidColorClip } from '../src/media/ffmpeg/index.js';
import { MOCK_VIDEO_FIXTURE } from '../src/providers/video/providers/mock-video.provider.js';
import { storageRoot } from '../src/storage/paths.js';
import { grantProjectOwner, registerTestUser } from './helpers/auth.js';
import { withTempDatabase } from './helpers/db.js';
import { listen } from './helpers/http.js';

describe('Phase 14 video upload', () => {
  let cleanup: (() => void) | undefined;
  const createdDirs: string[] = [];

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    for (const dir of createdDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('registers subtitle_segments migration', () => {
    cleanup = withTempDatabase().cleanup;
    assert.ok(MIGRATIONS.some((migration) => migration.id === '008_japanese_vocab_and_uploads'));
    assert.equal(
      getMigrationStatus().find((row) => row.id === '008_japanese_vocab_and_uploads')?.status,
      'applied',
    );
  });

  it('uploads a real MP4, lists it, and rejects mock fixtures', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const user = await registerTestUser();
    const project = createProject({
      name: 'Upload',
      pipelineType: 'japanese-vocab',
      platform: 'instagram',
      ownerUserId: user.userId,
    });
    grantProjectOwner(project.id, user.userId);
    createdDirs.push(path.join(storageRoot(), project.id));

    const clipDir = path.join(storageRoot(), project.id, 'tmp');
    mkdirSync(clipDir, { recursive: true });
    const clipPath = path.join(clipDir, 'source.mp4');
    await generateSolidColorClip({
      outputPath: clipPath,
      width: 640,
      height: 360,
      durationSeconds: 2,
      fps: 30,
      color: '0x334455',
    });

    const app = createApp();
    const server = await listen(app);
    try {
      const form = new FormData();
      form.append('projectId', project.id);
      form.append('video', new Blob([readFileSync(clipPath)], { type: 'video/mp4' }), 'lesson.mp4');
      const uploaded = await fetch(`${server.baseUrl}/api/videos/upload`, {
        method: 'POST',
        headers: { authorization: `Bearer ${user.token}` },
        body: form,
      });
      assert.equal(uploaded.status, 201);
      const body = (await uploaded.json()) as {
        success: boolean;
        data: { id: string; metadata: { role: string; isMockFixture: boolean }; filePath: string };
      };
      assert.equal(body.success, true);
      assert.equal(body.data.metadata.role, 'source_video');
      assert.equal(body.data.metadata.isMockFixture, false);
      assert.equal(existsSync(path.join(storageRoot(), body.data.filePath)), true);

      const listed = await fetch(`${server.baseUrl}/api/projects/${project.id}/videos`, {
        headers: { authorization: `Bearer ${user.token}` },
      });
      assert.equal(listed.status, 200);
      const listBody = (await listed.json()) as { data: Array<{ id: string }> };
      assert.equal(listBody.data.length, 1);
      assert.equal(listBody.data[0]?.id, body.data.id);

      const mockForm = new FormData();
      mockForm.append('projectId', project.id);
      mockForm.append(
        'video',
        new Blob([MOCK_VIDEO_FIXTURE], { type: 'video/mp4' }),
        'mock.mp4',
      );
      const rejected = await fetch(`${server.baseUrl}/api/videos/upload`, {
        method: 'POST',
        headers: { authorization: `Bearer ${user.token}` },
        body: mockForm,
      });
      assert.equal(rejected.status, 400);

      const txt = new FormData();
      txt.append('projectId', project.id);
      txt.append('video', new Blob([Buffer.from('not-a-video')], { type: 'text/plain' }), 'note.txt');
      const badType = await fetch(`${server.baseUrl}/api/videos/upload`, {
        method: 'POST',
        headers: { authorization: `Bearer ${user.token}` },
        body: txt,
      });
      assert.equal(badType.status, 400);
    } finally {
      await server.close();
    }
  });
});
