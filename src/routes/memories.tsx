import { Link, useNavigate } from 'react-router';
import { scoped } from '#lib/css.ts';
import MemoryCard from '#lib/MemoryCard.tsx';
import PersonPicker from '#lib/PersonPicker.tsx';
import { PinIcon } from '#lib/PlaceField.tsx';
import { useUser } from '#lib/user.ts';
import { getUser } from '#lib/server/context.ts';
import { audit } from '#lib/server/db.ts';
import { requireReader } from '#lib/server/guards.ts';
import { error, fail } from '#lib/server/http.ts';
import { createMemory, deleteMemory, listMemories, readMemoryInput, updateMemory, withAuthorRelations } from '#lib/server/memories.ts';
import { UserError } from '#lib/server/people.ts';
import type { Route } from './+types/memories';
import styles from './memories.module.css';

const c = scoped(styles);
const PAGE = 20;

export function loader({ request, context }: Route.LoaderArgs) {
	const user = requireReader(getUser(context));
	const url = new URL(request.url);
	const before = Number(url.searchParams.get('before')) || undefined;
	const k = url.searchParams.get('kind');
	const kind = k === 'story' || k === 'photo' || k === 'video' ? k : undefined;
	const list = listMemories(user, { limit: PAGE + 1, before, kind });
	return { memories: withAuthorRelations(list.slice(0, PAGE)), next: list.length > PAGE ? list[PAGE - 1].id : null, paged: !!before, kind: kind ?? null };
}

const num = (v: FormDataEntryValue | null) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 ? n : null;
};

/** Runs a memory action, turning expected problems into a message for the composer. */
function memoryAction(fn: () => void) {
	try {
		fn();
	} catch (e) {
		if (e instanceof UserError) return fail(400, { memoryError: e.message });
		throw e;
	}
	return { memorySaved: true };
}

/**
 * Every memory change, from whichever page the composer or card is on (the feed, a person's page):
 * intent = share | edit | delete.
 */
export async function action({ request, context }: Route.ActionArgs) {
	const user = requireReader(getUser(context));
	const fd = await request.formData();
	switch (fd.get('intent')) {
		case 'share': {
			const input = readMemoryInput(fd);
			// nobody chosen: it's about the person whose page it was shared from
			const about = num(fd.get('about'));
			const aboutPet = num(fd.get('about_pet'));
			if (!input.people.length && !input.pets.length) {
				if (about) input.people = [about];
				else if (aboutPet) input.pets = [aboutPet];
			}
			return memoryAction(() => {
				const mid = createMemory(input, user);
				audit(user.id, 'share-memory', `memory ${mid} (${input.kind}) about ${input.people.join(',')}${input.pets.length ? ` pets ${input.pets.join(',')}` : ''}`);
			});
		}
		case 'edit': {
			const mid = Number(fd.get('id'));
			return memoryAction(() => {
				updateMemory(mid, readMemoryInput(fd), user);
				audit(user.id, 'edit-memory', `memory ${mid}`);
			});
		}
		case 'delete': {
			const mid = Number(fd.get('id'));
			return memoryAction(() => {
				deleteMemory(mid, user);
				audit(user.id, 'delete-memory', `memory ${mid}`);
			});
		}
	}
	error(400, 'Unknown action');
}

const KINDS = [
	[null, 'All'],
	['story', 'Stories'],
	['photo', 'Photos'],
	['video', 'Videos']
] as const;
const href = (kind: string | null, before?: number | null) => {
	const sp = new URLSearchParams();
	if (kind) sp.set('kind', kind);
	if (before) sp.set('before', String(before));
	const s = sp.toString();
	return `/memories${s ? `?${s}` : ''}`;
};

export default function Memories({ loaderData: data }: Route.ComponentProps) {
	const canPost = useUser()?.canPost;
	const navigate = useNavigate();
	const noun = data.kind === 'story' ? 'stories' : data.kind === 'photo' ? 'photos' : data.kind === 'video' ? 'videos' : 'memories';

	return (
		<div className={c('wrap')}>
			<title>Memories · Family Tree Manager</title>
			<div className={c('titlerow')}>
				<h1>Memories</h1>
				<Link className={c('btn small maplink')} to="/places">
					<PinIcon size={14} /> Places
				</Link>
			</div>
			<p className={c('muted lead')}>Stories, photos and videos shared by the family, newest first.</p>

			{canPost && (
				<div className={c('sharebox card')}>
					<strong>Share a memory</strong>
					<PersonPicker
						label=""
						placeholder="Who (or which pet) is it about? Start typing a name…"
						onpick={(p) => navigate(`/people/${p.id}?share=1#memories`)}
						onpickPet={(p) => navigate(`/pets/${p.id}?share=1#memories`)}
					/>
				</div>
			)}

			<div className={c('chips')} role="group" aria-label="Show">
				{KINDS.map(([k, label]) => (
					<Link key={label} className={c('chipbtn', { on: data.kind === k })} aria-current={data.kind === k ? 'true' : undefined} to={href(k)}>
						{label}
					</Link>
				))}
			</div>

			<div className={c('memories')}>
				<div className={c('feed')}>
					{data.memories.length ? (
						data.memories.map((m) => <MemoryCard key={m.id} m={m} showAbout />)
					) : (
						<div className={c('empty')}>
							{data.kind ? (
								<>
									<p>{`No ${noun} have been shared yet.`}</p>
									<Link className={c('btn small')} to="/memories">
										Show everything
									</Link>
								</>
							) : (
								<>
									<p>
										<strong>Nothing has been shared yet.</strong>
									</p>
									<p className={c('muted')}>
										Pick someone above, or find them on the <Link to="/">family tree</Link>, and be the first to share a story or photo of them.
									</p>
								</>
							)}
						</div>
					)}
				</div>
			</div>

			{(data.paged || data.next) && (
				<nav className={c('row spread')} style={{ marginTop: '1.2rem' }} aria-label="Pages">
					{data.paged ? (
						<Link className={c('btn small')} to={href(data.kind)}>
							← Newest
						</Link>
					) : (
						<span></span>
					)}
					{data.next && (
						<Link className={c('btn small')} to={href(data.kind, data.next)}>
							Older →
						</Link>
					)}
				</nav>
			)}
		</div>
	);
}
