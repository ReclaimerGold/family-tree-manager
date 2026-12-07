<script lang="ts">
	import { enhance } from '$app/forms';
	import PersonFields from '#lib/PersonFields.svelte';
	let { form } = $props();
</script>

<svelte:head><title>Add person · Family Tree</title></svelte:head>
<div class="formpage">
	<a class="back" href="/people">← People</a>
	<h1>Add a person</h1>
	<p class="muted lead">Add someone on their own here. To add a parent, partner or child of someone already in the tree, open their profile and choose <em>Edit family</em>: that links them up as well.</p>
	<form class="card formcard" method="POST" use:enhance={() => async ({ result, update }) => {
			await update({ reset: false });
			if (result.type === 'failure') document.querySelector('.formcard .error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
		}}>
		{#if form?.error}<div class="error" role="alert">{form.error}</div>{/if}
		<PersonFields />
		<div class="formactions">
			<button class="primary">Add person</button>
			<a class="btn secondary" href="/people">Cancel</a>
		</div>
	</form>
</div>
