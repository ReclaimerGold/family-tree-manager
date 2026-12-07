<script lang="ts">
	/** The editable list of a person's life events (residences, military service, burial…) inside the person form. */
	import { untrack } from 'svelte';
	import DateField from './DateField.svelte';
	import { EVENT_CHOICES, EVENT_DETAIL_HINT, type LifeEvent } from './facts';

	let { events = [] }: { events?: LifeEvent[] } = $props();
	let n = 0;
	type RowState = LifeEvent & { k: number };
	let rows = $state<RowState[]>(untrack(() => events.map((e) => ({ ...e, k: n++ }))));
	const known = new Set(EVENT_CHOICES.map((c) => c.type));
	const QUICK = ['RESI', 'EDUC', 'OCCU', '_MILT', 'IMMI', 'BURI'];
	const labelOf = (t: string) => EVENT_CHOICES.find((c) => c.type === t)?.label ?? t;

	function add(type = 'RESI') {
		rows.push({ id: null, type, label: '', value: '', date: '', place: '', note: '', k: n++ });
		// focus the new row's first field once it's drawn
		queueMicrotask(() => document.querySelector<HTMLSelectElement>(`#ev-${rows.at(-1)!.k} select`)?.focus());
	}
</script>

<div class="events">
	{#each rows as r, i (r.k)}
		<div class="ev" id="ev-{r.k}">
			<input type="hidden" name="ev_id" value={r.id ?? ''} />
			<div class="evtop">
				<select name="ev_type" aria-label="Kind of event" bind:value={r.type}>
					{#if !known.has(r.type)}<option value={r.type}>{r.label || r.type}</option>{/if}
					{#each EVENT_CHOICES as c (c.type)}<option value={c.type}>{c.label}</option>{/each}
				</select>
				{#if r.type === 'EVEN' || r.type === 'FACT'}
					<input name="ev_label" type="text" placeholder="What was it? e.g. Family reunion" aria-label="Name of the event" bind:value={r.label} />
				{:else}
					<input type="hidden" name="ev_label" value={r.label} />
				{/if}
				<button type="button" class="link small rm" onclick={() => rows.splice(i, 1)} aria-label="Remove this {labelOf(r.type).toLowerCase()}">Remove</button>
			</div>
			<div class="evgrid">
				<DateField name="ev_date" value={r.date} label="When" />
				<div><label for="ev-place-{r.k}">Where</label><input id="ev-place-{r.k}" name="ev_place" type="text" bind:value={r.place} placeholder="Town, state or country" /></div>
				<div><label for="ev-val-{r.k}">Details</label><input id="ev-val-{r.k}" name="ev_value" type="text" bind:value={r.value} placeholder={EVENT_DETAIL_HINT[r.type] ?? ''} /></div>
				<div><label for="ev-note-{r.k}">Notes</label><input id="ev-note-{r.k}" name="ev_note" type="text" bind:value={r.note} /></div>
			</div>
		</div>
	{:else}
		<p class="muted none">No life events yet: where they lived, school, work, service, moving countries, burial…</p>
	{/each}
	<div class="adders">
		<span class="muted">Add:</span>
		{#each QUICK as t (t)}<button type="button" class="chipbtn" onclick={() => add(t)}>+ {labelOf(t)}</button>{/each}
		<button type="button" class="chipbtn" onclick={() => add('EVEN')}>+ Something else</button>
	</div>
</div>

<style>
	.events { display: grid; gap: .7rem; }
	.ev { border: 1px solid var(--line); border-radius: 12px; padding: .7rem .9rem .8rem; background: var(--field-color); }
	.evtop { display: flex; gap: .6rem; align-items: center; }
	.evtop select { width: auto; font-weight: 700; }
	.evtop input { flex: 1; }
	.rm { margin-left: auto; color: var(--danger); }
	.evgrid { display: grid; grid-template-columns: 1.3fr 1fr; gap: 0 .9rem; }
	.none { margin: 0; }
	.adders { display: flex; gap: .4rem; flex-wrap: wrap; align-items: center; }
	.adders .chipbtn { font-size: 90%; }
	@media (max-width: 600px) { .evgrid { grid-template-columns: 1fr; } }
</style>
