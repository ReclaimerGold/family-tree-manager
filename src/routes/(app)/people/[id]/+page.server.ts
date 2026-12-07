import { error, fail, redirect } from '@sveltejs/kit';
import { audit, getDb } from '#lib/server/db.ts';
import { requireAdmin, requireEditor, requireReader } from '#lib/server/guards.ts';
import { createMemory, deleteMemory, listMemories, purgeUntaggedMemories, readMemoryInput, updateMemory, withAuthorRelations } from '#lib/server/memories.ts';
import {
	UserError,
	addChild,
	addParent,
	addSpouse,
	createPerson,
	deletePerson,
	getPerson,
	getSummaries,
	parentFamilies,
	partnerFamilies,
	readPersonInput,
	removeChildLink,
	removePartner,
	setChildLink,
	setCoupleStatus
} from '#lib/server/people.ts';
import { asLink } from '#lib/links.ts';
import { asStatus } from '#lib/couples.ts';
import { lifeOf } from '#lib/server/timeline.ts';
import { kinContext, relationsTo } from '#lib/server/relations.ts';
import { factsOf } from '#lib/server/facts.ts';
import { setPersonPhoto } from '#lib/server/media.ts';
import { relate } from '#lib/kinship.ts';
import type { Actions, PageServerLoad } from './$types';

function idParam(raw: string): number {
	const id = Number(raw);
	if (!Number.isInteger(id) || id < 1) error(404, 'Not found');
	return id;
}

export const load: PageServerLoad = ({ params, locals }) => {
	const user = requireReader(locals.user);
	const id = idParam(params.id);
	const person = getPerson(id);
	if (!person) error(404, 'Person not found');
	const summary = getSummaries([id]).get(id)!;
	const parents = parentFamilies(id);
	const ctx = kinContext();
	// brothers and sisters from every family this person is a child of, each named once ("half-brother", "stepsister")
	const sibIds = [...new Set(parents.flatMap((f) => f.children.map((c) => c.id)).filter((c) => c !== id))];
	const sibPeople = getSummaries(sibIds);
	const siblings = sibIds
		.map((sid) => {
			const r = relate(ctx.kin, id, sid, ctx.sexOf);
			return { person: sibPeople.get(sid)!, word: r && r.kind !== 'distant' ? r.term.replace('{own} ', '') : 'sibling' };
		})
		.filter((x) => x.person)
		.sort((a, b) => (a.person.birth_year ?? 9999) - (b.person.birth_year ?? 9999));
	return {
		person,
		summary,
		viewerRelation: user.personId && user.personId !== id ? (relationsTo(user.personId, [id], ctx)[id] ?? '') : user.personId === id ? 'You' : '',
		siblings,
		attributes: factsOf(id).attributes,
		parentFamilies: parents,
		partnerFamilies: partnerFamilies(id),
		life: lifeOf(id),
		memories: withAuthorRelations(listMemories(user, { personId: id, limit: 200 }), summary)
	};
};

const num = (v: FormDataEntryValue | null) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 ? n : null;
};

/** Use the picked existing person, or create a new one from the inline fields. */
function resolveRelative(fd: FormData): number {
	const existing = num(fd.get('existing_id'));
	if (existing) return existing;
	return createPerson(readPersonInput(fd));
}

/** Runs a memory action, turning expected problems into a message for the composer. */
function memoryAction(fn: () => void) {
	try {
		fn();
	} catch (e) {
		if (e instanceof UserError) return fail(400, { memoryError: e.message });
		throw e;
	}
	return { memorySaved: true };
}

