import { constants as fsConstants } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ArtifactKind } from '../core/types.js';
import { logger } from '../logger.js';
import { derivedDir, exportsDir, jobRoot, originalsDir, storageRoot } from './paths.js';

export class StorageService {
  async ensureBaseDirs(): Promise<void> {
    await mkdir(storageRoot(), { recursive: true });
  }

  async ensureJobDirs(jobId: string): Promise<void> {
    await mkdir(jobRoot(jobId), { recursive: true });
    await mkdir(originalsDir(jobId), { recursive: true });
    await mkdir(derivedDir(jobId), { recursive: true });
    await mkdir(exportsDir(jobId), { recursive: true });
  }

  resolveWritePath(jobId: string, kind: ArtifactKind, filename: string): string {
    const safeName = path.basename(filename);
    if (kind === 'original') {
      return path.join(originalsDir(jobId), safeName);
    }
    if (kind === 'derived') {
      return path.join(derivedDir(jobId), safeName);
    }
    return path.join(exportsDir(jobId), safeName);
  }

  async writeText(
    jobId: string,
    kind: ArtifactKind,
    filename: string,
    contents: string,
  ): Promise<string> {
    if (kind === 'original') {
      // originals are immutable once written; use importOriginal for binary sources
    }
    await this.ensureJobDirs(jobId);
    const target = this.resolveWritePath(jobId, kind, filename);
    await writeFile(target, contents, 'utf8');
    logger.info({ jobId, kind, target }, 'Wrote text artifact');
    return target;
  }

  async writeJson(
    jobId: string,
    kind: Exclude<ArtifactKind, 'original'>,
    filename: string,
    data: unknown,
  ): Promise<string> {
    return this.writeText(jobId, kind, filename, JSON.stringify(data, null, 2));
  }

  /**
   * Copy a source file into originals. Never overwrites an existing original.
   */
  async importOriginal(jobId: string, sourcePath: string, filename?: string): Promise<string> {
    await this.ensureJobDirs(jobId);
    const safeName = path.basename(filename ?? sourcePath);
    const target = path.join(originalsDir(jobId), safeName);
    try {
      await copyFile(sourcePath, target, fsConstants.COPYFILE_EXCL);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'EEXIST') {
        throw new Error(`Refusing to overwrite original asset: ${target}`);
      }
      throw error;
    }
    logger.info({ jobId, sourcePath, target }, 'Imported original asset');
    return target;
  }
}

export const storageService = new StorageService();
