<script lang="ts">
	import type { Snippet } from 'svelte';
	let { title, lead = '', children }: { title: string; lead?: string; children: Snippet } = $props();
</script>

<!-- the sign-in pages borrow the map's look: a little family on dotted paper above the form -->
<div class="authpage">
	<div class="authcard">
		<div class="art" aria-hidden="true">
			<svg class="lines" viewBox="0 0 320 120"><path d="M110 38h100M160 38v26M80 64h160M80 64v16M240 64v16" /></svg>
			<span class="mini sex-M" style="left: 46px; top: 22px"></span>
			<span class="mini sex-F" style="left: 210px; top: 22px"></span>
			<span class="mini sex-F" style="left: 16px; top: 80px"></span>
			<span class="mini sex-M you" style="left: 176px; top: 80px"></span>
		</div>
		<div class="body">
			<h1>{title}</h1>
			{#if lead}<p class="muted lead">{lead}</p>{/if}
			{@render children()}
		</div>
	</div>
</div>

<style>
	.authpage { min-height: calc(100vh - 140px); display: grid; place-items: center; padding: 1rem 0; }
	.authcard { width: min(440px, 100%); background: var(--card); border: 1px solid var(--line-color); border-radius: 18px; overflow: hidden;
		box-shadow: 0 2px 6px var(--person-box-shadow-1), 0 16px 40px var(--person-box-shadow-2); }
	.art { position: relative; height: 128px; background: var(--field-color); border-bottom: 1px solid var(--line);
		background-image: radial-gradient(var(--soft-line) 1px, transparent 1px); background-size: 18px 18px; }
	.lines { position: absolute; left: 50%; top: 4px; width: 320px; margin-left: -160px; height: 120px; }
	.lines path { fill: none; stroke: var(--tree-line-color); stroke-width: 2; }
	.mini { position: absolute; width: 128px; height: 32px; margin-left: calc(50% - 160px); border: 1.5px solid var(--person-box-color); border-radius: 8px;
		background: var(--card); box-shadow: 0 2px 6px var(--person-box-shadow-2); overflow: hidden; }
	.mini::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 5px; background: var(--person-box-faded-color); }
	.mini::after { content: ''; position: absolute; left: 22px; right: 26px; top: 13px; height: 5px; border-radius: 3px; background: var(--box-color); }
	.mini.sex-M::before { background: #6b8fc7; }
	.mini.sex-F::before { background: #d18aa5; }
	.mini.you { border-color: var(--ok-color); box-shadow: inset 0 0 0 1px var(--ok-color), 0 2px 6px var(--person-box-shadow-2); }
	.body { padding: 1.4rem 1.6rem 1.5rem; }
	.body h1 { margin: 0 0 .25rem; }
	.lead { margin: 0 0 .5rem; }
	@media (max-width: 480px) { .authcard { border-radius: 14px; } .body { padding: 1.1rem 1.1rem 1.25rem; } }
</style>
