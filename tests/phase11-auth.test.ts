import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { getUserById, getUserByNormalizedEmail } from '../src/database/repositories/user.repository.js';
import { createJob } from '../src/database/repositories/job.repository.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { createProjectMember } from '../src/database/repositories/project-member.repository.js';
import { getAuthSessionByTokenHash } from '../src/database/repositories/auth-session.repository.js';
import { assetService } from '../src/modules/assets/asset.service.js';
import { resetAuthRateLimitForTests } from '../src/modules/auth/auth.rate-limit.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { hashSessionToken } from '../src/modules/auth/token.js';
import { verifyPassword } from '../src/modules/auth/password.js';
import { reviewService } from '../src/modules/reviews/review.service.js';
import { MIGRATIONS, getMigrationStatus } from '../src/database/migrate.js';
import { storageRoot } from '../src/storage/paths.js';
import { setUserStatus } from '../src/database/repositories/user.repository.js';
import { fetchAuthed, grantProjectOwner, registerTestUser } from './helpers/auth.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

function seedRendered(projectId: string, jobId: string) {
  const dir = path.join(storageRoot(), projectId, jobId, 'rendered');
  mkdirSync(dir, { recursive: true });
  const filename = `r-${Date.now()}.mp4`;
  const absolute = path.join(dir, filename);
  writeFileSync(absolute, Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]));
  return assetService.create({
    projectId,
    jobId,
    filename,
    originalFilename: filename,
    filePath: path.relative(storageRoot(), absolute),
    fileType: 'video',
    mimeType: 'video/mp4',
    fileSize: 8,
    metadata: {
      assetRole: 'rendered_video',
      validationStatus: 'valid',
      isMockFixture: false,
      width: 320,
      height: 568,
      fps: 15,
      durationSeconds: 1,
    },
  });
}

