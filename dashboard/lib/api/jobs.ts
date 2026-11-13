import type { Job, JobStep, PipelineType, WorkflowLog, WorkflowSnapshot } from '../types';
import { apiRequest } from './client';

export function listJobs(): Promise<Job[]> {
  return apiRequest<Job[]>('/api/jobs');
}

export function listJobsByProject(projectId: string): Promise<Job[]> {
  return apiRequest<Job[]>(`/api/projects/${projectId}/jobs`);
}

export function getJob(id: string): Promise<Job> {
  return apiRequest<Job>(`/api/jobs/${id}`);
}

export function createJob(input: {
  projectId: string;
  title: string;
  topic: string;
  pipelineType: PipelineType;
  inputData?: Record<string, unknown>;
}): Promise<Job> {
  return apiRequest<Job>('/api/jobs', { method: 'POST', body: input });
}

export function cancelJob(id: string): Promise<Job> {
  return apiRequest<Job>(`/api/jobs/${id}/cancel`, { method: 'POST' });
}

export function retryJob(id: string): Promise<Job> {
  return apiRequest<Job>(`/api/jobs/${id}/retry`, { method: 'POST' });
}

export function getWorkflow(jobId: string): Promise<WorkflowSnapshot> {
  return apiRequest<WorkflowSnapshot>(`/api/jobs/${jobId}/workflow`);
}

export function getJobSteps(jobId: string): Promise<JobStep[]> {
  return apiRequest<JobStep[]>(`/api/jobs/${jobId}/steps`);
}

export function getJobLogs(jobId: string): Promise<WorkflowLog[]> {
  return apiRequest<WorkflowLog[]>(`/api/jobs/${jobId}/logs`);
}
