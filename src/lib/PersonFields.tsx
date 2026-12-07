import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { Person } from '#lib/server/people.ts';
import { scoped } from './css.ts';
import DateField from './DateField.tsx';
import { ATTRIBUTES, heightCm, type AttrDef, type PersonFacts } from './facts.ts';
import LifeEvents from './LifeEvents.tsx';
import styles from './PersonFields.module.css';

const c = scoped(styles);
const SEXES = [
	['M', 'Male'],
	['F', 'Female'],
	['U', 'Unknown']
] as const;
const group = (g: AttrDef['group']) => ATTRIBUTES.filter((a) => a.group === g);

/** The fields of the person form (add and edit). Values are read when it first appears. */
export default function PersonFields({ p, facts }: { p?: Partial<Person>; facts?: PersonFacts }) {
	const [searchParams] = useSearchParams();
	const [attrs] = useState(() => facts?.attributes ?? {});
	// Death details stay folded away for living people; ticking "This person has died" or having a date opens them.
	const [deceased, setDeceased] = useState(() => !!(p?.deceased || p?.death_date || p?.death_place || facts?.attributes.cause));
	// Details are folded away unless something is filled in, so the form stays short for a quick edit.
	const [moreOpen, setMoreOpen] = useState(() => Object.values(attrs).some(Boolean) || !!facts?.events.length || searchParams.has('more'));

	// height: feet and inches, or centimetres
	const [h] = useState(() => {
		const h0 = attrs.height ?? '';
		const cm0 = heightCm(h0);
		const metric = /cm/i.test(h0);
		return {
			metric,
			ft: cm0 != null && !metric ? String(Math.floor(Math.round(cm0 / 2.54) / 12)) : '',
			inch: cm0 != null && !metric ? String(Math.round(cm0 / 2.54) % 12) : '',
			cm: cm0 != null && metric ? String(cm0) : ''
		};
	});
	const [metric, setMetric] = useState(h.metric);
	const [ft, setFt] = useState(h.ft);
	const [inch, setInch] = useState(h.inch);
	const [cm, setCm] = useState(h.cm);
	const height = metric ? (cm ? `${cm} cm` : '') : ft ? `${ft} ft${inch ? ` ${inch} in` : ''}` : '';
	function switchUnits() {
		const now = heightCm(height);
		setMetric(!metric);
		if (now == null) return;
		if (!metric) setCm(String(now));
		else {
			const i = Math.round(now / 2.54);
			setFt(String(Math.floor(i / 12)));
			setInch(String(i % 12));
		}
	}

	const attrField = (a: AttrDef) => (
		<div key={a.key} className={c({ wide: a.kind === 'long' })}>
			<label htmlFor={`attr-${a.key}`}>{a.label}</label>
			{a.kind === 'height' ? (
				<>
					<div className={c('height')}>
						{metric ? (
							<>
								<input id={`attr-${a.key}`} type="text" inputMode="numeric" value={cm} onChange={(e) => setCm(e.target.value)} placeholder="cm" aria-label="Height in centimetres" />
								<span className={c('unit')}>cm</span>
							</>
						) : (
							<>
								<input id={`attr-${a.key}`} type="text" inputMode="numeric" value={ft} onChange={(e) => setFt(e.target.value)} placeholder="ft" aria-label="Height, feet" />
								<span className={c('unit')}>ft</span>
								<input type="text" inputMode="numeric" value={inch} onChange={(e) => setInch(e.target.value)} placeholder="in" aria-label="Height, inches" />
								<span className={c('unit')}>in</span>
							</>
						)}
						<button type="button" className={c('link small')} onClick={switchUnits}>
							{metric ? 'Use feet' : 'Use cm'}
						</button>
					</div>
					<input type="hidden" name="attr_height" value={height} />
				</>
			) : a.kind === 'long' ? (
				<textarea id={`attr-${a.key}`} name={`attr_${a.key}`} rows={2} placeholder={a.placeholder ?? ''} defaultValue={attrs[a.key] ?? ''} />
			) : (
				<>
					<input
						id={`attr-${a.key}`}
						name={`attr_${a.key}`}
						type="text"
						defaultValue={attrs[a.key] ?? ''}
						placeholder={a.placeholder ?? ''}
						list={a.suggestions ? `sugg-${a.key}` : undefined}
						autoComplete="off"
					/>
					{a.suggestions && (
						<datalist id={`sugg-${a.key}`}>
							{a.suggestions.map((s) => (
								<option key={s} value={s}></option>
							))}
						</datalist>
					)}
				</>
			)}
		</div>
	);

	return (
		<>
			<input type="hidden" name="facts" value="1" />

			<fieldset className={c('fs')}>
				<legend>Name</legend>
				<div className={c('fgrid names')}>
					<div>
						<label htmlFor="given">First &amp; middle names</label>
						<input id="given" name="given" type="text" defaultValue={p?.given ?? ''} autoComplete="off" />
					</div>
					<div>
						<label htmlFor="surname">Last name</label>
						<input id="surname" name="surname" type="text" defaultValue={p?.surname ?? ''} autoComplete="off" />
						<p className={c('hint')}>At birth, for women who married</p>
					</div>
					<div>
						<label htmlFor="suffix">Suffix</label>
						<input id="suffix" name="suffix" type="text" defaultValue={p?.suffix ?? ''} placeholder="Jr., III" />
					</div>
					<div>
						<label htmlFor="nickname">Known as</label>
						<input id="nickname" name="nickname" type="text" defaultValue={p?.nickname ?? ''} placeholder="Nickname" />
					</div>
				</div>
				<span className={c('label')} id="sex-l">
					Sex
				</span>
				<div className={c('seg')} role="radiogroup" aria-labelledby="sex-l">
					{SEXES.map(([v, label]) => (
						<label key={v} className={c('segopt', `sex-${v}`)}>
							<input type="radio" name="sex" value={v} defaultChecked={(p?.sex ?? 'U') === v} /> <span>{label}</span>
						</label>
					))}
				</div>
			</fieldset>

			<fieldset className={c('fs')}>
				<legend>Birth</legend>
				<div className={c('fgrid two')}>
					<DateField name="birth_date" value={p?.birth_date} label="Date" hint="Any part you know: just a year is fine" />
					<div>
						<label htmlFor="birth_place">Place</label>
						<input id="birth_place" name="birth_place" type="text" defaultValue={p?.birth_place ?? ''} placeholder="Town, state or country" />
					</div>
				</div>
			</fieldset>

			<fieldset className={c('fs')}>
				<legend>Death</legend>
				<label className={c('check')}>
					<input type="checkbox" name="deceased" checked={deceased} onChange={(e) => setDeceased(e.target.checked)} /> This person has died
				</label>
				{deceased ? (
					<>
						<div className={c('fgrid two')}>
							<DateField name="death_date" value={p?.death_date} label="Date" hint="Leave empty if unknown" />
							<div>
								<label htmlFor="death_place">Place</label>
								<input id="death_place" name="death_place" type="text" defaultValue={p?.death_place ?? ''} />
							</div>
						</div>
						<div className={c('fgrid')}>{group('death').map(attrField)}</div>
					</>
				) : (
					group('death').map((a) => <input key={a.key} type="hidden" name={`attr_${a.key}`} value="" />)
				)}
			</fieldset>

			<fieldset className={c('fs')}>
				<legend>Work &amp; notes</legend>
				<label htmlFor="occupation">Occupation</label>
				<input id="occupation" name="occupation" type="text" defaultValue={p?.occupation ?? ''} placeholder="Main line of work" />
				<label htmlFor="notes">Notes</label>
				<textarea id="notes" name="notes" placeholder="Anything worth knowing: stories, sources, where they lived…" defaultValue={p?.notes ?? ''} />
			</fieldset>

			<details className={c('more')} open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
				<summary>
					<span className={c('sumtitle')}>Appearance, background &amp; life events</span>
					<span className={c('muted')}>Hair and eye color, height, religion, languages, where they lived, school, service…</span>
				</summary>

				<fieldset className={c('fs')}>
					<legend>Appearance</legend>
					<div className={c('fgrid attrs')}>{group('appearance').map(attrField)}</div>
				</fieldset>

				<fieldset className={c('fs')}>
					<legend>Background</legend>
					<div className={c('fgrid attrs')}>{group('background').map(attrField)}</div>
				</fieldset>

				<fieldset className={c('fs')}>
					<legend>Life events</legend>
					<LifeEvents events={facts?.events ?? []} />
				</fieldset>
			</details>
		</>
	);
}
