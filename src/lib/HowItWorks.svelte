<script lang="ts">
	/**
	 * "How it works": a short animated film of the site, drawn live in the site's own style (no video file).
	 * A clock moves through the scenes; each scene is plain HTML/SVG whose CSS animations restart when it's shown,
	 * and pause when the film is paused.
	 * Music: J.S. Bach, Prelude No. 1 in C major (BWV 846), recording from Musopen, CC0 / public domain
	 * (https://commons.wikimedia.org/wiki/File:JS_Bach_-_Well_Tempered_Clavier_-_Prelude_in_Fugue_No.1_in_C_major.ogg).
	 * It follows the film's clock: plays, pauses and seeks with it.
	 */
	import { onDestroy } from 'svelte';

	let { compact = false }: { compact?: boolean } = $props();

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

	let dialog: HTMLDialogElement | undefined = $state();
	let t = $state(0);
	let playing = $state(false);
	let seeks = $state(0);
	let width = $state(960);
	let raf = 0;
	let last = 0;
	// the labelled chapter list under the player; folded away on short screens to leave room for the picture
	// on wide screens it sits beside the picture (costing no height); below it otherwise
	let showList = $state(
		typeof innerHeight === 'undefined' || innerHeight > 620 || (innerHeight > 500 && innerWidth >= 700 && innerWidth / innerHeight >= 4 / 3)
	);
	let listEl: HTMLOListElement | undefined = $state();
	let music: HTMLAudioElement | undefined = $state();
	let muted = $state(typeof localStorage !== 'undefined' && localStorage.getItem('howit-muted') === '1');
	const VOLUME = 0.45;
	const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	const scene = $derived(Math.max(0, starts.findLastIndex((s) => t >= s - 1e-6)));
	const k = $derived(width / 960);
	const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
	const CHAPTERS = SCENES.slice(0, -1); // the end card isn't a chapter

	// keep the current chapter in view in the list
	$effect(() => {
		const el = listEl?.querySelector<HTMLElement>(`[data-i="${scene}"]`);
		el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
	});

	function frame(now: number) {
		t = Math.min(total, t + (now - last) / 1000);
		last = now;
		if (t >= total) {
			playing = false;
			music?.pause();
			return;
		}
		raf = requestAnimationFrame(frame);
	}
	function play() {
		if (t >= total - 0.05) seek(0);
		playing = true;
		last = performance.now();
		cancelAnimationFrame(raf);
		raf = requestAnimationFrame(frame);
		if (music) {
			music.volume = VOLUME;
			syncMusic();
			music.play().catch(() => {}); // blocked or failed: the film just plays silently
		}
	}
	function pause() {
		playing = false;
		cancelAnimationFrame(raf);
		music?.pause();
	}
	function seek(i: number) {
		t = starts[Math.max(0, Math.min(SCENES.length - 1, i))];
		seeks++;
		syncMusic();
	}
	function syncMusic() {
		if (!music) return;
		try {
			music.currentTime = Math.min(t, Number.isFinite(music.duration) ? music.duration : t);
		} catch {
			/* not loaded yet; it starts from wherever it can */
		}
	}
	function toggleMute() {
		muted = !muted;
		try {
			localStorage.setItem('howit-muted', muted ? '1' : '0');
		} catch {
			/* private mode */
		}
	}
	function open() {
		dialog?.showModal();
		seek(0);
		play();
	}
	function close() {
		pause();
		dialog?.close();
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
	onDestroy(() => {
		if (raf) cancelAnimationFrame(raf);
		music?.pause();
	});
</script>

<button type="button" class="howbtn" class:compact onclick={open} aria-label="Watch how it works" title="Watch how it works">
	<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="10" cy="10" r="8.5" /><path d="M8.2 6.6v6.8l5.4-3.4z" /></svg>
	{#if !compact}<span>How it works</span>{/if}
</button>

<dialog bind:this={dialog} class="film" onclose={pause} onkeydown={onkey} aria-label="How the family tree works">
	<audio bind:this={music} src="/audio/how-it-works.m4a" preload="none" {muted}></audio>
	<div class="player" class:withlist={showList} class:hassub={width < 600 && scene < SCENES.length - 1}>
		<div class="screen" bind:clientWidth={width}>
			<div class="stage" class:paused={!playing} class:reduced class:tight={width < 600} style:--k={k}>
				{#key `${scene}-${seeks}`}
					<div class="scene">
						{#if scene <= 1}
							<!-- ===== 1 & 2: the map ===== -->
							<div class="tree" class:zoomout={scene === 0} class:aside={scene === 1}>
								<svg class="lines" viewBox="0 0 960 540" aria-hidden="true">
									{#each ['M400 96H430', 'M415 96V160', 'M235 160H415', 'M235 160V200', 'M415 160V200', 'M490 226H520', 'M505 226V290', 'M415 290H595', 'M415 290V330', 'M595 290V330'] as d, i (d)}
										<path {d} pathLength="1" class:draw={scene === 0} style:--d="{1.2 + i * 0.12}s" />
									{/each}
									{#if scene === 1}
										<path class="lit draw" pathLength="1" d="M415 330V290H505V226H490" style:--d="3.4s" />
										<path class="lit draw" pathLength="1" d="M415 200V96H430" style:--d="3.9s" />
									{/if}
								</svg>
								{#each [
									{ x: 250, y: 70, n: 'Walter', s: 'Hansen', yr: '1928–2009', sex: 'M' },
									{ x: 430, y: 70, n: 'Rose', s: 'Hansen', yr: '1931–2014', sex: 'F', rose: true },
									{ x: 160, y: 200, n: 'Tom', s: 'Hansen', yr: 'b. 1955', sex: 'M' },
									{ x: 340, y: 200, n: 'Ellen', s: 'Morgan', yr: 'b. 1958', sex: 'F' },
									{ x: 520, y: 200, n: 'David', s: 'Morgan', yr: 'b. 1956', sex: 'M' },
									{ x: 340, y: 330, n: 'Sam', s: 'Morgan', yr: 'b. 1994', sex: 'M', you: true },
									{ x: 520, y: 330, n: 'Lily', s: 'Morgan', yr: 'b. 1997', sex: 'F' }
								] as c, i (c.n)}
									<div
										class="pc sex-{c.sex}"
										class:a={scene === 0}
										class:pop={scene === 0}
										class:you={c.you}
										class:sel={scene === 1 && c.rose}
										class:litc={scene === 1 && (c.n === 'Ellen' || c.n === 'Sam')}
										style:left="{c.x}px"
										style:top="{c.y}px"
										style:--d="{0.15 + i * 0.13}s"
									>
										{#if c.you}<span class="youtag">You</span>{/if}
										<b>{c.n} <strong>{c.s}</strong></b><small>{c.yr}</small>
									</div>
								{/each}
							</div>
							{#if scene === 0}
								{#each [{ x: 70, y: 110, name: 'Berg', n: 38 }, { x: 740, y: 90, name: 'Larsen', n: 54 }, { x: 750, y: 300, name: 'Olsen', n: 21 }, { x: 90, y: 280, name: 'Nygaard', n: 17 }] as b, i (b.name)}
									<div class="branch a fade" style:left="{b.x}px" style:top="{b.y}px" style:--d="{4 + i * 0.25}s">
										<span class="blabel">{b.name} <small>{b.n}</small></span>
										<div class="minis">{#each Array(6) as _, j (j)}<i class="mini {j % 2 ? 'f' : 'm'}"></i>{/each}</div>
									</div>
								{/each}
							{:else}
								<div class="cursor a" style:animation-name="howit-cur2" style:animation-duration="1.4s" style:--d=".3s"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.8L4 19z" /></svg></div>
								<span class="ripple a" style:left="474px" style:top="116px" style:--d="1.65s"></span>
								<div class="panel a slidel" style:--d="1.9s">
									<div class="prow0">
										<span class="av f">RH</span>
										<div><div class="pn">Rose <strong>Hansen</strong></div><div class="muted sm">1931–2014 · Bergen, Norway</div></div>
									</div>
									<div class="relbox a pop" style:--d="2.5s">Your grandmother</div>
									<div class="frow a fade" style:--d="2.9s"><span class="muted sm">Partner</span><span class="chip m">Walter</span></div>
									<div class="frow a fade" style:--d="3.1s"><span class="muted sm">Children</span><span class="chip m">Tom</span><span class="chip f">Ellen</span></div>
									<div class="pbtn a fade" style:--d="3.4s">Open profile</div>
								</div>
							{/if}
						{:else if scene === 2}
							<!-- ===== 3: a profile ===== -->
							<div class="card hero a up" style:--d=".15s">
								<span class="av big f a pop" style:--d=".5s">RH</span>
								<div>
									<div class="hname"><span class="type" style:--n="11" style:--w="11ch" style:--d=".8s">Rose <strong>Hansen</strong></span></div>
									<div class="muted a fade" style:--d="1.3s">1931–2014 · Died aged 83 · Bergen, Norway</div>
									<span class="relpill a pop" style:--d="1.6s">Your grandmother</span>
								</div>
								<div class="hbtns a fade" style:--d="1.9s"><span class="pbtn">Show on the tree</span><span class="gbtn">Share a memory</span></div>
							</div>
							<div class="card life a up" style:--d="2s">
								<div class="ctitle">Life</div>
								<div class="tl">
									<i class="tlbar a growy" style:--d="2.4s"></i>
									{#each [['3 Mar 1931', 'Born', 'Bergen, Norway'], ['1952', 'Immigration', 'New York'], ['14 Jun 1953', 'Married Walter', 'Minneapolis'], ['1958', 'Daughter born', 'Ellen'], ['1953–1990', 'Residence', 'Appleton, MN']] as [w, what, wh], i (what)}
										<div class="tlrow a left" style:--d="{2.5 + i * 0.35}s"><span class="dot"></span><span class="when">{w}</span><span><b>{what}</b> <span class="muted">· {wh}</span></span></div>
									{/each}
								</div>
							</div>
							<div class="card fam a up" style:--d="2.2s">
								<div class="ctitle">Family</div>
								<div class="clab">Partner</div>
								<div class="mrow a left" style:--d="2.7s"><span class="av sm m">WH</span><span><b>Walter Hansen</b><small>Husband · 1928–2009</small></span></div>
								<div class="clab">Children</div>
								<div class="mrow a left" style:--d="3s"><span class="av sm m">TH</span><span><b>Tom Hansen</b><small>Son · b. 1955</small></span></div>
								<div class="mrow a left" style:--d="3.2s"><span class="av sm f">EM</span><span><b>Ellen Morgan</b><small>Daughter · b. 1958</small></span></div>
							</div>
						{:else if scene === 3}
							<!-- ===== 4: adding family ===== -->
							<div class="card form a up" style:--d=".1s">
								<div class="ctitle">Add a child</div>
								<div class="flab">First name</div>
								<div class="field"><span class="type" style:--n="3" style:--w="3ch" style:--d=".6s" style:--t=".5s">Ava</span><i class="caret a blink" style:--d=".4s"></i></div>
								<div class="flab">Born</div>
								<div class="dp">
									<span class="box q a fade" style:--d="1.5s">On</span><span class="box a pop" style:--d="1.75s">3</span><span class="box m a pop" style:--d="2s">May</span><span class="box a pop" style:--d="2.25s">2021</span>
								</div>
								<div class="muted sm a fade" style:--d="2.5s">3 May 2021</div>
								<div class="flab">Relationship</div>
								<div class="field sel"><span class="xf"><span class="a out" style:--d="2.9s">Birth child</span><span class="a fade" style:--d="2.95s">Adopted</span></span><span class="muted">▾</span></div>
								<div class="pbtn add a press" style:--d="3.95s">Add</div>
							</div>
							<div class="cursor a" style:animation-name="howit-cur4" style:animation-duration="3.2s" style:--d=".6s"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.8L4 19z" /></svg></div>
							<span class="ripple a" style:left="305px" style:top="267px" style:--d="2.85s"></span>
							<span class="ripple a" style:left="100px" style:top="317px" style:--d="3.9s"></span>
							<svg class="lines" viewBox="0 0 960 540" aria-hidden="true">
								<path d="M670 146H720" />
								<path d="M695 146V260" class="adopted a growy" style:--d="4.5s" />
							</svg>
							<div class="pc sex-F" style:left="520px" style:top="120px"><b>Ellen <strong>Morgan</strong></b><small>b. 1958</small></div>
							<div class="pc sex-M" style:left="720px" style:top="120px"><b>Jo <strong>Morgan</strong></b><small>b. 1957</small></div>
							<div class="pc sex-F a pop new" style:left="620px" style:top="260px" style:--d="4.4s"><b>Ava <strong>Morgan</strong></b><small>b. 2021</small></div>
							<span class="tagpill a pop" style:left="780px" style:top="276px" style:--d="5.2s">adopted</span>
							<div class="legend a fade" style:--d="5.8s">
								<span><i class="lk birth"></i>birth</span><span><i class="lk adopted"></i>adopted</span><span><i class="lk step"></i>step · foster</span>
							</div>
						{:else if scene === 4}
							<!-- ===== 5: memories ===== -->
							<div class="card comp a up" style:--d=".1s">
								<div class="crow"><span class="av sm f">LM</span><span class="pill">Share a memory of Rose…</span></div>
								<div class="kinds"><span>✍️ Story</span><span class="on a hl" style:--d="1.2s">🖼️ Photo</span><span>🎬 Video</span></div>
								<div class="polaroid a drop" style:--d="1.5s">
									<div class="pic"><i class="sun"></i><i class="hill"></i>{#each Array(7) as _, j (j)}<i class="flower" style:left="{18 + j * 28}px" style:--d="{1.9 + j * 0.08}s"></i>{/each}</div>
									<div class="capt"><span class="type" style:--n="27" style:--w="27ch" style:--d="2.4s" style:--t="1.2s">Grandma’s garden, summer 1978</span></div>
								</div>
								<div class="pbtn post a press" style:--d="4.1s">Post</div>
							</div>
							<div class="cursor a" style:animation-name="howit-cur5" style:animation-duration="3.2s" style:--d=".6s"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.8L4 19z" /></svg></div>
							<span class="ripple a" style:left="263px" style:top="117px" style:--d="1.2s"></span>
							<span class="ripple a" style:left="430px" style:top="373px" style:--d="4.05s"></span>
							<div class="card feed a slidel" style:--d="4.6s">
								<div class="crow"><span class="av sm f">LM</span><span><b>Lily Morgan</b><small class="muted">{' · '}Rose’s granddaughter</small></span></div>
								<div class="fthumb"><i class="sun"></i><i class="hill"></i></div>
								<b>Grandma’s garden, summer 1978</b>
								<div class="muted sm">About <u>Rose Hansen</u></div>
							</div>
							<div class="pc sex-F a pop" style:left="660px" style:top="330px" style:--d="5.4s"><b>Rose <strong>Hansen</strong></b><small>1931–2014</small><span class="memb a pop" style:--d="5.9s">💬 1</span></div>
						{:else if scene === 5}
							<!-- ===== 6: dates and details ===== -->
							<div class="card dates a up" style:--d=".1s">
								<div class="flab">Born</div>
								<div class="dp big">
									<span class="box q a pop" style:--d=".5s">About</span><span class="box ghost">Day</span><span class="box m ghost">Month</span><span class="box a pop" style:--d=".9s">1850</span>
								</div>
								<div class="note ok a fade" style:--d="1.3s">about 1850 ✓</div>
								<div class="flab" style:margin-top="22px">Died</div>
								<div class="dp big">
									<span class="box q">On</span>
									<span class="box swapbox"><span class="a out" style:--d="3.6s">30</span><span class="a fade" style:--d="3.65s">14</span></span>
									<span class="box m a pop" style:--d="1.9s">Feb</span><span class="box a pop" style:--d="2.2s">1950</span>
								</div>
								<div class="xf notes">
									<span class="note warn warnnote">There’s no 30 Feb in 1950</span>
									<span class="note ok a fade" style:--d="3.75s">14 Feb 1950 ✓</span>
								</div>
							</div>
							<div class="card facts a up" style:--d="4s">
								<div class="ctitle">Appearance &amp; background</div>
								<div class="fchips">
									{#each [['Hair', 'Auburn'], ['Eyes', 'Green'], ['Height', '5 ft 7 in'], ['Religion', 'Lutheran'], ['Languages', 'English, Norwegian']] as [kk, v], i (kk)}
										<span class="fchip a pop" style:--d="{4.4 + i * 0.25}s"><small>{kk}</small> {v}</span>
									{/each}
								</div>
								<div class="ctitle" style:margin-top="18px">Life events</div>
								<div class="tlrow a left" style:--d="6s"><span class="dot"></span><span class="when">1968–1971</span><span><b>Military service</b> <span class="muted">· US Army</span></span></div>
								<div class="tlrow a left" style:--d="6.3s"><span class="dot"></span><span class="when">1971–1985</span><span><b>Residence</b> <span class="muted">· Appleton, MN</span></span></div>
							</div>
						{:else if scene === 6}
							<!-- ===== 7: joining ===== -->
							<div class="card join a up" style:--d=".1s">
								<div class="ctitle">Join the family tree</div>
								<div class="two">
									<div><div class="flab">First name</div><div class="field"><span class="type" style:--n="3" style:--w="3ch" style:--d=".5s" style:--t=".4s">Sam</span></div></div>
									<div><div class="flab">Last name</div><div class="field"><span class="type" style:--n="6" style:--w="6ch" style:--d="1s" style:--t=".5s">Morgan</span></div></div>
								</div>
								<div class="flab">Date of birth</div>
								<div class="field"><span class="type" style:--n="10" style:--w="10ch" style:--d="1.6s" style:--t=".7s">05/14/1994</span></div>
								<div class="pbtn wide a press" style:--d="2.75s">Create account</div>
							</div>
							<div class="cursor a" style:animation-name="howit-cur7" style:animation-duration="1.4s" style:--d="1.3s"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.8L4 19z" /></svg></div>
							<span class="ripple a" style:left="250px" style:top="261px" style:--d="2.7s"></span>
							<svg class="lines" viewBox="0 0 960 540" aria-hidden="true">
								<path d="M680 150V200H760V250" />
								<path class="match a draw" pathLength="1" d="M440 262C540 262 560 276 640 276" style:--d="3.1s" />
							</svg>
							<div class="pc sex-F" style:left="605px" style:top="98px"><b>Ellen <strong>Morgan</strong></b><small>b. 1958</small></div>
							<div class="pc sex-M sammatch" style:left="640px" style:top="250px" style:--d="3.7s"><span class="youtag a pop" style:--d="3.8s">You</span><b>Sam <strong>Morgan</strong></b><small>b. 1994</small></div>
							<div class="matched a pop" style:--d="4.3s">✓ Found you in the tree. You’re in!</div>
						{:else}
							<!-- ===== end card ===== -->
							<div class="end">
								<div class="logo a pop" style:--d=".1s">FT</div>
								<div class="endt a up" style:--d=".4s">Your family’s story, together</div>
								<div class="ends a fade" style:--d=".8s">Explore the tree, open anyone’s page, and share what you remember.</div>
								<div class="endb a fade" style:--d="1.2s">
									<button type="button" class="gbtn" onclick={() => { seek(0); play(); }}>↺ Watch again</button>
									<button type="button" class="pbtn" onclick={close}>Start exploring</button>
								</div>
							</div>
						{/if}

						{#if SCENES[scene].title && scene < SCENES.length - 1}
							<div class="caption a capin" style:--d=".05s">
								<span class="cnum">{scene + 1}</span>
								<div><b>{SCENES[scene].title}</b><small>{SCENES[scene].sub}</small></div>
							</div>
						{/if}
					</div>
				{/key}
			</div>
		</div>

		{#if width < 600 && scene < SCENES.length - 1}
			<div class="subcap"><b>{scene + 1}. {SCENES[scene].title}</b> <span>{SCENES[scene].sub}</span></div>
		{/if}

		<p class="sr" aria-live="polite">{SCENES[scene].title}. {SCENES[scene].sub}</p>

		<div class="controls">
			<button type="button" class="ctl" onclick={() => (playing ? pause() : play())} aria-label={playing ? 'Pause' : 'Play'}>
				{#if playing}
					<svg viewBox="0 0 20 20" width="18" height="18"><rect x="5" y="4" width="3.5" height="12" rx="1" /><rect x="11.5" y="4" width="3.5" height="12" rx="1" /></svg>
				{:else}
					<svg viewBox="0 0 20 20" width="18" height="18"><path d="M6 4l10 6-10 6z" /></svg>
				{/if}
			</button>
			<div class="chapters" role="group" aria-label="Chapters">
				{#each SCENES as s, i (i)}
					{@const p = Math.max(0, Math.min(1, (t - starts[i]) / s.dur))}
					<button type="button" class="chap" style:flex={s.dur} onclick={() => seek(i)} title={s.title} aria-label="Chapter {i + 1}: {s.title}" aria-current={scene === i ? 'step' : undefined}>
						<i style:width="{p * 100}%"></i>
					</button>
				{/each}
			</div>
			<span class="time">{clock(t)} / {clock(total)}</span>
			<button type="button" class="ctl snd" class:off={muted} onclick={toggleMute} aria-pressed={muted} aria-label={muted ? 'Turn music on' : 'Mute music'} title={muted ? 'Turn music on (M)' : 'Mute music (M)'}>
				<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
					<path class="spk" d="M3.5 7.5h3l4-3.5v12l-4-3.5h-3z" />
					{#if muted}<path d="M13.5 7.5l4 5M17.5 7.5l-4 5" />{:else}<path d="M13.5 7.2a4 4 0 0 1 0 5.6M15.6 5a7 7 0 0 1 0 10" />{/if}
				</svg>
			</button>
			<button type="button" class="ctl list" class:on={showList} onclick={() => (showList = !showList)} aria-expanded={showList} aria-controls="film-chapters" aria-label="Chapters" title="Chapters">
				<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M7 5.5h9M7 10h9M7 14.5h9" /><circle cx="3.8" cy="5.5" r="1.1" /><circle cx="3.8" cy="10" r="1.1" /><circle cx="3.8" cy="14.5" r="1.1" /></svg>
			</button>
			<button type="button" class="ctl x" onclick={close} aria-label="Close">✕</button>
		</div>

		{#if showList}
			<ol class="chlist" id="film-chapters" bind:this={listEl} aria-label="Chapters">
				{#each CHAPTERS as c, i (i)}
					{@const p = Math.max(0, Math.min(1, (t - starts[i]) / c.dur))}
					<li data-i={i}>
						<button
							type="button"
							class="chcard"
							class:now={scene === i}
							class:done={t >= starts[i] + c.dur}
							onclick={() => {
								seek(i);
								if (!playing) play();
							}}
							aria-current={scene === i ? 'step' : undefined}
						>
							<span class="chnum">{i + 1}</span>
							<span class="chtext">
								<b>{c.title}</b>
								<small>{c.sub}</small>
							</span>
							<span class="chtime">{clock(starts[i])}</span>
							{#if scene === i}<i class="chbar" style:width="{p * 100}%"></i>{/if}
						</button>
					</li>
				{/each}
			</ol>
		{/if}
	</div>
</dialog>

<style>
	/* ---- the button ---- */
	.howbtn { display: inline-flex; align-items: center; gap: .4rem; padding: .25rem .75rem .25rem .5rem; border-radius: 99px; font-weight: 600;
		background: var(--card); border: 1px solid var(--line-color); color: var(--ink); white-space: nowrap; }
	.howbtn:hover { background: var(--button-hover); }
	.howbtn svg { fill: none; stroke: currentColor; stroke-width: 1.5; }
	.howbtn svg path { fill: currentColor; stroke: none; }
	.howbtn.compact { padding: .35rem; }

	/* ---- the player ---- */
	.film { padding: 0; border: 0; background: transparent; max-width: none; max-height: none; width: 100vw; height: 100vh; margin: 0; overflow: hidden; }
	.film::backdrop { background: rgba(20, 14, 10, .72); backdrop-filter: blur(4px); }
	.player { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(960px, 94vw, calc((100dvh - 150px) * 16 / 9));
		display: flex; flex-direction: column; gap: .6rem; }
	.player.withlist { width: min(960px, 94vw, calc((100dvh - 290px) * 16 / 9)); min-width: min(560px, 94vw); }
	.ctl.list { background: rgba(255,255,255,.16); color: #fff; }
	.ctl.list svg { fill: currentColor; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
	.ctl.list.on { background: #fff; color: #3a2e28; }
	.ctl.list:hover:not(.on) { background: rgba(255,255,255,.3); }
	.ctl.snd { background: rgba(255,255,255,.16); color: #fff; }
	.ctl.snd svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
	.ctl.snd svg .spk { fill: currentColor; }
	.ctl.snd.off { color: rgba(255,255,255,.6); }
	.ctl.snd:hover { background: rgba(255,255,255,.3); }

	/* chapter list */
	@media (min-width: 700px) and (min-aspect-ratio: 4/3) {
		.player.withlist { display: grid; grid-template-columns: minmax(0, 1fr) 270px; column-gap: 14px; row-gap: .6rem; min-width: 0;
			width: min(1240px, 96vw, calc((100dvh - 120px) * 16 / 9 + 284px)); }
		.player.withlist > * { grid-column: 1; }
		.player.withlist.hassub .chlist { grid-row: 1 / span 3; }
		.player.withlist .chlist { grid-column: 2; grid-row: 1 / span 2; contain: size; margin: 0; padding: 0 4px 0 0;
			grid-auto-flow: row; grid-auto-columns: auto; align-content: start; overflow: hidden auto; scroll-snap-type: y proximity; }
	}
	.chlist { list-style: none; margin: .2rem 0 0; padding: 0 0 .3rem; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(200px, 1fr);
		gap: .5rem; overflow-x: auto; scroll-snap-type: x proximity; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.3) transparent; }
	.chlist li { scroll-snap-align: start; min-width: 0; }
	.chcard { position: relative; width: 100%; height: 100%; display: grid; grid-template-columns: auto 1fr auto; gap: .2rem .6rem; align-items: start;
		padding: .6rem .7rem .7rem; border: 1px solid rgba(255,255,255,.14); border-radius: 12px; overflow: hidden; text-align: left;
		background: rgba(255,255,255,.07); color: #fff; font: inherit; cursor: pointer; transition: background .15s, border-color .15s; }
	.chcard:hover { background: rgba(255,255,255,.14); }
	.chcard.now { background: rgba(255,255,255,.95); color: #3a2e28; border-color: #fff; }
	.chnum { display: grid; place-items: center; width: 1.6rem; height: 1.6rem; border-radius: 50%; font-weight: 700; font-size: 85%;
		background: rgba(255,255,255,.18); }
	.chcard.done .chnum { background: rgba(255,255,255,.32); }
	.chcard.now .chnum { background: #7a675f; color: #fff; }
	.chtext { min-width: 0; }
	.chtext b { display: block; font-size: 92%; line-height: 1.25; }
	.chtext small { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
		margin-top: .15rem; font-size: 78%; line-height: 1.3; opacity: .78; }
	.chtime { font-size: 75%; opacity: .7; font-variant-numeric: tabular-nums; padding-top: .15rem; }
	.chbar { position: absolute; left: 0; bottom: 0; height: 3px; background: #7a675f; }
	.ctl.x { background: rgba(255,255,255,.16); color: #fff; font-size: 1rem; }
	.ctl.x:hover { background: rgba(255,255,255,.3); }
	.stage.tight .caption { display: none; }
	.subcap { color: #fff; line-height: 1.35; }
	.subcap span { display: block; opacity: .8; font-size: 90%; }
	.screen { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 16px; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,.45);
		background: var(--field-color); }
	.stage { position: absolute; left: 0; top: 0; width: 960px; height: 540px; transform: scale(var(--k)); transform-origin: 0 0; overflow: hidden;
		font: 15px/1.4 Arial, Helvetica, sans-serif; color: var(--ink);
		background: var(--field-color) radial-gradient(var(--soft-line) 1px, transparent 1px) 0 0 / 28px 28px; }
	.scene { position: absolute; inset: 0; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); margin: 0; }
	.controls { display: flex; align-items: center; gap: .8rem; color: #fff; }
	.ctl { width: 2.4rem; height: 2.4rem; border-radius: 50%; padding: 0; display: grid; place-items: center; background: #fff; border: 0; color: #3a2e28; flex: none; }
	.ctl svg { fill: currentColor; }
	.chapters { flex: 1; display: flex; gap: 4px; }
	.chap { position: relative; height: 8px; padding: 0; border: 0; border-radius: 4px; background: rgba(255,255,255,.28); overflow: hidden; min-width: 0; }
	.chap:hover { background: rgba(255,255,255,.45); }
	.chap i { position: absolute; left: 0; top: 0; bottom: 0; background: #fff; border-radius: 4px; }
	.time { font-variant-numeric: tabular-nums; font-size: 90%; opacity: .85; flex: none; }

	/* paused: everything holds still; reduced motion: everything is shown in its final place */
	.stage.paused :global(*), .stage.paused :global(*::before), .stage.paused :global(*::after) { animation-play-state: paused !important; }
	.stage.reduced :global(*) { animation-duration: 1ms !important; animation-delay: 0s !important; transition: none !important; }

	/* ---- animation vocabulary ---- */
	.a { animation-duration: .55s; animation-delay: var(--d, 0s); animation-fill-mode: both; animation-timing-function: cubic-bezier(.2, .8, .2, 1); }
	.pop { animation-name: pop; }
	.fade { animation-name: fade; }
	.up { animation-name: up; }
	.left { animation-name: left; }
	.slidel { animation-name: slidel; }
	.out { animation-name: out; animation-duration: .2s; }
	.drop { animation-name: drop; animation-duration: .7s; }
	.shake { animation-name: shake; animation-duration: .6s; }
	.press { animation-name: press; animation-duration: .35s; }
	.hl { animation-name: hl; animation-duration: .4s; }
	.blink { animation-name: blink; animation-duration: 1s; animation-iteration-count: 3; }
	.capin { animation-name: capin; animation-duration: .6s; }
	.growy { transform-box: fill-box; transform-origin: top; animation-name: growy; animation-duration: .7s; }
	.draw { stroke-dasharray: 1; stroke-dashoffset: 1; animation: draw .6s var(--d, 0s) ease-out both; }
	.type { display: inline-block; overflow: hidden; white-space: nowrap; vertical-align: bottom; max-width: 0;
		animation: type var(--t, .9s) var(--d, 0s) steps(var(--n, 12)) both; }
	@keyframes pop { from { opacity: 0; transform: scale(.6); } 70% { opacity: 1; transform: scale(1.04); } to { opacity: 1; transform: none; } }
	@keyframes fade { from { opacity: 0; } to { opacity: 1; } }
	@keyframes up { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
	@keyframes left { from { opacity: 0; transform: translateX(-16px); } to { opacity: 1; transform: none; } }
	@keyframes slidel { from { opacity: 0; transform: translateX(40px); } to { opacity: 1; transform: none; } }
	@keyframes out { from { opacity: 1; } to { opacity: 0; } }
	@keyframes drop { from { opacity: 0; transform: translateY(-40px) rotate(-8deg); } 70% { opacity: 1; transform: translateY(4px) rotate(-2deg); } to { opacity: 1; transform: rotate(-2deg); } }
	@keyframes shake { 0% { opacity: 0; transform: translateX(-6px); } 100% { opacity: 1; transform: none; } 20% { opacity: 1; transform: translateX(-6px); } 40% { transform: translateX(6px); } 60% { transform: translateX(-4px); } 80% { transform: translateX(3px); } }
	@keyframes press { 0%, 100% { transform: none; } 50% { transform: scale(.93); filter: brightness(1.15); } }
	@keyframes hl { from { background: transparent; } to { background: var(--box-color); } }
	@keyframes blink { 50% { opacity: 0; } }
	@keyframes capin { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
	@keyframes growy { from { transform: scaleY(0); } to { transform: none; } }
	@keyframes draw { to { stroke-dashoffset: 0; } }
	@keyframes type { from { max-width: 0; } to { max-width: calc(var(--w, 20ch) * 1.25); } }

	/* ---- shared pieces, in the site's own look ---- */
	.lines { position: absolute; left: 0; top: 0; width: 960px; height: 540px; overflow: visible; pointer-events: none; }
	.lines path { fill: none; stroke: var(--tree-line-color); stroke-width: 2.2; stroke-linejoin: round; }
	.lines .lit { stroke: var(--link-color); stroke-width: 4.5; }
	.lines .adopted { stroke-dasharray: 9 6; }
	.lines .match { stroke: var(--ok-color); stroke-width: 3; stroke-dasharray: 1; }
	.pc { position: absolute; width: 150px; height: 52px; border: 1.5px solid var(--person-box-color); border-radius: 10px; background: var(--card);
		display: flex; flex-direction: column; align-items: center; justify-content: center; box-shadow: 0 2px 8px var(--person-box-shadow-2); font-size: 13px; }
	.pc::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 5px; border-radius: 8.5px 0 0 8.5px; background: var(--person-box-faded-color); }
	.pc.sex-M::before { background: #6b8fc7; }
	.pc.sex-F::before { background: #d18aa5; }
	.pc b { font-weight: 500; }
	.pc small { color: var(--muted); font-size: 11px; }
	.pc.you { border-color: var(--ok-color); box-shadow: inset 0 0 0 1px var(--ok-color), 0 2px 8px var(--person-box-shadow-2); }
	.youtag { position: absolute; top: -9px; right: 10px; font-size: 9.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase;
		color: var(--body-color); background: var(--ok-color); border-radius: 99px; padding: 0 6px; line-height: 15px; }
	.pc.sel { animation: sel .4s 1.7s both; }
	@keyframes sel { to { border-color: var(--link-color); background: var(--box-color); box-shadow: inset 0 0 0 1px var(--link-color), 0 0 0 5px var(--focus-color); } }
	.pc.litc { animation: litc .4s 3.6s both; }
	@keyframes litc { to { border-color: var(--link-color); box-shadow: inset 0 0 0 1px var(--link-color); } }
	.pc.new { box-shadow: 0 0 0 5px color-mix(in srgb, var(--ok-color) 30%, transparent), 0 2px 8px var(--person-box-shadow-2); }
	.memb { position: absolute; right: 6px; bottom: 3px; font-size: 10px; font-weight: 700; color: var(--link-color); }
	.cursor { position: absolute; left: 0; top: 0; z-index: 9; filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
	.cursor svg { fill: #fff; stroke: #222; stroke-width: 1.4; stroke-linejoin: round; }
	.ripple { position: absolute; z-index: 8; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; border: 3px solid var(--link-color);
		animation-name: ripple; animation-duration: .6s; opacity: 0; }
	@keyframes ripple { from { opacity: .9; transform: scale(.3); } to { opacity: 0; transform: scale(1.4); } }
	.card { position: absolute; background: var(--card); border: 1px solid var(--line-color); border-radius: 14px; padding: 16px 18px;
		box-shadow: 0 2px 6px var(--person-box-shadow-1), 0 10px 26px var(--person-box-shadow-2); }
	.ctitle { font-weight: 700; font-size: 16px; margin-bottom: 8px; }
	.clab, .flab { font-size: 10.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin: 10px 0 4px; }
	.muted { color: var(--muted); }
	.sm { font-size: 12.5px; }
	.av { flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; font-size: 13px; color: #fff; background: var(--person-box-color); }
	.av.m { background: #6b8fc7; }
	.av.f { background: #d18aa5; }
	.av.sm { width: 30px; height: 30px; font-size: 11px; }
	.av.big { width: 86px; height: 86px; font-size: 28px; box-shadow: 0 0 0 4px var(--card), 0 0 0 5px var(--line-color); }
	.pbtn, .gbtn { display: inline-block; padding: 7px 16px; border-radius: 9px; font-weight: 700; text-align: center; font: inherit; font-weight: 700; cursor: default; }
	.pbtn { background: var(--person-box-color); color: var(--body-color); border: 1px solid var(--person-box-color); }
	.gbtn { background: var(--button-color); border: 1px solid var(--line-color); color: var(--ink); font-weight: 500; }
	.chip { display: inline-block; padding: 1px 9px; border-radius: 99px; border: 1px solid var(--line-color); border-left: 4px solid var(--person-box-faded-color); font-size: 12.5px; background: var(--card); }
	.chip.m { border-left-color: #6b8fc7; }
	.chip.f { border-left-color: #d18aa5; }
	.relbox { background: color-mix(in srgb, var(--link-color) 10%, transparent); color: var(--link-color); font-weight: 700; padding: 8px 12px; border-radius: 9px; margin: 12px 0; }
	.relpill { display: inline-block; margin-top: 8px; padding: 3px 12px; border-radius: 99px; font-weight: 700; font-size: 13px; background: color-mix(in srgb, var(--link-color) 10%, transparent); color: var(--link-color); }
	.field { display: flex; align-items: center; justify-content: space-between; height: 36px; padding: 0 10px; border: 1px solid var(--line-color); border-radius: 6px; background: var(--field-color); }
	.caret { width: 2px; height: 18px; background: var(--link-color); margin-left: 2px; margin-right: auto; }
	.dp { display: flex; gap: 6px; margin-bottom: 4px; }
	.box { display: grid; place-items: center; height: 36px; min-width: 54px; padding: 0 10px; border: 1px solid var(--line-color); border-radius: 6px; background: var(--field-color); font-weight: 600; }
	.box.q { min-width: 80px; }
	.box.m { min-width: 90px; }
	.box.ghost { color: var(--muted); font-weight: 400; }
	.xf { position: relative; display: inline-grid; align-items: center; }
	.xf > * { grid-area: 1 / 1; }
	.swapbox { display: inline-grid; }
	.swapbox > * { grid-area: 1 / 1; }
	.note { display: inline-block; font-size: 13px; font-weight: 600; padding: 3px 10px; border-radius: 99px; margin-top: 4px; }
	.note.ok { color: var(--ok-color); background: color-mix(in srgb, var(--ok-color) 12%, transparent); }
	.note.warn { color: #9a6a1f; background: color-mix(in srgb, #c79a4a 16%, transparent); }
	.tagpill { position: absolute; font-size: 12px; padding: 1px 9px; border-radius: 99px; border: 1px solid var(--line-color); color: var(--muted); background: var(--card); }

	/* caption */
	.caption { position: absolute; left: 24px; bottom: 22px; z-index: 10; display: flex; gap: 12px; align-items: center; padding: 10px 18px 10px 10px; max-width: 620px;
		background: color-mix(in srgb, var(--card) 94%, transparent); backdrop-filter: blur(8px); border: 1px solid var(--line-color); border-radius: 14px;
		box-shadow: 0 6px 22px var(--person-box-shadow-2); }
	.caption b { display: block; font-size: 20px; line-height: 1.2; }
	.caption small { display: block; color: var(--muted); font-size: 13.5px; margin-top: 2px; }
	.cnum { flex: none; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; background: var(--person-box-color); color: var(--body-color); }

	/* 1 & 2: map */
	.tree { position: absolute; inset: 0; transform: translate(65px, 20px); }
	.tree.zoomout { transform-origin: 0 0; animation: zoomout 1.4s 3.6s cubic-bezier(.4, 0, .2, 1) both; }
	@keyframes zoomout { to { transform: translate(252px, 126px) scale(.55); } }
	.tree.aside { transform: translate(-30px, 20px); }
	.branch { position: absolute; width: 160px; }
	.blabel { display: inline-block; padding: 4px 12px; border-radius: 99px; background: var(--card); border: 1.5px solid var(--person-box-color); font-weight: 700; font-size: 14px; margin-bottom: 8px; }
	.blabel small { color: var(--muted); font-weight: 600; margin-left: 4px; }
	.minis { display: grid; grid-template-columns: repeat(3, 44px); gap: 8px; }
	.mini { height: 18px; border: 1.2px solid var(--person-box-color); border-radius: 5px; background: var(--card); border-left: 4px solid #6b8fc7; }
	.mini.f { border-left-color: #d18aa5; }
	.panel { position: absolute; right: 26px; top: 26px; width: 290px; padding: 16px; background: color-mix(in srgb, var(--card) 95%, transparent);
		border: 1px solid var(--line-color); border-radius: 14px; box-shadow: 0 10px 30px var(--person-box-shadow-2); z-index: 5; }
	.prow0 { display: flex; gap: 12px; align-items: center; }
	.pn { font-size: 18px; }
	.frow { display: flex; gap: 6px; align-items: center; margin: 6px 0; }
	.frow .muted { width: 62px; }
	.panel .pbtn { display: block; margin-top: 12px; }

	@keyframes -global-howit-cur2 { from { transform: translate(900px, 500px); } to { transform: translate(470px, 112px); } }

	/* 3: profile */
	.hero { left: 40px; top: 28px; width: 880px; display: flex; gap: 22px; align-items: center; }
	.hname { font-size: 26px; }
	.hbtns { margin-left: auto; display: flex; flex-direction: column; gap: 8px; }
	.life { left: 40px; top: 190px; width: 520px; height: 236px; }
	.tl { position: relative; padding-left: 4px; }
	.tlbar { position: absolute; left: 9px; top: 6px; bottom: 6px; width: 2px; background: var(--line); }
	.tlrow { display: grid; grid-template-columns: 18px 110px 1fr; align-items: center; padding: 6px 0; font-size: 14px; }
	.dot { width: 11px; height: 11px; border-radius: 50%; border: 2px solid var(--line-color); background: var(--card); position: relative; z-index: 1; }
	.when { color: var(--muted); font-variant-numeric: tabular-nums; }
	.fam { left: 584px; top: 190px; width: 336px; height: 236px; }
	.mrow { display: flex; gap: 10px; align-items: center; padding: 4px 0; }
	.mrow span:last-child { display: flex; flex-direction: column; line-height: 1.25; }
	.mrow small { color: var(--muted); font-size: 12px; }

	/* 4: adding */
	.form { left: 50px; top: 30px; width: 380px; }
	.form .field.sel { margin-bottom: 14px; }
	.add { display: inline-block; }
	.legend { position: absolute; left: 520px; top: 400px; display: flex; gap: 18px; font-size: 13px; color: var(--muted); }
	.legend span { display: flex; gap: 6px; align-items: center; }
	.lk { width: 30px; height: 0; border-top: 2.5px solid var(--tree-line-color); }
	.lk.adopted { border-top-style: dashed; }
	.lk.step { border-top-style: dotted; }
	@keyframes -global-howit-cur4 { 0% { transform: translate(600px, 480px); } 20% { transform: translate(150px, 112px); } 45% { transform: translate(150px, 112px); } 65% { transform: translate(300px, 262px); } 80% { transform: translate(300px, 262px); } 100% { transform: translate(96px, 312px); } }

	/* 5: memories */
	.comp { left: 50px; top: 30px; width: 430px; height: 380px; }
	.crow { display: flex; gap: 10px; align-items: center; }
	.pill { flex: 1; padding: 7px 14px; border: 1px solid var(--line-color); border-radius: 99px; color: var(--muted); }
	.kinds { display: flex; justify-content: space-around; margin: 12px 0 6px; padding-top: 10px; border-top: 1px solid var(--line); font-weight: 700; font-size: 14px; }
	.kinds span { padding: 4px 12px; border-radius: 8px; }
	.polaroid { width: 260px; margin: 10px auto 0; padding: 10px 10px 12px; background: #fff; border-radius: 4px; box-shadow: 0 6px 18px rgba(0,0,0,.2); color: #3a2e28; }
	.pic { position: relative; height: 150px; overflow: hidden; border-radius: 2px; background: linear-gradient(#bfe0f5, #e9f4fb 60%); }
	.sun { position: absolute; right: 26px; top: 18px; width: 34px; height: 34px; border-radius: 50%; background: #f7c95c; box-shadow: 0 0 20px #f7c95c; }
	.hill { position: absolute; left: -20px; right: -20px; bottom: -40px; height: 100px; border-radius: 50%; background: #7fb069; }
	.flower { position: absolute; bottom: 22px; width: 14px; height: 14px; border-radius: 50%; background: #e46b8a; box-shadow: 0 0 0 3px #f6b3c4;
		animation: pop .5s var(--d) both; }
	.flower:nth-child(even) { background: #f2c94c; box-shadow: 0 0 0 3px #fbe7a5; bottom: 34px; }
	.capt { margin-top: 8px; font-family: 'Comic Sans MS', 'Segoe Print', cursive; font-size: 14px; min-height: 20px; }
	.post { position: absolute; right: 20px; bottom: 18px; }
	.feed { left: 560px; top: 60px; width: 340px; }
	.feed .crow span:last-child small { font-size: 12px; }
	.fthumb { position: relative; height: 110px; margin: 10px 0 8px; border-radius: 8px; overflow: hidden; background: linear-gradient(#bfe0f5, #e9f4fb 60%); }
	.fthumb .hill { bottom: -60px; }
	@keyframes -global-howit-cur5 { 0% { transform: translate(700px, 480px); } 18% { transform: translate(258px, 112px); } 70% { transform: translate(258px, 112px); } 100% { transform: translate(425px, 368px); } }

	/* 6: dates & details */
	.dates { left: 40px; top: 40px; width: 460px; }
	.dp.big .box { height: 42px; font-size: 16px; }
	.notes { display: inline-grid; justify-items: start; }
	.warnnote { animation: shake .6s 2.5s both, out .25s 3.6s forwards; }
	.facts { left: 530px; top: 40px; width: 390px; }
	.fchips { display: flex; flex-wrap: wrap; gap: 8px; }
	.fchip { padding: 5px 12px; border-radius: 99px; background: var(--box-color); font-weight: 600; font-size: 14px; }
	.fchip small { color: var(--muted); font-weight: 700; font-size: 10.5px; text-transform: uppercase; letter-spacing: .05em; margin-right: 4px; }

	/* 7: joining */
	.join { left: 60px; top: 50px; width: 380px; }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.pbtn.wide { display: block; margin-top: 16px; }
	.sammatch { animation: samglow .5s var(--d) both; }
	@keyframes samglow { to { border-color: var(--ok-color); box-shadow: inset 0 0 0 1px var(--ok-color), 0 0 0 6px color-mix(in srgb, var(--ok-color) 28%, transparent); } }
	.matched { position: absolute; left: 560px; top: 340px; padding: 8px 16px; border-radius: 99px; font-weight: 700; color: var(--ok-color);
		background: color-mix(in srgb, var(--ok-color) 14%, var(--card)); border: 1px solid color-mix(in srgb, var(--ok-color) 40%, transparent); }
	@keyframes -global-howit-cur7 { from { transform: translate(700px, 480px); } to { transform: translate(245px, 256px); } }

	/* end */
	.end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; text-align: center; }
	.logo { width: 84px; height: 84px; border-radius: 20px; display: grid; place-items: center; font-size: 32px; font-weight: 700; background: var(--person-box-color); color: var(--body-color); }
	.endt { font-size: 30px; font-weight: 700; }
	.ends { color: var(--muted); font-size: 17px; }
	.endb { display: flex; gap: 12px; margin-top: 10px; }
	.endb button { cursor: pointer; font-size: 16px; padding: 10px 20px; }

	@media (max-width: 640px) {
		.howbtn { padding: .35rem; }
		.howbtn span { display: none; }
		.controls { gap: .5rem; }
		.chlist { grid-auto-columns: 78%; }
		.time { display: none; }
	}
</style>
