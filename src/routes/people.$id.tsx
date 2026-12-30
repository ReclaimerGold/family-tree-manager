import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useFetcher, useSearchParams } from 'react-router';
import { STATUS_CHOICES, asStatus, hasMarriage, partnerWord, type CoupleStatus } from '#lib/couples.ts';
import { scoped } from '#lib/css.ts';
import { formatDate } from '#lib/dates.ts';
import { ATTRIBUTES, heightText } from '#lib/facts.ts';
import { relate } from '#lib/kinship.ts';
import { LINK_CHOICES, asLink, childWord, parentWord, type Link as LinkType } from '#lib/links.ts';
import MemoryCard from '#lib/MemoryCard.tsx';
import MemoryComposer, { type MemoryKind } from '#lib/MemoryComposer.tsx';
import { ageText, fullName, initials, lifespan, nameParts, type PersonSummary } from '#lib/people-format.ts';
import { isGone, kindText, ownerYears, petLabel, petYears, speciesIcon } from '#lib/pets.ts';
import ProfilePhoto from '#lib/ProfilePhoto.tsx';
import RelativeForm from '#lib/RelativeForm.tsx';
import { getUser } from '#lib/server/context.ts';
import { audit, getDb } from '#lib/server/db.ts';
import { factsOf } from '#lib/server/facts.ts';
import { requireAdmin, requireEditor, requireReader } from '#lib/server/guards.ts';
import { error, fail, redirect } from '#lib/server/http.ts';
import { setPersonPhoto } from '#lib/server/media.ts';
import { placeKey } from '#lib/places.ts';
import { listMemories, purgeUntaggedMemories, withAuthorRelations } from '#lib/server/memories.ts';
import {
	UserError,
	addChild,
	addParent,
	addSpouse,
	createPerson,
	deletePerson,
	getPerson,
	getSummaries,
	parentFamilies,
	partnerFamilies,
	readPersonInput,
	removeChildLink,
	removePartner,
	setChildLink,
	setCoupleStatus
} from '#lib/server/people.ts';
import { petsOf } from '#lib/server/pets.ts';
import { kinContext, relationsTo } from '#lib/server/relations.ts';
import { lifeOf } from '#lib/server/timeline.ts';
import { useUser } from '#lib/user.ts';
import styles from './people.$id.module.css';
import type { Route } from './+types/people.$id';

const c = scoped(styles);

function idParam(raw: string): number {
	const id = Number(raw);
	if (!Number.isInteger(id) || id < 1) error(404, 'Not found');
	return id;
}

export function loader({ params, context }: Route.LoaderArgs) {
	const user = requireReader(getUser(context));
	const id = idParam(params.id);
	const person = getPerson(id);
	if (!person) error(404, 'Person not found');
	const summary = getSummaries([id]).get(id)!;
	const parents = parentFamilies(id);
	const ctx = kinContext();
	// brothers and sisters from every family this person is a child of, each named once ("half-brother", "stepsister")
	const sibIds = [...new Set(parents.flatMap((f) => f.children.map((ch) => ch.id)).filter((ch) => ch !== id))];
	const sibPeople = getSummaries(sibIds);
	const siblings = sibIds
		.map((sid) => {
			const r = relate(ctx.kin, id, sid, ctx.sexOf);
			return { person: sibPeople.get(sid)!, word: r && r.kind !== 'distant' ? r.term.replace('{own} ', '') : 'sibling' };
		})
		.filter((x) => x.person)
		.sort((a, b) => (a.person.birth_year ?? 9999) - (b.person.birth_year ?? 9999));
	return {
		person,
		summary,
		viewerRelation: user.personId && user.personId !== id ? (relationsTo(user.personId, [id], ctx)[id] ?? '') : user.personId === id ? 'You' : '',
		siblings,
		attributes: factsOf(id).attributes,
		parentFamilies: parents,
		partnerFamilies: partnerFamilies(id),
		life: lifeOf(id),
		pets: petsOf(id),
		memories: withAuthorRelations(listMemories(user, { personId: id, limit: 200 }), summary)
	};
}