export const actions: Actions = {
	/** Set or remove the profile picture. Editors can do this for anyone; every member can for themselves. */
	setPhoto: async ({ request, params, locals }) => {
		const user = requireReader(locals.user);
		const id = idParam(params.id);
		if (!user.access.canEdit && !(user.personId === id && user.access.canPost)) error(403, 'You can’t change this picture.');
		const fd = await request.formData();
		const mediaId = fd.get('remove') ? null : num(fd.get('media_id'));
		if (!fd.get('remove') && !mediaId) return fail(400, { photoError: 'Choose a picture first.' });
		try {
			setPersonPhoto(id, mediaId, user.id);
		} catch (e) {
			if (e instanceof UserError) return fail(400, { photoError: e.message });
			throw e;
		}
		audit(user.id, mediaId ? 'set-photo' : 'remove-photo', `person ${id}`);
		return { photoSaved: true };
	},

	shareMemory: async ({ request, params, locals }) => {
		const user = requireReader(locals.user);
		const input = readMemoryInput(await request.formData());
		const id = idParam(params.id);
		if (!input.people.length) input.people = [id];
		return memoryAction(() => {
			const mid = createMemory(input, user);
			audit(user.id, 'share-memory', `memory ${mid} (${input.kind}) about ${input.people.join(',')}`);
		});
	},

	editMemory: async ({ request, locals }) => {
		const user = requireReader(locals.user);
		const fd = await request.formData();
		const mid = Number(fd.get('id'));
		return memoryAction(() => {
			updateMemory(mid, readMemoryInput(fd), user);
			audit(user.id, 'edit-memory', `memory ${mid}`);
		});
	},

	deleteMemory: async ({ request, locals }) => {
		const user = requireReader(locals.user);
		const mid = Number((await request.formData()).get('id'));
		return memoryAction(() => {
			deleteMemory(mid, user);
			audit(user.id, 'delete-memory', `memory ${mid}`);
		});
	},

	addRelative: async ({ request, params, locals }) => {
		const user = requireEditor(locals.user);
		const id = idParam(params.id);
		const fd = await request.formData();
		const kind = String(fd.get('kind'));
		try {
			getDb().transaction(() => {
				const otherId = resolveRelative(fd);
				const link = asLink(fd.get('link'));
				if (kind === 'parent') addParent(id, otherId, link, num(fd.get('partner_of')), asStatus(fd.get('status')));
				else if (kind === 'spouse')
					addSpouse(id, otherId, String(fd.get('marriage_date') ?? ''), String(fd.get('marriage_place') ?? ''), asStatus(fd.get('status')));
				else if (kind === 'child') {
					if (link === 'step' && !num(fd.get('other_parent_id'))) throw new UserError('Choose which of your partners this is the child of.');
					addChild(id, otherId, num(fd.get('other_parent_id')), link);
				}
				else throw new UserError('Unknown relationship type.');
			})();
		} catch (e) {
			if (e instanceof UserError) return fail(400, { kind, error: e.message });
			throw e;
		}
		audit(user.id, `add-${kind}`, `person ${id}`);
		return { kind, success: true };
	},

	setLink: async ({ request, params, locals }) => {
		const user = requireEditor(locals.user);
		const fd = await request.formData();
		const fam = num(fd.get('family_id'));
		const child = num(fd.get('child_id'));
		const parent = num(fd.get('parent_id'));
		if (!fam || !child || !parent) return fail(400, { error: 'Invalid request.' });
		const link = asLink(fd.get('link'));
		try {
			setChildLink(fam, child, parent, link);
		} catch (e) {
			if (e instanceof UserError) return fail(400, { error: e.message });
			throw e;
		}
		audit(user.id, 'set-link', `family ${fam}: ${child} is ${link} child of ${parent} (from person ${params.id})`);
	},

	setStatus: async ({ request, params, locals }) => {
		const user = requireEditor(locals.user);
		const fd = await request.formData();
		const fam = num(fd.get('family_id'));
		if (!fam) return fail(400, { error: 'Invalid request.' });
		const status = asStatus(fd.get('status'));
		try {
			setCoupleStatus(fam, status);
		} catch (e) {
			if (e instanceof UserError) return fail(400, { error: e.message });
			throw e;
		}
		audit(user.id, 'set-couple-status', `family ${fam}: ${status} (from person ${params.id})`);
	},

	removeChild: async ({ request, params, locals }) => {
		const user = requireEditor(locals.user);
		const fd = await request.formData();
		const fam = num(fd.get('family_id'));
		const child = num(fd.get('person_id'));
		if (!fam || !child) return fail(400, { error: 'Invalid request.' });
		removeChildLink(fam, child);
		audit(user.id, 'remove-child-link', `family ${fam} child ${child} (from person ${params.id})`);
	},

	removePartner: async ({ request, params, locals }) => {
		const user = requireEditor(locals.user);
		const fd = await request.formData();
		const fam = num(fd.get('family_id'));
		const who = num(fd.get('person_id'));
		if (!fam || !who) return fail(400, { error: 'Invalid request.' });
		removePartner(fam, who);
		audit(user.id, 'remove-partner-link', `family ${fam} person ${who} (from person ${params.id})`);
	},

	delete: async ({ params, locals }) => {
		const user = requireAdmin(locals.user);
		const id = idParam(params.id);
		const p = getPerson(id);
		if (!p) error(404, 'Person not found');
		deletePerson(id);
		purgeUntaggedMemories();
		audit(user.id, 'delete-person', `${id} ${p.given} ${p.surname}`);
		redirect(303, '/people');
	}
};
