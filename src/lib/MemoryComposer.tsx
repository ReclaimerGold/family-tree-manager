// TODO(port): MemoryComposer — contract only; the memories agent replaces this file.
import type { PersonSummary } from './people-format.ts';
import type { RichNode } from './richtext.ts';
import type { WhenMode } from './memory-when.ts';

export type MemoryKind = 'story' | 'photo' | 'video';
export interface EditableMemory {
	id: number;
	kind: MemoryKind;
	title: string;
	doc: RichNode | null;
	caption: string;
	happened: string;
	happenedMode?: WhenMode;
	happenedTime?: string;
	media: { url: string; kind: 'image' | 'video' } | null;
	people: PersonSummary[];
}

export default function MemoryComposer(_props: {
	/** The person the memory is (first) about. */
	about: PersonSummary;
	/** Author initials (and picture) for the avatar. */
	me?: { given: string; surname: string; photo?: string | null } | null;
	/** Editing an existing memory instead of sharing a new one. */
	memory?: EditableMemory | null;
	/** Open straight away on this type. */
	startOpen?: MemoryKind | null;
	oncancel?: () => void;
	ondone?: () => void;
}) {
	return null;
}
