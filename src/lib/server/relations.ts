/**
 * "Your stepson", "Your great-grandmother": how people are related to the signed-in member, worked out on the server
 * for pages that show many people at once (the map does the same in the browser).
 */
import { buildKin, phrase, relate, type Kin } from '#lib/kinship.ts';
import { allSummaries, familyLinks } from './people';

export interface KinContext {
	kin: Kin;
	sexOf: (id: number) => 'M' | 'F' | 'U';
}

export function kinContext(): KinContext {
	const kin = buildKin(familyLinks());
	const sex = new Map(allSummaries().map((p) => [p.id, p.sex]));
	return { kin, sexOf: (id) => sex.get(id) ?? 'U' };
}

/** How each of `ids` is related to `viewer`, as "Your …". People who aren't (closely) related are left out. */
export function relationsTo(viewer: number | null | undefined, ids: number[], ctx: KinContext = kinContext()): Record<number, string> {
	const out: Record<number, string> = {};
	if (viewer == null) return out;
	for (const id of ids) {
		const r = relate(ctx.kin, viewer, id, ctx.sexOf);
		if (r && r.kind !== 'distant') out[id] = phrase(r);
	}
	return out;
}
