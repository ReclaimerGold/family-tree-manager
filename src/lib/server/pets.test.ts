import { beforeAll, describe, expect, it } from 'vitest';
import { kindText, ownerYears, petLabel, petYears, rainbowText, readYear } from '../pets';
import { NO_PLACE } from '../places';
import type { SessionUser } from './auth';

let db: typeof import('./db');
let people: typeof import('./people');
let pets: typeof import('./pets');
let memories: typeof import('./memories');
let media: typeof import('./media');
let user: SessionUser;
let ann: number;
let bob: number;

const person = (given: string, birth = '') =>
	people.createPerson({ given, surname: 'Tester', suffix: '', sex: 'U', birth_date: birth, birth_place: '', death_date: '', death_place: '', deceased: false, occupation: '', notes: '' });

const petInput = (over: Partial<import('./pets').PetInput> = {}): import('./pets').PetInput => ({
	name: 'Max',
	species: 'dog',
	species_other: '',
	breed: 'Golden Retriever',
	sex: 'M',
	color: '',
	bio: '',
	birth_date: '2009',
	home_date: '',
	death_date: '',
	deceased: false,
	owners: [{ personId: ann, from: '', to: '' }],
	...over
});

let fileSeq = 0;
/** An upload record, as if this user had just sent a file. */
function upload(kind: 'image' | 'video' = 'image', owner = user.id): number {
	const r = db
		.getDb()
		.prepare('INSERT INTO media (file, kind, mime, bytes, width, height, user_id) VALUES (?, ?, ?, 1, 10, 10, ?)')
		.run(`test-${++fileSeq}.${kind === 'image' ? 'jpg' : 'mp4'}`, kind, kind === 'image' ? 'image/jpeg' : 'video/mp4', owner);
	return Number(r.lastInsertRowid);
}

const memoryInput = (over: Partial<import('./memories').MemoryInput> = {}): import('./memories').MemoryInput => ({
	kind: 'photo',
	title: '',
	doc: null,
	caption: 'A day out',
	happened: '',
	happenedMode: 'text',
	happenedTime: '',
	place: NO_PLACE,
	media: [],
	people: [ann],
	pets: [],
	...over
});

beforeAll(async () => {
	process.env.DATABASE_PATH = ':memory:';
	process.env.UPLOAD_DIR = '/nonexistent-test-uploads';
	db = await import('./db');
	people = await import('./people');
	pets = await import('./pets');
	memories = await import('./memories');
	media = await import('./media');
	ann = person('Ann', '1950');
	bob = person('Bob', '1975');
	const uid = Number(
		db.getDb().prepare(`INSERT INTO users (email, password_hash, given, surname, dob, role, status) VALUES ('t@example.com', 'x', 'Ann', 'Tester', '1950-01-01', 'editor', 'active')`).run()
			.lastInsertRowid
	);
	user = {
		id: uid,
		email: 't@example.com',
		given: 'Ann',
		surname: 'Tester',
		dob: '1950-01-01',
		role: 'editor',
		status: 'active',
		personId: ann,
		photo: null,
		access: { canRead: true, canEdit: true, canAdmin: false, canPost: true, isMinor: false }
	};
});

