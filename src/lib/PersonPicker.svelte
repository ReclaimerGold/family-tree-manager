<script lang="ts">
	import { fullName, lifespan, type PersonSummary } from '#lib/people-format.ts';

	let {
		name = 'existing_id',
		label = 'Find existing person',
		placeholder = 'Start typing a name…',
		onpick
	}: { name?: string; label?: string; placeholder?: string; onpick?: (p: PersonSummary) => void } = $props();

	let query = $state('');
	let results = $state<PersonSummary[]>([]);
	let chosen = $state<PersonSummary | null>(null);
	let timer: ReturnType<typeof setTimeout>;
	const uid = Math.random().toString(36).slice(2);

	function onInput() {
		clearTimeout(timer);
		chosen = null;
		if (query.trim().length < 2) {
			results = [];
			return;
		}
		timer = setTimeout(async () => {
			const res = await fetch(`/api/people?q=${encodeURIComponent(query)}`);
			results = res.ok ? await res.json() : [];
		}, 200);
	}

	function pick(p: PersonSummary) {
		results = [];
		if (onpick) {
			query = '';
			onpick(p);
			return;
		}
		chosen = p;
		query = fullName(p);
	}
</script>

<div class="picker">
	{#if label}<label for="picker-{uid}">{label}</label>{/if}
	<input
		id="picker-{uid}"
		type="search"
		autocomplete="off"
		bind:value={query}
		oninput={onInput}
		onkeydown={(e) => {
			if (e.key === 'Enter' && onpick) {
				e.preventDefault();
				if (results[0]) pick(results[0]);
			}
		}}
		{placeholder}
	/>
	<input type="hidden" {name} value={chosen?.id ?? ''} />
	{#if results.length}
		<ul>
			{#each results as p (p.id)}
				<li><button type="button" onclick={() => pick(p)}>{fullName(p)} <span class="muted">{lifespan(p)}</span></button></li>
			{/each}
		</ul>
	{/if}
</div>
