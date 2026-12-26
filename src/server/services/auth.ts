import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { NextFunction, Request, Response } from 'express';
import {
  type Diet,
  type UserProfile,
  getCityCoords,
  normalizeAllergenList,
  normalizeCity,
  normalizeDiet,
} from '../../shared/types.js';
import { config } from '../config.js';
import { hashPassword } from '../db/seed.js';

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens_json: string;
  default_budget: number;
  is_eval: number;
  created_at: string;
}

export function rowToUserProfile(row: UserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    diet: row.diet,
    allergens: JSON.parse(row.allergens_json || '[]'),
    default_budget: row.default_budget,
    is_eval: Boolean(row.is_eval),
    created_at: row.created_at,
  };
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

// HMAC-SHA256 compact signed token (header.payload.sig)
export function signToken(userId: string, ttlSeconds = 60 * 60 * 24 * 7): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      iat: now,
      exp: now + ttlSeconds,
      jti: crypto.randomUUID(),
    })
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', config.tokenSecret).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

export function verifyToken(token: string): { sub: string; exp: number } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, payload, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', config.tokenSecret)
      .update(`${header}.${payload}`)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      sub?: string;
      exp?: number;
    };
    if (!decoded.sub || !decoded.exp) return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return { sub: decoded.sub, exp: decoded.exp };
  } catch {
    return null;
  }
}

export function getUserById(db: Database.Database, userId: string): UserProfile | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function createUser(
  db: Database.Database,
  input: {
    email: string;
    password: string;
    name: string;
    city: string;
    address?: string;
    diet: string;
    allergens: string[];
    default_budget: number;
    is_eval?: boolean;
  }
): { user: UserProfile; token: string } {
  const city = normalizeCity(input.city);
  const coords = getCityCoords(city);
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergenList(input.allergens);
  const id = `${input.is_eval ? 'U_EVAL_' : 'U_'}${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (
      id, email, password_hash, name, city, address, lat, lng,
      diet, allergens_json, default_budget, is_eval, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.email.toLowerCase().trim(),
    hashPassword(input.password),
    input.name.trim(),
    city,
    (input.address ?? coords.defaultAddress).trim(),
    coords.lat,
    coords.lng,
    diet,
    JSON.stringify(allergens),
    input.default_budget,
    input.is_eval ? 1 : 0,
    now
  );

  const user = getUserById(db, id)!;
  const token = signToken(user.id);
  return { user, token };
}

export function createEvalUser(
  db: Database.Database,
  profile: { diet: string; allergens: string[]; city: string; budget: number; address?: string; name?: string }
): { user: UserProfile; token: string } {
  const uniqueSuffix = crypto.randomBytes(6).toString('hex');
  return createUser(db, {
    email: `eval-${uniqueSuffix}@twiggy.local`,
    password: crypto.randomBytes(16).toString('hex'),
    name: profile.name ?? `Eval User ${uniqueSuffix.slice(0, 4)}`,
    city: profile.city,
    address: profile.address,
    diet: profile.diet,
    allergens: profile.allergens,
    default_budget: profile.budget,
    is_eval: true,
  });
}

export function authenticateUser(
  db: Database.Database,
  email: string,
  password: string
): { user: UserProfile; token: string } | null {
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.toLowerCase().trim()) as UserRow | undefined;
  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;
  const user = rowToUserProfile(row);
  return { user, token: signToken(user.id) };
}

export function updateUserProfile(
  db: Database.Database,
  userId: string,
  patch: {
    name?: string;
    city?: string;
    address?: string;
    diet?: string;
    allergens?: string[];
    default_budget?: number;
    lat?: number;
    lng?: number;
  }
): UserProfile | null {
  const existing = getUserById(db, userId);
  if (!existing) return null;

  const city = patch.city ? normalizeCity(patch.city) : existing.city;
  const coords = patch.city ? getCityCoords(city) : { lat: existing.lat, lng: existing.lng, defaultAddress: existing.address };
  const lat = patch.lat ?? coords.lat;
  const lng = patch.lng ?? coords.lng;
  const diet = patch.diet ? normalizeDiet(patch.diet) : existing.diet;
  const allergens = patch.allergens ? normalizeAllergenList(patch.allergens) : existing.allergens;

  db.prepare(`
    UPDATE users
    SET name = ?, city = ?, address = ?, lat = ?, lng = ?,
        diet = ?, allergens_json = ?, default_budget = ?
    WHERE id = ?
  `).run(
    patch.name?.trim() ?? existing.name,
    city,
    patch.address?.trim() ?? existing.address,
    lat,
    lng,
    diet,
    JSON.stringify(allergens),
    patch.default_budget ?? existing.default_budget,
    userId
  );

  return getUserById(db, userId);
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    return token || null;
  }
  // Support query token for browser EventSource SSE connections where headers cannot be set
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export function resolveUserFromToken(db: Database.Database, token: string | null): UserProfile | null {
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;
  return getUserById(db, payload.sub);
}

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
      bearerToken?: string;
    }
  }
}

export function requireAuth(db: Database.Database) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    const user = resolveUserFromToken(db, token);
    if (!user || !token) {
      res.status(401).json({ error: 'Unauthorized: valid Bearer token required.' });
      return;
    }
    req.user = user;
    req.bearerToken = token;
    next();
  };
}
