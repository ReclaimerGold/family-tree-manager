import { fail, redirect } from '@sveltejs/kit';
import { audit, getDb } from '#lib/server/db.ts';
import { requireEditor } from '#lib/server/guards.ts';
import { UserError, createPerson, readPersonInput } from '#lib/server/people.ts';
import { readFactsInput, saveFacts } from '#lib/server/facts.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireEditor(locals.user);
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const user = requireEditor(locals.user);
		const fd = await request.formData();
		const input = readPersonInput(fd);
		const facts = readFactsInput(fd);
		let id = 0;
		try {
			getDb().transaction(() => {
				id = createPerson(input);
				if (facts) saveFacts(id, facts);
			})();
		} catch (e) {
			if (e instanceof UserError) return fail(400, { error: e.message });
			throw e;
		}
		audit(user.id, 'create-person', `${id} ${input.given} ${input.surname}`);
		redirect(303, `/people/${id}`);
	}
};
