// One person on paper: who they were, their family, their life and (optionally) the memories shared about them.
import { Fragment } from 'react';
import { scoped } from './css.ts';
import { formatDate } from './dates.ts';
import { ATTRIBUTES, heightText } from './facts.ts';
import { ageText, fullName, initials, lifespan, nameParts } from './people-format.ts';
import styles from './PrintProfile.module.css';
import type { Kinsman, PrintProfile as Profile, PrintRow } from './server/print.ts';

const c = scoped(styles);

function Who({ k }: { k: Kinsman }) {
	return (
		<li>
			<span className={c('dot', `sex-${k.person.sex}`)} aria-hidden="true"></span>
			<span className={c('kname')}>{fullName(k.person)}</span>
			<span className={c('kmeta')}>
				{k.word}
				{lifespan(k.person) && ` · ${lifespan(k.person)}`}
			</span>
		</li>
	);
}

export default function PrintProfile({ row, profile, memories = false }: { row: PrintRow; profile: Profile; memories?: boolean }) {
	const p = row;
	const n = nameParts(p);
	const dead = !!p.deceased || p.death_year != null;
	const age = ageText(p);
	const attrs = (g: string) => ATTRIBUTES.filter((a) => a.group === g && profile.attributes[a.key]);
	const value = (key: string) => (key === 'height' ? heightText(profile.attributes[key]) : profile.attributes[key]);
	const hasFamily = profile.parents.length + profile.partners.length + profile.siblings.length > 0;
	const moments = profile.moments.length > 1 || profile.moments.some((m) => m.kind !== 'birth') ? profile.moments : [];

	return (
		<div className={c('pp')}>
			<header className={c('pphead')}>
				<div className={c('pav', `sex-${p.sex}`, { dead })} aria-hidden="true">
					{p.photo ? <img src={p.photo} alt="" /> : initials(nameParts(p))}
				</div>
				<div className={c('ppname')}>
					<h2>
						{`${n.given} `}
						<strong>{[n.surname, n.suffix].filter(Boolean).join(' ')}</strong>
						{p.nickname && <span className={c('nick')}> “{p.nickname}”</span>}
					</h2>
					<p className={c('ppmeta')}>{[lifespan(p) || 'Dates unknown', age].filter(Boolean).join(' · ')}</p>
					{p.relation && <span className={c('rel', { self: p.relation === 'You' })}>{p.relation === 'You' ? 'This is you' : p.relation}</span>}
				</div>
			</header>

			<div className={c('ppcols', { single: !hasFamily })}>
				<section className={c('ppsec')}>
					<h3>Details</h3>
					<dl>
						<dt>Born</dt>
						<dd>
							{formatDate(p.birth_date) || 'Unknown'}
							{p.birth_place && <span className={c('m')}>{' · '}{p.birth_place}</span>}
						</dd>
						{dead && (
							<>
								<dt>Died</dt>
								<dd>
									{formatDate(p.death_date) || 'Date unknown'}
									{p.death_place && <span className={c('m')}>{' · '}{p.death_place}</span>}
								</dd>
								{profile.attributes.cause && (
									<>
										<dt>Cause</dt>
										<dd>{profile.attributes.cause}</dd>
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
						{[...attrs('appearance'), ...attrs('background')].map((a) => (
							<Fact key={a.key} label={a.label} value={value(a.key)} />
						))}
					</dl>
				</section>

				{hasFamily && (
					<section className={c('ppsec')}>
						<h3>Family</h3>
						{profile.parents.length > 0 && (
							<>
								<h4>Parents</h4>
								{profile.parents.map((g, i) => (
									<Fragment key={i}>
										<ul className={c('kin')}>
											{g.people.map((k) => (
												<Who key={k.person.id} k={k} />
											))}
										</ul>
										{g.note && <p className={c('note')}>{g.note}</p>}
									</Fragment>
								))}
							</>
						)}
						{profile.partners.length > 0 && (
							<>
								<h4>{profile.partners.some((f) => f.children.length) ? 'Partners & children' : profile.partners.length > 1 ? 'Partners' : 'Partner'}</h4>
								{profile.partners.map((f, i) => (
									<Fragment key={i}>
										<ul className={c('kin')}>
											{f.partner ? <Who k={f.partner} /> : f.children.length > 0 && <li className={c('note')}>Other parent not recorded</li>}
										</ul>
										{f.children.length > 0 && (
											<ul className={c('kin kids')}>
												{f.children.map((k) => (
													<Who key={k.person.id} k={k} />
												))}
											</ul>
										)}
									</Fragment>
								))}
							</>
						)}
						{profile.siblings.length > 0 && (
							<>
								<h4>Siblings</h4>
								<ul className={c('kin')}>
									{profile.siblings.map((k) => (
										<Who key={k.person.id} k={k} />
									))}
								</ul>
							</>
						)}
					</section>
				)}
			</div>

			{profile.pets.length > 0 && (
				<section className={c('ppsec')}>
					<h3>Pets</h3>
					<ul className={c('pets')}>
						{profile.pets.map((pet, i) => (
							<li key={i}>
								<span className={c('petav')} aria-hidden="true">
									{pet.photo ? <img src={pet.photo} alt="" /> : pet.icon}
								</span>
								<span>
									<span className={c('kname')}>{pet.name}</span> <span className={c('kmeta')}>{pet.meta}</span>
								</span>
							</li>
						))}
					</ul>
				</section>
			)}

			{p.notes && (
				<section className={c('ppsec')}>
					<h3>Notes</h3>
					<div className={c('pre notes')}>{p.notes}</div>
				</section>
			)}

			{moments.length > 0 && (
				<section className={c('ppsec')}>
					<h3>Life</h3>
					<ol className={c('life')}>
						{moments.map((m, i) => (
							<li key={i} className={c(m.kind)}>
								<span className={c('when')}>{formatDate(m.date) || '—'}</span>
								<span className={c('what')}>
									<strong>{m.label}</strong>
									{m.other && ` ${m.other.name}`}
									{m.place && <span className={c('m')}>{' · '}{m.place}</span>}
									{m.detail && (
										<>
											<br />
											<span className={c('m pre')}>{m.detail}</span>
										</>
									)}
								</span>
							</li>
						))}
					</ol>
				</section>
			)}

			{memories && profile.memories.length > 0 && (
				<section className={c('ppsec')}>
					<h3>Memories</h3>
					{profile.memories.map((m) => (
						<article key={m.id} className={c('mem', { hasalbum: m.media.length > 1 })}>
							{m.title && <h5>{m.title}</h5>}
							<p className={c('mby')}>
								{[m.when, m.where, `Shared by ${m.author}${m.authorRelation ? ` (${m.authorRelation})` : ''}`, m.pets.length ? `with ${m.pets.join(', ')}` : '']
									.filter(Boolean)
									.join(' · ')}
							</p>
							{m.media.length > 1 ? (
								<div className={c('album')}>
									{m.media.map((x, i) => (
										<figure key={i}>
											<img src={x.url} alt={x.caption || `Photo ${i + 1}`} />
											{x.caption && <figcaption>{x.caption}</figcaption>}
										</figure>
									))}
								</div>
							) : m.media[0]?.kind === 'image' ? (
								<img className={c('mimg')} src={m.media[0].url} alt={m.caption || m.title || 'Photo'} />
							) : m.media[0]?.kind === 'video' ? (
								<p className={c('m')}>A video, which can be watched in the family tree online.</p>
							) : null}
							{m.kind === 'story' && m.html && <div className={c('prose')} dangerouslySetInnerHTML={{ __html: m.html }} />}
							{m.caption && m.kind !== 'story' && <p className={c('caption')}>{m.caption}</p>}
						</article>
					))}
				</section>
			)}
		</div>
	);
}

/** One more fact in the details list. */
function Fact({ label, value }: { label: string; value: string }) {
	return (
		<>
			<dt>{label}</dt>
			<dd className={c('pre')}>{value}</dd>
		</>
	);
}
