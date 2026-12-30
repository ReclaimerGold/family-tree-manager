import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { dateProblem } from '#lib/dates.ts';

const MIGRATIONS: string[] = [
	// 1: initial schema
	`
	CREATE TABLE persons (
		id INTEGER PRIMARY KEY,
		given TEXT NOT NULL DEFAULT '',
		surname TEXT NOT NULL DEFAULT '',
		suffix TEXT NOT NULL DEFAULT '',
		sex TEXT NOT NULL DEFAULT 'U' CHECK (sex IN ('M','F','U')),
		birth_date TEXT, birth_iso TEXT, birth_year INTEGER, birth_place TEXT,
		death_date TEXT, death_iso TEXT, death_year INTEGER, death_place TEXT,
		deceased INTEGER NOT NULL DEFAULT 0,
		occupation TEXT,
		notes TEXT,
		import_id INTEGER,
		created_at TEXT NOT NULL DEFAULT (datetime('now')),
		updated_at TEXT NOT NULL DEFAULT (datetime('now'))
	);
	CREATE INDEX persons_surname ON persons (surname COLLATE NOCASE, given COLLATE NOCASE);
	CREATE INDEX persons_birth_iso ON persons (birth_iso);

	CREATE TABLE families (
		id INTEGER PRIMARY KEY,
		partner1_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
		partner2_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
		marriage_date TEXT, marriage_place TEXT,
		divorced INTEGER NOT NULL DEFAULT 0,
		import_id INTEGER
	);
	CREATE INDEX families_p1 ON families (partner1_id);
	CREATE INDEX families_p2 ON families (partner2_id);

	CREATE TABLE family_children (
		family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
		person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
		PRIMARY KEY (family_id, person_id)
	);
	CREATE INDEX family_children_person ON family_children (person_id);

	CREATE TABLE users (
		id INTEGER PRIMARY KEY,
		email TEXT NOT NULL UNIQUE COLLATE NOCASE,
		password_hash TEXT NOT NULL,
		given TEXT NOT NULL,
		surname TEXT NOT NULL,
		dob TEXT NOT NULL,
		person_id INTEGER UNIQUE REFERENCES persons(id) ON DELETE SET NULL,
		role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer','editor','admin')),
		status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','disabled')),
		created_at TEXT NOT NULL DEFAULT (datetime('now'))
	);

	CREATE TABLE sessions (
		id TEXT PRIMARY KEY,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		expires_at INTEGER NOT NULL
	);
	CREATE INDEX sessions_user ON sessions (user_id);

	CREATE TABLE imports (
		id INTEGER PRIMARY KEY,
		filename TEXT NOT NULL,
		user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
		people INTEGER NOT NULL,
		families INTEGER NOT NULL,
		created_at TEXT NOT NULL DEFAULT (datetime('now'))
	);

	CREATE TABLE audit_log (
		id INTEGER PRIMARY KEY,
		user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
		action TEXT NOT NULL,
		detail TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL DEFAULT (datetime('now'))
	);
	`,
	// 2: memories (stories, photos, videos) shared about people
	`
	CREATE TABLE media (
		id INTEGER PRIMARY KEY,
		file TEXT NOT NULL UNIQUE,
		kind TEXT NOT NULL CHECK (kind IN ('image','video')),
		mime TEXT NOT NULL,
		bytes INTEGER NOT NULL,
		width INTEGER,
		height INTEGER,
		user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
		created_at TEXT NOT NULL DEFAULT (datetime('now'))
	);

	CREATE TABLE memories (
		id INTEGER PRIMARY KEY,
		kind TEXT NOT NULL CHECK (kind IN ('story','photo','video')),
		title TEXT NOT NULL DEFAULT '',
		body TEXT,
		caption TEXT NOT NULL DEFAULT '',
		happened TEXT NOT NULL DEFAULT '',
		media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
		author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
		author_name TEXT NOT NULL,
		created_at TEXT NOT NULL DEFAULT (datetime('now')),
		updated_at TEXT NOT NULL DEFAULT (datetime('now'))
	);
	CREATE INDEX memories_created ON memories (created_at);

	CREATE TABLE memory_people (
		memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
		person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
		PRIMARY KEY (memory_id, person_id)
	);
	CREATE INDEX memory_people_person ON memory_people (person_id, memory_id);
	`,
	// 3: every life event and fact from imports, nicknames, and the photo files old programs linked to
	`
	ALTER TABLE persons ADD COLUMN nickname TEXT NOT NULL DEFAULT '';

	CREATE TABLE events (
		id INTEGER PRIMARY KEY,
		person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE,
		family_id INTEGER REFERENCES families(id) ON DELETE CASCADE,
		type TEXT NOT NULL,
		label TEXT NOT NULL,
		value TEXT NOT NULL DEFAULT '',
		date TEXT NOT NULL DEFAULT '',
		iso TEXT,
		year INTEGER,
		place TEXT NOT NULL DEFAULT '',
		note TEXT NOT NULL DEFAULT '',
		import_id INTEGER
	);
	CREATE INDEX events_person ON events (person_id);
	CREATE INDEX events_family ON events (family_id);

	CREATE TABLE photo_refs (
		id INTEGER PRIMARY KEY,
		person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE,
		family_id INTEGER REFERENCES families(id) ON DELETE CASCADE,
		file TEXT NOT NULL,
		title TEXT NOT NULL DEFAULT '',
		import_id INTEGER
	);
	CREATE INDEX photo_refs_person ON photo_refs (person_id);
	CREATE INDEX photo_refs_family ON photo_refs (family_id);
	`,
	// 4: how a child is related to each parent of a family (birth, adopted, foster, step, guardian).
	//    rel1 is the link to partner1, rel2 to partner2.
	`
	ALTER TABLE family_children ADD COLUMN rel1 TEXT NOT NULL DEFAULT 'birth'
		CHECK (rel1 IN ('birth','adopted','foster','step','guardian'));
	ALTER TABLE family_children ADD COLUMN rel2 TEXT NOT NULL DEFAULT 'birth'
		CHECK (rel2 IN ('birth','adopted','foster','step','guardian'));
	`,
	// 5: what a couple are to each other. Couples were all taken to be married until now; the divorced flag is kept in step.
	`
	ALTER TABLE families ADD COLUMN status TEXT NOT NULL DEFAULT 'married'
		CHECK (status IN ('married','partners','engaged','separated','divorced','former','unknown'));
	UPDATE families SET status = 'divorced' WHERE divorced = 1;
	`,
	// 6: a profile picture for each person (a square photo stored like any other upload)
	`
	ALTER TABLE persons ADD COLUMN photo_id INTEGER REFERENCES media(id) ON DELETE SET NULL;
	`,
	// 7: how a memory's date was given: picked (exact or approximate) or written in words, plus an optional time
	`
	ALTER TABLE memories ADD COLUMN happened_mode TEXT NOT NULL DEFAULT 'text' CHECK (happened_mode IN ('date','exact','text'));
	ALTER TABLE memories ADD COLUMN happened_time TEXT NOT NULL DEFAULT '';
	UPDATE memories SET happened_mode = 'date' WHERE happened <> '' AND date_ok(happened) = 1;
	`,
	// 8: pets (with their people, and memories about them), and several photos in one memory, each with a caption.
	//    A memory's photos move to memory_media; memories.media_id is left empty from now on.
	`
	CREATE TABLE pets (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		species TEXT NOT NULL DEFAULT 'dog' CHECK (species IN ('dog','cat','horse','bird','rabbit','fish','reptile','small','farm','other')),
		species_other TEXT NOT NULL DEFAULT '',
		breed TEXT NOT NULL DEFAULT '',
		sex TEXT NOT NULL DEFAULT 'U' CHECK (sex IN ('M','F','U')),
		color TEXT NOT NULL DEFAULT '',
		bio TEXT NOT NULL DEFAULT '',
		birth_date TEXT, birth_iso TEXT, birth_year INTEGER,
		home_date TEXT, home_iso TEXT, home_year INTEGER,
		death_date TEXT, death_iso TEXT, death_year INTEGER,
		deceased INTEGER NOT NULL DEFAULT 0,
		photo_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
		created_at TEXT NOT NULL DEFAULT (datetime('now')),
		updated_at TEXT NOT NULL DEFAULT (datetime('now'))
	);
	CREATE INDEX pets_name ON pets (name COLLATE NOCASE);

	CREATE TABLE pet_owners (
		pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
		person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
		from_year INTEGER,
		to_year INTEGER,
		position INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (pet_id, person_id)
	);
	CREATE INDEX pet_owners_person ON pet_owners (person_id);

	CREATE TABLE memory_pets (
		memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
		pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
		PRIMARY KEY (memory_id, pet_id)
	);
	CREATE INDEX memory_pets_pet ON memory_pets (pet_id, memory_id);

	CREATE TABLE memory_media (
		memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
		media_id INTEGER NOT NULL UNIQUE REFERENCES media(id) ON DELETE CASCADE,
		position INTEGER NOT NULL,
		caption TEXT NOT NULL DEFAULT '',
		PRIMARY KEY (memory_id, position)
	);
	INSERT INTO memory_media (memory_id, media_id, position) SELECT id, media_id, 0 FROM memories WHERE media_id IS NOT NULL;
	UPDATE memories SET media_id = NULL;
	`,
	// 9: where a memory happened: a name, and when picked from Google Maps its address, place id and point
	`
	ALTER TABLE memories ADD COLUMN place_name TEXT NOT NULL DEFAULT '';
	ALTER TABLE memories ADD COLUMN place_address TEXT NOT NULL DEFAULT '';
	ALTER TABLE memories ADD COLUMN place_id TEXT NOT NULL DEFAULT '';
	ALTER TABLE memories ADD COLUMN place_lat REAL;
	ALTER TABLE memories ADD COLUMN place_lng REAL;
	CREATE INDEX memories_place ON memories (place_name) WHERE place_name <> '';
	`
];

