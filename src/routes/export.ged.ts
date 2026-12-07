import { buildGedcom, type ExportEvent, type ExportFamily, type ExportPerson, type ExportPhoto } from '#lib/gedcom.ts';
import type { Link } from '#lib/links.ts';
import { getUser } from '#lib/server/context.ts';
import { getDb } from '#lib/server/db.ts';
import { requireEditor } from '#lib/server/guards.ts';
import type { Route } from './+types/export.ged';

export function loader({ context }: Route.LoaderArgs) {
	requireEditor(getUser(context));
	const db = getDb();
	const body = buildGedcom(
		db.prepare('SELECT * FROM persons ORDER BY id').all() as ExportPerson[],
		db.prepare('SELECT * FROM families ORDER BY id').all() as ExportFamily[],
		db.prepare('SELECT family_id, person_id, rel1, rel2 FROM family_children').all() as { family_id: number; person_id: number; rel1: Link; rel2: Link }[],
		db.prepare('SELECT * FROM events ORDER BY id').all() as ExportEvent[],
		db.prepare('SELECT * FROM photo_refs ORDER BY id').all() as ExportPhoto[]
	);
	return new Response(body, {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Content-Disposition': `attachment; filename="family-tree-${new Date().toISOString().slice(0, 10)}.ged"`
		}
	});
}
