import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useFetcher } from 'react-router';
import { scoped } from '#lib/css.ts';
import PersonPicker from '#lib/PersonPicker.tsx';
import { fullName, initials, tidyGiven } from '#lib/people-format.ts';
import styles from './admin.users.MemberCard.module.css';

const c = scoped(styles);

type U = { id: number; email: string; given: string; surname: string; dob: string; age: number; role: string; status: string; person_id: number | null; linked_name: string | null; created_at: string };
/** What the members page's action answers. */
export type MemberResult = { error?: string; saved?: number; removed?: number };

const ROLES = [
	['viewer', 'Can view', 'Browse the tree and read memories, and share their own.'],
	['editor', 'Can edit', 'Also add and change people and relationships.'],
	['admin', 'Administrator', 'Also manage members, imports and backups.']
] as const;
const STATUSES = [
	['pending', 'Waiting for approval'],
	['active', 'Active'],
	['disabled', 'Blocked']
] as const;

const linkOf = (u: U) => ({ id: u.person_id, name: u.linked_name ? tidyGiven(u.linked_name) : '' });
const noop = () => () => {};

export default function MemberCard({
	u,
	saved = false,
	isMe = false,
	clock,
	onresult
}: {
	u: U;
	saved?: boolean;
	isMe?: boolean;
	/** The server's locale and time zone: used until hydration is done, so both renders agree. */
	clock?: { locale: string; zone: string };
	onresult?: (r: MemberResult) => void;
}) {
	const update = useFetcher<MemberResult>();
	const remove = useFetcher<MemberResult>();

	// The linked person can be changed with a search box; the hidden field holds the choice until saved.
	const [link, setLink] = useState<{ id: number | null; name: string }>(() => linkOf(u));
	const [role, setRole] = useState(u.role);
	const [status, setStatus] = useState(u.status);
	const [picking, setPicking] = useState(false);
	// Fresh data from the server (after any save) resets the card, as before.
	const [shown, setShown] = useState(u);
	if (shown !== u) {
		setShown(u);
		setLink(linkOf(u));
		setRole(u.role);
		setStatus(u.status);
	}

	// Answers go to the page (its message and "Saved"); after a save attempt the person search closes.
	useEffect(() => {
		if (update.data) onresult?.(update.data);
	}, [update.data]); // eslint-disable-line react-hooks/exhaustive-deps
	useEffect(() => {
		if (remove.data) onresult?.(remove.data);
	}, [remove.data]); // eslint-disable-line react-hooks/exhaustive-deps
	useEffect(() => {
		if (update.state === 'idle' && update.data) setPicking(false);
	}, [update.state, update.data]);
	// A card that is deleted, or approved (it moves to the other list), is gone before its answer arrives. Only a
	// post that worked reloads the list, so going away mid-post means it worked: say so on its behalf.
	const inflight = useRef<MemberResult | null>(null);
	const report = useRef(onresult);
	useEffect(() => {
		inflight.current = remove.state !== 'idle' ? { removed: u.id } : update.state !== 'idle' ? { saved: u.id } : null;
		report.current = onresult;
	});
	useEffect(
		() => () => {
			if (inflight.current) report.current?.(inflight.current);
		},
		[]
	);

	const dirty = link.id !== u.person_id || role !== u.role || status !== u.status;
	const hydrated = useSyncExternalStore(noop, () => true, () => false);
	const joined = new Date(u.created_at.replace(' ', 'T') + 'Z').toLocaleDateString(hydrated ? undefined : clock?.locale, {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: hydrated ? undefined : clock?.zone
	});

	return (
		<article className={c('member card', { pending: u.status === 'pending', off: u.status === 'disabled' })}>
			<div className={c('who')}>
				<span className={c('avatar')} aria-hidden="true">{initials(u)}</span>
				<div>
					<strong>{tidyGiven(u.given)} {u.surname}</strong>
					{isMe && <span className={c('you')}>You</span>}
					<div className={c('muted small')}>{u.email}</div>
					<div className={c('muted small')}>
						Born {u.dob} · age {u.age}
						{u.age < 18 ? ' · under 18, so read-only' : ''} · joined {joined}
					</div>
				</div>
			</div>

			<update.Form method="post" className={c('controls')}>
				<input type="hidden" name="intent" value="update" />
				<input type="hidden" name="id" value={u.id} />
				<input type="hidden" name="person_id" value={link.id ?? ''} />
				<div className={c('ctl')}>
					<label htmlFor={`role-${u.id}`}>Access</label>
					<select id={`role-${u.id}`} name="role" value={role} onChange={(e) => setRole(e.target.value)}>
						{ROLES.map(([v, label]) => (
							<option key={v} value={v}>{label}</option>
						))}
					</select>
					<p className={c('hint')}>{ROLES.find((r) => r[0] === role)?.[2]}</p>
				</div>
				<div className={c('ctl')}>
					<label htmlFor={`status-${u.id}`}>Status</label>
					<select id={`status-${u.id}`} name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
						{STATUSES.map(([v, label]) => (
							<option key={v} value={v}>{label}</option>
						))}
					</select>
				</div>
				<div className={c('ctl person')}>
					<span className={c('lbl')}>In the tree as</span>
					{picking ? (
						<>
							<PersonPicker
								label=""
								placeholder="Search for their person…"
								onpick={(p) => {
									setLink({ id: p.id, name: fullName(p) });
									setPicking(false);
								}}
							/>
							<button type="button" className={c('link small')} onClick={() => setPicking(false)}>Cancel</button>
						</>
					) : link.id ? (
						<div className={c('linked')}>
							<Link to={`/people/${link.id}`}>{link.name || `Person ${link.id}`}</Link>
							<button type="button" className={c('link small')} onClick={() => setPicking(true)}>Change</button>
							<button type="button" className={c('link small')} onClick={() => setLink({ id: null, name: '' })}>Unlink</button>
						</div>
					) : (
						<div className={c('linked')}>
							<span className={c('muted')}>Not linked</span>
							<button type="button" className={c('link small')} onClick={() => setPicking(true)}>Find their person</button>
						</div>
					)}
				</div>
				<div className={c('act')}>
					{u.status === 'pending' && !dirty ? (
						<button className={c('primary')} name="approve" value="1">Approve</button>
					) : (
						<button className={c({ primary: dirty })} disabled={!dirty}>Save</button>
					)}
					{saved && !dirty && <span className={c('ok small')}>Saved</span>}
				</div>
			</update.Form>

			{!isMe && (
				<remove.Form
					method="post"
					className={c('remove')}
					onSubmit={(e) => {
						if (!confirm(`Delete the account for ${u.email}? Their memories stay.`)) e.preventDefault();
					}}
				>
					<input type="hidden" name="intent" value="remove" />
					<input type="hidden" name="id" value={u.id} />
					<button className={c('link small danger-link')}>Delete account</button>
				</remove.Form>
			)}
		</article>
	);
}
