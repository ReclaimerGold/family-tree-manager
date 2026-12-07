<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import type { Person } from '#lib/server/people.ts';
	import DateField from './DateField.svelte';
	import LifeEvents from './LifeEvents.svelte';
	import { ATTRIBUTES, heightCm, type AttrDef, type PersonFacts } from './facts';

	let { p, facts }: { p?: Partial<Person>; facts?: PersonFacts } = $props();
	// Death details stay folded away for living people; ticking "This person has died" or having a date opens them.
	let deceased = $state(untrack(() => !!(p?.deceased || p?.death_date || p?.death_place || facts?.attributes.cause)));
	const SEXES = [['M', 'Male'], ['F', 'Female'], ['U', 'Unknown']] as const;
	const attrs = untrack(() => facts?.attributes ?? {});
	const group = (g: AttrDef['group']) => ATTRIBUTES.filter((a) => a.group === g);
	// Details are folded away unless something is filled in, so the form stays short for a quick edit.
	let moreOpen = $state(untrack(() => Object.values(attrs).some(Boolean) || !!facts?.events.length || page.url.searchParams.has('more')));

	// height: feet and inches, or centimetres
	const h0 = attrs.height ?? '';
	const cm0 = heightCm(h0);
	let metric = $state(/cm/i.test(h0));
	let ft = $state(cm0 != null && !/cm/i.test(h0) ? String(Math.floor(Math.round(cm0 / 2.54) / 12)) : '');
	let inch = $state(cm0 != null && !/cm/i.test(h0) ? String(Math.round(cm0 / 2.54) % 12) : '');
	let cm = $state(cm0 != null && /cm/i.test(h0) ? String(cm0) : '');
	const height = $derived(metric ? (cm ? `${cm} cm` : '') : ft ? `${ft} ft${inch ? ` ${inch} in` : ''}` : '');
	function switchUnits() {
		const now = heightCm(height);
		metric = !metric;
		if (now == null) return;
		if (metric) cm = String(now);
		else {
			const i = Math.round(now / 2.54);
			ft = String(Math.floor(i / 12));
			inch = String(i % 12);
		}
	}
</script>

