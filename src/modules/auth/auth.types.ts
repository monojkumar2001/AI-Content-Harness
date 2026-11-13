export interface AuthUserView {
  id: string;
  email: string;
  displayName: string;
  status: 'active' | 'disabled';
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthenticatedRequestUser {
  userId: string;
  email: string;
  displayName: string;
  sessionId: string;
}
