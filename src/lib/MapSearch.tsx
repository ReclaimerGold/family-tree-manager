import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { scoped } from './css.ts';
import styles from './MapSearch.module.css';
import { fullName, lifespan, type PersonSummary } from './people-format.ts';

const c = scoped(styles);

const norm = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N} ]/gu, ' ');

export default function MapSearch({
	people,
	hint,
	placeholder = 'Search the family…',
	onpick
}: {
	people: PersonSummary[];
	/** A few words shown next to each result, e.g. "your great-grandfather". */
	hint?: (id: number) => string;
	placeholder?: string;
	onpick: (p: PersonSummary) => void;
}) {
	const [q, setQ] = useState('');
	const [open, setOpen] = useState(false);
	const [active, setActive] = useState(0);
	const input = useRef<HTMLInputElement>(null);
	const uid = useId().replace(/[^a-zA-Z0-9]/g, '');

	// Built once per tree: every name word, plus birth/death years so "john 1862" works.
	const index = useMemo(
		() =>
			people.map((p) => {
				const name = norm(fullName(p));
				return { p, name, words: name.split(/\s+/).filter(Boolean), years: [p.birth_year, p.death_year].filter((y) => y != null).map(String) };
			}),
		[people]
	);

	const results = useMemo(() => {
		const terms = norm(q).split(/\s+/).filter(Boolean);
		if (!terms.length) return [];
		const scored: { p: PersonSummary; score: number }[] = [];
		for (const e of index) {
			let score = 0;
			let ok = true;
			for (const t of terms) {
				if (/^\d{3,4}$/.test(t)) {
					if (e.years.some((y) => y.startsWith(t))) score += 2;
					else ok = false;
				} else if (e.words.some((w) => w === t)) score += 3;
				else if (e.words.some((w) => w.startsWith(t))) score += 2;
				else if (t.length >= 3 && e.name.includes(t)) score += 1;
				else ok = false;
				if (!ok) break;
			}
			if (ok) scored.push({ p: e.p, score: score + (e.words[0]?.startsWith(terms[0]) ? 1 : 0) });
		}
		scored.sort((a, b) => b.score - a.score || (a.p.birth_year ?? 9999) - (b.p.birth_year ?? 9999));
		return scored.slice(0, 8).map((s) => s.p);
	}, [index, q]);

	// new results: back to the first one
	const [seen, setSeen] = useState(results);
	if (seen !== results) {
		setSeen(results);
		setActive(0);
	}

	function choose(p: PersonSummary) {
		onpick(p);
		setQ('');
		setOpen(false);
		input.current?.blur();
	}

	function onkeydown(e: KeyboardEvent<HTMLInputElement>) {
		if (e.key === 'ArrowDown') setActive(Math.min(results.length - 1, active + 1));
		else if (e.key === 'ArrowUp') setActive(Math.max(0, active - 1));
		else if (e.key === 'Enter' && results[active]) choose(results[active]);
		else if (e.key === 'Escape') {
			setQ('');
			input.current?.blur();
		} else return;
		e.preventDefault();
	}

	// "/" or Ctrl/⌘-K jumps to search from anywhere on the page.
	useEffect(() => {
		const onkey = (e: globalThis.KeyboardEvent) => {
			const typing = (e.target as Element)?.closest?.('input, textarea, select, [contenteditable="true"]');
			if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
				e.preventDefault();
				input.current?.focus();
			}
		};
		window.addEventListener('keydown', onkey);
		return () => window.removeEventListener('keydown', onkey);
	}, []);

	return (
		<div className={c('msearch')}>
			<svg className={c('icon')} viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
				<circle cx="7" cy="7" r="4.5" />
				<path d="m10.5 10.5 3.5 3.5" />
			</svg>
			<input
				ref={input}
				type="search"
				autoComplete="off"
				spellCheck="false"
				role="combobox"
				aria-expanded={open && results.length > 0}
				aria-controls={`ms-${uid}`}
				aria-activedescendant={open && results[active] ? `ms-${uid}-${results[active].id}` : undefined}
				aria-label="Search for a person"
				value={q}
				placeholder={placeholder}
				onFocus={() => setOpen(true)}
				onBlur={() => setTimeout(() => setOpen(false), 120)}
				onChange={(e) => {
					setQ(e.target.value);
					setOpen(true);
				}}
				onKeyDown={onkeydown}
			/>
			<kbd aria-hidden="true">/</kbd>
			{open && q.trim() && (
				<ul id={`ms-${uid}`} role="listbox">
					{results.length ? (
						results.map((p, i) => {
							const h = hint?.(p.id);
							return (
								<li key={p.id} id={`ms-${uid}-${p.id}`} role="option" aria-selected={i === active}>
									<button type="button" tabIndex={-1} className={c({ on: i === active }) || undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(p)}>
										<span className={c('dot', `sex-${p.sex}`)}></span>
										<span className={c('who')}>
											<strong>{fullName(p)}</strong> <span className={c('muted')}>{lifespan(p)}</span>
											{h && <span className={c('rel')}>{h}</span>}
										</span>
									</button>
								</li>
							);
						})
					) : (
						<li className={c('none muted')}>{`No one called “${q.trim()}”.`}</li>
					)}
				</ul>
			)}
		</div>
	);
}
