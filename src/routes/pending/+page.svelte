<script lang="ts">
	import AuthShell from '#lib/AuthShell.svelte';
	let { data } = $props();
</script>

<svelte:head><title>{data.disabled ? 'Account blocked' : 'Almost there'} · Family Tree</title></svelte:head>

{#if data.disabled}
	<AuthShell title="Your account is blocked">
		<p>An administrator has turned off this account. If you think that’s a mistake, get in touch with them.</p>
	</AuthShell>
{:else}
	<AuthShell title="Almost there">
		<p>
			We couldn’t find your name and date of birth in the tree, so an administrator needs to let you in. You’ll have access as soon
			as they do. Just come back and sign in.
		</p>
		<p class="muted">Tip: let them know which person in the tree you are, so they can link your account to yourself.</p>
	</AuthShell>
{/if}
