import { describe, expect, it } from 'vitest';
import { cleanDoc, plainText, renderDoc } from './richtext';
import { sniff } from './server/media';

describe('stories', () => {
	it('keeps formatting it knows and escapes all text', () => {
		const doc = cleanDoc({
			type: 'doc',
			content: [
				{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Grandpa <b>' }] },
				{ type: 'paragraph', content: [{ type: 'text', text: 'He said "hi"', marks: [{ type: 'bold' }, { type: 'italic' }] }] },
				{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'fishing' }] }] }] }
			]
		});
		expect(renderDoc(doc)).toBe('<h3>Grandpa &lt;b&gt;</h3><p><em><strong>He said &quot;hi&quot;</strong></em></p><ul><li><p>fishing</p></li></ul>');
	});

	it('drops anything outside the allowlist, including script links and raw HTML nodes', () => {
		const doc = cleanDoc(
			JSON.stringify({
				type: 'doc',
				content: [
					{ type: 'paragraph', content: [{ type: 'text', text: 'click', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] },
					{ type: 'paragraph', content: [{ type: 'text', text: 'ok', marks: [{ type: 'link', attrs: { href: 'https://example.com/a"b' } }] }] },
					{ type: 'html', content: [{ type: 'text', text: '<script>' }] },
					{ type: 'image', attrs: { src: 'x', onerror: 'alert(1)' } },
					{ type: 'paragraph', attrs: { style: 'color:red' }, content: [{ type: 'text', text: 'plain', marks: [{ type: 'textStyle' }] }] }
				]
			})
		);
		const html = renderDoc(doc);
		expect(html).toBe('<p>click</p><p><a href="https://example.com/a&quot;b" rel="noopener noreferrer nofollow" target="_blank">ok</a></p><p>plain</p>');
		expect(html).not.toMatch(/javascript|script|onerror|style/);
	});

	it('rejects empty or malformed documents', () => {
		expect(cleanDoc(null)).toBeNull();
		expect(cleanDoc('not json')).toBeNull();
		expect(cleanDoc({ type: 'paragraph' })).toBeNull();
		expect(cleanDoc({ type: 'doc', content: [{ type: 'paragraph' }] })).toBeNull();
		expect(plainText(cleanDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }))).toBe('x\n');
	});
});

describe('upload sniffing', () => {
	const b = (...xs: (number | string)[]) => Uint8Array.from(xs.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])));
	it('identifies files by their bytes, not their name', () => {
		expect(sniff(b(0xff, 0xd8, 0xff, 0xe0))).toMatchObject({ kind: 'image', mime: 'image/jpeg' });
		expect(sniff(b(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a))).toMatchObject({ kind: 'image', mime: 'image/png' });
		expect(sniff(b(0, 0, 0, 0x20, 'ftypqt  '))).toMatchObject({ kind: 'video', ext: 'mov' });
		expect(sniff(b(0, 0, 0, 0x20, 'ftypisom'))).toMatchObject({ kind: 'video', mime: 'video/mp4' });
		expect(sniff(b(0, 0, 0, 0x20, 'ftypheic'))).toEqual({ heic: true });
		expect(sniff(b('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
		expect(sniff(b('<html><script>'))).toBeNull();
	});
});
