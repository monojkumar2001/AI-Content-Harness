'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { createJob } from '@/lib/api/jobs';
import { listProjects } from '@/lib/api/projects';
import { listProjectVideos } from '@/lib/api/videos';
import { listProjectCharacters, uploadProjectCharacter } from '@/lib/api/characters';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import { roleHasPermission } from '@/lib/permissions';
import { PIPELINE_OPTIONS, type Asset, type PipelineType, type Project } from '@/lib/types';
import {
  ENGLISH_BATCH_COUNT,
  PIPELINE_FILL_GUIDE,
  buildEnglishBatchJobs,
  buildEnglishJobInput,
  isEnglishBatchPipeline,
} from '@/lib/jobs/english-batch';
import { useToast } from '@/hooks/useToast';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { AuthenticatedImage } from '@/components/assets/AuthenticatedMedia';

function NewJobForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { handleAuthFailure } = useAuth();
  const { push } = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState(searchParams.get('projectId') ?? '');
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [pipelineType, setPipelineType] = useState<PipelineType>('general');
  const [language, setLanguage] = useState('en');
  const [durationSeconds, setDurationSeconds] = useState('30');
  const [voiceoverEnabled, setVoiceoverEnabled] = useState(true);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [backgroundMusicEnabled, setBackgroundMusicEnabled] = useState(true);
  const [romaji, setRomaji] = useState('');
  const [meaning, setMeaning] = useState('');
  const [hiragana, setHiragana] = useState('');
  const [kanji, setKanji] = useState('');
  const [cuesJson, setCuesJson] = useState(
    '[{"text":"一緒にラーメンを食べる","startSeconds":0.2,"endSeconds":2.5}]',
  );
  const [videos, setVideos] = useState<Asset[]>([]);
  const [selectedVideoIds, setSelectedVideoIds] = useState<string[]>([]);
  const [characters, setCharacters] = useState<Asset[]>([]);
  const [characterAssetId, setCharacterAssetId] = useState<string>('');
  const characterInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  const englishBatch = isEnglishBatchPipeline(pipelineType);
  const guide = PIPELINE_FILL_GUIDE[pipelineType];

  useEffect(() => {
    void (async () => {
      try {
        const list = await listProjects();
        const manageable = list.filter((project) =>
          roleHasPermission(project.membershipRole, 'jobs.manage'),
        );
        setProjects(manageable);
        if (!projectId && manageable[0]) {
          setProjectId(manageable[0].id);
          setPipelineType(manageable[0].pipelineType);
        } else if (projectId) {
          const selected = manageable.find((project) => project.id === projectId);
          if (selected) setPipelineType(selected.pipelineType);
        }
        if (projectId) {
          const owned = await listProjectVideos(projectId).catch(() => [] as Asset[]);
          setVideos(owned);
          setSelectedVideoIds(owned.map((video) => video.id));
          const portraits = await listProjectCharacters(projectId).catch(() => [] as Asset[]);
          setCharacters(portraits);
          setCharacterAssetId((current) => current || portraits[0]?.id || '');
        }
      } catch (err) {
        if (handleAuthFailure(err)) return;
        setError(userFacingMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [handleAuthFailure, projectId]);

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!projectId) next.projectId = 'Select a project.';
    if (!title.trim()) next.title = 'Add a short job name, for example: Tofiq Hosse Baby Fun.';
    if (!englishBatch && !topic.trim()) next.topic = 'Write what the video is about in English.';
    if (englishBatch && !characterAssetId) {
      next.character = 'Upload a character image. All videos will keep this same face/character.';
    }
    if (pipelineType !== 'japanese-vocab') {
      const duration = Number(durationSeconds);
      if (!Number.isFinite(duration) || duration < 1 || duration > 180) {
        next.durationSeconds = 'Duration must be between 1 and 180 seconds. Use 30 for a 30-second video.';
      }
    } else if (selectedVideoIds.length === 0) {
      next.videos = 'Upload and select at least one owned source video.';
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  function englishInputData(): Record<string, unknown> {
    return buildEnglishJobInput({
      durationSeconds: Number(durationSeconds) || 30,
      voiceoverEnabled,
      subtitlesEnabled,
      backgroundMusicEnabled,
      characterImageAssetId: characterAssetId || null,
    });
  }

  async function createOneJob(jobTitle: string, jobTopic: string): Promise<string> {
    let cues: unknown = [];
    if (pipelineType === 'japanese-vocab') {
      cues = JSON.parse(cuesJson) as unknown;
    }
    const inputData: Record<string, unknown> =
      pipelineType === 'japanese-vocab'
        ? {
            targetWord: jobTopic.trim(),
            romaji: romaji.trim(),
            meaning: meaning.trim(),
            hiragana: hiragana.trim(),
            kanji: kanji.trim() || jobTopic.trim(),
            sourceVideoAssetIds: selectedVideoIds,
            durationSeconds: Number(durationSeconds) || 30,
            voiceoverEnabled,
            backgroundMusicEnabled,
            subtitlesEnabled,
            cues,
          }
        : englishInputData();
    const job = await createJob({
      projectId,
      title: jobTitle.trim(),
      topic: (jobTopic.trim() || jobTitle.trim()),
      pipelineType,
      inputData,
    });
    return job.id;
  }

  async function onCharacterFile(file: File | undefined) {
    if (!file || !projectId) return;
    setError(null);
    setBusy(true);
    try {
      const asset = await uploadProjectCharacter(projectId, file);
      setCharacters((current) => [asset, ...current.filter((item) => item.id !== asset.id)]);
      setCharacterAssetId(asset.id);
      push('Character image uploaded', 'success');
    } catch (err) {
      if (handleAuthFailure(err)) return;
      setError(userFacingMessage(err));
    } finally {
      setBusy(false);
      if (characterInputRef.current) characterInputRef.current.value = '';
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!validate()) return;
    if (pipelineType === 'japanese-vocab') {
      try {
        JSON.parse(cuesJson);
      } catch {
        setError('Cues must be valid JSON.');
        return;
      }
    }
    setBusy(true);
    try {
      const jobId = await createOneJob(title, topic.trim() || title);
      push('Job created and queued', 'success');
      router.push(`/jobs/${jobId}`);
    } catch (err) {
      if (handleAuthFailure(err)) return;
      setError(userFacingMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onGenerateTwenty() {
    setError(null);
    if (!validate()) return;
    setBusy(true);
    try {
      const specs = buildEnglishBatchJobs({ title, topic });
      for (const [index, spec] of specs.entries()) {
        setBatchProgress(`Creating English video ${index + 1} of ${ENGLISH_BATCH_COUNT}…`);
        await createOneJob(spec.title, spec.topic);
      }
      push(`${ENGLISH_BATCH_COUNT} English jobs queued`, 'success');
      router.push('/jobs');
    } catch (err) {
      if (handleAuthFailure(err)) return;
      setError(userFacingMessage(err));
    } finally {
      setBatchProgress(null);
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (error && projects.length === 0) return <ErrorState message={error} />;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">New job</h1>
          <p className="page-subtitle">
            Fill the fields below in English, then create one video or generate 20 at once.
          </p>
        </div>
      </div>
      <section className="panel" style={{ marginBottom: '1rem' }}>
        <h2 className="panel-title">How to fill this form</h2>
        <ol className="howto-list">
          <li>
            <strong>Project</strong> — pick the workspace that should own the videos.
          </li>
          <li>
            <strong>Pipeline</strong> — General (any English short), Custom (your own topic), Dental
            ASMR (clinic/teeth sounds), or Japanese vocab (needs your uploaded MP4).
          </li>
          <li>
            <strong>Title</strong> — for 20 videos you only need this. Jobs will be named Title 01 …
            Title 20. Example: {guide.titleExample}
          </li>
          <li>
            <strong>Topic</strong> — optional extra English notes in the big text box. If you leave
            it empty, the title is used.
          </li>
          <li>
            <strong>Character image</strong> — upload one PNG/JPEG. Every video uses this same
            character.
          </li>
          <li>
            <strong>Language</strong> — keep <code>en</code> (English). Duration 30 = 30-second
            video.
          </li>
          <li>
            Leave Voiceover / Subtitles on unless you want a silent clip. Then click{' '}
            <strong>Create job</strong> (1 video) or <strong>Generate 20 English videos</strong>.
          </li>
        </ol>
        <p className="field-help" style={{ marginTop: '0.75rem' }}>
          {guide.summary}
        </p>
      </section>
      <section className="panel">
        {projects.length === 0 ? (
          <ErrorState message="No projects where you can manage jobs. Create a project or ask an owner for editor access." />
        ) : (
          <form className="auth-form" onSubmit={(event) => void onSubmit(event)} noValidate>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="job-project">Project</label>
                <select
                  id="job-project"
                  value={projectId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setProjectId(nextId);
                    const selected = projects.find((project) => project.id === nextId);
                    if (selected) setPipelineType(selected.pipelineType);
                  }}
                >
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
                <span className="field-help">The folder that stores this job’s files.</span>
                {fieldErrors.projectId ? (
                  <span className="field-error">{fieldErrors.projectId}</span>
                ) : null}
              </div>
              <div className="field">
                <label htmlFor="job-pipeline">Pipeline</label>
                <select
                  id="job-pipeline"
                  value={pipelineType}
                  onChange={(e) => {
                    const next = e.target.value as PipelineType;
                    setPipelineType(next);
                    if (isEnglishBatchPipeline(next)) setLanguage('en');
                  }}
                >
                  {PIPELINE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <span className="field-help">{guide.summary}</span>
              </div>
              <div className="field">
                <label htmlFor="job-title">Title</label>
                <input
                  id="job-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={guide.titleExample}
                />
                <span className="field-help">
                  For 20 videos, fill only this. We create Title 01 through Title 20.
                </span>
                {fieldErrors.title ? <span className="field-error">{fieldErrors.title}</span> : null}
              </div>
              <div className="field">
                <label htmlFor="job-topic">
                  {pipelineType === 'japanese-vocab' ? 'Target word' : 'Topic (English)'}
                </label>
                {pipelineType === 'japanese-vocab' ? (
                  <input
                    id="job-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder={guide.topicExample}
                  />
                ) : (
                  <textarea
                    id="job-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder={guide.topicExample}
                    rows={5}
                  />
                )}
                <span className="field-help">
                  {pipelineType === 'japanese-vocab'
                    ? 'The Japanese word to teach, for example 食べる.'
                    : 'Optional. Extra English notes (max 4000 characters). Leave empty if the title is enough.'}
                </span>
                {fieldErrors.topic ? <span className="field-error">{fieldErrors.topic}</span> : null}
              </div>
              {englishBatch ? (
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor="job-character">Character image</label>
                  <input
                    ref={characterInputRef}
                    id="job-character"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                    onChange={(event) => void onCharacterFile(event.target.files?.[0])}
                  />
                  <span className="field-help">
                    PNG, JPEG, or WebP. This face/character is used in every generated video.
                  </span>
                  {characterAssetId ? (
                    <div className="character-preview">
                      <AuthenticatedImage
                        assetId={characterAssetId}
                        alt="Uploaded character"
                        className="character-preview-img"
                      />
                    </div>
                  ) : null}
                  {characters.length > 1 ? (
                    <select
                      value={characterAssetId}
                      onChange={(event) => setCharacterAssetId(event.target.value)}
                      aria-label="Saved character images"
                    >
                      {characters.map((character) => (
                        <option key={character.id} value={character.id}>
                          {character.originalFilename}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  {fieldErrors.character ? (
                    <span className="field-error">{fieldErrors.character}</span>
                  ) : null}
                </div>
              ) : null}
              {pipelineType === 'japanese-vocab' ? (
                <>
                  <div className="field">
                    <label htmlFor="job-romaji">Romaji</label>
                    <input
                      id="job-romaji"
                      value={romaji}
                      onChange={(e) => setRomaji(e.target.value)}
                      placeholder="taberu"
                    />
                    <span className="field-help">English letters for the word.</span>
                  </div>
                  <div className="field">
                    <label htmlFor="job-meaning">English meaning</label>
                    <input
                      id="job-meaning"
                      value={meaning}
                      onChange={(e) => setMeaning(e.target.value)}
                      placeholder="to eat"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="job-hiragana">Hiragana</label>
                    <input
                      id="job-hiragana"
                      value={hiragana}
                      onChange={(e) => setHiragana(e.target.value)}
                      placeholder="たべる"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="job-kanji">Kanji</label>
                    <input
                      id="job-kanji"
                      value={kanji}
                      onChange={(e) => setKanji(e.target.value)}
                      placeholder="食べる"
                    />
                  </div>
                  <div className="field" style={{ gridColumn: '1 / -1' }}>
                    <label>Source videos</label>
                    {videos.length === 0 ? (
                      <span className="field-error">Upload an MP4 on the project page first.</span>
                    ) : (
                      videos.map((video) => (
                        <label key={video.id} className="muted" style={{ display: 'flex', gap: '0.4rem' }}>
                          <input
                            type="checkbox"
                            checked={selectedVideoIds.includes(video.id)}
                            onChange={(event) => {
                              setSelectedVideoIds((current) =>
                                event.target.checked
                                  ? [...current, video.id]
                                  : current.filter((id) => id !== video.id),
                              );
                            }}
                          />
                          {video.originalFilename}
                        </label>
                      ))
                    )}
                    {fieldErrors.videos ? <span className="field-error">{fieldErrors.videos}</span> : null}
                  </div>
                  <div className="field" style={{ gridColumn: '1 / -1' }}>
                    <label htmlFor="job-cues">Owned subtitle cues (JSON)</label>
                    <textarea id="job-cues" value={cuesJson} onChange={(e) => setCuesJson(e.target.value)} />
                    <span className="field-help">
                      Only subtitles you own. The spoken line must include the target word.
                    </span>
                  </div>
                </>
              ) : null}
              <div className="field">
                <label htmlFor="job-language">Language</label>
                {englishBatch ? (
                  <select id="job-language" value="en" disabled>
                    <option value="en">English (en)</option>
                  </select>
                ) : (
                  <input
                    id="job-language"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    placeholder="en"
                  />
                )}
                <span className="field-help">
                  General, Custom, and Dental always generate in English.
                </span>
              </div>
              <div className="field">
                <label htmlFor="job-duration">Duration (seconds)</label>
                <input
                  id="job-duration"
                  type="number"
                  min={1}
                  max={180}
                  value={durationSeconds}
                  onChange={(e) => setDurationSeconds(e.target.value)}
                />
                <span className="field-help">Use 30 for a 30-second short.</span>
                {fieldErrors.durationSeconds ? (
                  <span className="field-error">{fieldErrors.durationSeconds}</span>
                ) : null}
              </div>
            </div>
            <div className="form-grid">
              <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.55rem' }}>
                <input
                  type="checkbox"
                  checked={voiceoverEnabled}
                  onChange={(e) => setVoiceoverEnabled(e.target.checked)}
                />
                Voiceover enabled
              </label>
              <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.55rem' }}>
                <input
                  type="checkbox"
                  checked={subtitlesEnabled}
                  onChange={(e) => setSubtitlesEnabled(e.target.checked)}
                />
                Subtitles enabled
              </label>
              <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.55rem' }}>
                <input
                  type="checkbox"
                  checked={backgroundMusicEnabled}
                  onChange={(e) => setBackgroundMusicEnabled(e.target.checked)}
                />
                Background music enabled
              </label>
            </div>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            {batchProgress ? <p className="field-help">{batchProgress}</p> : null}
            <div className="form-actions">
              <Button type="submit" disabled={busy}>
                {busy && !batchProgress ? 'Creating…' : 'Create job'}
              </Button>
              {englishBatch ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void onGenerateTwenty()}
                >
                  {batchProgress
                    ? batchProgress
                    : `Generate ${ENGLISH_BATCH_COUNT} English videos`}
                </Button>
              ) : null}
            </div>
          </form>
        )}
      </section>
    </>
  );
}

export default function NewJobPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <NewJobForm />
    </Suspense>
  );
}
