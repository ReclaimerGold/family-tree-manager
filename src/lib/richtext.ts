/**
 * Stories are written in a rich-text editor (Tiptap) and stored as its JSON document, never as HTML.
 * `cleanDoc` rebuilds a document from an allowlist (unknown nodes, marks and attributes are dropped),
 * and `renderDoc` turns a clean document into HTML with every piece of text escaped.
 * Both run on the server and in the browser.
 */

export interface RichNode {
	type: string;
	text?: string;
	attrs?: Record<string, unknown>;
	marks?: { type: string; attrs?: Record<string, unknown> }[];
	content?: RichNode[];
}

const BLOCKS = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'horizontalRule', 'hardBreak', 'text']);
const MARKS = new Set(['bold', 'italic', 'underline', 'strike', 'link']);
const MAX_DEPTH = 12;
export const MAX_STORY_CHARS = 100_000;

export function safeHref(href: unknown): string | null {
	if (typeof href !== 'string') return null;
	const h = href.trim();
	if (/^(https?:\/\/|mailto:)/i.test(h) && h.length < 2000) return h;
	return null;
}

function cleanNode(n: unknown, depth: number, budget: { chars: number }): RichNode | null {
	if (!n || typeof n !== 'object' || depth > MAX_DEPTH) return null;
	const node = n as RichNode;
	if (!BLOCKS.has(node.type)) return null;
	if (node.type === 'text') {
		if (typeof node.text !== 'string' || !node.text) return null;
		const text = node.text.slice(0, Math.max(0, budget.chars));
		budget.chars -= text.length;
		if (!text) return null;
		const marks = (Array.isArray(node.marks) ? node.marks : [])
			.filter((m) => m && MARKS.has(m.type))
			.map((m) => (m.type === 'link' ? { type: 'link', attrs: { href: safeHref(m.attrs?.href) } } : { type: m.type }))
			.filter((m) => m.type !== 'link' || m.attrs?.href);
		return marks.length ? { type: 'text', text, marks } : { type: 'text', text };
	}
	const out: RichNode = { type: node.type };
	if (node.type === 'heading') out.attrs = { level: node.attrs?.level === 3 ? 3 : 2 };
	if (node.type === 'orderedList') {
		const start = Number(node.attrs?.start);
		if (Number.isInteger(start) && start > 1 && start < 100000) out.attrs = { start };
	}
	if (Array.isArray(node.content)) {
		const kids = node.content.map((c) => cleanNode(c, depth + 1, budget)).filter((c): c is RichNode => !!c);
		if (kids.length) out.content = kids;
	}
	return out;
}

/** Rebuild an untrusted editor document from the allowlist. Returns null if nothing readable is left. */
export function cleanDoc(raw: unknown): RichNode | null {
	let doc = raw;
	if (typeof raw === 'string') {
		try {
			doc = JSON.parse(raw);
		} catch {
			return null;
		}
	}
	if (!doc || typeof doc !== 'object' || (doc as RichNode).type !== 'doc') return null;
	const budget = { chars: MAX_STORY_CHARS };
	const content = ((doc as RichNode).content ?? []).map((c) => cleanNode(c, 1, budget)).filter((c): c is RichNode => !!c);
	const clean: RichNode = { type: 'doc', content };
	return plainText(clean).trim() ? clean : null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function renderText(n: RichNode): string {
	let html = esc(n.text ?? '');
	for (const m of n.marks ?? []) {
		if (m.type === 'bold') html = `<strong>${html}</strong>`;
		else if (m.type === 'italic') html = `<em>${html}</em>`;
		else if (m.type === 'underline') html = `<u>${html}</u>`;
		else if (m.type === 'strike') html = `<s>${html}</s>`;
		else if (m.type === 'link') {
			const href = safeHref(m.attrs?.href);
			if (href) html = `<a href="${esc(href)}" rel="noopener noreferrer nofollow" target="_blank">${html}</a>`;
		}
	}
	return html;
}

function render(n: RichNode): string {
	const inner = () => (n.content ?? []).map(render).join('');
	switch (n.type) {
		case 'doc':
			return inner();
		case 'text':
			return renderText(n);
		case 'paragraph':
			return `<p>${inner()}</p>`;
		case 'heading': {
			const l = n.attrs?.level === 3 ? 4 : 3; // sits under the page's own headings
			return `<h${l}>${inner()}</h${l}>`;
		}
		case 'bulletList':
			return `<ul>${inner()}</ul>`;
		case 'orderedList': {
			const start = Number(n.attrs?.start);
			return `<ol${Number.isInteger(start) && start > 1 ? ` start="${start}"` : ''}>${inner()}</ol>`;
		}
		case 'listItem':
			return `<li>${inner()}</li>`;
		case 'blockquote':
			return `<blockquote>${inner()}</blockquote>`;
		case 'horizontalRule':
			return '<hr>';
		case 'hardBreak':
			return '<br>';
		default:
			return '';
	}
}

/** HTML for a document. Always run documents through {@link cleanDoc} first (the server stores only clean ones). */
export function renderDoc(doc: RichNode | null): string {
	return doc ? render(doc) : '';
}

export function plainText(n: RichNode | null): string {
	if (!n) return '';
	if (n.type === 'text') return n.text ?? '';
	const block = ['paragraph', 'heading', 'listItem', 'blockquote'].includes(n.type);
	return (n.content ?? []).map(plainText).join(block ? '' : '\n') + (block ? '\n' : '');
}
