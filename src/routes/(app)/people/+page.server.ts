import { SHOWS, SORTS, type ShowKey, type SortKey } from '#lib/people-format.ts';
import { searchPersons } from '#lib/server/people.ts';
import { relationsTo } from '#lib/server/relations.ts';
import { getDb } from '#lib/server/db.ts';
import { dateProblem } from '#lib/dates.ts';
import type { PageServerLoad } from './$types';

const PAGE = 48;

export const load: PageServerLoad = ({ url, locals }) => {
	const q = (url.searchParams.get('q') ?? '').slice(0, 100);
	const sortParam = url.searchParams.get('sort') ?? '';
	const showParam = url.searchParams.get('show') ?? '';
	const sort: SortKey = sortParam in SORTS ? (sortParam as SortKey) : 'name';
	const show: ShowKey = showParam in SHOWS ? (showParam as ShowKey) : 'all';
	const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
	const { rows, total } = searchPersons(q, PAGE, (page - 1) * PAGE, { sort, show });
	const relations = relationsTo(locals.user?.personId, rows.map((r) => r.id));
	// "Dates to check": say what's wrong with each one
	const dateIssues: Record<number, string[]> = {};
	if (show === 'dates' && rows.length) {
		const never = new Date(8.64e15);
		const evq = getDb().prepare(`SELECT label, date FROM events WHERE person_id = ? AND date <> '' AND type NOT IN ('BIRT', 'DEAT')`);
		for (const r of rows) {
			const out: string[] = [];
			const b = dateProblem(r.birth_date, never);
			const d = dateProblem(r.death_date, never);
			if (b) out.push(`Born: ${b}`);
			if (d) out.push(`Died: ${d}`);
			for (const e of evq.all(r.id) as { label: string; date: string }[]) {
				const p = dateProblem(e.date, never);
				if (p) out.push(`${e.label}: ${p}`);
			}
			dateIssues[r.id] = out;
		}
	}
	return { q, sort, show, page, pages: Math.max(1, Math.ceil(total / PAGE)), total, rows, relations, dateIssues };
};