{#snippet attrField(a: AttrDef)}
	<div class:wide={a.kind === 'long'}>
		<label for="attr-{a.key}">{a.label}</label>
		{#if a.kind === 'height'}
			<div class="height">
				{#if metric}
					<input id="attr-{a.key}" type="text" inputmode="numeric" bind:value={cm} placeholder="cm" aria-label="Height in centimetres" /><span class="unit">cm</span>
				{:else}
					<input id="attr-{a.key}" type="text" inputmode="numeric" bind:value={ft} placeholder="ft" aria-label="Height, feet" /><span class="unit">ft</span>
					<input type="text" inputmode="numeric" bind:value={inch} placeholder="in" aria-label="Height, inches" /><span class="unit">in</span>
				{/if}
				<button type="button" class="link small" onclick={switchUnits}>{metric ? 'Use feet' : 'Use cm'}</button>
			</div>
			<input type="hidden" name="attr_height" value={height} />
		{:else if a.kind === 'long'}
			<textarea id="attr-{a.key}" name="attr_{a.key}" rows="2" placeholder={a.placeholder ?? ''}>{attrs[a.key] ?? ''}</textarea>
		{:else}
			<input id="attr-{a.key}" name="attr_{a.key}" type="text" value={attrs[a.key] ?? ''} placeholder={a.placeholder ?? ''} list={a.suggestions ? `sugg-${a.key}` : undefined} autocomplete="off" />
			{#if a.suggestions}<datalist id="sugg-{a.key}">{#each a.suggestions as s (s)}<option value={s}></option>{/each}</datalist>{/if}
		{/if}
	</div>
{/snippet}

<input type="hidden" name="facts" value="1" />

<fieldset class="fs">
	<legend>Name</legend>
	<div class="fgrid names">
		<div><label for="given">First &amp; middle names</label><input id="given" name="given" type="text" value={p?.given ?? ''} autocomplete="off" /></div>
		<div><label for="surname">Last name</label><input id="surname" name="surname" type="text" value={p?.surname ?? ''} autocomplete="off" /><p class="hint">At birth, for women who married</p></div>
		<div><label for="suffix">Suffix</label><input id="suffix" name="suffix" type="text" value={p?.suffix ?? ''} placeholder="Jr., III" /></div>
		<div><label for="nickname">Known as</label><input id="nickname" name="nickname" type="text" value={p?.nickname ?? ''} placeholder="Nickname" /></div>
	</div>
	<span class="label" id="sex-l">Sex</span>
	<div class="seg" role="radiogroup" aria-labelledby="sex-l">
		{#each SEXES as [v, label] (v)}
			<label class="segopt sex-{v}"><input type="radio" name="sex" value={v} checked={(p?.sex ?? 'U') === v} /> <span>{label}</span></label>
		{/each}
	</div>
</fieldset>

<fieldset class="fs">
	<legend>Birth</legend>
	<div class="fgrid two">
		<DateField name="birth_date" value={p?.birth_date} label="Date" hint="Any part you know: just a year is fine" />
		<div><label for="birth_place">Place</label><input id="birth_place" name="birth_place" type="text" value={p?.birth_place ?? ''} placeholder="Town, state or country" /></div>
	</div>
</fieldset>

<fieldset class="fs">
	<legend>Death</legend>
	<label class="check"><input type="checkbox" name="deceased" bind:checked={deceased} /> This person has died</label>
	{#if deceased}
		<div class="fgrid two">
			<DateField name="death_date" value={p?.death_date} label="Date" hint="Leave empty if unknown" />
			<div><label for="death_place">Place</label><input id="death_place" name="death_place" type="text" value={p?.death_place ?? ''} /></div>
		</div>
		<div class="fgrid">{#each group('death') as a (a.key)}{@render attrField(a)}{/each}</div>
	{:else}
		{#each group('death') as a (a.key)}<input type="hidden" name="attr_{a.key}" value="" />{/each}
	{/if}
</fieldset>

<fieldset class="fs">
	<legend>Work &amp; notes</legend>
	<label for="occupation">Occupation</label>
	<input id="occupation" name="occupation" type="text" value={p?.occupation ?? ''} placeholder="Main line of work" />
	<label for="notes">Notes</label>
	<textarea id="notes" name="notes" placeholder="Anything worth knowing: stories, sources, where they lived…">{p?.notes ?? ''}</textarea>
</fieldset>

<details class="more" bind:open={moreOpen}>
	<summary>
		<span class="sumtitle">Appearance, background &amp; life events</span>
		<span class="muted">Hair and eye color, height, religion, languages, where they lived, school, service…</span>
	</summary>

	<fieldset class="fs">
		<legend>Appearance</legend>
		<div class="fgrid attrs">{#each group('appearance') as a (a.key)}{@render attrField(a)}{/each}</div>
	</fieldset>

	<fieldset class="fs">
		<legend>Background</legend>
		<div class="fgrid attrs">{#each group('background') as a (a.key)}{@render attrField(a)}{/each}</div>
	</fieldset>

	<fieldset class="fs">
		<legend>Life events</legend>
		<LifeEvents events={facts?.events ?? []} />
	</fieldset>
</details>

<style>
	.fs { border: 0; margin: 0 0 1.1rem; padding: 0; min-width: 0; }
	.fs legend { font-size: 78%; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); padding: 0; margin-bottom: .1rem; }
	.fgrid { display: grid; gap: 0 .9rem; }
	.fgrid.names { grid-template-columns: 2fr 2fr 1fr 1.4fr; }
	.fgrid.two { grid-template-columns: 1.4fr 1fr; align-items: start; }
	.fgrid.attrs { grid-template-columns: 1fr 1fr; }
	.fgrid .wide { grid-column: 1 / -1; }
	.fgrid .hint { margin: .2rem 0 0; }
	.label { display: block; font-weight: bold; font-size: 93%; margin: .75rem 0 .3rem; }
	.seg { display: inline-flex; border: 1px solid var(--line-color); border-radius: 99px; padding: 3px; gap: 3px; background: var(--field-color); }
	.segopt { margin: 0; font-weight: 500; font-size: 100%; cursor: pointer; }
	.segopt input { position: absolute; opacity: 0; pointer-events: none; }
	.segopt span { display: block; padding: .25rem .95rem; border-radius: 99px; }
	.segopt:hover span { background: var(--button-hover); }
	.segopt input:checked + span { background: var(--person-box-color); color: var(--body-color); font-weight: 700; }
	.segopt.sex-M input:checked + span { background: #6b8fc7; }
	.segopt.sex-F input:checked + span { background: #d18aa5; }
	.segopt input:focus-visible + span { outline: 2px solid var(--link-color); outline-offset: 1px; }
	.check { margin-top: .2rem; }
	.height { display: flex; gap: .35rem; align-items: center; }
	.height input { width: 4.2rem; text-align: center; }
	.unit { color: var(--muted); margin-right: .4rem; }
	.more { margin: 0 0 1.1rem; border: 1px solid var(--line); border-radius: 12px; padding: 0 1rem; }
	.more[open] { padding-bottom: .4rem; }
	.more summary { cursor: pointer; padding: .8rem 0; display: flex; flex-direction: column; gap: .1rem; list-style: none; }
	.more summary::-webkit-details-marker { display: none; }
	.sumtitle { font-weight: 700; color: var(--link-color); }
	.sumtitle::before { content: '+ '; }
	.more[open] .sumtitle::before { content: '− '; }
	.more summary .muted { font-size: 88%; }
	@media (max-width: 700px) {
		.fgrid.names { grid-template-columns: 1fr 1fr; }
		.fgrid.names > :nth-child(1), .fgrid.names > :nth-child(2) { grid-column: span 2; }
		.fgrid.two { grid-template-columns: 1fr; }
	}
	@media (max-width: 480px) {
		.fgrid.attrs { grid-template-columns: 1fr; }
	}
</style>