describe('pet wording', () => {
	const base = { birth_year: null, home_year: null, death_year: null, deceased: 0 };
	it('shows years from birth (or coming home) to passing', () => {
		expect(petYears({ ...base, birth_year: 2009, death_year: 2023, deceased: 1 })).toBe('2009–2023');
		expect(petYears({ ...base, birth_year: 2019 })).toBe('b. 2019');
		expect(petYears({ ...base, home_year: 2020 })).toBe('since 2020');
		expect(petYears({ ...base, deceased: 1 })).toBe('');
		expect(petYears({ ...base, death_year: 2011 })).toBe('d. 2011');
		expect(petYears({ ...base, home_year: 2001, death_year: 2010 })).toBe('2001–2010');
	});
	it('marks pets that have crossed the Rainbow Bridge', () => {
		expect(petLabel({ name: 'Max', deceased: 0, death_year: null })).toBe('Max');
		expect(petLabel({ name: 'Max', deceased: 1, death_year: null })).toBe('Max 🌈');
		expect(rainbowText({ deceased: 0, death_year: 2023 })).toBe('Crossed the Rainbow Bridge in 2023');
		expect(rainbowText({ deceased: 1, death_year: null })).toBe('Crossed the Rainbow Bridge');
		expect(rainbowText({ deceased: 1, death_year: 2023 }, '14 Jul 2023')).toBe('Crossed the Rainbow Bridge on 14 Jul 2023');
		expect(rainbowText({ deceased: 1, death_year: 2011 }, '2011')).toBe('Crossed the Rainbow Bridge in 2011');
		expect(rainbowText({ deceased: 1, death_year: 2011 }, 'Jul 2011')).toBe('Crossed the Rainbow Bridge in Jul 2011');
		expect(rainbowText({ deceased: 1, death_year: 2011 }, 'about 2011')).toBe('Crossed the Rainbow Bridge about 2011');
	});
	it('names the kind of animal', () => {
		expect(kindText({ species: 'dog', breed: 'Beagle' })).toBe('Beagle');
		expect(kindText({ species: 'cat' })).toBe('Cat');
		expect(kindText({ species: 'other', species_other: 'Llama' })).toBe('Llama');
		expect(kindText({ species: 'small' })).toBe('Small pet');
	});
	it('reads owner years', () => {
		expect(ownerYears({ from: 1990, to: 1998 })).toBe('1990–1998');
		expect(ownerYears({ from: 1998, to: null })).toBe('from 1998');
		expect(ownerYears({ from: null, to: 2004 })).toBe('until 2004');
		expect(readYear('')).toBeNull();
		expect(readYear('1998')).toBe(1998);
		expect(readYear('98')).toMatch(/four digits/);
		expect(readYear('3000')).toMatch(/future/);
	});
});

describe('pets', () => {
	it('needs a name and at least one owner', () => {
		expect(() => pets.createPet(petInput({ name: '' }))).toThrow(/name/);
		expect(() => pets.createPet(petInput({ owners: [] }))).toThrow(/belonged to/);
		expect(() => pets.createPet(petInput({ owners: [{ personId: 999999, from: '', to: '' }] }))).toThrow(/no longer in the tree/);
	});

	it('checks dates and owner years', () => {
		expect(() => pets.createPet(petInput({ birth_date: '2010', death_date: '2005', deceased: true }))).toThrow(/before the date they were born/);
		expect(() => pets.createPet(petInput({ owners: [{ personId: ann, from: '2000', to: '1990' }] }))).toThrow(/wrong way round/);
		expect(() => pets.createPet(petInput({ owners: [{ personId: ann, from: '19x', to: '' }] }))).toThrow(/four digits/);
	});

	it('keeps owner history in order, and lists pets by owner', () => {
		const id = pets.createPet(
			petInput({
				name: 'Rex',
				owners: [
					{ personId: ann, from: '1990', to: '1998' },
					{ personId: bob, from: '1998', to: '' }
				],
				birth_date: '1989',
				death_date: '2004',
				deceased: true
			})
		);
		const owners = pets.ownersOf(id);
		expect(owners.map((o) => [o.personId, o.from, o.to])).toEqual([
			[ann, 1990, 1998],
			[bob, 1998, null]
		]);
		expect(pets.petsOf(bob).map((p) => [p.name, p.from])).toEqual([['Rex', 1998]]);
		expect(pets.petsByOwner()[ann].map((p) => p.name)).toContain('Rex');
		const rex = pets.getPet(id)!;
		expect([rex.deceased, rex.death_year, rex.birth_year]).toEqual([1, 2004, 1989]);
	});

	it('filters the Pets page by name, owner, kind and living or gone', () => {
		const cat = pets.createPet(petInput({ name: 'Whiskers', species: 'cat', breed: '', owners: [{ personId: bob, from: '', to: '' }] }));
		expect(pets.listPets({ q: 'whisk' }).map((p) => p.id)).toEqual([cat]);
		expect(pets.listPets({ q: 'bob' }).map((p) => p.name)).toEqual(expect.arrayContaining(['Whiskers', 'Rex']));
		expect(pets.listPets({ species: 'cat' }).map((p) => p.name)).toEqual(['Whiskers']);
		expect(pets.listPets({ show: 'gone' }).map((p) => p.name)).toEqual(['Rex']);
		expect(pets.listPets({ show: 'living' }).map((p) => p.name)).not.toContain('Rex');
		expect(pets.listPets({ q: 'whisk' })[0].owners).toEqual([{ id: bob, name: 'Bob Tester' }]);
		expect(pets.searchPets('whi').map((p) => p.name)).toEqual(['Whiskers']);
	});

	it('updates details and owners', () => {
		const id = pets.createPet(petInput({ name: 'Goldie', species: 'fish', breed: '' }));
		pets.updatePet(id, petInput({ name: 'Goldie II', species: 'other', species_other: 'Axolotl', breed: '', owners: [{ personId: bob, from: '', to: '' }] }));
		const p = pets.getPet(id)!;
		expect([p.name, p.species, p.species_other]).toEqual(['Goldie II', 'other', 'Axolotl']);
		expect(pets.ownersOf(id).map((o) => o.personId)).toEqual([bob]);
	});

	it('leaves a pet in place when an owner is removed from the tree', () => {
		const carl = person('Carl');
		const id = pets.createPet(petInput({ name: 'Polly', species: 'bird', owners: [{ personId: carl, from: '', to: '' }] }));
		people.deletePerson(carl);
		expect(pets.getPet(id)).toBeDefined();
		expect(pets.ownersOf(id)).toEqual([]);
	});
});

