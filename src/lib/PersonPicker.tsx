import { useEffect, useId, useRef, useState } from 'react';
import { fullName, lifespan, type PersonSummary } from './people-format.ts';

/**
 * Type a name, pick a person. With `onpick` the choice is handed over and the box clears; without it the chosen
 * person's id goes into a hidden field called `name`, for an ordinary form post.
 */
export default function PersonPicker({
	name = 'existing_id',
	label = 'Find existing person',
	placeholder = 'Start typing a name…',
	onpick
}: {
	name?: string;
	label?: string;
	placeholder?: string;
	onpick?: (p: PersonSummary) => void;
}) {
	const [query, setQuery] = useState('');
	const [results, setResults] = useState<PersonSummary[]>([]);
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
			return;
		}
		timer.current = setTimeout(async () => {
			const res = await fetch(`/api/people?q=${encodeURIComponent(value)}`);
			setResults(res.ok ? await res.json() : []);
		}, 200);
	}

	function pick(p: PersonSummary) {
		setResults([]);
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
					}
				}}
				placeholder={placeholder}
			/>
			<input type="hidden" name={name} value={chosen?.id ?? ''} />
			{results.length > 0 && (
				<ul>
					{results.map((p) => (
						<li key={p.id}>
							<button type="button" onClick={() => pick(p)}>
								{fullName(p)} <span className="muted">{lifespan(p)}</span>
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
