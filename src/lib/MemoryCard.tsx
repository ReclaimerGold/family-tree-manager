// TODO(port): MemoryCard — contract only; the memories agent replaces this file.
import type { PersonSummary } from './people-format.ts';
import type { RichNode } from './richtext.ts';
import type { WhenMode } from './memory-when.ts';

export interface MemoryCardData {
	id: number;
	kind: 'story' | 'photo' | 'video';
	title: string;
	doc: RichNode | null;
	html: string;
	caption: string;
	happened: string;
	happenedMode?: WhenMode;
	happenedTime?: string;
	createdAt: string;
	updatedAt: string;
	media: { url: string; kind: 'image' | 'video'; width: number | null; height: number | null } | null;
	author: { id: number | null; name: string; personId: number | null; photo?: string | null };
	/** e.g. "Timothy’s son", worked out on the server. */
	authorRelation?: string;
	people: PersonSummary[];
	mine: boolean;
	canDelete: boolean;
}

export default function MemoryCard(_props: {
	m: MemoryCardData;
	/** The person whose page this is (to leave them out of "also about"). */
	about?: PersonSummary | null;
	/** Show who the memory is about (on the family-wide feed). */
	showAbout?: boolean;
	me?: { given: string; surname: string; photo?: string | null } | null;
}) {
	return null;
}
