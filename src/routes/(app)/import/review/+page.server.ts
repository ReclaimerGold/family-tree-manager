import { fail } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { dropUpload, matchPeople, mergeGedcom, takeUpload } from '#lib/server/merge.ts';
import { linkUnmatchedUsers } from '#lib/server/users.ts';
import type { GedResult } from '#lib/gedcom.ts';
import type { Actions, PageServerLoad } from './$types';

/** Matches the admin un-ticked ("not the same person"). Before the first review, every match stands. */
function exclusions(parsed: GedResult, params: { reviewed: boolean; same: string[] }) {
	if (!params.reviewed) return new Set<string>();
	const keep = new Set(params.same);
	return new Set(matchPeople(parsed).rows.map((r) => r.xref).filter((x) => !keep.has(x)));
}

export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireAdmin(locals.user);
	const token = url.searchParams.get('token') ?? '';
	const held = takeUpload(token, user.id);
	if (!held) return { expired: true as const };
	const exclude = exclusions(held.parsed, { reviewed: url.searchParams.has('reviewed'), same: url.searchParams.getAll('same') });
	const report = mergeGedcom(held.parsed, { filename: held.filename, userId: user.id, dryRun: true, exclude });
	return { expired: false as const, token, filename: held.filename, total: held.parsed.persons.length, report, excluded: [...exclude] };
};

export const actions: Actions = {
	confirm: async ({ locals, request }) => {
		const user = requireAdmin(locals.user);
		const fd = await request.formData();
		const token = String(fd.get('token') ?? '');
		const held = takeUpload(token, user.id);
		if (!held) return fail(410, { error: 'This preview has expired. Please upload the file again.' });
		const exclude = exclusions(held.parsed, { reviewed: fd.has('reviewed'), same: fd.getAll('same').map(String) });
		const report = mergeGedcom(held.parsed, { filename: held.filename, userId: user.id, exclude });
		dropUpload(token);
		audit(
			user.id,
			'import',
			`Merged ${held.filename}: ${report.matched.length} matched, ${report.added.length} added, ${report.links.length} relationships, ${report.events} events`
		);
		const linked = linkUnmatchedUsers();
		return {
			done: {
				filename: held.filename,
				matched: report.matched.length,
				added: report.added.length,
				links: report.links.length,
				filled: report.filled.length,
				events: report.events,
				conflicts: report.conflicts,
				linked
			}
		};
	}
};
