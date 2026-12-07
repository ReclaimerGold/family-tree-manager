/** The editable list of a person's life events (residences, military service, burial…) inside the person form. */
import { useEffect, useRef, useState } from 'react';
import { scoped } from './css.ts';
import DateField from './DateField.tsx';
import { EVENT_CHOICES, EVENT_DETAIL_HINT, type LifeEvent } from './facts.ts';
import styles from './LifeEvents.module.css';

const c = scoped(styles);
type RowState = LifeEvent & { k: number };
const known = new Set(EVENT_CHOICES.map((ch) => ch.type));
const QUICK = ['RESI', 'EDUC', 'OCCU', '_MILT', 'IMMI', 'BURI'];
const labelOf = (t: string) => EVENT_CHOICES.find((ch) => ch.type === t)?.label ?? t;

export default function LifeEvents({ events = [] }: { events?: LifeEvent[] }) {
	const n = useRef(0);
	const [rows, setRows] = useState<RowState[]>(() => events.map((e) => ({ ...e, k: n.current++ })));
	// focus the new row's first field once it's drawn
	const [focusK, setFocusK] = useState<number | null>(null);
	useEffect(() => {
		if (focusK == null) return;
		document.querySelector<HTMLSelectElement>(`#ev-${focusK} select`)?.focus();
		setFocusK(null);
	}, [focusK]);

	function add(type = 'RESI') {
		const k = n.current++;
		setRows((rs) => [...rs, { id: null, type, label: '', value: '', date: '', place: '', note: '', k }]);
		setFocusK(k);
	}
	const change = (k: number, patch: Partial<LifeEvent>) => setRows((rs) => rs.map((r) => (r.k === k ? { ...r, ...patch } : r)));

	return (
		<div className={c('events')}>
			{rows.length ? (
				rows.map((r) => (
					<div className={c('ev')} id={`ev-${r.k}`} key={r.k}>
						<input type="hidden" name="ev_id" value={r.id ?? ''} />
						<div className={c('evtop')}>
							<select name="ev_type" aria-label="Kind of event" value={r.type} onChange={(e) => change(r.k, { type: e.target.value })}>
								{!known.has(r.type) && <option value={r.type}>{r.label || r.type}</option>}
								{EVENT_CHOICES.map((ch) => (
									<option key={ch.type} value={ch.type}>
										{ch.label}
									</option>
								))}
							</select>
							{r.type === 'EVEN' || r.type === 'FACT' ? (
								<input
									name="ev_label"
									type="text"
									placeholder="What was it? e.g. Family reunion"
									aria-label="Name of the event"
									value={r.label}
									onChange={(e) => change(r.k, { label: e.target.value })}
								/>
							) : (
								<input type="hidden" name="ev_label" value={r.label} />
							)}
							<button
								type="button"
								className={c('link small rm')}
								onClick={() => setRows((rs) => rs.filter((x) => x.k !== r.k))}
								aria-label={`Remove this ${labelOf(r.type).toLowerCase()}`}
							>
								Remove
							</button>
						</div>
						<div className={c('evgrid')}>
							<DateField name="ev_date" value={r.date} label="When" />
							<div>
								<label htmlFor={`ev-place-${r.k}`}>Where</label>
								<input
									id={`ev-place-${r.k}`}
									name="ev_place"
									type="text"
									value={r.place}
									onChange={(e) => change(r.k, { place: e.target.value })}
									placeholder="Town, state or country"
								/>
							</div>
							<div>
								<label htmlFor={`ev-val-${r.k}`}>Details</label>
								<input
									id={`ev-val-${r.k}`}
									name="ev_value"
									type="text"
									value={r.value}
									onChange={(e) => change(r.k, { value: e.target.value })}
									placeholder={EVENT_DETAIL_HINT[r.type] ?? ''}
								/>
							</div>
							<div>
								<label htmlFor={`ev-note-${r.k}`}>Notes</label>
								<input id={`ev-note-${r.k}`} name="ev_note" type="text" value={r.note} onChange={(e) => change(r.k, { note: e.target.value })} />
							</div>
						</div>
					</div>
				))
			) : (
				<p className={c('muted none')}>No life events yet: where they lived, school, work, service, moving countries, burial…</p>
			)}
			<div className={c('adders')}>
				<span className={c('muted')}>Add:</span>
				{QUICK.map((t) => (
					<button key={t} type="button" className={c('chipbtn')} onClick={() => add(t)}>
						+ {labelOf(t)}
					</button>
				))}
				<button type="button" className={c('chipbtn')} onClick={() => add('EVEN')}>
					+ Something else
				</button>
			</div>
		</div>
	);
}
