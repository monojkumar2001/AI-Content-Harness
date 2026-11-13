import path from 'node:path';
import { env } from '../config/env.js';

export function storageRoot(): string {
  return path.resolve(env.STORAGE_DIR);
}

export function jobRoot(jobId: string): string {
  return path.join(storageRoot(), 'jobs', jobId);
}

export function originalsDir(jobId: string): string {
  return path.join(jobRoot(jobId), 'originals');
}

export function derivedDir(jobId: string): string {
  return path.join(jobRoot(jobId), 'derived');
}

export function exportsDir(jobId: string): string {
  return path.join(jobRoot(jobId), 'exports');
}
