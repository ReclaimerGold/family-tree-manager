import { useEffect, useState } from 'react';
import { useFetcher } from 'react-router';
import { STATUS_CHOICES, hasMarriage, type CoupleStatus } from './couples.ts';
import DateField from './DateField.tsx';
import { LINK_CHOICES, type Link } from './links.ts';
import { fullName, type PersonSummary } from './people-format.ts';
import PersonPicker from './PersonPicker.tsx';

// Words for the choice, from the side of the person whose page this is.
const PARENT_LABEL: Record<Link, string> = { birth: 'Birth parent', adopted: 'Adoptive parent', step: 'Step-parent', foster: 'Foster parent', guardian: 'Guardian' };
const CHILD_LABEL: Record<Link, string> = { birth: 'Birth child', adopted: 'Adopted child', step: 'Stepchild (my partner’s child)', foster: 'Foster child', guardian: 'Ward' };

/**
 * "Add a parent / partner / child" on a person's page: pick someone already in the tree or create them, and link
 * them up. Posts `intent=addRelative` to the page's own action.
 */
export default function RelativeForm({
	kind,
	label,
	partners = [],
	parents = []
}: {
	kind: 'parent' | 'spouse' | 'child';
	label: string;
	partners?: (PersonSummary | null)[];
	/** For "add a parent": the parents already recorded, so a step-parent can be married to one of them. */
	parents?: PersonSummary[];
}) {
	const fetcher = useFetcher<{ kind?: string; success?: boolean; error?: string }>();
	const [link, setLink] = useState<Link>('birth');
	const [status, setStatus] = useState<CoupleStatus>('married');
	const [partnerOf, setPartnerOf] = useState('');

	// The same partner can appear twice if a couple was recorded twice; list each person once.
	const choices = partners.filter((pt, i): pt is PersonSummary => !!pt && partners.findIndex((x) => x?.id === pt.id) === i);
	const [open, setOpen] = useState(false);
	// Start the form again after a successful add.
	const [n, setN] = useState(0);
	const result = fetcher.state === 'idle' ? fetcher.data : undefined;
	useEffect(() => {
		if (!result?.success) return;
		setN((x) => x + 1);
		setOpen(false);
		setLink('birth');
		setStatus('married');
		setPartnerOf('');
	}, [result]);

	return (
		<details className="add" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
			<summary>{label}</summary>
			<fetcher.Form className="card" method="post" key={n}>
				<input type="hidden" name="intent" value="addRelative" />
				<input type="hidden" name="kind" value={kind} />
				{result?.error && (
					<div className="error" role="alert">
						{result.error}
					</div>
				)}
				<PersonPicker />
				<p className="hint">…or leave that blank and create someone new:</p>
				<div className="row">
					<div style={{ flex: 1 }}>
						<label htmlFor={`${kind}-given`}>First name</label>
						<input id={`${kind}-given`} name="given" type="text" />
					</div>
					<div style={{ flex: 1 }}>
						<label htmlFor={`${kind}-surname`}>Last name</label>
						<input id={`${kind}-surname`} name="surname" type="text" />
					</div>
				</div>
				<div className="row" style={{ alignItems: 'flex-start' }}>
					<div style={{ flex: 1 }}>
						<label htmlFor={`${kind}-sex`}>Sex</label>
						<select id={`${kind}-sex`} name="sex">
							<option value="U">Unknown</option>
							<option value="M">Male</option>
							<option value="F">Female</option>
						</select>
					</div>
					<div style={{ flex: 1.6 }}>
						<DateField name="birth_date" label="Born" id={`${kind}-birth`} />
					</div>
				</div>
				{kind === 'spouse' && (
					<>
						<label htmlFor="m-status">Relationship</label>
						<select id="m-status" name="status" value={status} onChange={(e) => setStatus(e.target.value as CoupleStatus)}>
							{STATUS_CHOICES.map((ch) => (
								<option key={ch.value} value={ch.value}>
									{ch.label}
								</option>
							))}
						</select>
						{hasMarriage(status) && (
							<div className="row" style={{ alignItems: 'flex-start' }}>
								<div style={{ flex: 1.6 }}>
									<DateField name="marriage_date" label="Married" id="m-date" />
								</div>
								<div style={{ flex: 1 }}>
									<label htmlFor="m-place">Place</label>
									<input id="m-place" name="marriage_place" type="text" />
								</div>
							</div>
						)}
					</>
				)}
				{kind !== 'spouse' && (
					<>
						<label htmlFor={`${kind}-link`}>Relationship</label>
						<select id={`${kind}-link`} name="link" value={link} onChange={(e) => setLink(e.target.value as Link)}>
							{LINK_CHOICES.map((ch) => (
								<option key={ch.value} value={ch.value}>
									{(kind === 'parent' ? PARENT_LABEL : CHILD_LABEL)[ch.value]}
								</option>
							))}
						</select>
					</>
				)}
				{kind === 'parent' && link !== 'birth' && parents.length > 0 && (
					<>
						<label htmlFor="partner-of">Partner of</label>
						<select id="partner-of" name="partner_of" value={partnerOf} onChange={(e) => setPartnerOf(e.target.value)}>
							<option value="">Nobody here</option>
							{parents.map((pt) => (
								<option key={pt.id} value={pt.id}>
									{fullName(pt)}
								</option>
							))}
						</select>
						<p className="hint">
							{link === 'adopted'
								? 'For a step-parent adoption, choose the parent who is their partner. Leave it as “Nobody here” for adoptive parents of their own.'
								: 'e.g. a stepfather who is the mother’s partner: the child is shown under that couple.'}
						</p>
						{partnerOf && (
							<>
								<label htmlFor="p-status">Are they married?</label>
								<select id="p-status" name="status" value={status} onChange={(e) => setStatus(e.target.value as CoupleStatus)}>
									{STATUS_CHOICES.map((ch) => (
										<option key={ch.value} value={ch.value}>
											{ch.label}
										</option>
									))}
								</select>
								<p className="hint">If the two are already recorded as a couple, this is left as it is: change it on either one's page.</p>
							</>
						)}
					</>
				)}
				{kind === 'child' && choices.length > 0 && (
					<>
						<label htmlFor="other-parent">Other parent</label>
						<select id="other-parent" name="other_parent_id">
							<option value="">{link === 'step' ? 'Choose the child’s parent' : 'None / unknown'}</option>
							{choices.map((pt) => (
								<option key={pt.id} value={pt.id}>
									{fullName(pt)}
								</option>
							))}
						</select>
					</>
				)}
				<p>
					<button>Add</button>
				</p>
			</fetcher.Form>
		</details>
	);
}
