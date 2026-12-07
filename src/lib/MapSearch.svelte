<script lang="ts">
	import { fullName, lifespan, type PersonSummary } from './people-format.ts';

	let {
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
	} = $props();

	let q = $state('');
	let open = $state(false);
	let active = $state(0);
	let input: HTMLInputElement | undefined = $state();
	const uid = Math.random().toString(36).slice(2);

	const norm = (s: string) =>
		s
			.normalize('NFD')
			.replace(/\p{Diacritic}/gu, '')
			.toLowerCase()
			.replace(/[^\p{L}\p{N} ]/gu, ' ');

	// Built once per tree: every name word, plus birth/death years so "john 1862" works.
	const index = $derived(
		people.map((p) => {
			const name = norm(fullName(p));
			return { p, name, words: name.split(/\s+/).filter(Boolean), years: [p.birth_year, p.death_year].filter((y) => y != null).map(String) };
		})
	);

	const results = $derived.by(() => {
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
	});

	$effect(() => {
		void results;
		active = 0;
	});

	function choose(p: PersonSummary) {
		onpick(p);
		q = '';
		open = false;
		input?.blur();
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowDown') active = Math.min(results.length - 1, active + 1);
		else if (e.key === 'ArrowUp') active = Math.max(0, active - 1);
		else if (e.key === 'Enter' && results[active]) choose(results[active]);
		else if (e.key === 'Escape') {
			q = '';
			input?.blur();
		} else return;
		e.preventDefault();
	}

	// "/" or Ctrl/⌘-K jumps to search from anywhere on the page.
	$effect(() => {
		const onkey = (e: KeyboardEvent) => {
			const typing = (e.target as Element)?.closest?.('input, textarea, select, [contenteditable="true"]');
			if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
				e.preventDefault();
				input?.focus();
			}
		};
		window.addEventListener('keydown', onkey);
		return () => window.removeEventListener('keydown', onkey);
	});
</script>

<div class="msearch">
	<svg class="icon" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3.5 3.5" /></svg>
	<input
		bind:this={input}
		type="search"
		autocomplete="off"
		spellcheck="false"
		role="combobox"
		aria-expanded={open && results.length > 0}
		aria-controls="ms-{uid}"
		aria-activedescendant={open && results[active] ? `ms-${uid}-${results[active].id}` : undefined}
		aria-label="Search for a person"
		bind:value={q}
		{placeholder}
		onfocus={() => (open = true)}
		onblur={() => setTimeout(() => (open = false), 120)}
		oninput={() => (open = true)}
		{onkeydown}
	/>
	<kbd aria-hidden="true">/</kbd>
	{#if open && q.trim()}
		<ul id="ms-{uid}" role="listbox">
			{#each results as p, i (p.id)}
				{@const h = hint?.(p.id)}
				<li id="ms-{uid}-{p.id}" role="option" aria-selected={i === active}>
					<button type="button" tabindex="-1" class:on={i === active} onmousedown={(e) => e.preventDefault()} onclick={() => choose(p)}>
						<span class="dot sex-{p.sex}"></span>
						<span class="who"><strong>{fullName(p)}</strong> <span class="muted">{lifespan(p)}</span>{#if h}<span class="rel">{h}</span>{/if}</span>
					</button>
				</li>
			{:else}
				<li class="none muted">No one called “{q.trim()}”.</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.msearch { position: relative; }
	.icon { position: absolute; left: .65rem; top: 50%; transform: translateY(-50%); fill: none; stroke: var(--muted); stroke-width: 1.8; stroke-linecap: round; pointer-events: none; }
	input { width: 100%; padding-left: 2.1rem; padding-right: 2rem; border-radius: 10px; }
	kbd { position: absolute; right: .6rem; top: 50%; transform: translateY(-50%); font: 11px/1 ui-monospace, monospace; color: var(--muted);
		border: 1px solid var(--line-color); border-radius: 4px; padding: 2px 5px; pointer-events: none; }
	input:focus ~ kbd { display: none; }
	ul { position: absolute; left: 0; right: 0; top: calc(100% + 4px); z-index: 20; list-style: none; margin: 0; padding: .25rem; background: var(--card);
		border: 1px solid var(--line-color); border-radius: 10px; box-shadow: 0 10px 30px var(--person-box-shadow-2); max-height: 60vh; overflow: auto; }
	li button { display: flex; gap: .55rem; align-items: flex-start; width: 100%; text-align: left; background: none; border: 0; border-radius: 7px; padding: .4rem .5rem; color: var(--ink); }
	li button.on, li button:hover { background: var(--box-color); }
	.who { display: flex; flex-wrap: wrap; column-gap: .4rem; min-width: 0; }
	.rel { flex-basis: 100%; font-size: 85%; color: var(--link-color); }
	.dot { flex: none; width: 9px; height: 9px; border-radius: 50%; margin-top: .4rem; background: var(--person-box-faded-color); }
	.dot.sex-M { background: #6b8fc7; }
	.dot.sex-F { background: #d18aa5; }
	.none { padding: .5rem .6rem; }
</style>
