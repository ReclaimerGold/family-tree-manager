// A tree drawn for paper: the same layout as the map, as plain SVG so it prints sharply at any size.
import { useId } from 'react';
import { scoped } from './css.ts';
import { lifespan, nameParts } from './people-format.ts';
import { wrapWords, type Rect } from './print.ts';
import styles from './PrintChart.module.css';
import { BOX_H, BOX_W, type Layout, type Line } from './tree-layout.ts';

const c = scoped(styles);

const d = (l: Line) => 'M' + l.pts.map((p) => p.map((n) => Math.round(n * 10) / 10).join(' ')).join('L');

/** Name lines that fit the box: given names (wrapped if long), then the surname in bold. */
function label(p: Layout['boxes'][number]['person']) {
	const n = nameParts(p);
	const room = p.photo ? 17 : 23;
	const surname = [n.surname, n.suffix].filter(Boolean).join(' ');
	let given = n.given ? wrapWords(n.given, room, 1) : [];
	let small = false;
	if (n.given.length > room || surname.length > room) {
		small = true;
		given = n.given ? wrapWords(n.given, room + 3, surname ? 2 : 3) : [];
	}
	const sn = surname ? wrapWords(surname, small ? room + 3 : room, 1)[0] : '';
	if (!given.length && !sn) given = ['Unknown'];
	return { given, sn, small };
}

export default function PrintChart({
	layout,
	view,
	width,
	height,
	focusId = null,
	meId = null
}: {
	layout: Layout;
	/** The part of the drawing to show (layout units). */
	view: Rect;
	/** Largest size on the page, CSS px. It shrinks to fit whatever paper it is actually printed on. */
	width: number;
	height: number;
	focusId?: number | null;
	meId?: number | null;
}) {
	// the same on the server and in the browser (clip-path ids must be unique on a page with many charts)
	const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
	const inView = (r: Rect) => r.x < view.x + view.width && view.x < r.x + r.width && r.y < view.y + view.height && view.y < r.y + r.height;
	const boxes = layout.boxes.filter((b) => inView({ x: b.x, y: b.y, width: BOX_W, height: BOX_H }));
	const birth = layout.lines.filter((l) => !l.link).map(d).join('');
	const adopted = layout.lines.filter((l) => l.link === 'adopted').map(d).join('');
	const step = layout.lines.filter((l) => l.link && l.link !== 'adopted').map(d).join('');

	return (
		<svg
			className={c('printchart')}
			viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
			style={{ maxWidth: `${width}px`, maxHeight: `${height}px` }}
			preserveAspectRatio="xMidYMid meet"
			role="img"
			aria-label="Family tree chart"
			fontFamily="Arial, Helvetica, sans-serif"
		>
			<defs>
				<clipPath id={`box-${uid}`}>
					<rect width={BOX_W} height={BOX_H} rx="10" />
				</clipPath>
				<clipPath id={`face-${uid}`}>
					<circle cx="29" cy={BOX_H / 2} r="17" />
				</clipPath>
			</defs>
			<g fill="none" stroke="#6f5e56" strokeWidth="2" strokeLinejoin="round">
				<path d={birth} />
				<path d={adopted} strokeDasharray="9 6" />
				<path d={step} strokeDasharray="2 5" strokeLinecap="round" />
			</g>
			{boxes.map((b) => {
				const p = b.person;
				const dead = !!p.deceased || p.death_year != null;
				const l = label(p);
				const years = lifespan(p);
				const cx = p.photo ? 106 : 87;
				const lines = l.given.length + (l.sn ? 1 : 0) + (years ? 1 : 0);
				const lh = l.small ? 12.5 : 14.5;
				const top = BOX_H / 2 - (lines * lh) / 2 + lh * 0.75;
				return (
					<g
						key={b.key}
						transform={`translate(${b.x} ${b.y})`}
						className={c('pbox', `sex-${p.sex}`, {
							dead,
							ghost: b.role === 'ghost',
							focus: p.id === focusId && b.role !== 'ghost',
							me: p.id === meId
						})}
					>
						<rect className={c('card')} width={BOX_W} height={BOX_H} rx="10" />
						<rect className={c('accent')} width="5" height={BOX_H} clipPath={`url(#box-${uid})`} />
						{p.photo && (
							<>
								<circle className={c('ring')} cx="29" cy={BOX_H / 2} r="18.5" />
								<image href={p.photo} x="12" y={BOX_H / 2 - 17} width="34" height="34" preserveAspectRatio="xMidYMid slice" clipPath={`url(#face-${uid})`} />
							</>
						)}
						<text x={cx} y={top} textAnchor="middle" fontSize={l.small ? 11 : 13} fill="#2b2420">
							{l.given.map((g, i) => (
								<tspan key={i} x={cx} dy={i ? lh : 0}>
									{g}
								</tspan>
							))}
							{/* a space between the lines, as before: copied or searched text reads "Ada Lovelace", not "AdaLovelace" */}
							{' '}
							{l.sn && (
								<tspan x={cx} dy={l.given.length ? lh : 0} fontWeight="700">
									{l.sn}
								</tspan>
							)}{' '}
							{years && (
								<tspan x={cx} dy={lh} fontSize="10.5" fill="#6b5e55">
									{years}
								</tspan>
							)}
						</text>
					</g>
				);
			})}
		</svg>
	);
}
