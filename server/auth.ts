import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../src/shared/types';

// In-memory random fallback when SESSION_SECRET is unset (never a hardcoded string)
const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getSigningSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return Buffer.from(envSecret.trim(), 'utf-8');
  }
  return EPHEMERAL_SECRET;
}

export interface SessionPayload {
  role: UserRole;
  issuedAt: number;
  expiresAt: number;
  sessionId: string;
}

const VALID_ROLES: UserRole[] = ['analyst', 'incident_commander', 'administrator'];

export function isValidRole(role: unknown): role is UserRole {
  return typeof role === 'string' && VALID_ROLES.includes(role as UserRole);
}

export function isPasscodeRequiredForRole(role: UserRole): boolean {
  const configuredPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (!configuredPasscode) return false;
  return role === 'incident_commander' || role === 'administrator';
}

export function verifyAdminPasscode(inputPasscode: string | undefined): boolean {
  const expected = process.env.ADMIN_PASSCODE?.trim();
  if (!expected) return true;
  if (!inputPasscode) return false;
  const a = Buffer.from(inputPasscode, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signSessionToken(role: UserRole, ttlHours = 12): string {
  const now = Date.now();
  const payload: SessionPayload = {
    role,
    issuedAt: now,
    expiresAt: now + ttlHours * 3600 * 1000,
    sessionId: crypto.randomUUID(),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  const a = Buffer.from(sig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (!isValidRole(parsed.role) || typeof parsed.expiresAt !== 'number') return null;
    if (Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  userSession?: SessionPayload;
}

export function authenticateRequest(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer session token.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }
  req.userSession = session;
  next();
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const session = req.userSession;
    if (!session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(session.role)) {
      res.status(403).json({
        error: `Permission denied for role "${session.role}". Required role: ${allowedRoles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}
