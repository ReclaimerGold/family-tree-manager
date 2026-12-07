<script lang="ts">
	import { enhance } from '$app/forms';
	import AuthShell from '#lib/AuthShell.svelte';
	let { form } = $props();
	let busy = $state(false);
</script>

<svelte:head><title>Join · Family Tree</title></svelte:head>

<AuthShell title="Join the family tree" lead="Use your name and date of birth as the tree has them. If we find you, you’re in straight away; otherwise an administrator will let you in.">
	<form method="POST" use:enhance={() => { busy = true; return async ({ update }) => { await update(); busy = false; }; }}>
		{#if form?.error}<div class="error" role="alert">{form.error}</div>{/if}
		<div class="two">
			<div><label for="given">First name</label><input id="given" name="given" type="text" autocomplete="given-name" required value={form?.given ?? ''} /></div>
			<div><label for="surname">Last name</label><input id="surname" name="surname" type="text" autocomplete="family-name" required value={form?.surname ?? ''} /></div>
		</div>
		<label for="dob">Date of birth</label>
		<input id="dob" name="dob" type="date" autocomplete="bday" required value={form?.dob ?? ''} />
		<label for="email">Email</label>
		<input id="email" name="email" type="email" autocomplete="email" required value={form?.email ?? ''} />
		<label for="password">Password</label>
		<input id="password" name="password" type="password" autocomplete="new-password" minlength="10" required />
		<div class="hint">At least 10 characters. A few random words works well.</div>
		<button class="primary wide" disabled={busy}>{busy ? 'Creating your account…' : 'Create account'}</button>
		<p class="hint">Members under 18 can look around and read, but can’t edit.</p>
	</form>
	<p class="muted swap">Already a member? <a href="/login">Sign in</a></p>
</AuthShell>

<style>
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 0 .75rem; }
	@media (max-width: 400px) { .two { grid-template-columns: 1fr; } }
</style>
