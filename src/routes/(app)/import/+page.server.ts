import { fail, redirect } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { MAX_IMPORT_BYTES, importParsed, parseUpload } from '#lib/server/importer.ts';
import { holdUpload } from '#lib/server/merge.ts';
import { stats } from '#lib/server/people.ts';
import { linkUnmatchedUsers } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireAdmin(locals.user);
	return { people: stats().people };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const user = requireAdmin(locals.user);
		const fd = await request.formData();
		const file = fd.get('file');
		if (!(file instanceof File) || file.size === 0) return fail(400, { error: 'Please choose a .ged file.', warnings: [] as string[] });
		if (file.size > MAX_IMPORT_BYTES) return fail(400, { error: 'That file is larger than 25 MB.', warnings: [] as string[] });

		const parsed = parseUpload(new Uint8Array(await file.arrayBuffer()));
		if (!parsed.persons.length) return fail(400, { error: 'No people were found in that file. Is it a GEDCOM file?', warnings: parsed.warnings });

		if (fd.get('mode') === 'merge' && stats().people > 0) {
			redirect(303, `/import/review?token=${holdUpload(parsed, file.name, user.id)}`);
		}

		const summary = importParsed(parsed, file.name, user.id);
		audit(user.id, 'import', `${file.name}: ${summary.people} people, ${summary.families} families`);
		const linked = linkUnmatchedUsers();
		return { summary, linked };
	}
};
