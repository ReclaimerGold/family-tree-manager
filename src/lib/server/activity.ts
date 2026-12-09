/**
 * The audit log written as sentences: "Lena marked Sam & Alex as former partners", with people linked.
 * Log details are short machine notes ("family 86: former (from person 303)"); this turns them back into names.
 */
import { STATUS_CHOICES, asStatus } from '#lib/couples.ts';
import { asLink, childWord } from '#lib/links.ts';
import { fullName, tidyGiven } from '#lib/people-format.ts';
import { petLabel } from '#lib/pets.ts';
import { getDb } from './db';
import { getSummaries } from './people';
import { getPetSummaries } from './pets';

export type Seg = { t: string; href?: string };
export interface ActivityEntry {
	id: number;
	/** ISO time (UTC), shown in the reader's own time zone. */
	at: string;
	who: string;
	kind: 'change' | 'signin' | 'members' | 'memory';
	text: Seg[];
}

type Row = { id: number; action: string; detail: string; created_at: string; given: string | null; surname: string | null; user_id: number | null };

const STATUS_WORD = Object.fromEntries(STATUS_CHOICES.map((c) => [c.value, c.label.toLowerCase()]));
const ROLE_WORD: Record<string, string> = { viewer: 'can view', editor: 'can edit', admin: 'administrator' };

