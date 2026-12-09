import { useEffect, useId, useRef, useState } from 'react';
import { fullName, lifespan, type PersonSummary } from './people-format.ts';
import { kindText, petLabel, petYears, type PetSummary } from './pets.ts';

/**
 * Type a name, pick a person. With `onpick` the choice is handed over and the box clears; without it the chosen
 * person's id goes into a hidden field called `name`, for an ordinary form post. With `onpickPet` pets are found
 * too (marked with a paw), for tagging memories.
 */
export default function PersonPicker({
	name = 'existing_id',
	label = 'Find existing person',
	placeholder = 'Start typing a name…',
	onpick,
	onpickPet
}: {
	name?: string;
	label?: string;
	placeholder?: string;
	onpick?: (p: PersonSummary) => void;
	onpickPet?: (p: PetSummary) => void;
}) {
	const [query, setQuery] = useState('');
	const [results, setResults] = useState<PersonSummary[]>([]);
	const [petResults, setPetResults] = useState<PetSummary[]>([]);
	const [chosen, setChosen] = useState<PersonSummary | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const uid = useId();
	useEffect(() => () => clearTimeout(timer.current), []);

	function onInput(value: string) {
		setQuery(value);
		clearTimeout(timer.current);
		setChosen(null);
		if (value.trim().length < 2) {
			setResults([]);
			setPetResults([]);
			return;
		}
		timer.current = setTimeout(async () => {
			const q = encodeURIComponent(value);
			const [people, pets] = await Promise.all([
				fetch(`/api/people?q=${q}`).then((r) => (r.ok ? r.json() : [])),
				onpickPet ? fetch(`/api/pets?q=${q}`).then((r) => (r.ok ? r.json() : [])) : []
			]);
			setResults(people);
			setPetResults(pets);
		}, 200);
	}

	function pickPet(p: PetSummary) {
		setResults([]);
		setPetResults([]);
		setQuery('');
		onpickPet?.(p);
	}

	function pick(p: PersonSummary) {
		setResults([]);
		setPetResults([]);
		if (onpick) {
			setQuery('');
			onpick(p);
			return;
		}
		setChosen(p);
		setQuery(fullName(p));
	}

	return (
		<div className="picker">
			{label && <label htmlFor={`picker-${uid}`}>{label}</label>}
			<input
				id={`picker-${uid}`}
				type="search"
				autoComplete="off"
				value={query}
				onChange={(e) => onInput(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Enter' && onpick) {
						e.preventDefault();
						if (results[0]) pick(results[0]);
						else if (petResults[0]) pickPet(petResults[0]);
					}
				}}
				placeholder={placeholder}
			/>
			<input type="hidden" name={name} value={chosen?.id ?? ''} />
			{results.length + petResults.length > 0 && (
				<ul>
					{results.map((p) => (
						<li key={p.id}>
							<button type="button" onClick={() => pick(p)}>
								{fullName(p)} <span className="muted">{lifespan(p)}</span>
							</button>
						</li>
					))}
					{petResults.map((p) => (
						<li key={`pet-${p.id}`}>
							<button type="button" onClick={() => pickPet(p)}>
								<span className="pawtag" aria-label="Pet">
									🐾
								</span>{' '}
								{petLabel(p)} <span className="muted">{[kindText(p), petYears(p)].filter(Boolean).join(' · ')}</span>
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
