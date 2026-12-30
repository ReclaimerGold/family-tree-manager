import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { scoped } from '#lib/css.ts';
import MemoryCard from '#lib/MemoryCard.tsx';
import PersonPicker from '#lib/PersonPicker.tsx';
import { PinIcon } from '#lib/PlaceField.tsx';
import PlacesMap, { type MapPin } from '#lib/PlacesMap.tsx';
import { fullName } from '#lib/people-format.ts';
import { petLabel } from '#lib/pets.ts';
import { addressLine, googleMapsUrl, hasPin, placeKey, type Place } from '#lib/places.ts';
import { useMapsKey, useUser } from '#lib/user.ts';
import { getUser } from '#lib/server/context.ts';
import { requireReader } from '#lib/server/guards.ts';
import { listMemories, withAuthorRelations } from '#lib/server/memories.ts';
import { getSummaries } from '#lib/server/people.ts';
import { getPetSummaries } from '#lib/server/pets.ts';
import type { Route } from './+types/places';
import styles from './places.module.css';

const c = scoped(styles);

/**
 *   /places             every memory that says where it happened, by place, on a map
 *   /places?p=KEY       the same, with one place open (KEY from placeKey)
 *   /places?person=ID   only memories about that person (or ?pet=ID)
 */
export function loader({ request, context }: Route.LoaderArgs) {
	const user = requireReader(getUser(context));
	const url = new URL(request.url);
	const id = (k: string) => {
		const n = Number(url.searchParams.get(k));
		return Number.isInteger(n) && n > 0 ? n : undefined;
	};
	const personId = id('person');
	const petId = personId ? undefined : id('pet');
	const person = personId ? (getSummaries([personId]).get(personId) ?? null) : null;
	const pet = petId ? (getPetSummaries([petId]).get(petId) ?? null) : null;
	const list = listMemories(user, { placed: true, personId: person?.id, petId: pet?.id, limit: 1000 });
	return { memories: withAuthorRelations(list, person ?? undefined), person, pet };
}

type Memory = Route.ComponentProps['loaderData']['memories'][number];
interface PlaceGroup {
	key: string;
	place: Place;
	memories: Memory[];
	cover: string | null;
}

/** Memories at the same spot, most memories first. The newest memory's name for a place is the one shown. */
function groupPlaces(memories: Memory[]): PlaceGroup[] {
	const groups = new Map<string, PlaceGroup>();
	for (const m of memories) {
		const key = placeKey(m.place);
		let g = groups.get(key);
		if (!g) groups.set(key, (g = { key, place: m.place, memories: [], cover: null }));
		g.memories.push(m);
		g.cover ??= m.media.find((x) => x.kind === 'image')?.url ?? null;
	}
	return [...groups.values()].sort((a, b) => b.memories.length - a.memories.length || a.place.name.localeCompare(b.place.name));
}

const count = (n: number) => (n === 1 ? '1 memory' : `${n} memories`);

export default function Places({ loaderData: data }: Route.ComponentProps) {
	const mapsKey = useMapsKey();
	const user = useUser();
	const [params, setParams] = useSearchParams();
	const places = useMemo(() => groupPlaces(data.memories), [data.memories]);
	const pins = useMemo(
		(): MapPin[] =>
			places.filter((g) => hasPin(g.place)).map((g) => ({ key: g.key, name: g.place.name, lat: g.place.lat!, lng: g.place.lng!, count: g.memories.length, cover: g.cover })),
		[places]
	);
	const selectedKey = params.get('p');
	const open = places.find((g) => g.key === selectedKey) ?? null;
	const who = data.person ? fullName(data.person) : data.pet ? petLabel(data.pet) : null;

	function go(next: Record<string, string | null>, replace = false) {
		const sp = new URLSearchParams(params);
		for (const [k, v] of Object.entries(next)) v == null ? sp.delete(k) : sp.set(k, v);
		setParams(sp, { replace, preventScrollReset: true });
	}

	return (
		<div className={c('page', { nomap: !mapsKey })}>
			<title>{`${who ? `Places · ${who}` : 'Places'} · Family Tree Manager`}</title>
			<aside className={c('side')}>
				{open ? (
					<>
						<button type="button" className={c('link back')} onClick={() => go({ p: null })}>
							{`← All places${who ? ` for ${who}` : ''}`}
						</button>
						<header className={c('phead')}>
							<span className={c('bigpin')}>
								<PinIcon size={22} />
							</span>
							<div>
								<h1>{open.place.name}</h1>
								{addressLine(open.place) && <p className={c('muted addr')}>{addressLine(open.place)}</p>}
								<p className={c('muted small')}>
									{count(open.memories.length)}
									{' · '}
									<a href={googleMapsUrl(open.place)} target="_blank" rel="noopener noreferrer">
										Open in Google Maps ↗
									</a>
								</p>
							</div>
						</header>
						<div className={c('feed')}>
							{open.memories.map((m) => (
								<MemoryCard key={m.id} m={m} showAbout />
							))}
						</div>
					</>
				) : (
					<>
						<h1>{who ? `Places in ${who}’s memories` : 'Places'}</h1>
						<p className={c('muted lead')}>
							{who ? (
								<>
									Where the memories of {who} happened.{' '}
									<Link to="/places" preventScrollReset>
										Show the whole family
									</Link>
								</>
							) : (
								'Where the family’s memories happened. Add a place when you share a memory.'
							)}
						</p>
						{!who && (
							<div className={c('filter')}>
								<PersonPicker
									label=""
									placeholder="Only someone’s places… start typing a name"
									onpick={(p) => go({ person: String(p.id), pet: null, p: null })}
									onpickPet={(p) => go({ pet: String(p.id), person: null, p: null })}
								/>
							</div>
						)}
						{places.length ? (
							<ul className={c('plist')}>
								{places.map((g) => (
									<li key={g.key}>
										<button type="button" onClick={() => go({ p: g.key })}>
											<span className={c('thumb')} aria-hidden="true">
												{g.cover ? <img src={g.cover} alt="" loading="lazy" /> : <PinIcon size={20} />}
											</span>
											<span className={c('ptext')}>
												<strong>{g.place.name}</strong>
												<small>{[addressLine(g.place), mapsKey && !hasPin(g.place) ? 'no pin on the map' : ''].filter(Boolean).join(' · ')}</small>
											</span>
											<span className={c('pcount')} title={count(g.memories.length)}>
												{g.memories.length}
											</span>
										</button>
									</li>
								))}
							</ul>
						) : (
							<div className={c('empty card')}>
								<p>
									<strong>{who ? `None of ${who}’s memories say where they happened yet.` : 'No memories have a place yet.'}</strong>
								</p>
								<p className={c('muted')}>
									When you share or edit a memory, fill in <em>Where was it?</em> and it will show up here
									{mapsKey ? ', on the map.' : '.'}
								</p>
							</div>
						)}
						{!mapsKey && user?.canAdmin && (
							<p className={c('muted small setup')}>
								To show these places on a map and search Google Maps when sharing, set <code>GOOGLE_MAPS_API_KEY</code> on the server (see the
								README).
							</p>
						)}
					</>
				)}
			</aside>
			{mapsKey && (
				<div className={c('mapside')}>
					<PlacesMap apiKey={mapsKey} pins={pins} selected={open?.key ?? null} onselect={(key) => go({ p: key })} />
				</div>
			)}
		</div>
	);
}
