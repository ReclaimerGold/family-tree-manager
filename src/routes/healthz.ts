import { getDb } from '#lib/server/db.ts';

export function loader() {
	getDb().prepare('SELECT 1').get();
	return new Response('ok');
}
