import { useState } from 'react';
import type { Pet } from '#lib/server/pets.ts';
import { scoped } from './css.ts';
import DateField from './DateField.tsx';
import { fullName, initials, lifespan, type PersonSummary } from './people-format.ts';
import PersonPicker from './PersonPicker.tsx';
import { MAX_OWNERS, SPECIES, type Species } from './pets.ts';
import styles from './PetFields.module.css';

const c = scoped(styles);
const SEXES = [
	['M', 'Male'],
	['F', 'Female'],
	['U', 'Not sure']
] as const;

export interface OwnerRow {
	person: PersonSummary;
	from: number | null;
	to: number | null;
}

/** The fields of the pet form (add and edit). Values are read when it first appears. */
export default function PetFields({ p, owners: startOwners = [] }: { p?: Partial<Pet>; owners?: OwnerRow[] }) {
	const [species, setSpecies] = useState<Species>(p?.species ?? 'dog');
	const [gone, setGone] = useState(() => !!(p?.deceased || p?.death_date));
	const [owners, setOwners] = useState(() => startOwners.map((o) => ({ person: o.person, from: o.from == null ? '' : String(o.from), to: o.to == null ? '' : String(o.to) })));
	const setOwner = (id: number, patch: Partial<{ from: string; to: string }>) => setOwners((os) => os.map((o) => (o.person.id === id ? { ...o, ...patch } : o)));

	return (
		<>
			<fieldset className={c('fs')}>
				<legend>Who they are</legend>
				<div className={c('fgrid two')}>
					<div>
						<label htmlFor="pet-name">Name</label>
						<input id="pet-name" name="name" type="text" required maxLength={100} defaultValue={p?.name ?? ''} autoComplete="off" />
					</div>
					<div>
						<label htmlFor="pet-breed">Breed or type</label>
						<input id="pet-breed" name="breed" type="text" maxLength={100} defaultValue={p?.breed ?? ''} placeholder="Golden Retriever, tabby, Appaloosa…" />
					</div>
				</div>

				<span className={c('label')} id="species-l">
					Kind of animal
				</span>
				<div className={c('species')} role="radiogroup" aria-labelledby="species-l">
					{SPECIES.map((s) => (
						<label key={s.value} className={c('chip')}>
							<input type="radio" name="species" value={s.value} checked={species === s.value} onChange={() => setSpecies(s.value)} />
							<span>
								<span className={c('icon')} aria-hidden="true">
									{s.icon}
								</span>
								{s.value === 'small' ? 'Small pet' : s.label}
							</span>
						</label>
					))}
				</div>
				{species === 'small' && <p className={c('hint')}>Hamsters, guinea pigs, gerbils, mice, ferrets…</p>}
				{species === 'other' && (
					<div className={c('other')}>
						<label htmlFor="pet-other">What kind of animal?</label>
						<input id="pet-other" name="species_other" type="text" maxLength={60} defaultValue={p?.species_other ?? ''} placeholder="Pot-bellied pig, tortoise, llama…" />
					</div>
				)}

				<div className={c('fgrid two')}>
					<div>
						<span className={c('label')} id="petsex-l">
							Sex
						</span>
						<div className={c('seg')} role="radiogroup" aria-labelledby="petsex-l">
							{SEXES.map(([v, label]) => (
								<label key={v} className={c('segopt')}>
									<input type="radio" name="sex" value={v} defaultChecked={(p?.sex ?? 'U') === v} /> <span>{label}</span>
								</label>
							))}
						</div>
					</div>
					<div>
						<label htmlFor="pet-color">Color &amp; markings</label>
						<input id="pet-color" name="color" type="text" maxLength={200} defaultValue={p?.color ?? ''} placeholder="Black with a white chest" />
					</div>
				</div>
			</fieldset>

			<fieldset className={c('fs')}>
				<legend>Whose pet</legend>
				<p className={c('hint top')}>
					Everyone they belonged to. Add the years if you know them, e.g. Grandpa 1990–1998, then Aunt Sue from 1998.
				</p>
				{owners.length > 0 && (
					<ul className={c('owners')}>
						{owners.map((o) => (
							<li key={o.person.id} className={c('owner')}>
								<input type="hidden" name="owner" value={o.person.id} />
								<span className={c('who')}>
									<span className={c('face', `sex-${o.person.sex}`)} aria-hidden="true">
										{o.person.photo ? <img src={o.person.photo} alt="" /> : initials(o.person)}
									</span>
									<span className={c('wname')}>
										{fullName(o.person)}
										{lifespan(o.person) && <small>{lifespan(o.person)}</small>}
									</span>
								</span>
								<span className={c('years')}>
									<input
										type="text"
										inputMode="numeric"
										maxLength={4}
										name={`owner_from_${o.person.id}`}
										value={o.from}
										onChange={(e) => setOwner(o.person.id, { from: e.target.value.replace(/\D/g, '') })}
										placeholder="from"
										aria-label={`${fullName(o.person)}: from year (optional)`}
									/>
									<span aria-hidden="true">–</span>
									<input
										type="text"
										inputMode="numeric"
										maxLength={4}
										name={`owner_to_${o.person.id}`}
										value={o.to}
										onChange={(e) => setOwner(o.person.id, { to: e.target.value.replace(/\D/g, '') })}
										placeholder="until"
										aria-label={`${fullName(o.person)}: until year (optional)`}
									/>
								</span>
								<button
									type="button"
									className={c('link small danger-link')}
									onClick={() => setOwners((os) => os.filter((x) => x.person.id !== o.person.id))}
									aria-label={`Remove ${fullName(o.person)}`}
								>
									Remove
								</button>
							</li>
						))}
					</ul>
				)}
				{owners.length < MAX_OWNERS && (
					<div className={c('addowner')}>
						<PersonPicker
							name="_owner"
							label=""
							placeholder={owners.length ? '+ Add another person' : 'Whose pet? Start typing a name…'}
							onpick={(person) => setOwners((os) => (os.some((o) => o.person.id === person.id) ? os : [...os, { person, from: '', to: '' }]))}
						/>
					</div>
				)}
			</fieldset>

			<fieldset className={c('fs')}>
				<legend>Life</legend>
				<div className={c('fgrid two')}>
					<DateField name="birth_date" value={p?.birth_date} label="Born" hint="Any part you know: just a year is fine" />
					<DateField name="home_date" value={p?.home_date} label="Came home" hint="Their “gotcha day”" />
				</div>
				<label className={c('check')}>
					<input type="checkbox" name="deceased" checked={gone} onChange={(e) => setGone(e.target.checked)} /> Has crossed the Rainbow Bridge 🌈
				</label>
				{gone && (
					<div className={c('fgrid two')}>
						<DateField name="death_date" value={p?.death_date} label="Passed away" hint="Leave empty if unknown" />
					</div>
				)}
			</fieldset>

			<fieldset className={c('fs')}>
				<legend>About them</legend>
				<label htmlFor="pet-bio" className={c('sr')}>
					About them
				</label>
				<textarea
					id="pet-bio"
					name="bio"
					rows={5}
					maxLength={20000}
					defaultValue={p?.bio ?? ''}
					placeholder="Their personality, favorite toys and treats, tricks they knew, the trouble they got into…"
				/>
			</fieldset>
		</>
	);
}
