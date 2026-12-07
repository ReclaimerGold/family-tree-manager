import { error, fail, redirect } from '@sveltejs/kit';
import { audit, getDb } from '#lib/server/db.ts';
import { requireEditor } from '#lib/server/guards.ts';
import { UserError, getPerson, readPersonInput, updatePerson } from '#lib/server/people.ts';
import { factsOf, readFactsInput, saveFacts } from '#lib/server/facts.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, locals }) => {
	requireEditor(locals.user);
	const person = getPerson(Number(params.id));
	if (!person) error(404, 'Person not found');
	return { person, facts: factsOf(person.id) };
};

export const actions: Actions = {
	default: async ({ request, params, locals }) => {
		const user = requireEditor(locals.user);
		const id = Number(params.id);
		if (!getPerson(id)) error(404, 'Person not found');
		const fd = await request.formData();
		const input = readPersonInput(fd);
		const facts = readFactsInput(fd);
		try {
			getDb().transaction(() => {
				updatePerson(id, input);
				if (facts) saveFacts(id, facts);
			})();
		} catch (e) {
			if (e instanceof UserError) return fail(400, { error: e.message });
			throw e;
		}
		audit(user.id, 'update-person', `${id} ${input.given} ${input.surname}`);
		redirect(303, `/people/${id}`);
	}
};
