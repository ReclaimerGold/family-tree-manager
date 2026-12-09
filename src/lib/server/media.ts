import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { getDb } from './db';
import { UserError } from './people';

export const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
/** Longest edge of stored photos. Big enough for a full-screen view, small enough for phones. */
const MAX_EDGE = 2560;

export type MediaKind = 'image' | 'video';
export interface MediaRow {
	id: number;
	file: string;
	kind: MediaKind;
	mime: string;
	bytes: number;
	width: number | null;
	height: number | null;
	user_id: number | null;
}

export const uploadDir = () => process.env.UPLOAD_DIR ?? join(dirname(process.env.DATABASE_PATH ?? './data/family.db'), 'uploads');
export const mediaUrl = (file: string) => `/media/${file}`;

/** Identify a file from its first bytes. The browser's claimed type is never trusted. */
export function sniff(head: Uint8Array): { kind: MediaKind; mime: string; ext: string } | { heic: true } | null {
	const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => head[i + k] === b);
	const ascii = (i: number, n: number) => String.fromCharCode(...head.slice(i, i + n));
	if (at(0, 0xff, 0xd8, 0xff)) return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' };
	if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { kind: 'image', mime: 'image/png', ext: 'png' };
	if (ascii(0, 4) === 'GIF8') return { kind: 'image', mime: 'image/gif', ext: 'gif' };
	if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return { kind: 'image', mime: 'image/webp', ext: 'webp' };
	if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return { kind: 'video', mime: 'video/webm', ext: 'webm' };
	if (ascii(4, 4) === 'ftyp') {
		const brand = ascii(8, 4);
		if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return { heic: true };
		if (brand === 'avif' || brand === 'avis') return { kind: 'image', mime: 'image/avif', ext: 'avif' };
		// MP4, M4V, iPhone .mov ("qt  ") and 3GP. QuickTime files are served as MP4 so Chrome and Firefox will try them.
		return { kind: 'video', mime: 'video/mp4', ext: brand === 'qt  ' ? 'mov' : 'mp4' };
	}
	return null;
}

const newName = (ext: string) => `${randomBytes(16).toString('base64url')}.${ext}`;

/**
 * Store an upload streamed from the browser. Photos are re-encoded (rotated upright, resized, and stripped of
 * metadata such as GPS location). Videos are kept as they are.
 */
export async function saveUpload(body: ReadableStream<Uint8Array>, want: MediaKind, userId: number): Promise<MediaRow> {
	const dir = uploadDir();
	mkdirSync(join(dir, 'tmp'), { recursive: true });
	const tmp = join(dir, 'tmp', newName('part'));
	const max = want === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;

	let bytes = 0;
	let head = new Uint8Array(0);
	const out = createWriteStream(tmp);
	try {
		for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
			bytes += chunk.length;
			if (bytes > max) throw new UserError(`That file is too large (the limit is ${Math.round(max / 1024 / 1024)} MB).`);
			if (head.length < 32) head = Uint8Array.from([...head, ...chunk.slice(0, 32 - head.length)]);
			if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
		}
		await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
	} catch (e) {
		out.destroy();
		safeUnlink(tmp);
		throw e;
	}

	try {
		if (!bytes) throw new UserError('The file was empty.');
		const type = sniff(head);
		if (type && 'heic' in type)
			throw new UserError('HEIC photos can’t be shown in most browsers. Please share it as a JPEG (on iPhone: Share → Save as JPEG, or Settings → Camera → Formats → Most Compatible).');
		if (!type) throw new UserError(want === 'video' ? 'That doesn’t look like a video (MP4, MOV or WebM).' : 'That doesn’t look like a photo (JPEG, PNG, WebP, GIF or AVIF).');
		if (type.kind !== want) throw new UserError(want === 'video' ? 'That file is a photo. Choose “Photo” instead.' : 'That file is a video. Choose “Video” instead.');

		let file: string;
		let mime = type.mime;
		let width: number | null = null;
		let height: number | null = null;
		let size = bytes;
		if (type.kind === 'image') {
			const img = sharp(tmp, { failOn: 'error', animated: type.mime === 'image/gif' || type.mime === 'image/webp' });
			const meta = await img.metadata();
			if ((meta.pages ?? 1) > 1) {
				// Keep animations as uploaded (sharp would flatten them).
				file = newName(type.ext);
				await rename(tmp, join(dir, file));
				width = meta.width ?? null;
				height = meta.pageHeight ?? meta.height ?? null;
			} else {
				const alpha = !!meta.hasAlpha;
				const pipeline = sharp(tmp, { failOn: 'error' }).rotate().resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true });
				const { data, info } = await (alpha ? pipeline.webp({ quality: 86 }) : pipeline.jpeg({ quality: 86, mozjpeg: true })).toBuffer({ resolveWithObject: true });
				file = newName(alpha ? 'webp' : 'jpg');
				mime = alpha ? 'image/webp' : 'image/jpeg';
				await writeFile(join(dir, file), data);
				safeUnlink(tmp);
				width = info.width;
				height = info.height;
				size = data.length;
			}
		} else {
			file = newName(type.ext);
			await rename(tmp, join(dir, file));
		}

		const r = getDb()
			.prepare('INSERT INTO media (file, kind, mime, bytes, width, height, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
			.run(file, type.kind, mime, size, width, height, userId);
		return { id: Number(r.lastInsertRowid), file, kind: type.kind, mime, bytes: size, width, height, user_id: userId };
	} catch (e) {
		safeUnlink(tmp);
		if (e instanceof UserError) throw e;
		if (e instanceof Error && /unsupported image format|Input file|corrupt|VipsJpeg|bad seek/i.test(e.message)) throw new UserError('That photo couldn’t be read. Is the file damaged?');
		throw e;
	}
}

