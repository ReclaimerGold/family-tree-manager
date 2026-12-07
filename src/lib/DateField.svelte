<script lang="ts">
	/**
	 * One way to enter every date on the site: "On / About / Before / After / Between / From", then day, month and
	 * year as separate boxes. The form gets the standard text ("14 JUL 1995", "ABT 1850", "BET 1850 AND 1860") in a
	 * hidden field. A stored date we can't read is kept as it was until someone re-enters it.
	 */
	import { untrack } from 'svelte';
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
	} from './dates';

	let {
		name,
		value = '',
		label = '',
		id = `d${Math.random().toString(36).slice(2, 8)}`,
		hint = ''
	}: { name: string; value?: string | null; label?: string; id?: string; hint?: string } = $props();

	const start = untrack(() => (value ?? '').trim());
	const parsed = dateParts(start);
	let q = $state<Qualifier>(parsed?.q ?? '');
	let a = $state<DatePiece>(parsed?.a ?? { d: '', m: '', y: '' });
	let b = $state<DatePiece>(parsed?.b ?? { d: '', m: '', y: '' });
	/** An old value we couldn't read; kept (and sent back unchanged) until the boxes are used. */
	let legacy = $state<string | null>(parsed ? null : start);
	let touched = $state(false);

	const two = $derived(q === 'BET' || q === 'FROM');
	const composed = $derived(legacy ?? composeDate({ q, a, b }));
	const problem = $derived(legacy ? null : partsProblem({ q, a, b }));
	const choices = $derived(legacy ? ambiguousChoices(legacy) : []);

	function edited() {
		legacy = null;
		touched = true;
	}
	function use(text: string) {
		const p = dateParts(text);
		if (!p) return;
		q = p.q;
		a = p.a;
		b = p.b;
		edited();
	}
	function clear() {
		q = '';
		a = { d: '', m: '', y: '' };
		b = { d: '', m: '', y: '' };
		edited();
	}
</script>

{#snippet pieceInputs(p: DatePiece, which: string)}
	<input class="dd" type="text" inputmode="numeric" placeholder="Day" aria-label="{which} day" bind:value={p.d} oninput={() => { p.d = p.d.replace(/\D/g, '').slice(0, 2); edited(); }} />
	<select class="mm" aria-label="{which} month" bind:value={p.m} onchange={edited}>
		<option value="">Month</option>
		{#each MONTHS as m, i (m)}<option value={m}>{MONTH_NAMES[i]}</option>{/each}
	</select>
	<input class="yy" type="text" inputmode="numeric" placeholder="Year" aria-label="{which} year" bind:value={p.y} oninput={() => { p.y = p.y.replace(/\D/g, '').slice(0, 4); edited(); }} />
{/snippet}

<div class="datefield">
	{#if label}<span class="dlabel" id="{id}-l">{label}</span>{/if}
	<div class="drow" role="group" aria-labelledby={label ? `${id}-l` : undefined} aria-label={label ? undefined : 'Date'}>
		<select class="qq" aria-label="Exact or approximate" bind:value={q} onchange={edited}>
			{#each Object.entries(QUALIFIER_LABELS) as [k, l] (k)}<option value={k}>{l}</option>{/each}
		</select>
		{@render pieceInputs(a, two ? 'First' : 'Date')}
	</div>
	{#if two}
		<div class="drow second">
			<span class="and">{q === 'BET' ? 'and' : 'to'}</span>
			{@render pieceInputs(b, 'Second')}
		</div>
	{/if}
	<input type="hidden" {name} value={composed} />

	{#if legacy}
		<div class="dnote warn" role="status">
			{dateProblem(legacy, new Date(8.64e15)) ?? `Kept as “${legacy}”`}. It’s kept as it is until you enter it again above.
			{#if choices.length}
				<span class="pick">
					Did you mean
					{#each choices as c, i (c)}{#if i}{' or '}{/if}<button type="button" class="link" onclick={() => use(c)}>{formatDate(c)}</button>{/each}?
				</span>
			{/if}
			<button type="button" class="link" onclick={clear}>Clear it</button>
		</div>
	{:else if problem && touched}
		<div class="dnote warn" role="alert">{problem}</div>
	{:else if composed}
		<div class="dnote">{formatDate(composed)}</div>
	{:else if hint}
		<div class="dnote">{hint}</div>
	{/if}
</div>

<style>
	.datefield { min-width: 0; }
	.dlabel { display: block; font-weight: bold; font-size: 93%; margin: .75rem 0 .25rem; }
	.drow { display: flex; gap: .35rem; align-items: center; flex-wrap: wrap; }
	.drow.second { margin-top: .35rem; }
	.drow input, .drow select { width: auto; min-width: 0; }
	.qq { flex: 0 0 6.6rem; }
	.dd { flex: 0 0 3.6rem; text-align: center; }
	.mm { flex: 1 1 5.6rem; }
	.yy { flex: 0 0 4.6rem; text-align: center; }
	.and { flex: 0 0 6.6rem; text-align: right; color: var(--muted); padding-right: .3rem; }
	.dnote { font-size: 84%; color: var(--muted); margin-top: .25rem; min-height: 1.2em; }
	.dnote.warn { color: #9a6a1f; }
	.pick { display: inline; }
	.dnote .link { font-size: inherit; }
	@media (max-width: 420px) { .qq, .and { flex-basis: 100%; text-align: left; } }
</style>
