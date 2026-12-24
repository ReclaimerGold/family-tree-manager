import { Fragment } from 'react';
import { Link, useSearchParams } from 'react-router';
import { scoped } from '#lib/css.ts';
import { formatDate } from '#lib/dates.ts';
import MemoryCard from '#lib/MemoryCard.tsx';
import MemoryComposer, { type MemoryKind } from '#lib/MemoryComposer.tsx';
import { fullName, initials, nameParts } from '#lib/people-format.ts';
import { isGone, kindText, ownerYears, petYears, rainbowText, speciesIcon, SPECIES } from '#lib/pets.ts';
import ProfilePhoto from '#lib/ProfilePhoto.tsx';
import { getUser } from '#lib/server/context.ts';
import { audit } from '#lib/server/db.ts';
import { requireAdmin, requireReader } from '#lib/server/guards.ts';
import { error, fail, redirect } from '#lib/server/http.ts';
import { setProfilePhoto } from '#lib/server/media.ts';
import { listMemories, purgeUntaggedMemories, withAuthorRelations } from '#lib/server/memories.ts';
import { UserError } from '#lib/server/people.ts';
import { deletePet, getPet, getPetSummaries, ownersOf } from '#lib/server/pets.ts';
import { useUser } from '#lib/user.ts';
import page from './people.$id.module.css';
import own from './pets.$id.module.css';
import type { Route } from './+types/pets.$id';

const c = scoped({ ...page, ...own });

function idParam(raw: string): number {
	const id = Number(raw);
	if (!Number.isInteger(id) || id < 1) error(404, 'Not found');
	return id;
}

export function loader({ params, context }: Route.LoaderArgs) {
	const user = requireReader(getUser(context));
	const id = idParam(params.id);
	const pet = getPet(id);
	if (!pet) error(404, 'Pet not found');
	const summary = getPetSummaries([id]).get(id)!;
	const owners = ownersOf(id);
	const ownerIds = new Set(owners.map((o) => o.personId));
	// "Max’s owner" for the people it belonged to; otherwise how the author is related to its (first) owner
	const memories = withAuthorRelations(listMemories(user, { petId: id, limit: 200 }), owners[0]?.person).map((m) => ({
		...m,
		authorRelation: m.author.personId != null && ownerIds.has(m.author.personId) ? `${pet.name}’s owner` : m.authorRelation
	}));
	return { pet, summary, owners, memories, mine: user.personId != null && ownerIds.has(user.personId) };
}

const num = (v: FormDataEntryValue | null) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 ? n : null;
};

/** The pet's picture, and deleting the pet. (Memories go to /memories; details to /pets/:id/edit.) */
export async function action({ request, params, context }: Route.ActionArgs) {
	const fd = await request.formData();
	const id = idParam(params.id);
	switch (fd.get('intent')) {
		/** Editors can set any pet's picture; members can for their own pets. */
		case 'setPhoto': {
			const user = requireReader(getUser(context));
			const ownsIt = user.personId != null && ownersOf(id).some((o) => o.personId === user.personId);
			if (!user.access.canEdit && !(ownsIt && user.access.canPost)) error(403, 'You can’t change this picture.');
			const mediaId = fd.get('remove') ? null : num(fd.get('media_id'));
			if (!fd.get('remove') && !mediaId) return fail(400, { photoError: 'Choose a picture first.' });
			try {
				setProfilePhoto('pets', id, mediaId, user.id);
			} catch (e) {
				if (e instanceof UserError) return fail(400, { photoError: e.message });
				throw e;
			}
			audit(user.id, mediaId ? 'set-pet-photo' : 'remove-pet-photo', `pet ${id}`);
			return { photoSaved: true };
		}
		case 'delete': {
			const user = requireAdmin(getUser(context));
			const pet = getPet(id);
			if (!pet) error(404, 'Pet not found');
			deletePet(id);
			purgeUntaggedMemories();
			audit(user.id, 'delete-pet', `pet ${id} ${pet.name}`);
			redirect(303, '/pets');
		}
	}
	error(400, 'Unknown action');
}

const SEX = { M: 'Male', F: 'Female', U: '' } as const;