function safeUnlink(path: string) {
	try {
		unlinkSync(path);
	} catch {
		/* already gone */
	}
}

export function getMediaByFile(file: string): MediaRow | undefined {
	if (!/^[A-Za-z0-9_-]{22}\.(jpg|png|gif|webp|avif|mp4|mov|webm)$/.test(file)) return undefined;
	return getDb().prepare('SELECT * FROM media WHERE file = ?').get(file) as MediaRow | undefined;
}

export function getMedia(id: number): MediaRow | undefined {
	return getDb().prepare('SELECT * FROM media WHERE id = ?').get(id) as MediaRow | undefined;
}

/** Stream a stored file, honouring Range requests (needed for video seeking, and by Safari to play video at all). */
export function serveMedia(m: MediaRow, range: string | null): Response {
	const path = join(uploadDir(), m.file);
	let size: number;
	try {
		size = statSync(path).size;
	} catch {
		return new Response('Not found', { status: 404 });
	}
	const headers: Record<string, string> = {
		'Content-Type': m.mime,
		'Accept-Ranges': 'bytes',
		'Cache-Control': 'private, max-age=31536000, immutable',
		'Content-Disposition': 'inline',
		'Content-Security-Policy': "default-src 'none'; sandbox"
	};
	const match = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
	if (match && (match[1] || match[2])) {
		let start = match[1] ? Number(match[1]) : size - Number(match[2]);
		let end = match[1] && match[2] ? Number(match[2]) : size - 1;
		start = Math.max(0, start);
		end = Math.min(size - 1, end);
		if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
		const stream = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream;
		return new Response(stream, {
			status: 206,
			headers: { ...headers, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` }
		});
	}
	const stream = Readable.toWeb(createReadStream(path)) as ReadableStream;
	return new Response(stream, { headers: { ...headers, 'Content-Length': String(size) } });
}

/** Uploads that never ended up in a memory (abandoned posts) are removed after a day. */
export function purgeOrphanMedia() {
	const db = getDb();
	const rows = db
		.prepare(
			`SELECT id, file FROM media m
			  WHERE NOT EXISTS (SELECT 1 FROM memory_media WHERE media_id = m.id)
			    AND NOT EXISTS (SELECT 1 FROM memories WHERE media_id = m.id)
			    AND NOT EXISTS (SELECT 1 FROM persons WHERE photo_id = m.id)
			    AND NOT EXISTS (SELECT 1 FROM pets WHERE photo_id = m.id)
			    AND created_at < datetime('now', '-1 day')`
		)
		.all() as { id: number; file: string }[];
	for (const r of rows) {
		safeUnlink(join(uploadDir(), r.file));
		db.prepare('DELETE FROM media WHERE id = ?').run(r.id);
	}
}

/** Whether a memory, a person or a pet still uses this upload. */
export function mediaInUse(id: number): boolean {
	return !!getDb()
		.prepare(
			`SELECT EXISTS (SELECT 1 FROM memory_media WHERE media_id = @id) OR EXISTS (SELECT 1 FROM memories WHERE media_id = @id)
			     OR EXISTS (SELECT 1 FROM persons WHERE photo_id = @id) OR EXISTS (SELECT 1 FROM pets WHERE photo_id = @id) AS used`
		)
		.pluck()
		.get({ id });
}

/**
 * Give a person or a pet a profile picture (an image this user just uploaded), or take it away with null.
 * The picture it replaces is deleted unless something else also uses it.
 */
export function setProfilePhoto(table: 'persons' | 'pets', id: number, mediaId: number | null, userId: number) {
	const db = getDb();
	const row = db.prepare(`SELECT photo_id FROM ${table} WHERE id = ?`).get(id) as { photo_id: number | null } | undefined;
	if (!row) throw new UserError(table === 'pets' ? 'That pet is no longer in the tree.' : 'That person no longer exists.');
	if (mediaId != null) {
		const m = getMedia(mediaId);
		if (!m || m.kind !== 'image') throw new UserError('That picture couldn’t be found. Please upload it again.');
		if (m.user_id !== userId) throw new UserError('Please upload the picture again.');
	}
	db.prepare(`UPDATE ${table} SET photo_id = ?, updated_at = datetime('now') WHERE id = ?`).run(mediaId, id);
	const old = row.photo_id;
	if (old != null && old !== mediaId && !mediaInUse(old)) deleteMediaFile(old);
}

export const setPersonPhoto = (personId: number, mediaId: number | null, userId: number) => setProfilePhoto('persons', personId, mediaId, userId);

export function deleteMediaFile(id: number) {
	const m = getMedia(id);
	if (!m) return;
	getDb().prepare('DELETE FROM media WHERE id = ?').run(id);
	safeUnlink(join(uploadDir(), m.file));
}
