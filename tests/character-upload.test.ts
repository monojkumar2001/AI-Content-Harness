import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { storageRoot } from '../src/storage/paths.js';
import { grantProjectOwner, registerTestUser } from './helpers/auth.js';
import { withTempDatabase } from './helpers/db.js';
import { listen } from './helpers/http.js';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X89QAAAAASUVORK5CYII=',
  'base64',
);

describe('Character image upload', () => {
  let cleanup: (() => void) | undefined;
  const createdDirs: string[] = [];

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    for (const dir of createdDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uploads a character PNG and lists it for the project', async () => {
    cleanup = withTempDatabase().cleanup;
    const user = await registerTestUser();
    const project = createProject({
      name: 'Character',
      pipelineType: 'custom',
      platform: 'youtube',
      ownerUserId: user.userId,
    });
    grantProjectOwner(project.id, user.userId);
    createdDirs.push(path.join(storageRoot(), project.id));
    mkdirSync(path.join(storageRoot(), project.id), { recursive: true });

    const app = createApp();
    const server = await listen(app);
    try {
      const form = new FormData();
      form.append('projectId', project.id);
      form.append('image', new Blob([PNG_1X1], { type: 'image/png' }), 'hero.png');
      const uploaded = await fetch(`${server.baseUrl}/api/characters/upload`, {
        method: 'POST',
        headers: { authorization: `Bearer ${user.token}` },
        body: form,
      });
      assert.equal(uploaded.status, 201);
      const body = (await uploaded.json()) as {
        success: boolean;
        data: { id: string; metadata: { role: string } };
      };
      assert.equal(body.success, true);
      assert.equal(body.data.metadata.role, 'character_reference');

      const listed = await fetch(`${server.baseUrl}/api/projects/${project.id}/characters`, {
        headers: { authorization: `Bearer ${user.token}` },
      });
      assert.equal(listed.status, 200);
      const listBody = (await listed.json()) as { data: Array<{ id: string }> };
      assert.equal(listBody.data.some((asset) => asset.id === body.data.id), true);
    } finally {
      await server.close();
    }
  });
});
