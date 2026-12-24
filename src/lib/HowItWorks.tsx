/**
 * "How it works": a short animated film of the site, drawn live in the site's own style (no video file).
 * A clock moves through the scenes; each scene is plain HTML/SVG whose CSS animations restart when it's shown,
 * and pause when the film is paused.
 * Music: J.S. Bach, Prelude No. 1 in C major (BWV 846), recording from Musopen, CC0 / public domain
 * (https://commons.wikimedia.org/wiki/File:JS_Bach_-_Well_Tempered_Clavier_-_Prelude_in_Fugue_No.1_in_C_major.ogg).
 * It follows the film's clock: plays, pauses and seeks with it.
 */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { scoped } from './css.ts';
import { useClientWidth, useStoredState } from './hooks.ts';
import styles from './HowItWorks.module.css';

const c = scoped(styles);
/** Inline style with custom properties (`--d`, `--k`…). */
const sv = (o: Record<string, string | number>) => o as CSSProperties;

const SCENES = [
	{ title: 'Your whole family on one map', sub: 'Drag to explore · scroll or pinch to zoom', dur: 7.5 },
	{ title: 'Tap anyone', sub: 'See who they are to you, and the path between you', dur: 7.5 },
	{ title: 'Everyone gets a page', sub: 'Their family, life story and details in one place', dur: 7 },
	{ title: 'Add family in a few taps', sub: 'Birth, adopted, step or foster: every link is drawn', dur: 8 },
	{ title: 'Share memories', sub: 'Stories, photos and videos, tagged to the people in them', dur: 8 },
	{ title: 'Clear dates, rich details', sub: 'One way to enter every date · appearance, background, life events', dur: 8 },
	{ title: 'Bring the family in', sub: 'Join with your name and birthday, and find yourself in the tree', dur: 7 },
	{ title: 'That’s how it works', sub: '', dur: 4 }
];
const starts = SCENES.map((_, i) => SCENES.slice(0, i).reduce((a, s) => a + s.dur, 0));
const total = SCENES.reduce((a, s) => a + s.dur, 0);
const CHAPTERS = SCENES.slice(0, -1); // the end card isn't a chapter
const VOLUME = 0.45;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const TREE_LINES = ['M400 96H430', 'M415 96V160', 'M235 160H415', 'M235 160V200', 'M415 160V200', 'M490 226H520', 'M505 226V290', 'M415 290H595', 'M415 290V330', 'M595 290V330'];
const TREE_PEOPLE = [
	{ x: 250, y: 70, n: 'Walter', s: 'Hansen', yr: '1928–2009', sex: 'M' },
	{ x: 430, y: 70, n: 'Rose', s: 'Hansen', yr: '1931–2014', sex: 'F', rose: true },
	{ x: 160, y: 200, n: 'Tom', s: 'Hansen', yr: 'b. 1955', sex: 'M' },
	{ x: 340, y: 200, n: 'Ellen', s: 'Morgan', yr: 'b. 1958', sex: 'F' },
	{ x: 520, y: 200, n: 'David', s: 'Morgan', yr: 'b. 1956', sex: 'M' },
	{ x: 340, y: 330, n: 'Sam', s: 'Morgan', yr: 'b. 1994', sex: 'M', you: true },
	{ x: 520, y: 330, n: 'Lily', s: 'Morgan', yr: 'b. 1997', sex: 'F' }
];
const BRANCHES = [
	{ x: 70, y: 110, name: 'Berg', n: 38 },
	{ x: 740, y: 90, name: 'Larsen', n: 54 },
	{ x: 750, y: 300, name: 'Olsen', n: 21 },
	{ x: 90, y: 280, name: 'Nygaard', n: 17 }
];
const LIFE = [
	['3 Mar 1931', 'Born', 'Bergen, Norway'],
	['1952', 'Immigration', 'New York'],
	['14 Jun 1953', 'Married Walter', 'Minneapolis'],
	['1958', 'Daughter born', 'Ellen'],
	['1953–1990', 'Residence', 'Appleton, MN']
];
const FACTS = [
	['Hair', 'Auburn'],
	['Eyes', 'Green'],
	['Height', '5 ft 7 in'],
	['Religion', 'Lutheran'],
	['Languages', 'English, Norwegian']
];

