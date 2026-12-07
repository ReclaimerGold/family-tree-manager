<script lang="ts">
	import { onMount } from 'svelte';
	import type { Editor } from '@tiptap/core';
	import type { RichNode } from './richtext.ts';

	let {
		value = $bindable(null),
		placeholder = 'Write your story…',
		label = 'Story'
	}: { value?: RichNode | null; placeholder?: string; label?: string } = $props();

	let element: HTMLDivElement | undefined = $state();
	let editor: Editor | undefined = $state();
	let version = $state(0); // bumps on every editor change so the toolbar re-reads its state
	let failed = $state(false);

	onMount(() => {
		let destroyed = false;
		// Loaded on demand: only people writing a story download the editor.
		Promise.all([import('@tiptap/core'), import('@tiptap/starter-kit'), import('@tiptap/extensions')])
			.then(([{ Editor }, { default: StarterKit }, { Placeholder }]) => {
				if (destroyed || !element) return;
				editor = new Editor({
					element,
					extensions: [
						StarterKit.configure({
							heading: { levels: [2, 3] },
							code: false,
							codeBlock: false,
							link: { openOnClick: false, autolink: true, defaultProtocol: 'https', protocols: ['http', 'https', 'mailto'] }
						}),
						Placeholder.configure({ placeholder })
					],
					content: value ?? '',
					editorProps: { attributes: { class: 'prose', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label } },
					onTransaction: () => version++,
					onUpdate: ({ editor }) => {
						value = editor.isEmpty ? null : (editor.getJSON() as RichNode);
					}
				});
			})
			.catch(() => (failed = true));
		return () => {
			destroyed = true;
			editor?.destroy();
		};
	});

	const active = (name: string, attrs?: Record<string, unknown>) => {
		void version;
		return editor?.isActive(name, attrs) ?? false;
	};
	const run = (fn: (e: Editor) => void) => () => editor && fn(editor);

	function setLink() {
		if (!editor) return;
		const prev = editor.getAttributes('link').href as string | undefined;
		const url = prompt('Link address (leave empty to remove the link)', prev ?? 'https://');
		if (url === null) return;
		if (!url.trim() || url.trim() === 'https://') editor.chain().focus().extendMarkRange('link').unsetLink().run();
		else editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run();
	}

	const tools = [
		{ name: 'bold', label: 'Bold', key: 'B', icon: '<path d="M5 3h4a2.5 2.5 0 0 1 0 5H5zM5 8h4.5a2.5 2.5 0 0 1 0 5H5z"/>', act: (e: Editor) => e.chain().focus().toggleBold().run() },
		{ name: 'italic', label: 'Italic', key: 'I', icon: '<path d="M10 3H7M9 13H6M8.5 3l-1 10"/>', act: (e: Editor) => e.chain().focus().toggleItalic().run() },
		{ name: 'underline', label: 'Underline', key: 'U', icon: '<path d="M5 3v4.5a3 3 0 0 0 6 0V3M4 13.5h8"/>', act: (e: Editor) => e.chain().focus().toggleUnderline().run() },
		{ name: 'heading', attrs: { level: 2 }, label: 'Heading', icon: '<path d="M3.5 3v10M10.5 3v10M3.5 8h7"/><path d="M13 9.5l1.2-.8V13"/>', act: (e: Editor) => e.chain().focus().toggleHeading({ level: 2 }).run() },
		{ name: 'bulletList', label: 'Bulleted list', icon: '<circle cx="3.5" cy="4.5" r=".6"/><circle cx="3.5" cy="8" r=".6"/><circle cx="3.5" cy="11.5" r=".6"/><path d="M6.5 4.5H13M6.5 8H13M6.5 11.5H13"/>', act: (e: Editor) => e.chain().focus().toggleBulletList().run() },
		{ name: 'orderedList', label: 'Numbered list', icon: '<path d="M2.8 3.5h1v3M2.6 6.5h1.6M2.6 9.5h1.5l-1.5 2.2h1.6M6.5 4.5H13M6.5 8H13M6.5 11.5H13"/>', act: (e: Editor) => e.chain().focus().toggleOrderedList().run() },
		{ name: 'blockquote', label: 'Quote', icon: '<path d="M3.5 5.5h3v3h-3zM3.5 8.5c0 2 1 3 2.5 3.5M9.5 5.5h3v3h-3zM9.5 8.5c0 2 1 3 2.5 3.5"/>', act: (e: Editor) => e.chain().focus().toggleBlockquote().run() }
	];
</script>

<div class="rich" class:ready={!!editor}>
	<div class="bar" role="toolbar" aria-label="Formatting">
		{#each tools as t (t.label)}
			<button
				type="button"
				class:on={active(t.name, t.attrs)}
				aria-pressed={active(t.name, t.attrs)}
				aria-label={t.label}
				title={t.key ? `${t.label} (Ctrl+${t.key})` : t.label}
				disabled={!editor}
				onclick={run(t.act)}
			>
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">{@html t.icon}</svg>
			</button>
		{/each}
		<button type="button" class:on={active('link')} aria-label="Link" title="Link" disabled={!editor} onclick={setLink}>
			<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M7 9a3 3 0 0 0 4.2.2l2-2a3 3 0 0 0-4.2-4.2l-.8.8M9 7a3 3 0 0 0-4.2-.2l-2 2a3 3 0 0 0 4.2 4.2l.8-.8" /></svg>
		</button>
		<span class="sep"></span>
		<button type="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!editor} onclick={run((e) => e.chain().focus().undo().run())}>
			<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 4 2.5 6.5 5 9M2.5 6.5H10a3.5 3.5 0 0 1 0 7H7" /></svg>
		</button>
		<button type="button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!editor} onclick={run((e) => e.chain().focus().redo().run())}>
			<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M11 4l2.5 2.5L11 9M13.5 6.5H6a3.5 3.5 0 0 0 0 7h3" /></svg>
		</button>
	</div>
	<div class="area" bind:this={element}></div>
	{#if !editor && !failed}<div class="loading muted">Loading the editor…</div>{/if}
	{#if failed}<div class="error">The editor couldn’t load. Please reload the page.</div>{/if}
</div>

<style>
	.rich { border: 1px solid var(--line); border-radius: 12px; background: var(--field-color); overflow: hidden; position: relative; transition: border-color .15s, box-shadow .15s; }
	.rich:hover { border-color: var(--line-color); }
	.rich:focus-within { border-color: var(--link-color); box-shadow: 0 0 0 3px var(--focus-color); }
	.bar { display: flex; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; gap: .1rem; padding: .3rem .35rem; border-bottom: 1px solid var(--line); background: var(--field-color); position: sticky; top: 0; z-index: 1; }
	.bar button { flex: none; width: 2rem; height: 2rem; padding: 0; display: grid; place-items: center; background: none; border: 0; border-radius: 8px; color: var(--muted); }
	.bar button:hover:not(:disabled) { color: var(--ink); }
	.bar button:hover:not(:disabled) { background: var(--box-color); }
	.bar button.on { background: var(--box-color); color: var(--link-color); }
	.bar svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
	.sep { flex: 1 0 .4rem; }
	.area { min-height: 180px; max-height: 60vh; overflow: auto; }
	.area :global(.prose) { padding: .75rem .9rem; outline: none; min-height: 180px; }
	.area :global(.prose p.is-editor-empty:first-child::before) { content: attr(data-placeholder); color: var(--muted); float: left; height: 0; pointer-events: none; }
	.loading { position: absolute; left: .9rem; top: 3.3rem; }
</style>
