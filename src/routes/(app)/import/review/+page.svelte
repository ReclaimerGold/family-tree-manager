<script lang="ts">
	let { data, form } = $props();
	const n = (x: number, one: string, many = one + 's') => `${x.toLocaleString()} ${x === 1 ? one : many}`;
	const report = $derived(data.expired ? null : data.report);
	const unsure = $derived(report ? report.matched.filter((m) => m.how !== 'name and birth date') : []);
	const sure = $derived(report ? report.matched.filter((m) => m.how === 'name and birth date') : []);
	const excluded = $derived(new Set(data.expired ? [] : data.excluded));
	const HOW: Record<string, string> = {
		'name and birth date': 'Same name and birth date',
		'name and birth year': 'Same name, birth year within one year',
		family: 'Same first name, and a relative already matched'
	};
</script>

<svelte:head><title>Review the merge · Family Tree</title></svelte:head>

{#if form?.done}
	<h1>Merged</h1>
	<div class="notice">
		<strong>{form.done.filename}</strong> is now part of the tree: {n(form.done.matched, 'person', 'people')} matched,
		{n(form.done.added, 'new person', 'new people')}, {n(form.done.links, 'new relationship')}, {n(form.done.events, 'life event')}.
		{#if form.done.linked}{n(form.done.linked, 'account')} matched to {form.done.linked === 1 ? 'its person' : 'their people'}.{/if}
		<a href="/">See the tree →</a>
	</div>
	{#if form.done.conflicts.length}
		<h2>Differences left as they were</h2>
		<ul class="plain">{#each form.done.conflicts as c}<li>{c}</li>{/each}</ul>
	{/if}
{:else if data.expired || !report}
	<h1>Review the merge</h1>
	<div class="error" role="alert">{form?.error ?? 'This preview has expired or was already used. Please upload the file again.'}</div>
	<p><a href="/import">← Import a file</a></p>
{:else}
	<h1>Review the merge</h1>
	<p class="lede">
		<strong>{data.filename}</strong> has {n(data.total, 'person', 'people')}. Nothing has been saved yet: this is what
		merging it would do.
	</p>

	<ul class="stats">
		<li><strong>{report.matched.length.toLocaleString()}</strong> already in the tree</li>
		<li><strong>{report.added.length.toLocaleString()}</strong> new {report.added.length === 1 ? 'person' : 'people'}</li>
		<li><strong>{report.links.length.toLocaleString()}</strong> new relationships</li>
		<li><strong>{report.filled.length.toLocaleString()}</strong> people with details filled in</li>
		<li><strong>{report.events.toLocaleString()}</strong> life events</li>
		{#if report.conflicts.length}<li class="warn"><strong>{report.conflicts.length}</strong> differences</li>{/if}
	</ul>

	<form method="GET">
		<input type="hidden" name="token" value={data.token} />
		<input type="hidden" name="reviewed" value="1" />

		{#if report.links.length}
			<section>
				<h2>New relationships</h2>
				<p class="muted">Connections between people that the tree doesn’t have yet.</p>
				<ul class="plain links">{#each report.links.slice(0, 40) as l}<li>{l}</li>{/each}</ul>
				{#if report.links.length > 40}
					<details>
						<summary>{report.links.length - 40} more</summary>
						<ul class="plain links">{#each report.links.slice(40) as l}<li>{l}</li>{/each}</ul>
					</details>
				{/if}
			</section>
		{/if}

		<section>
			<h2>People already in the tree</h2>
			{#snippet rows(list: typeof report.matched)}
				<table>
					<thead><tr><th>Same?</th><th>In the file</th><th>In the tree</th><th>Matched by</th></tr></thead>
					<tbody>
						{#each list as m (m.xref)}
							<tr>
								<td><input type="checkbox" name="same" value={m.xref} checked aria-label="{m.fileName} is the same person as {m.treeName}" /></td>
								<td>{m.fileName}<br /><span class="muted">{m.fileLife || '—'}</span></td>
								<td><a href="/people/{m.personId}" target="_blank" rel="noopener">{m.treeName}</a><br /><span class="muted">{m.treeLife || '—'}</span></td>
								<td class="muted">{HOW[m.how]}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/snippet}
			{#if unsure.length}
				<p>
					<strong>Please check these {unsure.length}.</strong>
					<span class="muted">Untick anyone who isn’t really the same person; they’ll be added as someone new instead.</span>
				</p>
				{@render rows(unsure)}
			{/if}
			{#if excluded.size}
				<p class="muted">{n(excluded.size, 'person', 'people')} you unticked will be added as new.</p>
			{/if}
			<details open={!unsure.length && sure.length <= 20}>
				<summary>{n(sure.length, 'confident match', 'confident matches')} (same name and birth date)</summary>
				{@render rows(sure)}
			</details>
		</section>

		{#if report.added.length}
			<section>
				<details>
					<summary><h2>New people ({report.added.length.toLocaleString()})</h2></summary>
					<ul class="plain cols">{#each report.added as a (a.xref)}<li>{a.name} <span class="muted">{a.life}</span></li>{/each}</ul>
				</details>
			</section>
		{/if}

		{#if report.filled.length}
			<section>
				<details>
					<summary><h2>Details filled in ({report.filled.length.toLocaleString()})</h2></summary>
					<p class="muted">Only blanks are filled. Nothing already in the tree is replaced.</p>
					<ul class="plain">{#each report.filled as f}<li>{f}</li>{/each}</ul>
				</details>
			</section>
		{/if}

		{#if report.conflicts.length}
			<section>
				<h2>Differences ({report.conflicts.length})</h2>
				<p class="muted">The file and the tree disagree here. The tree is kept as it is; you can edit these people afterwards.</p>
				<ul class="plain">{#each report.conflicts as c}<li>{c}</li>{/each}</ul>
			</section>
		{/if}

		<div class="actions">
			<button type="submit" class="primary" formmethod="POST" formaction="?/confirm" formenctype="application/x-www-form-urlencoded">Merge into the tree</button>
			<button type="submit" class="secondary">Update preview</button>
			<a href="/import">Cancel</a>
		</div>
	</form>
{/if}

<style>
	.lede { font-size: 1.05rem; }
	.stats { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: .5rem; margin: 1rem 0 1.5rem; }
	.stats li { background: var(--box-color); border: 1px solid var(--line-color); border-radius: .6em; padding: .4rem .8rem; }
	.stats .warn { border-color: var(--alert-border-color); }
	section { margin: 1.5rem 0; }
	.plain { list-style: none; padding: 0; margin: .5rem 0; }
	.plain li { padding: .3rem 0; border-bottom: 1px solid var(--line); }
	.cols { columns: 2 18rem; }
	.cols li { break-inside: avoid; }
	table { width: 100%; border-collapse: collapse; margin: .5rem 0; }
	th, td { text-align: left; padding: .4rem .5rem; border-bottom: 1px solid var(--line); vertical-align: top; }
	th { font-size: .85rem; color: var(--muted); font-weight: 600; }
	td:first-child { width: 3rem; text-align: center; }
	td input { width: 1.1rem; height: 1.1rem; }
	summary { cursor: pointer; }
	summary h2 { display: inline; font-size: 1.25rem; }
	.actions { position: sticky; bottom: 0; display: flex; gap: .75rem; align-items: center; padding: .75rem 0; background: var(--bg, var(--page-color, #fff)); border-top: 1px solid var(--line); margin-top: 1.5rem; }
	@media (max-width: 640px) {
		th:nth-child(4), td:nth-child(4) { display: none; }
	}
</style>