const num = (v: FormDataEntryValue | null) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 ? n : null;
};

/** Use the picked existing person, or create a new one from the inline fields. */
function resolveRelative(fd: FormData): number {
	const existing = num(fd.get('existing_id'));
	if (existing) return existing;
	return createPerson(readPersonInput(fd));
}

/**
 * Everything the page's own forms post. (Sharing, editing and deleting memories go to /memories.)
 */
export async function action({ request, params, context }: Route.ActionArgs) {
	const fd = await request.formData();
	switch (fd.get('intent')) {
		/** Set or remove the profile picture. Editors can do this for anyone; every member can for themselves. */
		case 'setPhoto': {
			const user = requireReader(getUser(context));
			const id = idParam(params.id);
			if (!user.access.canEdit && !(user.personId === id && user.access.canPost)) error(403, 'You can’t change this picture.');
			const mediaId = fd.get('remove') ? null : num(fd.get('media_id'));
			if (!fd.get('remove') && !mediaId) return fail(400, { photoError: 'Choose a picture first.' });
			try {
				setPersonPhoto(id, mediaId, user.id);
			} catch (e) {
				if (e instanceof UserError) return fail(400, { photoError: e.message });
				throw e;
			}
			audit(user.id, mediaId ? 'set-photo' : 'remove-photo', `person ${id}`);
			return { photoSaved: true };
		}

		case 'addRelative': {
			const user = requireEditor(getUser(context));
			const id = idParam(params.id);
			const kind = String(fd.get('kind'));
			try {
				getDb().transaction(() => {
					const otherId = resolveRelative(fd);
					const link = asLink(fd.get('link'));
					if (kind === 'parent') addParent(id, otherId, link, num(fd.get('partner_of')), asStatus(fd.get('status')));
					else if (kind === 'spouse')
						addSpouse(id, otherId, String(fd.get('marriage_date') ?? ''), String(fd.get('marriage_place') ?? ''), asStatus(fd.get('status')));
					else if (kind === 'child') {
						if (link === 'step' && !num(fd.get('other_parent_id'))) throw new UserError('Choose which of your partners this is the child of.');
						addChild(id, otherId, num(fd.get('other_parent_id')), link);
					} else throw new UserError('Unknown relationship type.');
				})();
			} catch (e) {
				if (e instanceof UserError) return fail(400, { kind, error: e.message });
				throw e;
			}
			audit(user.id, `add-${kind}`, `person ${id}`);
			return { kind, success: true };
		}

		case 'setLink': {
			const user = requireEditor(getUser(context));
			const fam = num(fd.get('family_id'));
			const child = num(fd.get('child_id'));
			const parent = num(fd.get('parent_id'));
			if (!fam || !child || !parent) return fail(400, { error: 'Invalid request.' });
			const link = asLink(fd.get('link'));
			try {
				setChildLink(fam, child, parent, link);
			} catch (e) {
				if (e instanceof UserError) return fail(400, { error: e.message });
				throw e;
			}
			audit(user.id, 'set-link', `family ${fam}: ${child} is ${link} child of ${parent} (from person ${params.id})`);
			return null;
		}

		case 'setStatus': {
			const user = requireEditor(getUser(context));
			const fam = num(fd.get('family_id'));
			if (!fam) return fail(400, { error: 'Invalid request.' });
			const status = asStatus(fd.get('status'));
			try {
				setCoupleStatus(fam, status);
			} catch (e) {
				if (e instanceof UserError) return fail(400, { error: e.message });
				throw e;
			}
			audit(user.id, 'set-couple-status', `family ${fam}: ${status} (from person ${params.id})`);
			return null;
		}

		case 'removeChild': {
			const user = requireEditor(getUser(context));
			const fam = num(fd.get('family_id'));
			const child = num(fd.get('person_id'));
			if (!fam || !child) return fail(400, { error: 'Invalid request.' });
			removeChildLink(fam, child);
			audit(user.id, 'remove-child-link', `family ${fam} child ${child} (from person ${params.id})`);
			return null;
		}

		case 'removePartner': {
			const user = requireEditor(getUser(context));
			const fam = num(fd.get('family_id'));
			const who = num(fd.get('person_id'));
			if (!fam || !who) return fail(400, { error: 'Invalid request.' });
			removePartner(fam, who);
			audit(user.id, 'remove-partner-link', `family ${fam} person ${who} (from person ${params.id})`);
			return null;
		}

		case 'delete': {
			const user = requireAdmin(getUser(context));
			const id = idParam(params.id);
			const p = getPerson(id);
			if (!p) error(404, 'Person not found');
			deletePerson(id);
			purgeUntaggedMemories();
			audit(user.id, 'delete-person', `${id} ${p.given} ${p.surname}`);
			redirect(303, '/people');
		}
	}
	error(400, 'Unknown action');
}