describe('Phase 11 authentication & authorization', () => {
  let cleanup: (() => void) | undefined;
  const dirs: string[] = [];

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    resetAuthRateLimitForTests();
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('applies auth migration', () => {
    cleanup = withTempDatabase().cleanup;
    assert.ok(MIGRATIONS.some((m) => m.id === '007_create_auth_and_membership'));
    assert.equal(
      getMigrationStatus().find((s) => s.id === '007_create_auth_and_membership')?.status,
      'applied',
    );
  });

  it('registers users, rejects duplicates/weak passwords, and stores hashed passwords', async () => {
    cleanup = withTempDatabase().cleanup;
    const ok = await authService.register({
      email: 'Alice@Example.COM',
      password: 'Password1ab',
      displayName: 'Alice',
    });
    assert.equal(ok.user.email, 'Alice@Example.COM');
    const row = getUserByNormalizedEmail('alice@example.com');
    assert.ok(row);
    assert.notEqual(row.password_hash, 'Password1ab');
    assert.equal(await verifyPassword('Password1ab', row.password_hash), true);
    assert.equal(JSON.stringify(ok).includes(row.password_hash), false);

    await assert.rejects(() =>
      authService.register({
        email: 'alice@example.com',
        password: 'Password1ab',
        displayName: 'Dup',
      }),
    );
    await assert.rejects(() =>
      authService.register({
        email: 'not-an-email',
        password: 'Password1ab',
        displayName: 'X',
      }),
    );
    await assert.rejects(() =>
      authService.register({
        email: 'weak@example.com',
        password: 'short',
        displayName: 'X',
      }),
    );
  });

  it('logs in, rejects bad credentials and disabled users, and logout revokes sessions', async () => {
    cleanup = withTempDatabase().cleanup;
    const registered = await authService.register({
      email: 'login@example.com',
      password: 'Password1ab',
      displayName: 'Login',
    });

    const login = await authService.login({
      email: 'login@example.com',
      password: 'Password1ab',
    });
    assert.ok(login.token);
    assert.equal(login.tokenType, 'Bearer');

    await assert.rejects(() =>
      authService.login({ email: 'login@example.com', password: 'WrongPass1' }),
    );
    await assert.rejects(() =>
      authService.login({ email: 'missing@example.com', password: 'Password1ab' }),
    );

    const user = getUserByNormalizedEmail('login@example.com')!;
    setUserStatus(user.id, 'disabled');
    await assert.rejects(() =>
      authService.login({ email: 'login@example.com', password: 'Password1ab' }),
    );

    setUserStatus(user.id, 'active');
    const again = await authService.login({
      email: 'login@example.com',
      password: 'Password1ab',
    });
    const hash = hashSessionToken(again.token);
    assert.ok(getAuthSessionByTokenHash(hash));
    assert.equal(authService.logout(again.token).revoked, true);
    assert.ok(getAuthSessionByTokenHash(hash)?.revoked_at);
    assert.throws(() => authService.resolveSession(again.token));
    // Original registration token still valid until logout of that session
    assert.ok(authService.resolveSession(registered.token));
  });

  it('rejects expired sessions', async () => {
    cleanup = withTempDatabase().cleanup;
    const { token } = await authService.register({
      email: 'expire@example.com',
      password: 'Password1ab',
      displayName: 'Exp',
    });
    const session = getAuthSessionByTokenHash(hashSessionToken(token))!;
    // Force expiry
    const { getDatabase } = await import('../src/database/connection.js');
    getDatabase()
      .prepare(`UPDATE auth_sessions SET expires_at = ? WHERE id = ?`)
      .run(new Date(Date.now() - 1000).toISOString(), session.id);
    assert.throws(() => authService.resolveSession(token));
  });

  it('protects APIs with 401 and scopes projects/jobs/assets/reviews by membership', async () => {
    cleanup = withTempDatabase().cleanup;
    const server = await listen(createApp());
    try {
      const a = await registerTestUser({ email: 'owner-a@example.com' });
      const b = await registerTestUser({ email: 'owner-b@example.com' });

      const unauth = await fetch(`${server.baseUrl}/api/projects`);
      assert.equal(unauth.status, 401);

      const projectA = await fetchAuthed(server.baseUrl, '/api/projects', a.token, {
        method: 'POST',
        body: JSON.stringify({
          name: 'A',
          pipelineType: 'general',
          platform: 'youtube',
        }),
      });
      assert.equal(projectA.status, 201);
      const projectId = ((await projectA.json()) as { data: { id: string } }).data.id;

      const cross = await fetchAuthed(server.baseUrl, `/api/projects/${projectId}`, b.token);
      assert.equal(cross.status, 404);

      const jobRes = await fetchAuthed(server.baseUrl, '/api/jobs', a.token, {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          title: 'Job',
          topic: 'Topic',
          pipelineType: 'general',
        }),
      });
      const jobId = ((await jobRes.json()) as { data: { id: string } }).data.id;
      const jobCross = await fetchAuthed(server.baseUrl, `/api/jobs/${jobId}`, b.token);
      assert.equal(jobCross.status, 404);

      dirs.push(path.join(storageRoot(), projectId));
      const asset = seedRendered(projectId, jobId);
      const assetCross = await fetchAuthed(server.baseUrl, `/api/assets/${asset.id}`, b.token);
      assert.equal(assetCross.status, 404);

      const review = reviewService.ensureReviewForRenderedAsset({
        projectId,
        jobId,
        renderedAssetId: asset.id,
      });
      const reviewCross = await fetchAuthed(
        server.baseUrl,
        `/api/reviews/${review.id}/approve`,
        b.token,
        { method: 'POST', body: JSON.stringify({ notes: 'nope' }) },
      );
      assert.equal(reviewCross.status, 404);

      const approve = await fetchAuthed(
        server.baseUrl,
        `/api/reviews/${review.id}/approve`,
        a.token,
        { method: 'POST', body: JSON.stringify({ notes: 'ok', actorId: 'spoof' }) },
      );
      assert.equal(approve.status, 200);
      const body = (await approve.json()) as { data: { review: { reviewedBy: string } } };
      assert.equal(body.data.review.reviewedBy, a.userId);
      assert.notEqual(body.data.review.reviewedBy, 'spoof');
    } finally {
      await server.close();
    }
  });

  it('enforces reviewer vs editor permissions and rejects self-assigning owner', async () => {
    cleanup = withTempDatabase().cleanup;
    const owner = await registerTestUser({ email: 'perm-owner@example.com' });
    const editor = await registerTestUser({ email: 'perm-editor@example.com' });
    const reviewer = await registerTestUser({ email: 'perm-reviewer@example.com' });

    const project = createProject({
      name: 'Perms',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: owner.userId,
    });
    grantProjectOwner(project.id, owner.userId);
    createProjectMember({ projectId: project.id, userId: editor.userId, role: 'editor' });
    createProjectMember({ projectId: project.id, userId: reviewer.userId, role: 'reviewer' });
    const job = createJob({
      projectId: project.id,
      title: 'J',
      topic: 'T',
      pipelineType: 'general',
    });
    dirs.push(path.join(storageRoot(), project.id));
    const asset = seedRendered(project.id, job.id);
    const review = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: asset.id,
    });

    assert.throws(() =>
      reviewService.approve(review.id, { notes: 'x' }, editor.userId),
    );
    const approved = reviewService.approve(review.id, { notes: 'y' }, reviewer.userId);
    assert.equal(approved.review.status, 'approved');
    assert.equal(approved.review.reviewedBy, reviewer.userId);

    const server = await listen(createApp());
    try {
      const badRole = await fetchAuthed(
        server.baseUrl,
        `/api/projects/${project.id}/members`,
        owner.token,
        {
          method: 'POST',
          body: JSON.stringify({ email: 'newbie@example.com', role: 'owner' }),
        },
      );
      assert.equal(badRole.status, 400);
    } finally {
      await server.close();
    }
  });

  it('applies login rate limiting', async () => {
    cleanup = withTempDatabase().cleanup;
    await authService.register({
      email: 'rate@example.com',
      password: 'Password1ab',
      displayName: 'Rate',
    });
    resetAuthRateLimitForTests();
    const previous = env.AUTH_LOGIN_RATE_LIMIT_MAX;
    // Force a tiny limit for this test by filling the bucket.
    for (let i = 0; i < env.AUTH_LOGIN_RATE_LIMIT_MAX; i += 1) {
      try {
        await authService.login(
          { email: 'rate@example.com', password: 'WrongPass1' },
          { rateKey: 'rate-test' },
        );
      } catch {
        // expected
      }
    }
    await assert.rejects(
      () =>
        authService.login(
          { email: 'rate@example.com', password: 'WrongPass1' },
          { rateKey: 'rate-test' },
        ),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        (error as { code: string }).code === 'RATE_LIMITED',
    );
    void previous;
  });

  it('rejects tokens in query strings and does not expose secrets', async () => {
    cleanup = withTempDatabase().cleanup;
    const user = await registerTestUser();
    const server = await listen(createApp());
    try {
      const res = await fetch(
        `${server.baseUrl}/api/auth/me?access_token=${encodeURIComponent(user.token)}`,
      );
      assert.equal(res.status, 400);
      const me = await fetchAuthed(server.baseUrl, '/api/auth/me', user.token);
      assert.equal(me.status, 200);
      const body = JSON.stringify(await me.json());
      assert.equal(body.includes('password'), false);
      assert.equal(body.includes('token_hash'), false);
      assert.ok(getUserById(user.userId));
    } finally {
      await server.close();
    }
  });

  it('keeps background workflow execution independent of HTTP auth context', async () => {
    cleanup = withTempDatabase().cleanup;
    const owner = await registerTestUser();
    const project = createProject({
      name: 'Worker',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: owner.userId,
    });
    grantProjectOwner(project.id, owner.userId);
    const job = createJob({
      projectId: project.id,
      title: 'W',
      topic: 'W',
      pipelineType: 'general',
    });
    dirs.push(path.join(storageRoot(), project.id));
    const asset = seedRendered(project.id, job.id);
    // Direct service/workflow path — no req.auth required.
    const review = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: asset.id,
    });
    assert.equal(review.status, 'pending_review');
  });
});
