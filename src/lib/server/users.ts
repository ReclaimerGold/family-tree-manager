import { ageOn, isValidIsoDate } from '#lib/dates.ts';
import { ADULT_AGE, type Role, type Status } from '#lib/permissions.ts';
import { hashPassword } from './auth';
import { audit, getDb } from './db';
import { UserError } from './people';

/** Lowercase, strip accents/punctuation so "José  O'Brien" matches "jose obrien". */
export const normName = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N} ]/gu, '')
		.replace(/\s+/g, ' ')
		.trim();

/**
 * Find the single unclaimed person in the tree with this exact date of birth and a matching name.
 * Returns null when there is no match OR when the match is ambiguous (an admin can link those by hand).
 */
export function findPersonMatch(given: string, surname: string, dob: string): number | null {
	const g = normName(given);
	const s = normName(surname);
	if (!g || !s) return null;
	const rows = getDb()
		.prepare(
			`SELECT p.id, p.given, p.surname FROM persons p
			  WHERE p.birth_iso = ? AND NOT EXISTS (SELECT 1 FROM users u WHERE u.person_id = p.id)`
		)
		.all(dob) as { id: number; given: string; surname: string }[];

	const hits = rows.filter((r) => {
		if (normName(r.surname) !== s) return false;
		const pg = normName(r.given);
		const tokens = pg.split(' ');
		return pg === g || tokens[0] === g.split(' ')[0] || tokens.includes(g);
	});
	return hits.length === 1 ? hits[0].id : null;
}

/**
 * People who registered before their family was imported have no link to their person yet.
 * Link every unlinked account that now has exactly one match. Only the link is set: roles and
 * approval are untouched (a link can only make access stricter, via the younger birth date).
 */
export function linkUnmatchedUsers(): number {
	const db = getDb();
	const users = db.prepare('SELECT id, given, surname, dob FROM users WHERE person_id IS NULL').all() as {
		id: number;
		given: string;
		surname: string;
		dob: string;
	}[];
	const set = db.prepare('UPDATE users SET person_id = ? WHERE id = ? AND person_id IS NULL');
	let n = 0;
	for (const u of users) {
		const pid = findPersonMatch(u.given, u.surname, u.dob);
		if (pid != null) {
			set.run(pid, u.id);
			audit(u.id, 'auto-link', `person ${pid}`);
			n++;
		}
	}
	return n;
}

export interface RegistrationInput {
	given: string;
	surname: string;
	dob: string;
	email: string;
	password: string;
}

export interface RegistrationResult {
	userId: number;
	matched: boolean;
	role: Role;
	status: Status;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateRegistration(i: RegistrationInput, today = new Date()): string | null {
	if (!i.given.trim() || !i.surname.trim()) return 'Please enter your first and last name.';
	if (i.given.length > 100 || i.surname.length > 100) return 'Name is too long.';
	if (!isValidIsoDate(i.dob)) return 'Please enter a valid date of birth.';
	const age = ageOn(i.dob, today);
	if (age < 0 || age > 120) return 'Please enter a valid date of birth.';
	if (!EMAIL.test(i.email) || i.email.length > 254) return 'Please enter a valid email address.';
	if (i.password.length < 10) return 'Password must be at least 10 characters.';
	if (i.password.length > 200) return 'Password is too long.';
	return null;
}

export async function registerUser(i: RegistrationInput): Promise<RegistrationResult> {
	const db = getDb();
	const email = i.email.trim();
	if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
		throw new UserError('An account with that email already exists.');
	}

	const adult = ageOn(i.dob) >= ADULT_AGE;
	const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
	const autoApprove = (process.env.AUTO_APPROVE_MATCHED ?? 'true') !== 'false';
	const personId = findPersonMatch(i.given, i.surname, i.dob);

	let role: Role = 'viewer';
	let status: Status = 'pending';
	if (adminEmail && email.toLowerCase() === adminEmail && adult) {
		role = 'admin';
		status = 'active';
	} else if (personId != null && autoApprove) {
		// In the tree: read access straight away; adults can also edit. Minors stay read-only (enforced in accessFor).
		status = 'active';
		role = adult ? 'editor' : 'viewer';
	}

	const hash = await hashPassword(i.password);
	const r = db
		.prepare('INSERT INTO users (email, password_hash, given, surname, dob, person_id, role, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
		.run(email, hash, i.given.trim(), i.surname.trim(), i.dob, personId, role, status);
	const userId = Number(r.lastInsertRowid);
	audit(userId, 'register', `matched=${personId != null} role=${role} status=${status}`);
	return { userId, matched: personId != null, role, status };
}

export interface AdminUserRow {
	id: number;
	email: string;
	given: string;
	surname: string;
	dob: string;
	role: Role;
	status: Status;
	person_id: number | null;
	created_at: string;
	linked_name: string | null;
}

export function listUsers(): AdminUserRow[] {
	return getDb()
		.prepare(
			`SELECT u.id, u.email, u.given, u.surname, u.dob, u.role, u.status, u.person_id, u.created_at,
			        CASE WHEN p.id IS NULL THEN NULL ELSE trim(p.given || ' ' || p.surname) END AS linked_name
			   FROM users u LEFT JOIN persons p ON p.id = u.person_id
			  ORDER BY (u.status = 'pending') DESC, u.created_at DESC`
		)
		.all() as AdminUserRow[];
}

export function activeAdminCount(): number {
	return (getDb().prepare(`SELECT COUNT(*) AS n FROM users WHERE role='admin' AND status='active'`).get() as { n: number }).n;
}
