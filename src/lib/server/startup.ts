/** Runs once when the server starts (imported by src/entry.server.tsx): open + migrate the database, tidy up. */
import { purgeExpiredSessions } from './auth.ts';
import { getDb } from './db.ts';
import { purgeOrphanMedia } from './media.ts';
import { mergeDuplicateCouples } from './people.ts';
import { isTreeEmpty, loadSample } from './sample.ts';
import { linkUnmatchedUsers } from './users.ts';

const g = globalThis as { __familyTreeStarted?: boolean };
if (!g.__familyTreeStarted) {
	g.__familyTreeStarted = true;
	getDb(); // open + migrate at startup so problems surface immediately
	purgeExpiredSessions();
	if (process.env.SEED_DEMO === 'true' && isTreeEmpty()) loadSample(null);
	mergeDuplicateCouples();
	linkUnmatchedUsers();
	setInterval(() => {
		purgeExpiredSessions();
		purgeOrphanMedia();
	}, 6 * 3600_000).unref();
}
