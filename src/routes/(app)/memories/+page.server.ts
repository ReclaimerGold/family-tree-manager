import { fail } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { requireReader } from '#lib/server/guards.ts';
import { deleteMemory, listMemories, withAuthorRelations } from '#lib/server/memories.ts';
import { UserError } from '#lib/server/people.ts';
import type { Actions, PageServerLoad } from './$types';

const PAGE = 20;

export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireReader(locals.user);
	const before = Number(url.searchParams.get('before')) || undefined;
	const k = url.searchParams.get('kind');
	const kind = k === 'story' || k === 'photo' || k === 'video' ? k : undefined;
	const list = listMemories(user, { limit: PAGE + 1, before, kind });
	return { memories: withAuthorRelations(list.slice(0, PAGE)), next: list.length > PAGE ? list[PAGE - 1].id : null, paged: !!before, kind: kind ?? null };
};

export const actions: Actions = {
	deleteMemory: async ({ request, locals }) => {
		const user = requireReader(locals.user);
		const id = Number((await request.formData()).get('id'));
		try {
			deleteMemory(id, user);
		} catch (e) {
			if (e instanceof UserError) return fail(400, { memoryError: e.message });
			throw e;
		}
		audit(user.id, 'delete-memory', `memory ${id}`);
	}
};
