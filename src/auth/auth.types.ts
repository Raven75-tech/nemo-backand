export interface AuthUser {
  id: string;
  email: string;
  displayName: string | null;
  currency: string;
  onboardingCompleted: boolean;
}

export interface AuthSession {
  accessToken: string;
  tokenType: 'Bearer';
  user: AuthUser;
}

export interface JwtPayload {
  sub: string;
}
