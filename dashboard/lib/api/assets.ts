import type { Asset } from '../types';
import { apiRequest, apiRequestBlob } from './client';

export function listAssetsByJob(jobId: string): Promise<Asset[]> {
  return apiRequest<Asset[]>(`/api/jobs/${jobId}/assets`);
}

export function listAssetsByProject(projectId: string): Promise<Asset[]> {
  return apiRequest<Asset[]>(`/api/projects/${projectId}/assets`);
}

export function getAsset(assetId: string): Promise<Asset> {
  return apiRequest<Asset>(`/api/assets/${assetId}`);
}

export function fetchAssetBlob(assetId: string, signal?: AbortSignal): Promise<Blob> {
  return apiRequestBlob(`/api/assets/${assetId}/file`, signal);
}