describe('memories with several photos, and about pets', () => {
	it('keeps up to 20 photos in order, each with its own caption', () => {
		const ids = [upload(), upload(), upload()];
		const mid = memories.createMemory(memoryInput({ media: ids.map((id, i) => ({ id, caption: `photo ${i + 1}` })) }), user);
		const m = memories.listMemories(user, { personId: ann }).find((x) => x.id === mid)!;
		expect(m.media.map((x) => x.id)).toEqual(ids);
		expect(m.media.map((x) => x.caption)).toEqual(['photo 1', 'photo 2', 'photo 3']);
		expect(m.caption).toBe('A day out');
	});

	it('uses the memory caption alone for a single photo', () => {
		const mid = memories.createMemory(memoryInput({ media: [{ id: upload(), caption: 'ignored' }] }), user);
		const m = memories.listMemories(user, { personId: ann }).find((x) => x.id === mid)!;
		expect(m.media).toHaveLength(1);
		expect(m.media[0].caption).toBe('');
	});

	it('refuses more than 20 photos, two videos, or an upload already shared', () => {
		const many = Array.from({ length: 21 }, () => ({ id: upload(), caption: '' }));
		expect(() => memories.createMemory(memoryInput({ media: many }), user)).toThrow(/up to 20/);
		expect(() => memories.createMemory(memoryInput({ kind: 'video', media: [{ id: upload('video'), caption: '' }, { id: upload('video'), caption: '' }] }), user)).toThrow(
			/one video/
		);
		const used = upload();
		memories.createMemory(memoryInput({ media: [{ id: used, caption: '' }] }), user);
		expect(() => memories.createMemory(memoryInput({ media: [{ id: used, caption: '' }, { id: upload(), caption: '' }] }), user)).toThrow(/already shared/);
		expect(() => memories.createMemory(memoryInput({ media: [{ id: upload('video'), caption: '' }] }), user)).toThrow(/isn’t a photo/);
		const other = Number(
			db.getDb().prepare(`INSERT INTO users (email, password_hash, given, surname, dob, status) VALUES ('o@example.com', 'x', 'O', 'T', '1950-01-01', 'active')`).run().lastInsertRowid
		);
		expect(() => memories.createMemory(memoryInput({ media: [{ id: upload('image', other), caption: '' }] }), user)).toThrow(/Add a photo/);
	});

	it('lets the author change each photo’s caption, but not the photos', () => {
		const ids = [upload(), upload()];
		const mid = memories.createMemory(memoryInput({ media: ids.map((id) => ({ id, caption: '' })) }), user);
		memories.updateMemory(mid, memoryInput({ media: [{ id: ids[1], caption: 'Second' }, { id: upload(), caption: 'sneaky' }] }), user);
		const m = memories.listMemories(user, { personId: ann }).find((x) => x.id === mid)!;
		expect(m.media.map((x) => [x.id, x.caption])).toEqual([
			[ids[0], ''],
			[ids[1], 'Second']
		]);
	});

	it('tags pets, and can be about only a pet', () => {
		const dog = pets.createPet(petInput({ name: 'Biscuit' }));
		expect(() => memories.createMemory(memoryInput({ kind: 'story', doc: null, people: [], pets: [] }), user)).toThrow(/who this memory is about/);
		const mid = memories.createMemory(memoryInput({ media: [{ id: upload(), caption: '' }], people: [], pets: [dog] }), user);
		const both = memories.createMemory(memoryInput({ media: [{ id: upload(), caption: '' }], people: [ann], pets: [dog] }), user);
		const list = memories.listMemories(user, { petId: dog });
		expect(list.map((m) => m.id).sort()).toEqual([mid, both].sort());
		expect(list.find((m) => m.id === mid)!.pets.map((p) => p.name)).toEqual(['Biscuit']);
		expect(() => memories.createMemory(memoryInput({ media: [{ id: upload(), caption: '' }], people: [], pets: [999999] }), user)).toThrow(/pets tagged/);

		// deleting the pet takes the memory that was only about it, and keeps the one also about Ann
		const files = memories.listMemories(user, { petId: dog }).find((m) => m.id === mid)!.media.map((x) => x.id);
		pets.deletePet(dog);
		memories.purgeUntaggedMemories();
		const left = memories.listMemories(user, { limit: 200 }).map((m) => m.id);
		expect(left).not.toContain(mid);
		expect(left).toContain(both);
		expect(media.getMedia(files[0])).toBeUndefined();
	});

	it('deletes every photo file with the memory', () => {
		const ids = [upload(), upload()];
		const mid = memories.createMemory(memoryInput({ media: ids.map((id) => ({ id, caption: '' })) }), user);
		expect(media.mediaInUse(ids[0])).toBe(true);
		memories.deleteMemory(mid, user);
		expect(ids.map((id) => media.getMedia(id))).toEqual([undefined, undefined]);
	});

	it('gives a pet a picture, and frees the old one', () => {
		const id = pets.createPet(petInput({ name: 'Pic' }));
		const a = upload();
		media.setProfilePhoto('pets', id, a, user.id);
		expect(pets.getPet(id)!.photo).toMatch(/^\/media\/test-/);
		const b = upload();
		media.setProfilePhoto('pets', id, b, user.id);
		expect(media.getMedia(a)).toBeUndefined();
		pets.deletePet(id);
		expect(media.getMedia(b)).toBeUndefined();
	});
});

