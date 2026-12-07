import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Cookies } from '@sveltejs/kit';
import { accessFor, type Access, type Role, type Status } from '#lib/permissions.ts';
import { getDb } from './db';

const scryptAsync = promisify(scrypt) as (
	pw: string,
	salt: Buffer,
	keylen: number,
	opts: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>;

const N = 2 ** 15;
const R = 8;
const P = 1;
const KEYLEN = 64;
const opts = { N, r: R, p: P, maxmem: 128 * 1024 * 1024 };

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const key = await scryptAsync(password, salt, KEYLEN, opts);
	return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const [alg, n, r, p, salt, key] = stored.split('$');
	if (alg !== 'scrypt') return false;
	const expected = Buffer.from(key, 'base64');
	const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length, {
		N: +n,
		r: +r,
		p: +p,
		maxmem: 128 * 1024 * 1024
	});
	return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// A real hash to compare against when the email is unknown, so timing doesn't reveal which emails exist.
let dummyHash: Promise<string> | undefined;
export function dummyVerify(password: string) {
	dummyHash ??= hashPassword('dummy-password-for-timing');
	return dummyHash.then((h) => verifyPassword(password, h));
}

// ---------- sessions ----------

export const SESSION_COOKIE = 'session';
const SESSION_DAYS = 30;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function createSession(userId: number, cookies: Cookies) {
	const token = randomBytes(32).toString('base64url');
	const expires = Date.now() + SESSION_DAYS * 86_400_000;
	getDb().prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires);
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		expires: new Date(expires)
	});
}

export function destroySession(cookies: Cookies) {
	const token = cookies.get(SESSION_COOKIE);
	if (token) getDb().prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

export interface SessionUser {
	id: number;
	email: string;
	given: string;
	surname: string;
	dob: string;
	role: Role;
	status: Status;
	personId: number | null;
	/** Profile picture of the person they are in the tree. */
	photo: string | null;
	access: Access;
}

export function userFromSession(cookies: Cookies): SessionUser | null {
	const token = cookies.get(SESSION_COOKIE);
	if (!token) return null;
	const db = getDb();
	const row = db
		.prepare(
			`SELECT u.id, u.email, u.given, u.surname, u.dob, u.role, u.status, u.person_id AS personId,
			        s.expires_at AS expiresAt, p.birth_iso AS linkedDob,
			        (SELECT '/media/' || file FROM media WHERE media.id = p.photo_id) AS photo
			   FROM sessions s
			   JOIN users u ON u.id = s.user_id
			   LEFT JOIN persons p ON p.id = u.person_id
			  WHERE s.id = ?`
		)
		.get(sha256(token)) as
		| (Omit<SessionUser, 'access'> & { expiresAt: number; linkedDob: string | null })
		| undefined;
	if (!row) return null;
	if (row.expiresAt < Date.now()) {
		db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
		return null;
	}
	const { expiresAt: _e, linkedDob, ...user } = row;
	return { ...user, access: accessFor({ role: user.role, status: user.status, dob: user.dob, linkedPersonDob: linkedDob }) };
}

export function purgeExpiredSessions() {
	getDb().prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}

// ---------- naive in-memory rate limiter (single process) ----------

const attempts = new Map<string, { count: number; reset: number }>();

export function rateLimited(key: string, max = 10, windowMs = 15 * 60_000): boolean {
	const now = Date.now();
	const entry = attempts.get(key);
	if (!entry || entry.reset < now) {
		attempts.set(key, { count: 1, reset: now + windowMs });
		return false;
	}
	entry.count += 1;
	return entry.count > max;
}

export function clearRateLimit(key: string) {
	attempts.delete(key);
}
