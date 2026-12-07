import { fail } from '@sveltejs/kit';
import { audit, getDb } from '#lib/server/db.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { activeAdminCount, listUsers } from '#lib/server/users.ts';
import { ageOn } from '#lib/dates.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const admin = requireAdmin(locals.user);
	return { users: listUsers().map((u) => ({ ...u, age: ageOn(u.dob) })), me: admin.email };
};

const num = (v: FormDataEntryValue | null) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 ? n : null;
};

interface Target { id: number; role: string; status: string }

export const actions: Actions = {
	update: async ({ request, locals }) => {
		const admin = requireAdmin(locals.user);
		const fd = await request.formData();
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
	},

	remove: async ({ request, locals }) => {
		const admin = requireAdmin(locals.user);
		const id = num((await request.formData()).get('id'));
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
};