export function recentActivity(limit = 300): ActivityEntry[] {
	const db = getDb();
	const rows = db
		.prepare(
			`SELECT a.id, a.action, a.detail, a.created_at, a.user_id, u.given, u.surname FROM audit_log a
			   LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?`
		)
		.all(limit) as Row[];

	// Everyone and every family mentioned, looked up once.
	const personIds = new Set<number>();
	const famIds = new Set<number>();
	const userIds = new Set<number>();
	const petIds = new Set<number>();
	for (const r of rows) {
		for (const m of r.detail.matchAll(/\b(?:person|child|about) (\d+)/g)) personIds.add(+m[1]);
		for (const m of r.detail.matchAll(/about ([\d,]+)/g)) for (const x of m[1].split(',')) personIds.add(+x);
		for (const m of r.detail.matchAll(/\bpets? ([\d,]+)/g)) for (const x of m[1].split(',')) petIds.add(+x);
		for (const m of r.detail.matchAll(/: (\d+) is \w+ child of (\d+)/g)) (personIds.add(+m[1]), personIds.add(+m[2]));
		const lead = /^(\d+) /.exec(r.detail);
		if (lead && /-person$/.test(r.action)) personIds.add(+lead[1]);
		for (const m of r.detail.matchAll(/\bfamily (\d+)/g)) famIds.add(+m[1]);
		for (const m of r.detail.matchAll(/\buser (\d+)/g)) userIds.add(+m[1]);
	}
	const fams = new Map<number, [number | null, number | null]>();
	if (famIds.size) {
		const q = db.prepare('SELECT partner1_id AS a, partner2_id AS b FROM families WHERE id = ?');
		for (const f of famIds) {
			const r = q.get(f) as { a: number | null; b: number | null } | undefined;
			if (r) (fams.set(f, [r.a, r.b]), r.a && personIds.add(r.a), r.b && personIds.add(r.b));
		}
	}
	const people = getSummaries([...personIds]);
	const pets = getPetSummaries([...petIds]);
	const users = new Map<number, string>();
	if (userIds.size) {
		const q = db.prepare('SELECT given, surname FROM users WHERE id = ?');
		for (const u of userIds) {
			const r = q.get(u) as { given: string; surname: string } | undefined;
			if (r) users.set(u, `${tidyGiven(r.given)} ${r.surname}`);
		}
	}

	const P = (id: number | string | null | undefined, fallback = 'someone since removed'): Seg => {
		const p = id == null ? undefined : people.get(+id);
		return p ? { t: fullName(p), href: `/people/${p.id}` } : { t: fallback };
	};
	const F = (id: string): Seg[] => {
		const f = fams.get(+id);
		if (!f) return [{ t: 'a couple since removed' }];
		const [a, b] = f;
		return a && b ? [P(a), { t: ' & ' }, P(b)] : [P(a ?? b)];
	};
	const t = (s: string): Seg => ({ t: s });
	const Pet = (id: number | string | null | undefined, fallback = 'a pet since removed'): Seg => {
		const p = id == null ? undefined : pets.get(+id);
		return p ? { t: petLabel(p), href: `/pets/${p.id}` } : { t: fallback };
	};

	return rows.map((r) => {
		const d = r.detail;
		let kind: ActivityEntry['kind'] = 'change';
		let text: Seg[];
		let m: RegExpExecArray | null;
		switch (r.action) {
			case 'login':
				kind = 'signin';
				text = [t('signed in')];
				break;
			case 'register': {
				kind = 'members';
				const pending = /status=pending/.test(d);
				text = [t(/matched=true/.test(d) ? 'joined and was matched to the tree' : pending ? 'asked to join (waiting for approval)' : 'joined')];
				break;
			}
			case 'auto-link':
				kind = 'members';
				text = [t('was linked to '), P(/person (\d+)/.exec(d)?.[1])];
				break;
			case 'create-person':
				text = [t('added '), P(/^(\d+)/.exec(d)?.[1], d.replace(/^\d+ /, ''))];
				break;
			case 'update-person':
				text = [t('edited '), P(/^(\d+)/.exec(d)?.[1], d.replace(/^\d+ /, ''))];
				break;
			case 'delete-person':
				text = [t(`deleted ${tidyGiven(d.replace(/^\d+ /, ''))}`)];
				break;
			case 'add-parent':
			case 'add-spouse':
			case 'add-child': {
				const what = { 'add-parent': 'a parent', 'add-spouse': 'a partner', 'add-child': 'a child' }[r.action];
				text = [t(`added ${what} for `), P(/person (\d+)/.exec(d)?.[1])];
				break;
			}
			case 'set-link':
				if ((m = /family (\d+): (\d+) is (\w+) child of (\d+)/.exec(d))) {
					const child = people.get(+m[2]);
					text = [t('recorded '), P(m[2]), t(` as the ${childWord(asLink(m[3]), child?.sex ?? 'U')} of `), P(m[4])];
				} else text = [t(d)];
				break;
			case 'set-couple-status':
				if ((m = /family (\d+): (\w+)/.exec(d))) text = [t('marked '), ...F(m[1]), t(` as ${STATUS_WORD[asStatus(m[2])]}`)];
				else text = [t(d)];
				break;
			case 'remove-child-link':
				if ((m = /family (\d+) child (\d+)/.exec(d))) text = [t('removed '), P(m[2]), t(' as a child of '), ...F(m[1])];
				else text = [t(d)];
				break;
			case 'remove-partner-link':
				if ((m = /family (\d+) person (\d+)/.exec(d))) text = [t('removed '), P(m[2]), t(' from a family')];
				else text = [t(d)];
				break;
			case 'set-photo':
				text = [t('changed the profile picture of '), P(/person (\d+)/.exec(d)?.[1])];
				break;
			case 'remove-photo':
				text = [t('removed the profile picture of '), P(/person (\d+)/.exec(d)?.[1])];
				break;
			case 'share-memory':
			case 'edit-memory':
			case 'delete-memory': {
				kind = 'memory';
				const verb = { 'share-memory': 'shared', 'edit-memory': 'edited', 'delete-memory': 'deleted' }[r.action];
				const k = /\((story|photo|video)\)/.exec(d)?.[1];
				const about: Seg[] = [
					...(/about ([\d,]+)/.exec(d)?.[1]?.split(',') ?? []).map((id) => P(id)),
					...(/pets ([\d,]+)/.exec(d)?.[1]?.split(',') ?? []).map((id) => Pet(id))
				];
				text = [t(`${verb} ${k ? `a ${k}` : 'a memory'}`)];
				about.forEach((seg, i) => text.push(t(i === 0 ? ' about ' : i === about.length - 1 ? ' and ' : ', '), seg));
				break;
			}
			case 'create-pet':
				text = [t('added the pet '), Pet(/pet (\d+)/.exec(d)?.[1], d.replace(/^pet \d+ /, ''))];
				break;
			case 'update-pet':
				text = [t('edited the pet '), Pet(/pet (\d+)/.exec(d)?.[1], d.replace(/^pet \d+ /, ''))];
				break;
			case 'delete-pet':
				text = [t(`deleted the pet ${d.replace(/^pet \d+ /, '')}`)];
				break;
			case 'set-pet-photo':
				text = [t('changed the picture of '), Pet(/pet (\d+)/.exec(d)?.[1])];
				break;
			case 'remove-pet-photo':
				text = [t('removed the picture of '), Pet(/pet (\d+)/.exec(d)?.[1])];
				break;
			case 'import':
				text = [t(/^Merged /.test(d) ? `merged a file into the tree: ${d.replace(/^Merged /, '')}` : `imported ${d}`)];
				break;
			case 'update-user':
				kind = 'members';
				if ((m = /user (\d+): role=(\w+) status=(\w+) person=(\w+)/.exec(d))) {
					text = [t(`updated ${users.get(+m[1]) ?? 'a member'}: ${ROLE_WORD[m[2]] ?? m[2]}, ${m[3] === 'disabled' ? 'blocked' : m[3]}`)];
					if (m[4] !== 'none') text.push(t(', linked to '), P(m[4]));
				} else text = [t(d)];
				break;
			case 'delete-user':
				kind = 'members';
				text = [t('deleted a member account')];
				break;
			default:
				text = [t(`${r.action.replace(/-/g, ' ')}${d ? `: ${d}` : ''}`)];
		}
		return {
			id: r.id,
			at: r.created_at.replace(' ', 'T') + 'Z',
			who: r.given ? `${tidyGiven(r.given).split(' ')[0]} ${r.surname ?? ''}`.trim() : 'Someone',
			kind,
			text
		};
	});
}
