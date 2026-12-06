/*
 * Zotero Flashcards web: a static site that shows flashcard sets published
 * from the Zotero Flashcards plugin. Sets are JSON files in decks/ and are
 * listed in decks/index.json, so publishing never needs a rebuild.
 *
 * Routes (hash based, so they work on GitHub Pages without server setup):
 *   #/            Library: all published sets
 *   #/d/<id>      Flashcard: run through one set
 *
 * Study progress is kept in this browser only (localStorage).
 */
(function () {
	"use strict";

	const app = document.getElementById("app");
	const toastEl = document.getElementById("toast");
	const ID_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;

	/* ---------------------------------------------------------------- */
	/* Helpers                                                           */
	/* ---------------------------------------------------------------- */

	function esc(s) {
		return String(s ?? "")
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;")
			.replace(/'/g, "&#39;");
	}

	function plural(n, word) {
		return `${n} ${word}${n == 1 ? "" : "s"}`;
	}

	function fmtDate(iso) {
		let d = new Date(iso);
		if (isNaN(d)) return "";
		return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
	}

	function shuffle(arr) {
		let a = arr.slice();
		for (let i = a.length - 1; i > 0; i--) {
			let j = Math.floor(Math.random() * (i + 1));
			[a[i], a[j]] = [a[j], a[i]];
		}
		return a;
	}

	let _toastTimer = null;
	function toast(msg) {
		toastEl.textContent = msg;
		toastEl.classList.add("show");
		clearTimeout(_toastTimer);
		_toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
	}

	async function fetchJSON(url) {
		let res = await fetch(url, { cache: "no-cache" });
		if (!res.ok) {
			let err = new Error(`${url}: HTTP ${res.status}`);
			err.status = res.status;
			throw err;
		}
		return res.json();
	}

	/* Formatted card content comes from Zotero notes. The plugin already
	   sanitizes it, but the site never trusts the JSON: it rebuilds the
	   markup from an inert document, keeping only formatting tags and no
	   attributes except colspan/rowspan on table cells. */
	const RICH_TAGS = new Set(["table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption",
		"p", "br", "strong", "b", "em", "i", "u", "s", "sub", "sup", "code", "pre",
		"ul", "ol", "li", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "span", "div", "hr"]);
	const DROP_TAGS = new Set(["script", "style", "iframe", "object", "embed", "link", "meta", "template",
		"svg", "math", "img", "video", "audio", "input", "button", "select", "textarea", "form", "noscript", "frame", "frameset", "base"]);

	function sanitize(html) {
		let src = new DOMParser().parseFromString("<!DOCTYPE html><body>" + String(html || "") + "</body>", "text/html");
		let out = document.implementation.createHTMLDocument("").createElement("div");
		let copy = (from, to) => {
			for (let node of Array.from(from.childNodes)) {
				if (node.nodeType == 3) {
					to.appendChild(out.ownerDocument.createTextNode(node.nodeValue));
				}
				else if (node.nodeType == 1) {
					let tag = node.localName;
					if (DROP_TAGS.has(tag)) continue;
					if (RICH_TAGS.has(tag)) {
						let el = out.ownerDocument.createElement(tag);
						if (tag == "td" || tag == "th") {
							for (let a of ["colspan", "rowspan"]) {
								let v = node.getAttribute(a);
								if (v && /^\d{1,2}$/.test(v)) el.setAttribute(a, v);
							}
						}
						copy(node, el);
						to.appendChild(el);
					}
					else {
						copy(node, to);
					}
				}
			}
		};
		copy(src.body, out);
		return out.textContent.trim() || out.querySelector("table, hr") ? out.innerHTML : "";
	}

	function side(card, which) {
		let html = card[which + "HTML"];
		if (html) {
			let clean = sanitize(html);
			if (clean) return { html: `<div class="rich">${clean}</div>`, rich: true, text: card[which] || "" };
		}
		return { html: esc(card[which] || ""), rich: false, text: card[which] || "" };
	}

	function isLong(s) {
		return s.rich || s.text.length > 140;
	}

	/* ---------------------------------------------------------------- */
	/* Local progress                                                    */
	/* ---------------------------------------------------------------- */

	const store = {
		get(key, fallback) {
			try {
				let v = localStorage.getItem(key);
				return v ? JSON.parse(v) : fallback;
			}
			catch (e) {
				return fallback;
			}
		},
		set(key, value) {
			try {
				localStorage.setItem(key, JSON.stringify(value));
			}
			catch (e) {}
		}
	};

	// Per set: { status: {cardId: "know"|"learning"}, session: {...}, prefs: {...} }
	function loadProgress(id) {
		let p = store.get("fc:" + id, null) || {};
		p.status = p.status || {};
		p.prefs = p.prefs || { shuffle: false, backFirst: false };
		return p;
	}
	function saveProgress(id, p) {
		store.set("fc:" + id, p);
	}

	function deckStats(entry) {
		let p = loadProgress(entry.id);
		let known = 0, learning = 0;
		for (let v of Object.values(p.status)) {
			if (v == "know") known++;
			else if (v == "learning") learning++;
		}
		let n = entry.cards || 0;
		return { n, known: Math.min(known, n), learning: Math.min(learning, Math.max(0, n - known)) };
	}

	/* ---------------------------------------------------------------- */
	/* Icons                                                             */
	/* ---------------------------------------------------------------- */

	const I = {
		back: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>',
		search: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
		share: '<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8.5 11.5l3-3M7 9.5L5.2 11.3a2.6 2.6 0 0 0 3.6 3.6l1.8-1.8M13 10.5l1.8-1.8a2.6 2.6 0 0 0-3.6-3.6L9.4 6.9"/></svg>',
		undo: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 5L3.5 9.5 8 14M4 9.5h8a4.5 4.5 0 0 1 0 9h-2"/></svg>',
		shuffle: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 6h3c4 0 4 8 8 8h3M3 14h3c1.6 0 2.5-1.3 3.3-3M11 7.5C11.8 6.4 12.6 6 14 6h3M15 4l2 2-2 2M15 12l2 2-2 2"/></svg>',
		swap: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 7h12M13 4l3 3-3 3M16 13H4M7 10l-3 3 3 3"/></svg>',
		restart: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 10a6 6 0 1 0 2-4.5M4 3.5V6h2.5"/></svg>',
		x: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
		check: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>',
		cards: '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2.5" y="5" width="10" height="10" rx="1.5"/><path d="M5.5 2.5h8.5a1.5 1.5 0 0 1 1.5 1.5v8.5"/></svg>'
	};

	/* ---------------------------------------------------------------- */
	/* State and routing                                                 */
	/* ---------------------------------------------------------------- */

	const state = {
		index: null, // { title, decks: [...] }
		search: "",
		deck: null,   // loaded set
		fc: null      // study session
	};

	function route() {
		let h = location.hash.replace(/^#\/?/, "");
		let m = h.match(/^d\/([^/?#]+)/);
		if (m) {
			let id = decodeURIComponent(m[1]).toLowerCase();
			return ID_RE.test(id) ? { view: "deck", id } : { view: "missing" };
		}
		return { view: "library" };
	}

	async function onRoute() {
		let r = route();
		try {
			if (r.view == "deck") {
				if (!state.deck || state.deck.id != r.id) {
					state.deck = null;
					renderLoading();
					let deck = await fetchJSON(`decks/${r.id}.json`);
					normalizeDeck(deck, r.id);
					if (route().id != r.id) return; // navigated away meanwhile
					state.deck = deck;
					startSession(false);
				}
				renderDeck();
			}
			else if (r.view == "missing") {
				renderMissing();
			}
			else {
				state.deck = null;
				state.fc = null;
				if (!state.index) {
					renderLoading();
					state.index = await loadIndex();
				}
				renderLibrary();
			}
		}
		catch (e) {
			console.error(e);
			if (e.status == 404 && r.view == "deck") renderMissing();
			else renderError(e);
		}
		window.scrollTo(0, 0);
		app.focus({ preventScroll: true });
	}

	async function loadIndex() {
		try {
			let idx = await fetchJSON("decks/index.json");
			idx.decks = Array.isArray(idx.decks) ? idx.decks.filter(d => d && ID_RE.test(String(d.id || ""))) : [];
			return idx;
		}
		catch (e) {
			if (e.status == 404) return { decks: [] };
			throw e;
		}
	}

	function normalizeDeck(deck, id) {
		deck.id = id;
		deck.title = String(deck.title || "Untitled Flashcard");
		deck.cards = (Array.isArray(deck.cards) ? deck.cards : [])
			.filter(c => c && (c.front || c.back || c.frontHTML || c.backHTML))
			.map((c, i) => ({
				id: String(c.id || "c" + i),
				front: String(c.front || ""),
				back: String(c.back || ""),
				frontHTML: c.frontHTML ? String(c.frontHTML) : null,
				backHTML: c.backHTML ? String(c.backHTML) : null
			}));
		// Duplicate ids would mix up progress
		let seen = new Set();
		for (let c of deck.cards) {
			while (seen.has(c.id)) c.id += "_";
			seen.add(c.id);
		}
	}

	function setPage(html, title) {
		app.innerHTML = html;
		document.title = title ? `${title} · Flashcards` : (state.index && state.index.title) || "Flashcards";
	}

	function siteTitle() {
		return (state.index && state.index.title) || "Flashcards";
	}

	/* ---------------------------------------------------------------- */
	/* Simple screens                                                    */
	/* ---------------------------------------------------------------- */

	function renderLoading() {
		setPage(`<div class="page"><p class="muted">Loading…</p></div>`);
	}

	function renderMissing() {
		setPage(`<header class="topbar"><a class="back-link" href="#/">${I.back}Library</a></header>
			<div class="page narrow"><div class="empty">
				<h2>This flashcard set isn't here</h2>
				<p class="muted" style="margin:0">It may have been unpublished, or the link is incomplete.</p>
				<a class="btn primary" href="#/">Go to the library</a>
			</div></div>`, "Not found");
	}

	function renderError(e) {
		setPage(`<div class="page narrow"><div class="error-box">
				<strong>Couldn't load the flashcards.</strong>
				<div class="small" style="margin-top:4px">${esc(e && e.message || e)}</div>
			</div><div><button class="btn" data-action="reload">Try again</button></div></div>`);
	}

	/* ---------------------------------------------------------------- */
	/* Library                                                           */
	/* ---------------------------------------------------------------- */

	function renderLibrary() {
		let decks = state.index.decks.slice();
		let html;
		if (!decks.length) {
			html = `<div class="empty">
				<h2>No flashcard sets yet</h2>
				<p class="muted" style="margin:0">Publish a Flashcard from Zotero and it shows up here.</p>
			</div>`;
		}
		else {
			html = `<div id="deck-groups"></div><p id="no-match" class="muted hidden">No sets match your search.</p>`;
		}
		setPage(`<header class="topbar"><span class="brand"><img src="favicon.svg" alt="">${esc(siteTitle())}</span></header>
			<div class="page">
				<div class="lib-head">
					<div>
						<h1>Library</h1>
						<div class="meta"><span>${plural(decks.length, "flashcard set")}</span></div>
					</div>
					${decks.length ? `<label class="search">${I.search}<span class="visually-hidden">Search sets</span><input id="lib-search" type="search" placeholder="Search sets" value="${esc(state.search)}" autocomplete="off"></label>` : ""}
				</div>
				${html}
			</div>`);
		if (decks.length) fillLibrary();
	}

	function fillLibrary() {
		let q = state.search.trim().toLowerCase();
		let decks = state.index.decks.filter(d => !q || (String(d.title || "") + " " + String(d.collection || "")).toLowerCase().includes(q));
		decks.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), undefined, { numeric: true, sensitivity: "base" }));
		// Group by the Zotero collection the set lives in
		let groups = new Map();
		for (let d of decks) {
			let g = String(d.collection || "");
			if (!groups.has(g)) groups.set(g, []);
			groups.get(g).push(d);
		}
		let keys = Array.from(groups.keys()).sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b));
		let showHeads = keys.length > 1 || (keys.length == 1 && keys[0]);
		let html = keys.map(k => {
			let tiles = groups.get(k).map(d => {
				let s = deckStats(d);
				let g = s.n ? (s.known / s.n * 100).toFixed(1) : 0;
				let w = s.n ? (s.learning / s.n * 100).toFixed(1) : 0;
				return `<a class="deck-tile" href="#/d/${encodeURIComponent(d.id)}">
					<span class="t">${esc(d.title || "Untitled Flashcard")}</span>
					<span class="mini-bar" aria-hidden="true"><i class="g" style="width:${g}%"></i><i class="w" style="width:${w}%"></i></span>
					<span class="m"><span>${plural(s.n, "card")}</span>${s.known ? `<span>${s.known} known</span>` : ""}${d.updated ? `<span>Updated ${esc(fmtDate(d.updated))}</span>` : ""}</span>
				</a>`;
			}).join("");
			return `${showHeads ? `<h2 class="group-title">${esc(k || "Other")}</h2>` : ""}<div class="deck-grid">${tiles}</div>`;
		}).join("");
		let box = document.getElementById("deck-groups");
		box.innerHTML = html;
		box.style.display = "flex";
		box.style.flexDirection = "column";
		box.style.gap = "22px";
		document.getElementById("no-match").classList.toggle("hidden", decks.length > 0);
	}

	/* ---------------------------------------------------------------- */
	/* Flashcard screen                                                  */
	/* ---------------------------------------------------------------- */

	function startSession(fresh, onlyIDs) {
		let deck = state.deck;
		let p = loadProgress(deck.id);
		let ids = deck.cards.map(c => c.id);
		let saved = p.session;
		let valid = saved && Array.isArray(saved.order) && saved.order.every(id => ids.includes(id));
		if (!fresh && valid) {
			state.fc = { order: saved.order, pos: Math.min(saved.pos || 0, saved.order.length), results: saved.results || {}, history: saved.history || [], flipped: false };
		}
		else {
			let order = onlyIDs ? ids.filter(id => onlyIDs.includes(id)) : ids;
			if (p.prefs.shuffle) order = shuffle(order);
			state.fc = { order, pos: 0, results: {}, history: [], flipped: false };
		}
		state.fc.prefs = p.prefs;
		persistSession();
	}

	function persistSession() {
		let deck = state.deck;
		let fc = state.fc;
		let p = loadProgress(deck.id);
		p.session = { order: fc.order, pos: fc.pos, results: fc.results, history: fc.history };
		p.prefs = fc.prefs;
		saveProgress(deck.id, p);
	}

	function cardByID(id) {
		return state.deck.cards.find(c => c.id == id);
	}

	function shareURL() {
		return location.href.split("#")[0] + "#/d/" + encodeURIComponent(state.deck.id);
	}

	function renderDeck() {
		let deck = state.deck;
		let fc = state.fc;
		let p = loadProgress(deck.id);
		let n = deck.cards.length;

		let head = `<div class="deck-head">
			<div>
				<div class="kicker">${I.cards}${deck.collection ? esc(deck.collection) : "Flashcard set"}</div>
				<h1 style="margin-top:4px">${esc(deck.title)}</h1>
				<div class="meta"><span>${plural(n, "card")}</span>${deck.updated ? `<span>Updated ${esc(fmtDate(deck.updated))}</span>` : ""}</div>
			</div>
		</div>`;

		let study;
		if (!n) {
			study = `<div class="empty"><h2>This set has no cards</h2></div>`;
		}
		else if (fc.pos >= fc.order.length) {
			let vals = fc.order.map(id => fc.results[id]);
			let k = vals.filter(v => v == "know").length;
			let l = vals.filter(v => v == "learning").length;
			study = `<div class="done">
				<h2>${l ? "Nice work. Keep going!" : "You know all of these!"}</h2>
				<div class="tally"><span class="k">${I.check}Know ${k}</span><span class="l">${I.x}Still learning ${l}</span></div>
				<div class="actions">
					${l ? `<button class="btn primary big" data-action="review">Review ${l} still learning</button>` : ""}
					<button class="btn big${l ? "" : " primary"}" data-action="restart">Start over</button>
				</div>
			</div>`;
		}
		else {
			let card = cardByID(fc.order[fc.pos]);
			let backFirst = fc.prefs.backFirst;
			let a = side(card, backFirst ? "back" : "front");
			let b = side(card, backFirst ? "front" : "back");
			let k = Object.values(fc.results).filter(v => v == "know").length;
			let l = Object.values(fc.results).filter(v => v == "learning").length;
			study = `<div class="counter-row">
					<span class="tally"><span class="l" title="Still learning">${l}</span><span class="k" title="Know">${k}</span></span>
					<span>${fc.pos + 1} / ${fc.order.length}</span>
				</div>
				<div class="progress" aria-hidden="true"><i style="width:${(fc.pos / fc.order.length * 100).toFixed(1)}%"></i></div>
				<button class="flip${fc.flipped ? " flipped" : ""}" id="flip" data-action="flip" aria-label="Flip card. Showing the ${fc.flipped ? (backFirst ? "front" : "back") : (backFirst ? "back" : "front")}.">
					<span class="flip-inner">
						<span class="face front"><span class="label">${backFirst ? "Back" : "Front"}</span><span class="face-text${isLong(a) ? " long" : ""}">${a.html}</span><span class="hint">Tap to flip</span></span>
						<span class="face back"><span class="label">${backFirst ? "Front" : "Back"}</span><span class="face-text${isLong(b) ? " long" : ""}">${b.html}</span><span class="hint">Tap to flip</span></span>
					</span>
				</button>
				<div class="study-bar">
					<div class="tools">
						<button class="icon-btn" data-action="prev" title="Previous card" aria-label="Previous card"${fc.history.length ? "" : " disabled"}>${I.undo}</button>
						<button class="icon-btn${fc.prefs.shuffle ? " on" : ""}" data-action="shuffle" title="Shuffle" aria-label="Shuffle" aria-pressed="${fc.prefs.shuffle}">${I.shuffle}</button>
						<button class="icon-btn${backFirst ? " on" : ""}" data-action="backfirst" title="Show the back first" aria-label="Show the back first" aria-pressed="${backFirst}">${I.swap}</button>
						<button class="icon-btn" data-action="restart" title="Start over" aria-label="Start over">${I.restart}</button>
					</div>
					<div class="sort">
						<button class="btn big learning" data-action="learning">${I.x}Still learning</button>
						<button class="btn big know" data-action="know">${I.check}Know it</button>
					</div>
				</div>
				<div class="keys">Space flips · ← still learning · → know it · Backspace goes back · Swipe on a phone</div>`;
		}

		let rows = deck.cards.map(c => {
			let st = p.status[c.id];
			let f = side(c, "front");
			let b = side(c, "back");
			return `<div class="card-item">
				<div class="f">${f.html}</div>
				<div class="b">${b.html}</div>
				<span class="pill ${st || ""}">${st == "know" ? "Know" : st == "learning" ? "Still learning" : "Not studied"}</span>
			</div>`;
		}).join("");

		setPage(`<header class="topbar">
				<a class="back-link" href="#/">${I.back}Library</a>
				<span class="title"></span>
				<button class="btn small" data-action="share">${I.share}Share</button>
			</header>
			<div class="page narrow">
				${head}
				<section class="study" aria-label="Study">${study}</section>
				${n ? `<section class="section" aria-label="All cards">
					<div class="section-head"><h2>All cards</h2>${Object.keys(p.status).length ? `<button class="btn small ghost" data-action="reset">Reset progress</button>` : ""}</div>
					<div class="card-list">${rows}</div>
				</section>` : ""}
			</div>`, deck.title);
		bindSwipe();
	}

	function sortCard(kind) {
		let fc = state.fc;
		if (fc.pos >= fc.order.length) return;
		let id = fc.order[fc.pos];
		fc.history.push({ id, prev: fc.results[id] });
		fc.results[id] = kind;
		fc.pos++;
		fc.flipped = false;
		let p = loadProgress(state.deck.id);
		p.status[id] = kind;
		saveProgress(state.deck.id, p);
		persistSession();
		renderDeck();
	}

	function prevCard() {
		let fc = state.fc;
		let h = fc.history.pop();
		if (!h) return;
		if (h.prev) fc.results[h.id] = h.prev;
		else delete fc.results[h.id];
		fc.pos = Math.max(0, fc.order.indexOf(h.id));
		fc.flipped = false;
		persistSession();
		renderDeck();
	}

	function flip() {
		let el = document.getElementById("flip");
		if (!el) return;
		state.fc.flipped = !state.fc.flipped;
		el.classList.toggle("flipped", state.fc.flipped);
	}

	// Swipe right = know it, left = still learning
	function bindSwipe() {
		let el = document.getElementById("flip");
		if (!el) return;
		let x0 = null, y0 = null, dx = 0, moved = false;
		el.addEventListener("touchstart", (e) => {
			if (e.touches.length != 1) return;
			x0 = e.touches[0].clientX;
			y0 = e.touches[0].clientY;
			dx = 0;
			moved = false;
		}, { passive: true });
		el.addEventListener("touchmove", (e) => {
			if (x0 === null) return;
			dx = e.touches[0].clientX - x0;
			let dy = e.touches[0].clientY - y0;
			if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) moved = true;
			el.style.transform = moved ? `translateX(${dx * 0.6}px) rotate(${dx / 40}deg)` : "";
			el.classList.toggle("swipe-know", moved && dx > 70);
			el.classList.toggle("swipe-learning", moved && dx < -70);
		}, { passive: true });
		let end = () => {
			if (x0 === null) return;
			x0 = null;
			el.style.transform = "";
			el.classList.remove("swipe-know", "swipe-learning");
			if (moved) {
				el.dataset.swiped = "1";
				setTimeout(() => delete el.dataset.swiped, 400);
				if (dx > 70) sortCard("know");
				else if (dx < -70) sortCard("learning");
			}
		};
		el.addEventListener("touchend", end);
		el.addEventListener("touchcancel", end);
	}

	async function share() {
		let url = shareURL();
		if (navigator.share && matchMedia("(pointer: coarse)").matches) {
			try {
				await navigator.share({ title: state.deck.title, url });
				return;
			}
			catch (e) {
				if (e && e.name == "AbortError") return;
			}
		}
		try {
			await navigator.clipboard.writeText(url);
			toast("Link copied");
		}
		catch (e) {
			window.prompt("Copy this link:", url);
		}
	}

	/* ---------------------------------------------------------------- */
	/* Events                                                            */
	/* ---------------------------------------------------------------- */

	const actions = {
		reload: () => location.reload(),
		flip: (el) => {
			if (el.dataset.swiped) return;
			flip();
		},
		know: () => sortCard("know"),
		learning: () => sortCard("learning"),
		prev: () => prevCard(),
		shuffle: () => {
			let fc = state.fc;
			fc.prefs.shuffle = !fc.prefs.shuffle;
			// Reorder only the cards still to come
			let done = fc.order.slice(0, fc.pos);
			let rest = fc.order.slice(fc.pos);
			if (fc.prefs.shuffle) rest = shuffle(rest);
			else {
				let ids = state.deck.cards.map(c => c.id);
				rest.sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
			}
			fc.order = done.concat(rest);
			fc.flipped = false;
			persistSession();
			renderDeck();
			toast(fc.prefs.shuffle ? "Shuffle on" : "Shuffle off");
		},
		backfirst: () => {
			state.fc.prefs.backFirst = !state.fc.prefs.backFirst;
			state.fc.flipped = false;
			persistSession();
			renderDeck();
		},
		restart: () => {
			startSession(true);
			renderDeck();
		},
		review: () => {
			let fc = state.fc;
			let ids = fc.order.filter(id => fc.results[id] == "learning");
			startSession(true, ids);
			renderDeck();
		},
		reset: () => {
			if (!confirm("Forget your progress for this set on this device?")) return;
			let p = loadProgress(state.deck.id);
			p.status = {};
			delete p.session;
			saveProgress(state.deck.id, p);
			startSession(true);
			renderDeck();
		},
		share: () => share()
	};

	document.addEventListener("click", (e) => {
		let el = e.target.closest("[data-action]");
		if (!el || el.disabled) return;
		let fn = actions[el.dataset.action];
		if (!fn) return;
		e.preventDefault();
		fn(el, e);
	});

	app.addEventListener("input", (e) => {
		if (e.target.id == "lib-search") {
			state.search = e.target.value;
			fillLibrary();
		}
	});

	document.addEventListener("keydown", (e) => {
		if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
		let t = e.target;
		if (t && (t.tagName == "INPUT" || t.tagName == "TEXTAREA")) return;
		if (route().view != "deck" || !state.fc || !state.deck) return;
		let fc = state.fc;
		if (fc.pos >= fc.order.length) return;
		if (e.key == " " || e.key == "ArrowUp" || e.key == "ArrowDown") {
			e.preventDefault();
			flip();
		}
		else if (e.key == "ArrowRight") {
			e.preventDefault();
			sortCard("know");
		}
		else if (e.key == "ArrowLeft") {
			e.preventDefault();
			sortCard("learning");
		}
		else if (e.key == "Backspace") {
			e.preventDefault();
			prevCard();
		}
	});

	window.addEventListener("hashchange", onRoute);
	onRoute();
})();
