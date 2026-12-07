import { redirect } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { memoryCounts } from '#lib/server/memories.ts';
import { allSummaries, familyLinks, getPerson, loadMap, stats, wholeForest } from '#lib/server/people.ts';
import { SAMPLE_LOGINS, hasSample, loadSample, removeSample } from '#lib/server/sample.ts';
import type { Actions, PageServerLoad } from './$types';

const depth = (v: string | null, fallback: number) =>
	Math.min(6, Math.max(0, v !== null && v !== '' && Number.isFinite(Number(v)) ? Math.round(Number(v)) : fallback));
const personId = (v: string | null) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 && getPerson(n) ? n : null;
};

/**
 *   /             every family, zoomed out
 *   /?family=ID   the same map, zoomed to one family branch (ID = the branch's head)
 *   /?at=ID       the same map, jumped to that person
 *   /?focus=ID    only that person's ancestors and descendants
 */
export const load: PageServerLoad = ({ url, locals }) => {
	const base = {
		stats: stats(),
		hasSample: hasSample(),
		sampleLogins: SAMPLE_LOGINS,
		me: locals.user?.personId ?? null,
		families: familyLinks(),
		counts: memoryCounts()
	};
	const focusId = personId(url.searchParams.get('focus'));
	const up = depth(url.searchParams.get('up'), 3);
	const down = depth(url.searchParams.get('down'), 4);
	const none = { forest: null, everyone: null, map: null, focus: null, at: null, family: null, up, down };

	if (focusId) {
		const f = getPerson(focusId)!;
		return {
			...base,
			...none,
			mode: 'focus' as const,
			everyone: allSummaries(),
			map: loadMap(focusId, up, down)!,
			focus: { id: f.id, given: f.given, surname: f.surname, suffix: f.suffix }
		};
	}
	if (base.stats.people === 0) return { ...base, ...none, mode: 'empty' as const };
	return {
		...base,
		...none,
		mode: 'whole' as const,
		forest: wholeForest(),
		at: personId(url.searchParams.get('at')),
		family: personId(url.searchParams.get('family'))
	};
};

export const actions: Actions = {
	loadSample: ({ locals }) => {
		const user = requireAdmin(locals.user);
		loadSample(user.id);
		audit(user.id, 'load-sample');
		redirect(303, '/');
	},
	removeSample: ({ locals }) => {
		const user = requireAdmin(locals.user);
		removeSample();
		audit(user.id, 'remove-sample');
		redirect(303, '/');
	}
};