const PARENT_OPTION: Record<LinkType, string> = { birth: 'Birth parent', adopted: 'Adoptive parent', step: 'Step-parent', foster: 'Foster parent', guardian: 'Guardian' };
const CHILD_OPTION: Record<LinkType, string> = { birth: 'Birth child', adopted: 'Adopted', step: 'Stepchild', foster: 'Foster child', guardian: 'Ward' };
/** A note under a parents' card when they aren't (or are no longer) married. */
const PARENTS_NOTE: Record<CoupleStatus, string> = { married: '', unknown: '', partners: 'Partners, not married', engaged: 'Engaged', separated: 'Separated', divorced: 'Divorced', former: 'No longer together' };
const firstName = (x: { given: string; surname: string }) => nameParts(x).given.split(' ')[0] || fullName(x);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const baseName = (f: string) => f.split(/[\\/]/).pop() ?? f;

/**
 * One of the small family-editing forms (change a link, a couple's status, remove someone). Each has its own
 * fetcher; a problem is handed up so the Family card can show it, as the page's `form.error` was.
 */
function FamForm({ intent, className, onResult, children }: { intent: string; className?: string; onResult: (error: string) => void; children: ReactNode }) {
	const f = useFetcher<{ error?: string } | null>();
	const sent = useRef(false);
	useEffect(() => {
		if (f.state !== 'idle') {
			if (!sent.current) onResult('');
			sent.current = true;
			return;
		}
		if (!sent.current) return;
		sent.current = false;
		onResult(f.data?.error ?? '');
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [f.state, f.data]);
	return (
		<f.Form method="post" className={className}>
			<input type="hidden" name="intent" value={intent} />
			{children}
		</f.Form>
	);
}

export default function Person({ loaderData: data }: Route.ComponentProps) {
	const user = useUser();
	const [searchParams] = useSearchParams();
	const p = data.person;
	const canEdit = user?.canEdit;
	const canPost = user?.canPost;
	// Relationship editing is tucked away so the page reads cleanly; editors switch it on.
	const [editing, setEditing] = useState(false);
	const [famError, setFamError] = useState('');
	const age = ageText({ ...data.summary, birth_iso: p.birth_iso, death_iso: p.death_iso, birth_place: null, occupation: null });
	const dead = !!p.deceased || p.death_year != null;
	const hasFamily = data.parentFamilies.length > 0 || data.partnerFamilies.length > 0 || data.siblings.length > 0;
	type Fam = (typeof data.parentFamilies)[number];
	const otherPartner = (f: Fam) => (f.partner1_id === p.id ? f.partner2 : f.partner1);
	// editors can set anyone's picture; everyone can set their own
	const canPhoto = !!canEdit || (!!canPost && user?.personId === p.id);
	const me = user ? { given: user.given, surname: user.surname, photo: user.photo } : null;
	const n = nameParts(p);
	// "?share=1" (from the map) opens the composer straight away.
	const startOpen: MemoryKind | null = searchParams.get('share') === 'photo' ? 'photo' : searchParams.get('share') ? 'story' : null;
	const placeCount = new Set(data.memories.filter((m) => m.place.name).map((m) => placeKey(m.place))).size;
	const counts = data.memories.reduce((cn, m) => ((cn[m.kind] += m.kind === 'photo' ? Math.max(1, m.media.length) : 1), cn), { story: 0, photo: 0, video: 0 });
	/** How the child is related to partner 1 or 2 of a family. */
	const linkIn = (f: Fam, child: number, slot: 0 | 1): LinkType => f.rels[child]?.[slot] ?? 'birth';
	const parentsNow = data.parentFamilies
		.flatMap((f) => [f.partner1, f.partner2])
		.filter((x, i, all): x is NonNullable<typeof x> => !!x && all.findIndex((y) => y?.id === x.id) === i);
	const [allMoments, setAllMoments] = useState(false);
	const attrsIn = (g: string) => ATTRIBUTES.filter((a) => a.group === g && data.attributes[a.key]);
	const attrValue = (key: string) => (key === 'height' ? heightText(data.attributes[key]) : data.attributes[key]);
	const mem = (k: 'story' | 'photo' | 'video', one: string, many: string) => counts[k] && `${counts[k]} ${counts[k] === 1 ? one : many}`;
	const moments = allMoments ? data.life.moments : data.life.moments.slice(0, 12);

	const linkEditor = (familyId: number, childId: number, parentId: number, current: LinkType, labels: Record<LinkType, string>, aria: string) => (
		<FamForm intent="setLink" className={c('linkform')} onResult={setFamError}>
			<input type="hidden" name="family_id" value={familyId} />
			<input type="hidden" name="child_id" value={childId} />
			<input type="hidden" name="parent_id" value={parentId} />
			<select name="link" aria-label={aria} defaultValue={current} key={current} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
				{LINK_CHOICES.map((ch) => (
					<option key={ch.value} value={ch.value}>
						{labels[ch.value]}
					</option>
				))}
			</select>
		</FamForm>
	);

	const removeForm = (intent: 'removePartner' | 'removeChild', familyId: number, personId: number, title: string) => (
		<FamForm intent={intent} onResult={setFamError}>
			<input type="hidden" name="family_id" value={familyId} />
			<input type="hidden" name="person_id" value={personId} />
			<button className={c('link small danger-link')} title={title}>
				Remove
			</button>
		</FamForm>
	);

	const prow = (person: PersonSummary, word: string, tag = '') => (
		<Link className={c('prow')} to={`/people/${person.id}`}>
			<span className={c('avatar sm', `sex-${person.sex}`, { dead: !!person.deceased || person.death_year != null })} aria-hidden="true">
				{person.photo ? <img src={person.photo} alt="" /> : initials(nameParts(person))}
			</span>
			<span className={c('pbody')}>
				<span className={c('pname')}>{fullName(person)}</span>
				<span className={c('pmeta')}>
					{cap(word)}
					{lifespan(person) && ` · ${lifespan(person)}`}
				</span>
			</span>
			{tag && <span className={c('ptag')}>{tag}</span>}
		</Link>
	);

	return (
		<>
			<title>{`${fullName(p)} · Family Tree Manager`}</title>

			<div className={c('profile')}>
				<header className={c('hero card')}>
					<ProfilePhoto person={data.summary} canChange={canPhoto} dead={dead} />
					<div className={c('herobody')}>
						<h1>
							{n.given} <strong>{[n.surname, n.suffix].filter(Boolean).join(' ')}</strong>
							{p.nickname && <span className={c('nick')}> “{p.nickname}”</span>}
						</h1>
						<p className={c('herometa')}>{[lifespan(data.summary) || 'Dates unknown', age, p.birth_place].filter(Boolean).join(' · ')}</p>
						{data.viewerRelation && (
							<span className={c('relpill', { self: data.viewerRelation === 'You' })}>{data.viewerRelation === 'You' ? 'This is you' : data.viewerRelation}</span>
						)}
					</div>
					<div className={c('heroactions')}>
						<Link className={c('btn primary')} to={`/?at=${p.id}`}>
							Show on the tree
						</Link>
						{canPost && (
							<Link className={c('btn')} to="?share=1#memories">
								Share a memory
							</Link>
						)}
						{canEdit && (
							<Link className={c('btn')} to={`/people/${p.id}/edit`}>
								Edit details
							</Link>
						)}
						<Link className={c('btn')} to={`/print?person=${p.id}&scope=person`}>
							Print
						</Link>
					</div>
				</header>

				<aside className={c('side')}>
					<section className={c('card family')} aria-labelledby="fam-h">
						<div className={c('sechead')}>
							<h2 id="fam-h">Family</h2>
							{canEdit && (
								<button className={c('small', { primary: editing })} aria-pressed={editing} onClick={() => setEditing(!editing)}>
									{editing ? 'Done' : 'Edit family'}
								</button>
							)}
						</div>
						{famError && (
							<div className={c('error')} role="alert">
								{famError}
							</div>
						)}

						{(data.parentFamilies.length > 0 || editing) && (
							<>
								<h3>Parents</h3>
								{data.parentFamilies.map((f) => (
									<div key={f.id} className={c('group')}>
										{[f.partner1, f.partner2].map((parent, i) => {
											if (!parent) return null;
											const l = linkIn(f, p.id, i as 0 | 1);
											return (
												<Fragment key={i}>
													{prow(parent, parentWord(l, parent.sex))}
													{editing && (
														<div className={c('editrow')}>
															{linkEditor(f.id, p.id, parent.id, l, PARENT_OPTION, `How is ${firstName(parent)} related to ${firstName(p)}?`)}
															{removeForm('removePartner', f.id, parent.id, `Remove ${firstName(parent)} as a parent`)}
														</div>
													)}
												</Fragment>
											);
										})}
										{f.partner1 && f.partner2 && PARENTS_NOTE[f.status] && (
											<p className={c('groupnote')}>
												{firstName(f.partner1)} and {firstName(f.partner2)}: {PARENTS_NOTE[f.status].toLowerCase()}
											</p>
										)}
									</div>
								))}
								{editing && <RelativeForm kind="parent" label="Add a parent" parents={parentsNow} />}
							</>
						)}

						{(data.partnerFamilies.length > 0 || editing) && (
							<>
								<h3>
									{data.partnerFamilies.some((f) => f.children.length) ? 'Partners & children' : data.partnerFamilies.length > 1 ? 'Partners' : 'Partner'}
								</h3>
								{data.partnerFamilies.map((f) => {
									const partner = otherPartner(f);
									return (
										<div key={f.id} className={c('group')}>
											{partner ? (
												<>
													{prow(
														partner,
														partnerWord(f.status, partner.sex) + (hasMarriage(f.status) && f.marriage_date ? `, married ${formatDate(f.marriage_date)}` : '')
													)}
													{editing && (
														<div className={c('editrow')}>
															<FamForm intent="setStatus" className={c('linkform')} onResult={setFamError}>
																<input type="hidden" name="family_id" value={f.id} />
																<select
																	name="status"
																	aria-label={`What are ${firstName(p)} and ${firstName(partner)} to each other?`}
																	defaultValue={f.status}
																	key={f.status}
																	onChange={(e) => e.currentTarget.form?.requestSubmit()}
																>
																	{STATUS_CHOICES.map((ch) => (
																		<option key={ch.value} value={ch.value}>
																			{ch.label}
																		</option>
																	))}
																</select>
															</FamForm>
															{removeForm('removePartner', f.id, partner.id, `Remove ${firstName(partner)} as a partner`)}
														</div>
													)}
												</>
											) : (
												f.children.length > 0 && <p className={c('groupnote')}>Other parent not recorded</p>
											)}
											{f.children.length > 0 && (
												<div className={c('kids')}>
													{f.children.map((ch) => {
														const l = linkIn(f, ch.id, f.partner1_id === p.id ? 0 : 1);
														return (
															<Fragment key={ch.id}>
																{prow(ch, childWord(l, ch.sex))}
																{editing && (
																	<div className={c('editrow')}>
																		{linkEditor(f.id, ch.id, p.id, l, CHILD_OPTION, `How is ${firstName(ch)} related to ${firstName(p)}?`)}
																		{removeForm('removeChild', f.id, ch.id, `Remove ${firstName(ch)} as a child`)}
																	</div>
																)}
															</Fragment>
														);
													})}
												</div>
											)}
										</div>
									);
								})}
								{editing && (
									<>
										<RelativeForm kind="spouse" label="Add a partner" />
										<RelativeForm kind="child" label="Add a child" partners={data.partnerFamilies.map(otherPartner).filter((x) => !!x)} />
									</>
								)}
							</>
						)}

						{data.siblings.length > 0 && (
							<>
								<h3>Siblings</h3>
								<div className={c('group')}>
									{data.siblings.map((s) => (
										<Fragment key={s.person.id}>
											{prow(s.person, s.word)}
										</Fragment>
									))}
								</div>
							</>
						)}

						{!hasFamily && !editing && (
							<p className={c('muted empty')}>
								No family recorded yet.
								{canEdit && (
									<>
										{' '}
										<button className={c('link')} onClick={() => setEditing(true)}>
											Add parents, partners or children
										</button>
									</>
								)}
							</p>
						)}
					</section>

					{(data.pets.length > 0 || canEdit) && (
						<section className={c('card family petcard')} aria-labelledby="pets-h">
							<div className={c('sechead')}>
								<h2 id="pets-h">Pets</h2>
								{canEdit && data.pets.length > 0 && (
									<Link className={c('small noprint')} to={`/pets/new?owner=${p.id}`}>
										+ Add a pet
									</Link>
								)}
							</div>
							{data.pets.length > 0 ? (
								<div className={c('group')}>
									{data.pets.map((pet) => (
										<Link key={pet.id} className={c('prow')} to={`/pets/${pet.id}`}>
											<span className={c('avatar sm pet', { dead: isGone(pet) })} aria-hidden="true">
												{pet.photo ? <img src={pet.photo} alt="" /> : speciesIcon(pet.species)}
											</span>
											<span className={c('pbody')}>
												<span className={c('pname')}>{petLabel(pet)}</span>
												<span className={c('pmeta')}>{[kindText(pet), ownerYears(pet) || petYears(pet)].filter(Boolean).join(' · ')}</span>
											</span>
										</Link>
									))}
								</div>
							) : (
								<p className={c('muted empty')}>
									{`No pets recorded for ${firstName(p)} yet. `}
									<Link to={`/pets/new?owner=${p.id}`}>Add one</Link>
								</p>
							)}
						</section>
					)}
				</aside>

				<div className={c('main')}>
					<section className={c('card about')} aria-labelledby="about-h">
						<h2 id="about-h">About</h2>
						<dl className={c('facts')}>
							<dt>Born</dt>
							<dd>
								{formatDate(p.birth_date) || 'Unknown'}
								{p.birth_place && <span className={c('muted')}> · {p.birth_place}</span>}
							</dd>
							{dead && (
								<>
									<dt>Died</dt>
									<dd>
										{formatDate(p.death_date) || 'Date unknown'}
										{p.death_place && <span className={c('muted')}> · {p.death_place}</span>}
									</dd>
									{data.attributes.cause && (
										<>
											<dt>Cause</dt>
											<dd>{data.attributes.cause}</dd>
										</>
									)}
								</>
							)}
							{p.occupation && (
								<>
									<dt>Occupation</dt>
									<dd>{p.occupation}</dd>
								</>
							)}
							{p.nickname && (
								<>
									<dt>Known as</dt>
									<dd>{p.nickname}</dd>
								</>
							)}
						</dl>
						{(
							[
								['appearance', 'Appearance'],
								['background', 'Background']
							] as const
						).map(
							([g, title]) =>
								attrsIn(g).length > 0 && (
									<Fragment key={g}>
										<h3 className={c('subhead')}>{title}</h3>
										<dl className={c('facts')}>
											{attrsIn(g).map((a) => (
												<Fragment key={a.key}>
													<dt>{a.label}</dt>
													<dd className={c('pre')}>{attrValue(a.key)}</dd>
												</Fragment>
											))}
										</dl>
									</Fragment>
								)
						)}
						{canEdit && !Object.values(data.attributes).some(Boolean) && (
							<p className={c('addmore')}>
								<Link to={`/people/${p.id}/edit?more=1`}>+ Add appearance, background or life events</Link>
							</p>
						)}
						{p.notes && <div className={c('notes')}>{p.notes}</div>}
					</section>

					{(data.life.moments.length > 1 || data.life.moments.some((m) => m.kind !== 'birth')) && (
						<section className={c('card')} aria-labelledby="life-h">
							<h2 id="life-h">Life</h2>
							<ol className={c('timeline')}>
								{moments.map((m, i) => (
									<li key={i} className={c('moment', m.kind)}>
										<span className={c('when')}>{formatDate(m.date) || '—'}</span>
										<span className={c('what')}>
											<strong>{m.label}</strong>
											{m.other && (
												<>
													{' '}
													<Link to={`/people/${m.other.id}`}>{m.other.name}</Link>
												</>
											)}{' '}
											{m.place && <span className={c('muted')}> · {m.place}</span>}{' '}
											{m.detail && (
												<>
													<br />
													<span className={c('detail')}>{m.detail}</span>
												</>
											)}
										</span>
									</li>
								))}
							</ol>
							{data.life.moments.length > 12 && (
								<button className={c('link small')} onClick={() => setAllMoments(!allMoments)}>
									{allMoments ? 'Show less' : `Show all ${data.life.moments.length}`}
								</button>
							)}
						</section>
					)}

					{data.life.photos.length > 0 && (
						<section className={c('card')} aria-labelledby="photos-h">
							<h2 id="photos-h">Photos named in the original file</h2>
							<p className={c('muted')}>
								The family tree file mentions {data.life.photos.length === 1 ? 'this photo' : `these ${data.life.photos.length} photos`}, but files don’t carry the
								pictures themselves.
								{canPost && (
									<>
										{' '}
										If you have {data.life.photos.length === 1 ? 'it' : 'any of them'},{' '}
										<Link to="?share=photo#memories">share {data.life.photos.length === 1 ? 'it' : 'them'} as a memory</Link>.
									</>
								)}
							</p>
							<ul className={c('plain')}>
								{data.life.photos.map((ph, i) => (
									<li key={i}>
										📷 {ph.title || baseName(ph.file)}
										{ph.title && <span className={c('muted')}> · {baseName(ph.file)}</span>}
									</li>
								))}
							</ul>
						</section>
					)}

					<section id="memories" className={c('memories')} aria-labelledby="mem-h">
						<div className={c('sechead')}>
							<h2 id="mem-h">Memories</h2>
							{data.memories.length > 0 && (
								<span className={c('muted')}>
									{[mem('story', 'story', 'stories'), mem('photo', 'photo', 'photos'), mem('video', 'video', 'videos')].filter(Boolean).join(' · ')}
								</span>
							)}
							{placeCount > 0 && (
								<Link className={c('placeslink')} to={`/places?person=${data.summary.id}`}>
									{placeCount === 1 ? '1 place' : `${placeCount} places`} on the map
								</Link>
							)}
						</div>
						{canPost ? (
							<MemoryComposer key={startOpen ?? ''} about={data.summary} me={me} startOpen={startOpen} />
						) : user?.isMinor ? (
							<p className={c('muted')}>Members under 18 can read memories but not share them yet.</p>
						) : null}
						<div className={c('feed')}>
							{data.memories.length ? (
								data.memories.map((m) => <MemoryCard key={m.id} m={m} about={data.summary} me={me} />)
							) : (
								<p className={c('muted empty')}>
									No memories of {firstName(p)} have been shared yet.
									{canPost && ' Stories, photos and videos all help bring the tree to life.'}
								</p>
							)}
						</div>
					</section>
				</div>
			</div>
		</>
	);
}
