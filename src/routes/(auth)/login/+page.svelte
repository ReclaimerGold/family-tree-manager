<script lang="ts">
	import { enhance } from '$app/forms';
	import AuthShell from '#lib/AuthShell.svelte';
	let { form } = $props();
	let busy = $state(false);
</script>

<svelte:head><title>Sign in · Family Tree</title></svelte:head>

<AuthShell title="Welcome back" lead="Sign in to see the family tree and everyone’s stories.">
	<form method="POST" use:enhance={() => { busy = true; return async ({ update }) => { await update(); busy = false; }; }}>
		{#if form?.error}<div class="error" role="alert">{form.error}</div>{/if}
		<label for="email">Email</label>
		<input id="email" name="email" type="email" autocomplete="email" required value={form?.email ?? ''} />
		<label for="password">Password</label>
		<input id="password" name="password" type="password" autocomplete="current-password" required />
		<button class="primary wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
	</form>
	<p class="muted swap">New here? <a href="/register">Join with your name and date of birth</a></p>
</AuthShell>