export function openDb(path: string): Database.Database {
	if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
	const db = new Database(path);
	db.pragma('journal_mode = WAL');
	db.pragma('foreign_keys = ON');
	db.pragma('busy_timeout = 5000');
	// used by the "dates to check" filter: 1 when a stored date is empty or one we can read
	db.function('date_ok', { deterministic: true }, (t: unknown) => (t == null || dateProblem(String(t), new Date(8.64e15)) == null ? 1 : 0));

	const current = db.pragma('user_version', { simple: true }) as number;
	for (let v = current; v < MIGRATIONS.length; v++) {
		db.transaction(() => {
			db.exec(MIGRATIONS[v]);
			db.pragma(`user_version = ${v + 1}`);
		})();
	}
	return db;
}

const globalForDb = globalThis as unknown as { __db?: Database.Database };

/** Lazily opened singleton (survives Vite HMR in dev). */
export function getDb(): Database.Database {
	if (!globalForDb.__db) {
		globalForDb.__db = openDb(process.env.DATABASE_PATH ?? './data/family.db');
	}
	return globalForDb.__db;
}

export function audit(userId: number | null, action: string, detail = '') {
	getDb().prepare('INSERT INTO audit_log (user_id, action, detail) VALUES (?, ?, ?)').run(userId, action, detail);
}