export default function PetPage({ loaderData: data }: Route.ComponentProps) {
	const user = useUser();
	const [searchParams] = useSearchParams();
	const { pet, summary, owners } = data;
	const canEdit = !!user?.canEdit;
	const canPost = !!user?.canPost;
	const gone = isGone(pet);
	const me = user ? { given: user.given, surname: user.surname, photo: user.photo } : null;
	const startOpen: MemoryKind | null = searchParams.get('share') === 'photo' ? 'photo' : searchParams.get('share') ? 'story' : null;
	const counts = data.memories.reduce((cn, m) => ((cn[m.kind] += m.kind === 'photo' ? Math.max(1, m.media.length) : 1), cn), { story: 0, photo: 0, video: 0 });
	const mem = (k: 'story' | 'photo' | 'video', one: string, many: string) => counts[k] && `${counts[k]} ${counts[k] === 1 ? one : many}`;
	const speciesName = pet.species === 'other' ? pet.species_other || 'Other' : SPECIES.find((s) => s.value === pet.species)?.label.replace(/ \(.*\)$/, '');
	const facts: [string, string][] = [
		['Kind', [speciesName, pet.breed].filter(Boolean).join(' · ')],
		['Sex', SEX[pet.sex]],
		['Color & markings', pet.color],
		['Born', formatDate(pet.birth_date)],
		['Came home', formatDate(pet.home_date)],
		...(gone ? [['Crossed the Rainbow Bridge', formatDate(pet.death_date) || 'Date unknown'] as [string, string]] : [])
	];

	return (
		<>
			<title>{`${pet.name} · Family Tree Manager`}</title>

			<div className={c('profile')}>
				<header className={c('hero card')}>
					<ProfilePhoto
						person={{ id: pet.id, given: pet.name, surname: '', sex: 'U', photo: pet.photo }}
						canChange={canEdit || (canPost && data.mine)}
						dead={gone}
						pet={{ name: pet.name, icon: speciesIcon(pet.species), action: `/pets/${pet.id}` }}
					/>
					<div className={c('herobody')}>
						<p className={c('kicker')}>
							<span aria-hidden="true">{speciesIcon(pet.species)}</span> {kindText(pet)}
						</p>
						<h1>
							<strong>{pet.name}</strong>
						</h1>
						<p className={c('herometa')}>
							{[petYears(summary), owners.length ? `${gone ? 'Belonged to' : 'Belongs to'} ${listNames(owners.map((o) => firstName(o.person)))}` : '']
								.filter(Boolean)
								.join(' · ') || 'Dates unknown'}
						</p>
						{gone && (
							<p className={c('rainbow')}>
								<span aria-hidden="true">🌈</span> {rainbowText(pet, formatDate(pet.death_date))}
							</p>
						)}
					</div>
					<div className={c('heroactions')}>
						{canPost && (
							<Link className={c('btn primary')} to="?share=1#memories">
								Share a memory
							</Link>
						)}
						{canEdit && (
							<Link className={c('btn')} to={`/pets/${pet.id}/edit`}>
								Edit details
							</Link>
						)}
						<button type="button" className={c('btn')} onClick={() => window.print()}>
							Print
						</button>
					</div>
				</header>

				<aside className={c('side')}>
					<section className={c('card family')} aria-labelledby="owners-h">
						<div className={c('sechead')}>
							<h2 id="owners-h">{`${pet.name}’s people`}</h2>
							{canEdit && (
								<Link className={c('small noprint')} to={`/pets/${pet.id}/edit`}>
									Change
								</Link>
							)}
						</div>
						{owners.length ? (
							<div className={c('group')}>
								{owners.map((o) => (
									<Link key={o.personId} className={c('prow')} to={`/people/${o.personId}`}>
										<span className={c('avatar sm', `sex-${o.person.sex}`, { dead: !!o.person.deceased || o.person.death_year != null })} aria-hidden="true">
											{o.person.photo ? <img src={o.person.photo} alt="" /> : initials(nameParts(o.person))}
										</span>
										<span className={c('pbody')}>
											<span className={c('pname')}>{fullName(o.person)}</span>
											<span className={c('pmeta')}>{ownerYears(o) ? `With ${pet.name} ${ownerYears(o)}` : 'Owner'}</span>
										</span>
									</Link>
								))}
							</div>
						) : (
							<p className={c('muted empty')}>Nobody recorded yet.</p>
						)}
					</section>
				</aside>

				<div className={c('main')}>
					<section className={c('card about')} aria-labelledby="about-h">
						<h2 id="about-h">About</h2>
						<dl className={c('facts')}>
							{facts
								.filter(([, v]) => v)
								.map(([k, v]) => (
									<Fragment key={k}>
										<dt>{k}</dt>
										<dd>{v}</dd>
									</Fragment>
								))}
						</dl>
						{pet.bio ? (
							<div className={c('notes')}>{pet.bio}</div>
						) : (
							canEdit && (
								<p className={c('addmore')}>
									<Link to={`/pets/${pet.id}/edit`}>{`+ Add something about ${pet.name}: personality, tricks, favorite things`}</Link>
								</p>
							)
						)}
					</section>

					<section id="memories" className={c('memories')} aria-labelledby="mem-h">
						<div className={c('sechead')}>
							<h2 id="mem-h">Memories</h2>
							{data.memories.length > 0 && (
								<span className={c('muted')}>
									{[mem('story', 'story', 'stories'), mem('photo', 'photo', 'photos'), mem('video', 'video', 'videos')].filter(Boolean).join(' · ')}
								</span>
							)}
						</div>
						{canPost ? (
							<MemoryComposer key={startOpen ?? ''} about={summary} me={me} startOpen={startOpen} />
						) : user?.isMinor ? (
							<p className={c('muted')}>Members under 18 can read memories but not share them yet.</p>
						) : null}
						<div className={c('feed')}>
							{data.memories.length ? (
								data.memories.map((m) => <MemoryCard key={m.id} m={m} about={summary} me={me} />)
							) : (
								<p className={c('muted empty')}>
									{`No memories of ${pet.name} have been shared yet.`}
									{canPost && ' Stories, photos and videos all help bring the family to life.'}
								</p>
							)}
						</div>
					</section>
				</div>
			</div>
		</>
	);
}

const firstName = (p: { given: string; surname: string }) => nameParts(p).given.split(' ')[0] || fullName(p);
/** "Ann", "Ann and Bob", "Ann, Bob and Cy". */
function listNames(names: string[]): string {
	if (names.length <= 1) return names[0] ?? '';
	return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
