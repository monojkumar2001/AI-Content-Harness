export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details: unknown = null) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiClientError && error.status === 401;
}

export function userFacingMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    switch (error.status) {
      case 401:
        return 'Your session has expired or is missing. Please sign in again.';
      case 403:
        return 'You do not have permission to perform this action.';
      case 404:
        return 'The requested resource was not found.';
      case 409:
        return error.message || 'This action conflicts with the current state.';
      case 422:
      case 400:
        if (error.code === 'VALIDATION_ERROR' && Array.isArray(error.details)) {
          const issues = error.details as Array<{ path?: Array<string | number>; message?: string }>;
          const topicIssue = issues.find((issue) => issue.path?.includes('topic'));
          if (topicIssue?.message?.toLowerCase().includes('too big')) {
            return 'Topic is too long. Keep it under 4000 characters, or leave it empty and use only the title.';
          }
          const first = issues.find((issue) => issue.message)?.message;
          if (first) return first;
        }
        return error.message || 'Please check your input and try again.';
      case 429:
        return 'Too many requests. Please wait a moment and try again.';
      case 500:
        return 'Something went wrong on the server. Please try again later.';
      default:
        return error.message || 'Request failed.';
    }
  }
  if (error instanceof TypeError) {
    return 'Network error. Check that the API server is running.';
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'Unexpected error.';
}
