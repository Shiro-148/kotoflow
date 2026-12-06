export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  jti?: string;
  iat?: number;
  iatMs?: number;
  exp?: number;
}

export interface AuthUser {
  id: string;
  email: string;
  role: string;
}
