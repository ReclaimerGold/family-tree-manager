/**
 * One way to enter every date on the site: "On / About / Before / After / Between / From", then day, month and
 * year as separate boxes. The form gets the standard text ("14 JUL 1995", "ABT 1850", "BET 1850 AND 1860") in a
 * hidden field. A stored date we can't read is kept as it was until someone re-enters it.
 *
 * `value` is only read when the field first appears; give it a new `key` to start again from another value.
 */
import { Fragment, useId, useState } from 'react';
import { scoped } from './css.ts';
import styles from './DateField.module.css';
import {
	MONTHS,
	MONTH_NAMES,
	QUALIFIER_LABELS,
	ambiguousChoices,
	composeDate,
	dateParts,
	dateProblem,
	formatDate,
	partsProblem,
	type DatePiece,
	type Qualifier
} from './dates.ts';

const c = scoped(styles);
const EMPTY: DatePiece = { d: '', m: '', y: '' };

export default function DateField({
	name,
	value = '',
	label = '',
	id: idProp,
	hint = ''
}: {
	name: string;
	value?: string | null;
	label?: string;
	id?: string;
	hint?: string;
}) {
	const autoId = useId();
	const id = idProp ?? `d${autoId.replace(/[^a-zA-Z0-9]/g, '')}`;
	const [init] = useState(() => {
		const start = (value ?? '').trim();
		return { start, parsed: dateParts(start) };
	});
	const [q, setQ] = useState<Qualifier>(init.parsed?.q ?? '');
	const [a, setA] = useState<DatePiece>(init.parsed?.a ?? EMPTY);
	const [b, setB] = useState<DatePiece>(init.parsed?.b ?? EMPTY);
	/** An old value we couldn't read; kept (and sent back unchanged) until the boxes are used. */
	const [legacy, setLegacy] = useState<string | null>(init.parsed ? null : init.start);
	const [touched, setTouched] = useState(false);

	const two = q === 'BET' || q === 'FROM';
	const composed = legacy ?? composeDate({ q, a, b });
	const problem = legacy ? null : partsProblem({ q, a, b });
	const choices = legacy ? ambiguousChoices(legacy) : [];

	function edited() {
		setLegacy(null);
		setTouched(true);
	}
	function use(text: string) {
		const p = dateParts(text);
		if (!p) return;
		setQ(p.q);
		setA(p.a);
		setB(p.b);
		edited();
	}
	function clear() {
		setQ('');
		setA(EMPTY);
		setB(EMPTY);
		edited();
	}

	const pieceInputs = (p: DatePiece, set: (p: DatePiece) => void, which: string) => (
		<>
			<input
				className={c('dd')}
				type="text"
				inputMode="numeric"
				placeholder="Day"
				aria-label={`${which} day`}
				value={p.d}
				onChange={(e) => {
					set({ ...p, d: e.target.value.replace(/\D/g, '').slice(0, 2) });
					edited();
				}}
			/>
			<select
				className={c('mm')}
				aria-label={`${which} month`}
				value={p.m}
				onChange={(e) => {
					set({ ...p, m: e.target.value });
					edited();
				}}
			>
				<option value="">Month</option>
				{MONTHS.map((m, i) => (
					<option key={m} value={m}>
						{MONTH_NAMES[i]}
					</option>
				))}
			</select>
			<input
				className={c('yy')}
				type="text"
				inputMode="numeric"
				placeholder="Year"
				aria-label={`${which} year`}
				value={p.y}
				onChange={(e) => {
					set({ ...p, y: e.target.value.replace(/\D/g, '').slice(0, 4) });
					edited();
				}}
			/>
		</>
	);

	return (
		<div className={c('datefield')}>
			{label && (
				<span className={c('dlabel')} id={`${id}-l`}>
					{label}
				</span>
			)}
			<div className={c('drow')} role="group" aria-labelledby={label ? `${id}-l` : undefined} aria-label={label ? undefined : 'Date'}>
				<select
					className={c('qq')}
					aria-label="Exact or approximate"
					value={q}
					onChange={(e) => {
						setQ(e.target.value as Qualifier);
						edited();
					}}
				>
					{Object.entries(QUALIFIER_LABELS).map(([k, l]) => (
						<option key={k} value={k}>
							{l}
						</option>
					))}
				</select>
				{pieceInputs(a, setA, two ? 'First' : 'Date')}
			</div>
			{two && (
				<div className={c('drow second')}>
					<span className={c('and')}>{q === 'BET' ? 'and' : 'to'}</span>
					{pieceInputs(b, setB, 'Second')}
				</div>
			)}
			<input type="hidden" name={name} value={composed} />

			{legacy ? (
				<div className={c('dnote warn')} role="status">
					{dateProblem(legacy, new Date(8.64e15)) ?? `Kept as “${legacy}”`}. It’s kept as it is until you enter it again above.
					{choices.length > 0 && (
						<span className={c('pick')}>
							{' '}Did you mean{' '}
							{choices.map((ch, i) => (
								<Fragment key={ch}>
									{i > 0 && ' or '}
									<button type="button" className={c('link')} onClick={() => use(ch)}>
										{formatDate(ch)}
									</button>
								</Fragment>
							))}
							?
						</span>
					)}{' '}
					<button type="button" className={c('link')} onClick={clear}>
						Clear it
					</button>
				</div>
			) : problem && touched ? (
				<div className={c('dnote warn')} role="alert">
					{problem}
				</div>
			) : composed ? (
				<div className={c('dnote')}>{formatDate(composed)}</div>
			) : hint ? (
				<div className={c('dnote')}>{hint}</div>
			) : null}
		</div>
	);
}
