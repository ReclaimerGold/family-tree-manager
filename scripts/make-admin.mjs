// Usage: npm run make-admin -- someone@example.com
// Promotes an already-registered user to an active administrator.
import Database from 'better-sqlite3';

const email = process.argv[2];
if (!email) {
	console.error('Usage: npm run make-admin -- <email>');
	process.exit(1);
}
const db = new Database(process.env.DATABASE_PATH ?? './data/family.db', { fileMustExist: true });
const r = db.prepare(`UPDATE users SET role = 'admin', status = 'active' WHERE email = ?`).run(email);
console.log(r.changes ? `${email} is now an active administrator.` : `No user with email ${email}. Register first, then run this again.`);
process.exit(r.changes ? 0 : 1);
