<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import PersonFields from '#lib/PersonFields.svelte';
	import { fullName } from '#lib/people-format.ts';
	let { data, form } = $props();
	const name = $derived(fullName(data.person));
</script>

<svelte:head><title>Edit {name} · Family Tree</title></svelte:head>
<div class="formpage">
	<a class="back" href="/people/{data.person.id}">← {name}</a>
	<h1>Edit details</h1>
	<form class="card formcard" method="POST" use:enhance={() => async ({ result, update }) => {
			await update({ reset: false });
			if (result.type === 'failure') document.querySelector('.formcard .error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
		}}>
		{#if form?.error}<div class="error" role="alert">{form.error}</div>{/if}
		<PersonFields p={data.person} facts={data.facts} />
		<div class="formactions">
			<button class="primary">Save changes</button>
			<a class="btn secondary" href="/people/{data.person.id}">Cancel</a>
		</div>
	</form>

	{#if page.data.user?.canAdmin}
		<section class="danger">
			<div>
				<strong>Delete {name}</strong>
				<p class="muted">Removes them from the tree, along with their links to parents, partners and children. Memories about only them are deleted too. This can’t be undone.</p>
			</div>
			<form method="POST" action="/people/{data.person.id}?/delete" onsubmit={(e) => { if (!confirm(`Delete ${name} permanently?`)) e.preventDefault(); }}>
				<button class="danger">Delete person</button>
			</form>
		</section>
	{/if}
</div>
