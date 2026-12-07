<script lang="ts">
	import { enhance } from '$app/forms';
	let { data, form } = $props();
	let busy = $state(false);
	let mode = $state('merge');
</script>

<svelte:head><title>Import · Family Tree</title></svelte:head>
<h1>Import a GEDCOM file</h1>
<p class="muted">
	Export a <code>.ged</code> file from Ancestry, FamilySearch, MyHeritage, RootsMagic, Family Tree Maker, Gramps, etc.,
	and upload it here. Life events, facts and the names of photos in the file are kept too. Social security numbers,
	addresses, phone numbers and emails are left out.
</p>

<form
	class="card"
	method="POST"
	enctype="multipart/form-data"
	use:enhance={() => {
		busy = true;
		return async ({ update }) => {
			await update();
			busy = false;
		};
	}}
>
	{#if form?.error}<div class="error" role="alert">{form.error}</div>{/if}
	<label for="file">GEDCOM file (.ged)</label>
	<input id="file" name="file" type="file" accept=".ged,.gedcom,text/plain" required />

	{#if data.people > 0}
		<fieldset class="modes">
			<legend>The tree already has {data.people.toLocaleString()} people. What should happen to this file?</legend>
			<label class="mode">
				<input type="radio" name="mode" value="merge" bind:group={mode} />
				<span>
					<strong>Merge it into the tree</strong> <span class="tag">recommended</span><br />
					<span class="muted">
						People who are already in the tree are matched up, so nobody appears twice. New people, relationships and
						facts are added; nothing already in the tree is overwritten. You’ll see everything that would change and
						can correct it before anything is saved.
					</span>
				</span>
			</label>
			<label class="mode">
				<input type="radio" name="mode" value="add" bind:group={mode} />
				<span>
					<strong>Add everyone as new people</strong><br />
					<span class="muted">For a file about a different family. Anyone already in the tree will appear twice.</span>
				</span>
			</label>
		</fieldset>
	{/if}
	<p>
		<button disabled={busy}>
			{busy ? 'Reading the file…' : mode === 'merge' && data.people > 0 ? 'Preview the merge' : 'Import'}
		</button>
	</p>
</form>

{#if form?.summary}
	<div class="notice">
		Imported <strong>{form.summary.people.toLocaleString()}</strong> people,
		<strong>{form.summary.families.toLocaleString()}</strong> families and
		<strong>{form.summary.events.toLocaleString()}</strong> life events{form.summary.source ? ` (from ${form.summary.source})` : ''}.
		{#if form.linked}{form.linked} existing {form.linked === 1 ? 'account was' : 'accounts were'} matched to {form.linked === 1 ? 'their person' : 'their people'} in the tree.{/if}
		<a href="/">See the tree →</a>
	</div>
{/if}
{#if (form?.summary?.warnings ?? form?.warnings)?.length}
	<h2>Warnings</h2>
	<ul>
		{#each form?.summary?.warnings ?? form?.warnings ?? [] as w}<li class="muted">{w}</li>{/each}
	</ul>
{/if}

<style>
	.modes { border: 0; padding: 0; margin: 1rem 0 0; }
	.modes legend { font-weight: 600; margin-bottom: .5rem; }
	.mode { display: flex; gap: .6rem; align-items: flex-start; padding: .6rem .75rem; border: 1px solid var(--line-color); border-radius: .6em; margin: .4rem 0; cursor: pointer; font-weight: normal; }
	.mode:has(input:checked) { border-color: var(--brand); background: var(--box-color); }
	.mode input { margin-top: .3rem; }
	.tag { font-size: .75rem; background: var(--brand); color: #fff; border-radius: 1em; padding: .05rem .5rem; margin-left: .25rem; }
</style>
