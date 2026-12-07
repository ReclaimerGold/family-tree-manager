<script lang="ts">
	let { data } = $props();
	const FILTERS = { changes: 'Changes to the tree', memory: 'Memories', members: 'Members', signin: 'Sign-ins', all: 'Everything' } as const;
	type F = keyof typeof FILTERS;
	let filter = $state<F>('changes');
	const shown = $derived(data.entries.filter((e) => filter === 'all' || (filter === 'changes' ? e.kind === 'change' : e.kind === filter)));

	// grouped by day, in the reader's own time zone
	const dayKey = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
	const days = $derived.by(() => {
		const out: { day: string; items: typeof shown }[] = [];
		for (const e of shown) {
			const day = dayKey(e.at);
			if (out.at(-1)?.day !== day) out.push({ day, items: [] });
			out.at(-1)!.items.push(e);
		}
		return out;
	});
	const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	const today = dayKey(new Date().toISOString());
	const yesterday = dayKey(new Date(Date.now() - 864e5).toISOString());
</script>

<svelte:head><title>Activity · Family Tree</title></svelte:head>
<div class="adminpage">
	<a class="back" href="/admin/users">← Members</a>
	<h1>Activity</h1>
	<div class="chips" role="group" aria-label="Show">
		{#each Object.entries(FILTERS) as [k, label] (k)}
			<button class="chipbtn" class:on={filter === k} aria-pressed={filter === k} onclick={() => (filter = k as F)}>{label}</button>
		{/each}
	</div>

	{#each days as d (d.day)}
		<section class="day">
			<h2>{d.day === today ? 'Today' : d.day === yesterday ? 'Yesterday' : d.day}</h2>
			<ol class="entries">
				{#each d.items as e (e.id)}
					<li class="entry {e.kind}">
						<time datetime={e.at}>{time(e.at)}</time>
						<span><strong>{e.who}</strong>{' '}{#each e.text as s, i (i)}{#if s.href}<a href={s.href}>{s.t}</a>{:else}{s.t}{/if}{/each}</span>
					</li>
				{/each}
			</ol>
		</section>
	{:else}
		<p class="muted empty">Nothing here yet.</p>
	{/each}
</div>

<style>
	.adminpage { max-width: 820px; margin: 0 auto; }
	.day h2 { border: 0; font-size: 82%; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 1.4rem 0 .4rem; }
	.entries { list-style: none; margin: 0; padding: 0; background: var(--card); border: 1px solid var(--line-color); border-radius: 14px; overflow: hidden; }
	.entry { display: grid; grid-template-columns: 5.5rem 1fr; gap: .75rem; padding: .6rem 1rem; position: relative; }
	.entry + .entry { border-top: 1px solid var(--line); }
	.entry::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--line); }
	.entry.change::before { background: var(--person-box-color); }
	.entry.memory::before { background: var(--link-color); }
	.entry.members::before { background: var(--ok-color); }
	time { color: var(--muted); font-variant-numeric: tabular-nums; }
	.empty { text-align: center; padding: 2rem; }
	@media (max-width: 520px) { .entry { grid-template-columns: 1fr; gap: 0; } }
</style>