describe('where a memory happened', () => {
	it('reads a place from the form, and saves, edits and lists it', () => {
		const fd = new FormData();
		for (const [k, v] of Object.entries({
			kind: 'story',
			body: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hay rides' }] }] }),
			people: String(ann),
			place_name: '  Grandma’s   farm ',
			place_address: '12 Mill Rd, Lancaster, PA 17602, USA',
			place_id: 'ChIJabc-123<script>',
			place_lat: '40.0379',
			place_lng: '-76.3055'
		}))
			fd.set(k, v);
		const input = memories.readMemoryInput(fd);
		expect(input.place).toEqual({ name: 'Grandma’s farm', address: '12 Mill Rd, Lancaster, PA 17602, USA', placeId: 'ChIJabc-123script', lat: 40.0379, lng: -76.3055 });
		const mid = memories.createMemory(input, user);
		const saved = () => memories.listMemories(user, { placed: true }).find((m) => m.id === mid)!;
		expect(saved().place.name).toBe('Grandma’s farm');
		expect(saved().place.lat).toBeCloseTo(40.0379);

		memories.updateMemory(mid, { ...input, place: NO_PLACE }, user);
		expect(memories.listMemories(user, { placed: true }).some((m) => m.id === mid)).toBe(false);
		expect(memories.listMemories(user, { personId: ann }).find((m) => m.id === mid)!.place).toEqual(NO_PLACE);
	});
});