function Cursor({ name, dur, d }: { name: string; dur: string; d: string }) {
	return (
		<div className={c('cursor a')} style={sv({ animationName: name, animationDuration: dur, '--d': d })}>
			<svg viewBox="0 0 24 24" width="26" height="26">
				<path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.8L4 19z" />
			</svg>
		</div>
	);
}

function Ripple({ x, y, d }: { x: number; y: number; d: string }) {
	return <span className={c('ripple a')} style={sv({ left: `${x}px`, top: `${y}px`, '--d': d })}></span>;
}

export default function HowItWorks({ compact = false }: { compact?: boolean }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const music = useRef<HTMLAudioElement>(null);
	const listEl = useRef<HTMLOListElement>(null);
	const screen = useRef<HTMLDivElement>(null);
	// the clock: a ref so the frame loop, seeks and the music read it at once; mirrored into state for drawing
	const tRef = useRef(0);
	const raf = useRef(0);
	const last = useRef(0);
	const [t, setT] = useState(0);
	const [playing, setPlaying] = useState(false);
	const [seeks, setSeeks] = useState(0);
	const width = useClientWidth(screen, 960);
	// the labelled chapter list under the player; folded away on short screens to leave room for the picture
	// on wide screens it sits beside the picture (costing no height); below it otherwise
	// (the server can't know the screen: it starts open and is decided after mount, while the dialog is still shut)
	const [showList, setShowList] = useState(true);
	const [mutedPref, setMutedPref] = useStoredState<'0' | '1'>('howit-muted', '0');
	const muted = mutedPref === '1';
	const [reduced, setReduced] = useState(false);

	const scene = Math.max(0, starts.findLastIndex((s) => t >= s - 1e-6));
	const k = width / 960;

	useEffect(() => {
		setShowList(innerHeight > 620 || (innerHeight > 500 && innerWidth >= 700 && innerWidth / innerHeight >= 4 / 3));
		setReduced(matchMedia('(prefers-reduced-motion: reduce)').matches);
		return () => {
			if (raf.current) cancelAnimationFrame(raf.current);
			music.current?.pause();
		};
	}, []);

	// keep the current chapter in view in the list
	useEffect(() => {
		const el = listEl.current?.querySelector<HTMLElement>(`[data-i="${scene}"]`);
		el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
	}, [scene, showList, reduced]);

	function setClock(v: number) {
		tRef.current = v;
		setT(v);
	}
	function frame(now: number) {
		setClock(Math.min(total, tRef.current + (now - last.current) / 1000));
		last.current = now;
		if (tRef.current >= total) {
			setPlaying(false);
			music.current?.pause();
			return;
		}
		raf.current = requestAnimationFrame(frame);
	}
	function play() {
		if (tRef.current >= total - 0.05) seek(0);
		setPlaying(true);
		last.current = performance.now();
		cancelAnimationFrame(raf.current);
		raf.current = requestAnimationFrame(frame);
		const m = music.current;
		if (m) {
			m.volume = VOLUME;
			syncMusic();
			m.play().catch(() => {}); // blocked or failed: the film just plays silently
		}
	}
	function pause() {
		setPlaying(false);
		cancelAnimationFrame(raf.current);
		music.current?.pause();
	}
	function seek(i: number) {
		setClock(starts[Math.max(0, Math.min(SCENES.length - 1, i))]);
		setSeeks((n) => n + 1);
		syncMusic();
	}
	function syncMusic() {
		const m = music.current;
		if (!m) return;
		try {
			m.currentTime = Math.min(tRef.current, Number.isFinite(m.duration) ? m.duration : tRef.current);
		} catch {
			/* not loaded yet; it starts from wherever it can */
		}
	}
	function toggleMute() {
		setMutedPref(muted ? '0' : '1');
	}
	function open() {
		dialog.current?.showModal();
		seek(0);
		play();
	}
	function close() {
		pause();
		dialog.current?.close();
	}
	function onkey(e: KeyboardEvent) {
		if (e.key === ' ' || e.key === 'k') {
			e.preventDefault();
			if (playing) pause();
			else play();
		} else if (/^[1-9]$/.test(e.key) && +e.key <= CHAPTERS.length) {
			seek(+e.key - 1);
			if (!playing) play();
		} else if (e.key === 'm' || e.key === 'M') toggleMute();
		else if (e.key === 'ArrowRight') seek(scene + 1);
		else if (e.key === 'ArrowLeft') seek(t - starts[scene] > 1.5 ? scene : scene - 1);
	}

	return (
		<>
			<button type="button" className={c('howbtn', { compact })} onClick={open} aria-label="Watch how it works" title="Watch how it works">
				<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
					<circle cx="10" cy="10" r="8.5" />
					<path d="M8.2 6.6v6.8l5.4-3.4z" />
				</svg>
				{!compact && <span>How it works</span>}
			</button>

			<dialog ref={dialog} className={c('film')} onClose={pause} onKeyDown={onkey} aria-label="How the family tree works">
				<audio ref={music} src="/audio/how-it-works.m4a" preload="none" muted={muted}></audio>
				<div className={c('player', { withlist: showList, hassub: width < 600 && scene < SCENES.length - 1 })}>
					<div className={c('screen')} ref={screen}>
						<div className={c('stage', { paused: !playing, reduced, tight: width < 600 })} style={sv({ '--k': k })}>
							<div className={c('scene')} key={`${scene}-${seeks}`}>
								{scene <= 1 ? (
									<>
										{/* ===== 1 & 2: the map ===== */}
										<div className={c('tree', { zoomout: scene === 0, aside: scene === 1 })}>
											<svg className={c('lines')} viewBox="0 0 960 540" aria-hidden="true">
												{TREE_LINES.map((d, i) => (
													<path key={d} d={d} pathLength="1" className={c({ draw: scene === 0 }) || undefined} style={sv({ '--d': `${1.2 + i * 0.12}s` })} />
												))}
												{scene === 1 && (
													<>
														<path className={c('lit draw')} pathLength="1" d="M415 330V290H505V226H490" style={sv({ '--d': '3.4s' })} />
														<path className={c('lit draw')} pathLength="1" d="M415 200V96H430" style={sv({ '--d': '3.9s' })} />
													</>
												)}
											</svg>
											{TREE_PEOPLE.map((p, i) => (
												<div
													key={p.n}
													className={c(`pc sex-${p.sex}`, {
														a: scene === 0,
														pop: scene === 0,
														you: p.you,
														sel: scene === 1 && p.rose,
														litc: scene === 1 && (p.n === 'Ellen' || p.n === 'Sam')
													})}
													style={sv({ left: `${p.x}px`, top: `${p.y}px`, '--d': `${0.15 + i * 0.13}s` })}
												>
													{p.you && <span className={c('youtag')}>You</span>}
													<b>
														{p.n} <strong>{p.s}</strong>
													</b>
													<small>{p.yr}</small>
												</div>
											))}
										</div>
										{scene === 0 ? (
											BRANCHES.map((b, i) => (
												<div key={b.name} className={c('branch a fade')} style={sv({ left: `${b.x}px`, top: `${b.y}px`, '--d': `${4 + i * 0.25}s` })}>
													<span className={c('blabel')}>
														{b.name} <small>{b.n}</small>
													</span>
													<div className={c('minis')}>
														{Array.from({ length: 6 }, (_, j) => (
															<i key={j} className={c(`mini ${j % 2 ? 'f' : 'm'}`)}></i>
														))}
													</div>
												</div>
											))
										) : (
											<>
												<Cursor name="howit-cur2" dur="1.4s" d=".3s" />
												<Ripple x={474} y={116} d="1.65s" />
												<div className={c('panel a slidel')} style={sv({ '--d': '1.9s' })}>
													<div className={c('prow0')}>
														<span className={c('av f')}>RH</span>
														<div>
															<div className={c('pn')}>
																Rose <strong>Hansen</strong>
															</div>
															<div className={c('muted sm')}>1931–2014 · Bergen, Norway</div>
														</div>
													</div>
													<div className={c('relbox a pop')} style={sv({ '--d': '2.5s' })}>
														Your grandmother
													</div>
													<div className={c('frow a fade')} style={sv({ '--d': '2.9s' })}>
														<span className={c('muted sm')}>Partner</span>
														<span className={c('chip m')}>Walter</span>
													</div>
													<div className={c('frow a fade')} style={sv({ '--d': '3.1s' })}>
														<span className={c('muted sm')}>Children</span>
														<span className={c('chip m')}>Tom</span>
														<span className={c('chip f')}>Ellen</span>
													</div>
													<div className={c('pbtn a fade')} style={sv({ '--d': '3.4s' })}>
														Open profile
													</div>
												</div>
											</>
										)}
									</>
								) : scene === 2 ? (
									<>
										{/* ===== 3: a profile ===== */}
										<div className={c('card hero a up')} style={sv({ '--d': '.15s' })}>
											<span className={c('av big f a pop')} style={sv({ '--d': '.5s' })}>
												RH
											</span>
											<div>
												<div className={c('hname')}>
													<span className={c('type')} style={sv({ '--n': 11, '--w': '11ch', '--d': '.8s' })}>
														Rose <strong>Hansen</strong>
													</span>
												</div>
												<div className={c('muted a fade')} style={sv({ '--d': '1.3s' })}>
													1931–2014 · Died aged 83 · Bergen, Norway
												</div>
												<span className={c('relpill a pop')} style={sv({ '--d': '1.6s' })}>
													Your grandmother
												</span>
											</div>
											<div className={c('hbtns a fade')} style={sv({ '--d': '1.9s' })}>
												<span className={c('pbtn')}>Show on the tree</span>
												<span className={c('gbtn')}>Share a memory</span>
											</div>
										</div>
										<div className={c('card life a up')} style={sv({ '--d': '2s' })}>
											<div className={c('ctitle')}>Life</div>
											<div className={c('tl')}>
												<i className={c('tlbar a growy')} style={sv({ '--d': '2.4s' })}></i>
												{LIFE.map(([w, what, wh], i) => (
													<div key={what} className={c('tlrow a left')} style={sv({ '--d': `${2.5 + i * 0.35}s` })}>
														<span className={c('dot')}></span>
														<span className={c('when')}>{w}</span>
														<span>
															<b>{what}</b> <span className={c('muted')}>· {wh}</span>
														</span>
													</div>
												))}
											</div>
										</div>
										<div className={c('card fam a up')} style={sv({ '--d': '2.2s' })}>
											<div className={c('ctitle')}>Family</div>
											<div className={c('clab')}>Partner</div>
											<div className={c('mrow a left')} style={sv({ '--d': '2.7s' })}>
												<span className={c('av sm m')}>WH</span>
												<span>
													<b>Walter Hansen</b>
													<small>Husband · 1928–2009</small>
												</span>
											</div>
											<div className={c('clab')}>Children</div>
											<div className={c('mrow a left')} style={sv({ '--d': '3s' })}>
												<span className={c('av sm m')}>TH</span>
												<span>
													<b>Tom Hansen</b>
													<small>Son · b. 1955</small>
												</span>
											</div>
											<div className={c('mrow a left')} style={sv({ '--d': '3.2s' })}>
												<span className={c('av sm f')}>EM</span>
												<span>
													<b>Ellen Morgan</b>
													<small>Daughter · b. 1958</small>
												</span>
											</div>
										</div>
									</>
								) : scene === 3 ? (
									<>
										{/* ===== 4: adding family ===== */}
										<div className={c('card form a up')} style={sv({ '--d': '.1s' })}>
											<div className={c('ctitle')}>Add a child</div>
											<div className={c('flab')}>First name</div>
											<div className={c('field')}>
												<span className={c('type')} style={sv({ '--n': 3, '--w': '3ch', '--d': '.6s', '--t': '.5s' })}>
													Ava
												</span>
												<i className={c('caret a blink')} style={sv({ '--d': '.4s' })}></i>
											</div>
											<div className={c('flab')}>Born</div>
											<div className={c('dp')}>
												<span className={c('box q a fade')} style={sv({ '--d': '1.5s' })}>
													On
												</span>
												<span className={c('box a pop')} style={sv({ '--d': '1.75s' })}>
													3
												</span>
												<span className={c('box m a pop')} style={sv({ '--d': '2s' })}>
													May
												</span>
												<span className={c('box a pop')} style={sv({ '--d': '2.25s' })}>
													2021
												</span>
											</div>
											<div className={c('muted sm a fade')} style={sv({ '--d': '2.5s' })}>
												3 May 2021
											</div>
											<div className={c('flab')}>Relationship</div>
											<div className={c('field sel')}>
												<span className={c('xf')}>
													<span className={c('a out')} style={sv({ '--d': '2.9s' })}>
														Birth child
													</span>
													<span className={c('a fade')} style={sv({ '--d': '2.95s' })}>
														Adopted
													</span>
												</span>
												<span className={c('muted')}>▾</span>
											</div>
											<div className={c('pbtn add a press')} style={sv({ '--d': '3.95s' })}>
												Add
											</div>
										</div>
										<Cursor name="howit-cur4" dur="3.2s" d=".6s" />
										<Ripple x={305} y={267} d="2.85s" />
										<Ripple x={100} y={317} d="3.9s" />
										<svg className={c('lines')} viewBox="0 0 960 540" aria-hidden="true">
											<path d="M670 146H720" />
											<path d="M695 146V260" className={c('adopted a growy')} style={sv({ '--d': '4.5s' })} />
										</svg>
										<div className={c('pc sex-F')} style={{ left: '520px', top: '120px' }}>
											<b>
												Ellen <strong>Morgan</strong>
											</b>
											<small>b. 1958</small>
										</div>
										<div className={c('pc sex-M')} style={{ left: '720px', top: '120px' }}>
											<b>
												Jo <strong>Morgan</strong>
											</b>
											<small>b. 1957</small>
										</div>
										<div className={c('pc sex-F a pop new')} style={sv({ left: '620px', top: '260px', '--d': '4.4s' })}>
											<b>
												Ava <strong>Morgan</strong>
											</b>
											<small>b. 2021</small>
										</div>
										<span className={c('tagpill a pop')} style={sv({ left: '780px', top: '276px', '--d': '5.2s' })}>
											adopted
										</span>
										<div className={c('legend a fade')} style={sv({ '--d': '5.8s' })}>
											<span>
												<i className={c('lk birth')}></i>birth
											</span>
											<span>
												<i className={c('lk adopted')}></i>adopted
											</span>
											<span>
												<i className={c('lk step')}></i>step · foster
											</span>
										</div>
									</>
								) : scene === 4 ? (
									<>
										{/* ===== 5: memories ===== */}
										<div className={c('card comp a up')} style={sv({ '--d': '.1s' })}>
											<div className={c('crow')}>
												<span className={c('av sm f')}>LM</span>
												<span className={c('pill')}>Share a memory of Rose…</span>
											</div>
											<div className={c('kinds')}>
												<span>✍️ Story</span>
												<span className={c('on a hl')} style={sv({ '--d': '1.2s' })}>
													🖼️ Photo
												</span>
												<span>🎬 Video</span>
											</div>
											<div className={c('polaroid a drop')} style={sv({ '--d': '1.5s' })}>
												<div className={c('pic')}>
													<i className={c('sun')}></i>
													<i className={c('hill')}></i>
													{Array.from({ length: 7 }, (_, j) => (
														<i key={j} className={c('flower')} style={sv({ left: `${18 + j * 28}px`, '--d': `${1.9 + j * 0.08}s` })}></i>
													))}
												</div>
												<div className={c('capt')}>
													<span className={c('type')} style={sv({ '--n': 27, '--w': '27ch', '--d': '2.4s', '--t': '1.2s' })}>
														Grandma’s garden, summer 1978
													</span>
												</div>
											</div>
											<div className={c('pbtn post a press')} style={sv({ '--d': '4.1s' })}>
												Post
											</div>
										</div>
										<Cursor name="howit-cur5" dur="3.2s" d=".6s" />
										<Ripple x={263} y={117} d="1.2s" />
										<Ripple x={430} y={373} d="4.05s" />
										<div className={c('card feed a slidel')} style={sv({ '--d': '4.6s' })}>
											<div className={c('crow')}>
												<span className={c('av sm f')}>LM</span>
												<span>
													<b>Lily Morgan</b>
													<small className={c('muted')}>{' · '}Rose’s granddaughter</small>
												</span>
											</div>
											<div className={c('fthumb')}>
												<i className={c('sun')}></i>
												<i className={c('hill')}></i>
											</div>
											<b>Grandma’s garden, summer 1978</b>
											<div className={c('muted sm')}>
												About <u>Rose Hansen</u>
											</div>
										</div>
										<div className={c('pc sex-F a pop')} style={sv({ left: '660px', top: '330px', '--d': '5.4s' })}>
											<b>
												Rose <strong>Hansen</strong>
											</b>
											<small>1931–2014</small>
											<span className={c('memb a pop')} style={sv({ '--d': '5.9s' })}>
												💬 1
											</span>
										</div>
									</>
								) : scene === 5 ? (
									<>
										{/* ===== 6: dates and details ===== */}
										<div className={c('card dates a up')} style={sv({ '--d': '.1s' })}>
											<div className={c('flab')}>Born</div>
											<div className={c('dp big')}>
												<span className={c('box q a pop')} style={sv({ '--d': '.5s' })}>
													About
												</span>
												<span className={c('box ghost')}>Day</span>
												<span className={c('box m ghost')}>Month</span>
												<span className={c('box a pop')} style={sv({ '--d': '.9s' })}>
													1850
												</span>
											</div>
											<div className={c('note ok a fade')} style={sv({ '--d': '1.3s' })}>
												about 1850 ✓
											</div>
											<div className={c('flab')} style={{ marginTop: '22px' }}>
												Died
											</div>
											<div className={c('dp big')}>
												<span className={c('box q')}>On</span>
												<span className={c('box swapbox')}>
													<span className={c('a out')} style={sv({ '--d': '3.6s' })}>
														30
													</span>
													<span className={c('a fade')} style={sv({ '--d': '3.65s' })}>
														14
													</span>
												</span>
												<span className={c('box m a pop')} style={sv({ '--d': '1.9s' })}>
													Feb
												</span>
												<span className={c('box a pop')} style={sv({ '--d': '2.2s' })}>
													1950
												</span>
											</div>
											<div className={c('xf notes')}>
												<span className={c('note warn warnnote')}>There’s no 30 Feb in 1950</span>
												<span className={c('note ok a fade')} style={sv({ '--d': '3.75s' })}>
													14 Feb 1950 ✓
												</span>
											</div>
										</div>
										<div className={c('card facts a up')} style={sv({ '--d': '4s' })}>
											<div className={c('ctitle')}>Appearance &amp; background</div>
											<div className={c('fchips')}>
												{FACTS.map(([kk, v], i) => (
													<span key={kk} className={c('fchip a pop')} style={sv({ '--d': `${4.4 + i * 0.25}s` })}>
														<small>{kk}</small> {v}
													</span>
												))}
											</div>
											<div className={c('ctitle')} style={{ marginTop: '18px' }}>
												Life events
											</div>
											<div className={c('tlrow a left')} style={sv({ '--d': '6s' })}>
												<span className={c('dot')}></span>
												<span className={c('when')}>1968–1971</span>
												<span>
													<b>Military service</b> <span className={c('muted')}>· US Army</span>
												</span>
											</div>
											<div className={c('tlrow a left')} style={sv({ '--d': '6.3s' })}>
												<span className={c('dot')}></span>
												<span className={c('when')}>1971–1985</span>
												<span>
													<b>Residence</b> <span className={c('muted')}>· Appleton, MN</span>
												</span>
											</div>
										</div>
									</>
								) : scene === 6 ? (
									<>
										{/* ===== 7: joining ===== */}
										<div className={c('card join a up')} style={sv({ '--d': '.1s' })}>
											<div className={c('ctitle')}>Join the family tree</div>
											<div className={c('two')}>
												<div>
													<div className={c('flab')}>First name</div>
													<div className={c('field')}>
														<span className={c('type')} style={sv({ '--n': 3, '--w': '3ch', '--d': '.5s', '--t': '.4s' })}>
															Sam
														</span>
													</div>
												</div>
												<div>
													<div className={c('flab')}>Last name</div>
													<div className={c('field')}>
														<span className={c('type')} style={sv({ '--n': 6, '--w': '6ch', '--d': '1s', '--t': '.5s' })}>
															Morgan
														</span>
													</div>
												</div>
											</div>
											<div className={c('flab')}>Date of birth</div>
											<div className={c('field')}>
												<span className={c('type')} style={sv({ '--n': 10, '--w': '10ch', '--d': '1.6s', '--t': '.7s' })}>
													05/14/1994
												</span>
											</div>
											<div className={c('pbtn wide a press')} style={sv({ '--d': '2.75s' })}>
												Create account
											</div>
										</div>
										<Cursor name="howit-cur7" dur="1.4s" d="1.3s" />
										<Ripple x={250} y={261} d="2.7s" />
										<svg className={c('lines')} viewBox="0 0 960 540" aria-hidden="true">
											<path d="M680 150V200H760V250" />
											<path className={c('match a draw')} pathLength="1" d="M440 262C540 262 560 276 640 276" style={sv({ '--d': '3.1s' })} />
										</svg>
										<div className={c('pc sex-F')} style={{ left: '605px', top: '98px' }}>
											<b>
												Ellen <strong>Morgan</strong>
											</b>
											<small>b. 1958</small>
										</div>
										<div className={c('pc sex-M sammatch')} style={sv({ left: '640px', top: '250px', '--d': '3.7s' })}>
											<span className={c('youtag a pop')} style={sv({ '--d': '3.8s' })}>
												You
											</span>
											<b>
												Sam <strong>Morgan</strong>
											</b>
											<small>b. 1994</small>
										</div>
										<div className={c('matched a pop')} style={sv({ '--d': '4.3s' })}>
											✓ Found you in the tree. You’re in!
										</div>
									</>
								) : (
									/* ===== end card ===== */
									<div className={c('end')}>
										<img className={c('logo a pop')} style={sv({ '--d': '.1s' })} src="/icon.svg" alt="" />
										<div className={c('endt a up')} style={sv({ '--d': '.4s' })}>
											Your family’s story, together
										</div>
										<div className={c('ends a fade')} style={sv({ '--d': '.8s' })}>
											Explore the tree, open anyone’s page, and share what you remember.
										</div>
										<div className={c('endcredit a fade')} style={sv({ '--d': '1.6s' })}>
											Family Tree Manager by Ferrix Systems
										</div>
										<div className={c('endb a fade')} style={sv({ '--d': '1.2s' })}>
											<button
												type="button"
												className={c('gbtn')}
												onClick={() => {
													seek(0);
													play();
												}}
											>
												↺ Watch again
											</button>
											<button type="button" className={c('pbtn')} onClick={close}>
												Start exploring
											</button>
										</div>
									</div>
								)}

								{SCENES[scene].title && scene < SCENES.length - 1 && (
									<div className={c('caption a capin')} style={sv({ '--d': '.05s' })}>
										<span className={c('cnum')}>{scene + 1}</span>
										<div>
											<b>{SCENES[scene].title}</b>
											<small>{SCENES[scene].sub}</small>
										</div>
									</div>
								)}
							</div>
						</div>
					</div>

					{width < 600 && scene < SCENES.length - 1 && (
						<div className={c('subcap')}>
							<b>
								{scene + 1}. {SCENES[scene].title}
							</b>{' '}
							<span>{SCENES[scene].sub}</span>
						</div>
					)}

					<p className={c('sr')} aria-live="polite">
						{SCENES[scene].title}. {SCENES[scene].sub}
					</p>

					<div className={c('controls')}>
						<button type="button" className={c('ctl')} onClick={() => (playing ? pause() : play())} aria-label={playing ? 'Pause' : 'Play'}>
							{playing ? (
								<svg viewBox="0 0 20 20" width="18" height="18">
									<rect x="5" y="4" width="3.5" height="12" rx="1" />
									<rect x="11.5" y="4" width="3.5" height="12" rx="1" />
								</svg>
							) : (
								<svg viewBox="0 0 20 20" width="18" height="18">
									<path d="M6 4l10 6-10 6z" />
								</svg>
							)}
						</button>
						<div className={c('chapters')} role="group" aria-label="Chapters">
							{SCENES.map((s, i) => {
								const p = Math.max(0, Math.min(1, (t - starts[i]) / s.dur));
								return (
									<button
										key={i}
										type="button"
										className={c('chap')}
										style={{ flex: s.dur }}
										onClick={() => seek(i)}
										title={s.title}
										aria-label={`Chapter ${i + 1}: ${s.title}`}
										aria-current={scene === i ? 'step' : undefined}
									>
										<i style={{ width: `${p * 100}%` }}></i>
									</button>
								);
							})}
						</div>
						<span className={c('time')}>
							{clock(t)} / {clock(total)}
						</span>
						<button
							type="button"
							className={c('ctl snd', { off: muted })}
							onClick={toggleMute}
							aria-pressed={muted}
							aria-label={muted ? 'Turn music on' : 'Mute music'}
							title={muted ? 'Turn music on (M)' : 'Mute music (M)'}
						>
							<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
								<path className={c('spk')} d="M3.5 7.5h3l4-3.5v12l-4-3.5h-3z" />
								{muted ? <path d="M13.5 7.5l4 5M17.5 7.5l-4 5" /> : <path d="M13.5 7.2a4 4 0 0 1 0 5.6M15.6 5a7 7 0 0 1 0 10" />}
							</svg>
						</button>
						<button
							type="button"
							className={c('ctl list', { on: showList })}
							onClick={() => setShowList(!showList)}
							aria-expanded={showList}
							aria-controls="film-chapters"
							aria-label="Chapters"
							title="Chapters"
						>
							<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
								<path d="M7 5.5h9M7 10h9M7 14.5h9" />
								<circle cx="3.8" cy="5.5" r="1.1" />
								<circle cx="3.8" cy="10" r="1.1" />
								<circle cx="3.8" cy="14.5" r="1.1" />
							</svg>
						</button>
						<button type="button" className={c('ctl x')} onClick={close} aria-label="Close">
							✕
						</button>
					</div>

					{showList && (
						<ol className={c('chlist')} id="film-chapters" ref={listEl} aria-label="Chapters">
							{CHAPTERS.map((ch, i) => {
								const p = Math.max(0, Math.min(1, (t - starts[i]) / ch.dur));
								return (
									<li key={i} data-i={i}>
										<button
											type="button"
											className={c('chcard', { now: scene === i, done: t >= starts[i] + ch.dur })}
											onClick={() => {
												seek(i);
												if (!playing) play();
											}}
											aria-current={scene === i ? 'step' : undefined}
										>
											<span className={c('chnum')}>{i + 1}</span>
											<span className={c('chtext')}>
												<b>{ch.title}</b>
												<small>{ch.sub}</small>
											</span>
											<span className={c('chtime')}>{clock(starts[i])}</span>
											{scene === i && <i className={c('chbar')} style={{ width: `${p * 100}%` }}></i>}
										</button>
									</li>
								);
							})}
						</ol>
					)}
				</div>
			</dialog>
		</>
	);
}
