import { useState } from 'react';
import { Link } from 'react-router';
import { scoped } from '#lib/css.ts';
import { ageOn } from '#lib/dates.ts';
import { getUser } from '#lib/server/context.ts';
import { audit, getDb } from '#lib/server/db.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { error, fail } from '#lib/server/http.ts';
import { activeAdminCount, listUsers } from '#lib/server/users.ts';
import type { Route } from './+types/admin.users';
import MemberCard, { type MemberResult } from './admin.users.MemberCard.tsx';
import styles from './admin.users.module.css';

const c = scoped(styles);

export function loader({ context }: Route.LoaderArgs) {
	const admin = requireAdmin(getUser(context));
	// The server's clock settings, so dates render the same during hydration (then switch to the reader's own).
	const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
	return { users: listUsers().map((u) => ({ ...u, age: ageOn(u.dob) })), me: admin.email, clock: { locale, zone: timeZone } };
}

const num = (v: FormDataEntryValue | null) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 ? n : null;
};

interface Target {
	id: number;
	role: string;
	status: string;
}

export async function action({ request, context }: Route.ActionArgs) {
	const admin = requireAdmin(getUser(context));
	const fd = await request.formData();
	switch (fd.get('intent')) {
		case 'update': {
			const id = num(fd.get('id'));
			if (!id) return fail(400, { error: 'Invalid request.' });
			const db = getDb();
			const target = db.prepare('SELECT id, role, status FROM users WHERE id = ?').get(id) as Target | undefined;
			if (!target) return fail(404, { error: 'User not found.' });

			const role = String(fd.get('role') ?? target.role);
			const status = fd.get('approve') ? 'active' : String(fd.get('status') ?? target.status);
			if (!['viewer', 'editor', 'admin'].includes(role) || !['pending', 'active', 'disabled'].includes(status)) {
				return fail(400, { error: 'Invalid role or status.' });
			}

			// Never let the site end up with no way in.
			const losingAdmin = target.role === 'admin' && target.status === 'active' && (role !== 'admin' || status !== 'active');
			if (losingAdmin && (target.id === admin.id || activeAdminCount() <= 1)) {
				return fail(400, { error: 'There must always be at least one active administrator (and you cannot demote yourself).' });
			}

			let personId: number | null | undefined;
			const link = String(fd.get('person_id') ?? '').trim();
			if (link === '') personId = null;
			else {
				personId = num(link);
				if (!personId || !db.prepare('SELECT 1 FROM persons WHERE id = ?').get(personId)) {
					return fail(400, { error: `No person with ID ${link}.` });
				}
				const taken = db.prepare('SELECT id FROM users WHERE person_id = ? AND id <> ?').get(personId, id);
				if (taken) return fail(400, { error: `Person ${personId} is already linked to another account.` });
			}

			db.transaction(() => {
				db.prepare('UPDATE users SET role = ?, status = ?, person_id = ? WHERE id = ?').run(role, status, personId ?? null, id);
				if (status !== 'active') db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
			})();
			audit(admin.id, 'update-user', `user ${id}: role=${role} status=${status} person=${personId ?? 'none'}`);
			return { saved: id };
		}

		case 'remove': {
			const id = num(fd.get('id'));
			if (!id) return fail(400, { error: 'Invalid request.' });
			const db = getDb();
			const target = db.prepare('SELECT id, role, status FROM users WHERE id = ?').get(id) as Target | undefined;
			if (!target) return fail(404, { error: 'User not found.' });
			if (target.id === admin.id) return fail(400, { error: 'You cannot delete your own account.' });
			if (target.role === 'admin' && target.status === 'active' && activeAdminCount() <= 1) {
				return fail(400, { error: 'Cannot delete the last administrator.' });
			}
			db.prepare('DELETE FROM users WHERE id = ?').run(id);
			audit(admin.id, 'delete-user', `user ${id}`);
			return { removed: id };
		}
	}
	error(400, 'Unknown action');
}

export default function AdminUsers({ loaderData: data }: Route.ComponentProps) {
	// Each card posts with its own fetcher and hands back the answer, so (as before) the latest one shows here.
	const [form, setForm] = useState<MemberResult | null>(null);
	const pending = data.users.filter((u) => u.status === 'pending');
	const others = data.users.filter((u) => u.status !== 'pending');
	const myEmail = data.me;
	const card = (u: (typeof data.users)[number]) => (
		<MemberCard key={u.id} u={u} saved={form?.saved === u.id} isMe={u.email === myEmail} clock={data.clock} onresult={setForm} />
	);

	return (
		<>
			<title>Members · Family Tree Manager</title>
			<div className={c('adminpage')}>
				<div className={c('row spread')}>
					<h1 style={{ margin: 0 }}>Members</h1>
					<div className={c('row')}>
						<Link className={c('btn small')} to="/admin/activity">Activity log</Link>
						<a className={c('btn small')} href="/export.ged" download>Download a backup</a>
					</div>
				</div>
				<p className={c('muted lead')}>
					People register with their name and date of birth. When that matches someone in the tree they’re let in straight away and linked to
					themselves; otherwise they wait here for you. Linking a member to their person lets the site say how everyone is related to them.
				</p>
				{form?.error && <div className={c('error')} role="alert">{form.error}</div>}

				{pending.length > 0 && (
					<>
						<h2 className={c('grouph')}>Waiting for approval <span className={c('count')}>{pending.length}</span></h2>
						<div className={c('list')}>{pending.map(card)}</div>
					</>
				)}
				<h2 className={c('grouph')}>{pending.length ? 'Everyone else' : 'Everyone'} <span className={c('count')}>{others.length}</span></h2>
				<div className={c('list')}>{others.map(card)}</div>
			</div>
		</>
	);
}
