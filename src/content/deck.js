/* Zotero Flashcards: the Flashcard tab (overview, card editor, Flashcards, Learn, Test) */
(function () {
	"use strict";

	const mainWin = window.parent;
	const Zotero = mainWin.Zotero;
	const FC = Zotero.Flashcards;
	const S = window.FlashcardsStudy;
	const Services = mainWin.Services;

	const params = new URLSearchParams(location.search);
	const itemID = parseInt(params.get("itemID"));
	const isNew = params.get("isNew") == "1";

	let item = Zotero.Items.get(itemID);
	let deck = item ? FC.parseDeck(item) : { title: "", cards: [] };

	const app = document.getElementById("app");
	const modalRoot = document.getElementById("modal-root");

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

	function isEditable() {
		return !!(item && item.library && item.library.editable && !item.deleted);
	}

	function relTime(ts) {
		if (!ts) return "never";
		let d = new Date(ts);
		let now = new Date();
		let startOf = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
		let days = Math.round((startOf(now) - startOf(d)) / 86400000);
		if (days <= 0) return "today";
		if (days == 1) return "yesterday";
		if (days < 7) return `${days} days ago`;
		return d.toLocaleDateString();
	}

	function cardByID(id) {
		return deck.cards.find(c => c.id == id);
	}

	function statusOf(card) {
		let cp = FC.getCardProgress(item, card.id);
		return { status: (cp && cp.status) || "new", streak: (cp && cp.streak) || 0, starred: !!(cp && cp.starred) };
	}

	function isStarred(card) {
		return statusOf(card).starred;
	}

	const STATUS_LABEL = { mastered: "Mastered", learning: "Still learning", new: "Not studied" };

	function longText(t) {
		return String(t || "").length > 140;
	}

	const I = {
		quote: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6.5 3.5H3.5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3"/><path d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5"/></svg>',
		back: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>',
		plus: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>',
		cards: '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="8" width="16" height="14" rx="2"/><path d="M8 4.5h14a2 2 0 0 1 2 2v12"/></svg>',
		learn: '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="14" cy="14" r="10"/><path d="M9.5 14.5l3 3 6-7"/></svg>',
		test: '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="6" y="4" width="16" height="20" rx="2"/><path d="M10 10h8M10 14h8M10 18h5"/></svg>',
		small: '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2.5" y="5" width="10" height="10" rx="1.5"/><path d="M5.5 2.5h8.5a1.5 1.5 0 0 1 1.5 1.5v8.5"/></svg>',
		folder: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 4.5h4l1.5 1.5H14v6.5H2z"/></svg>',
		search: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
		star: '<svg width="18" height="18" viewBox="0 0 18 18" stroke-width="1.5" aria-hidden="true"><path d="M9 2.5l1.9 4 4.4.5-3.3 3 .9 4.3L9 12.1l-3.9 2.2.9-4.3-3.3-3 4.4-.5z" fill="none" stroke="currentColor"/></svg>',
		undo: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 5L3.5 9.5 8 14M4 9.5h8a4.5 4.5 0 0 1 0 9h-2"/></svg>',
		shuffle: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 6h3c4 0 4 8 8 8h3M3 14h3c1.6 0 2.5-1.3 3.3-3M11 7.5C11.8 6.4 12.6 6 14 6h3M15 4l2 2-2 2M15 12l2 2-2 2"/></svg>',
		swap: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 7h12M13 4l3 3-3 3M16 13H4M7 10l-3 3 3 3"/></svg>',
		starList: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M7 3.5l1.3 2.7 3 .4-2.2 2 .6 2.9L7 10l-2.7 1.5.6-2.9-2.2-2 3-.4z"/><path d="M13 8h5M11 12h7M4 16h14"/></svg>',
		x: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
		check: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>',
		up: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg>',
		down: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>',
		trash: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5"/></svg>',
		globe: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.8 1.7 2.6 3.7 2.6 6S9.8 12.3 8 14C6.2 12.3 5.4 10.3 5.4 8S6.2 3.7 8 2z"/></svg>',
		link: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8.5 11.5l3-3M7 9.5L5.2 11.3a2.6 2.6 0 0 0 3.6 3.6l1.8-1.8M13 10.5l1.8-1.8a2.6 2.6 0 0 0-3.6-3.6L9.4 6.9"/></svg>',
		gear: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/></svg>',
		doc: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 2.5h6l2.5 2.5v8.5H4z"/></svg>'
	};

	/* ---------------------------------------------------------------- */
	/* State                                                             */
	/* ---------------------------------------------------------------- */

	const state = {
		view: params.get("view") || "overview",
		search: "",
		edit: null,
		fc: null,
		ln: null,
		ts: null,
		pub: { status: "", error: "", done: "" },
		prefs: { answerSide: "back" }
	};

	function reloadDeck() {
		item = Zotero.Items.get(itemID);
		deck = item ? FC.parseDeck(item) : { title: "", cards: [] };
	}

	/* ---------------------------------------------------------------- */
	/* Rendering core                                                    */
	/* ---------------------------------------------------------------- */

	/* innerHTML is sanitized in privileged documents (buttons, inputs and
	   selects get stripped), so parse with DOMParser and move the nodes in.
	   All interpolated values go through esc(). */
	const parser = new DOMParser();
	function setHTML(el, html) {
		let parsed = parser.parseFromString("<!DOCTYPE html><body>" + html + "</body>", "text/html");
		let frag = document.createDocumentFragment();
		for (let n of Array.from(parsed.body.childNodes)) frag.appendChild(document.adoptNode(n));
		el.replaceChildren(frag);
	}

	function render() {
		if (!item || item.deleted) {
			setHTML(app, `<div class="scroll"><div class="page"><div class="empty"><h2>This Flashcard item is no longer available</h2><p class="muted">It may have been moved to the trash.</p></div></div></div>`);
			return;
		}
		buildRichMap();
		let html;
		switch (state.view) {
			case "edit": html = renderEditor(); break;
			case "flashcards": html = renderFlashcards(); break;
			case "learn": html = renderLearn(); break;
			case "test": html = renderTest(); break;
			default: state.view = "overview"; html = renderOverview();
		}
		setHTML(app, html);
		applyWidths();
		afterRender();
	}

	// Formatted content for a card side, looked up by its text (questions carry the text)
	let _rich = new Map();
	function buildRichMap() {
		_rich = new Map();
		for (let c of deck.cards) {
			if (c.frontHTML) _rich.set(c.front, c.frontHTML);
			if (c.backHTML) _rich.set(c.back, c.backHTML);
		}
	}
	function richOrText(text) {
		let html = _rich.get(text);
		return html ? `<div class="rich">${html}</div>` : esc(text);
	}
	function isRich(text) {
		return _rich.has(text);
	}

	// "p. 12" button that opens the document at the passage the card came from
	function passageButton(card, cls) {
		if (!card.link || !card.link.url) return "";
		return `<button class="${cls}" data-action="passage" data-url="${esc(card.link.url)}" title="Open the original text">${I.quote || ""}${esc(card.link.label || "Open passage")}</button>`;
	}

	function applyWidths() {
		for (let el of app.querySelectorAll("[data-w]")) {
			el.style.width = el.dataset.w;
		}
	}

	let _afterRender = [];
	function afterRender() {
		let fns = _afterRender;
		_afterRender = [];
		for (let fn of fns) {
			try {
				fn();
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		if (state.view == "edit") {
			for (let ta of app.querySelectorAll("textarea.field")) autoGrow(ta);
		}
	}

	function topbar(view, right = "") {
		let tab = (v, label) => `<button class="mode-tab${view == v ? " on" : ""}" data-action="mode" data-mode="${v}"${view == v ? ' aria-current="page"' : ""}>${label}</button>`;
		return `<div class="topbar">
			<div class="left"><button class="back-link" data-action="overview">${I.back}Overview</button></div>
			<nav class="modes" aria-label="Study modes">${tab("flashcards", "Flashcards")}${tab("learn", "Learn")}${tab("test", "Test")}</nav>
			<div class="right">${right}</div>
		</div>`;
	}

	function show(view, opts = {}) {
		if (state.view == "edit" && view != "edit") {
			flushEditor();
		}
		if (view == "edit") {
			startEditor(opts);
		}
		else if (view == "flashcards") {
			startFlashcards(opts);
		}
		else if (view == "learn") {
			startLearn(opts);
		}
		else if (view == "test") {
			startTest(opts);
		}
		state.view = view;
		render();
		app.focus();
	}

	/* ---------------------------------------------------------------- */
	/* Overview                                                          */
	/* ---------------------------------------------------------------- */

	function renderOverview() {
		let stats = FC.getDeckStats(item, deck);
		let n = deck.cards.length;
		let path = FC.getCollectionPath(item);
		let editable = isEditable();
		let pct = n ? Math.round(stats.mastered / n * 100) : 0;

		let head = `<div class="head-row">
			<div>
				<div class="kicker">${I.small}Flashcard</div>
				<h1 style="margin-top:4px">${esc(deck.title || FC.DEFAULT_TITLE)}</h1>
				<div class="meta">
					${path ? `<button class="chip" data-action="goto-library" title="Show in library">${I.folder}${esc(path)}</button>` : ""}
					<span>${plural(n, "card")}</span>
					<span>Last studied ${esc(relTime(stats.lastStudied))}</span>
				</div>
			</div>
			${editable ? `<div class="actions">
				<button class="btn" data-action="edit">Edit cards</button>
				<button class="btn primary" data-action="add-card">${I.plus}Add card</button>
			</div>` : ""}
		</div>`;

		if (!n) {
			return `<div class="scroll"><div class="page">${head}
				<div class="empty">
					<h2>No cards yet</h2>
					<p class="muted" style="margin:0">Add cards with a front and a back, or import them from a note or a CSV file.</p>
					${editable ? `<button class="btn primary big" data-action="add-card">${I.plus}Add cards</button>` : ""}
				</div>
			</div></div>`;
		}

		let modes = `<div class="mode-cards">
			<button class="mode-card" data-action="mode" data-mode="flashcards">${I.cards}<strong>Flashcards</strong><span>Flip through cards and sort them into know and still learning.</span></button>
			<button class="mode-card" data-action="mode" data-mode="learn">${I.learn}<strong>Learn</strong><span>Rounds of questions that repeat what you miss until you know it.</span></button>
			<button class="mode-card" data-action="mode" data-mode="test">${I.test}<strong>Test</strong><span>A scored test with written, multiple choice and true or false questions.</span></button>
		</div>`;

		let progress = `<section class="section" aria-label="Progress">
			<div class="section-head"><h2>Your progress</h2><span class="small muted">${pct}% mastered</span></div>
			<div class="stack-bar"><div class="seg-good" data-w="${(stats.mastered / n * 100).toFixed(2)}%"></div><div class="seg-warn" data-w="${(stats.learning / n * 100).toFixed(2)}%"></div></div>
			<div class="legend">
				<span><i class="dot good"></i>Mastered ${stats.mastered}</span>
				<span><i class="dot warn"></i>Still learning ${stats.learning}</span>
				<span><i class="dot new"></i>Not studied ${stats.new}</span>
			</div>
		</section>`;

		let rows = deck.cards.map((card) => {
			let st = statusOf(card);
			let text = (card.front + " " + card.back + " " + (card.sourceTitle || "")).toLowerCase();
			return `<div class="card-row" data-text="${esc(text)}">
				<button class="icon-btn star-btn${st.starred ? " on" : ""}" data-action="star" data-id="${esc(card.id)}" aria-label="${st.starred ? "Unstar" : "Star"} card" aria-pressed="${st.starred}">${I.star}</button>
				<span class="front">${richOrText(card.front)}</span>
				<span class="back">${richOrText(card.back)}</span>
				<span class="src-cell">${card.sourceKey ? `<button class="src-link" data-action="source" data-key="${esc(card.sourceKey)}" title="${esc(card.sourceTitle || "")}">${esc(card.sourceTitle || "Linked item")}</button>` : (card.link ? "" : `<span class="muted small">None</span>`)}${passageButton(card, "src-link passage")}</span>
				<span class="pill ${st.status}">${STATUS_LABEL[st.status]}</span>
			</div>`;
		}).join("");

		let cards = `<section class="section" aria-label="Cards">
			<div class="section-head">
				<h2>Cards</h2>
				<label class="search">${I.search}<input id="card-search" type="search" placeholder="Search cards" value="${esc(state.search)}"></label>
			</div>
			<div class="table-wrap"><div class="card-table">
				<div class="card-row head"><span></span><span>Front</span><span>Back</span><span>Source</span><span>Status</span></div>
				${rows}
			</div></div>
			<div class="footer-row">
				<button class="btn small" data-action="export">Export as CSV…</button>
				<button class="btn small ghost" data-action="reset-progress">Reset progress</button>
			</div>
		</section>`;

		_afterRender.push(() => filterRows());
		return `<div class="scroll"><div class="page">${head}${modes}${progress}${publishSection()}${cards}</div></div>`;
	}

	function filterRows() {
		let q = state.search.trim().toLowerCase();
		for (let row of app.querySelectorAll(".card-row[data-text]")) {
			row.classList.toggle("hidden", !!q && !row.dataset.text.includes(q));
		}
	}

	/* ---------------------------------------------------------------- */
	/* Editor                                                            */
	/* ---------------------------------------------------------------- */

	let _uid = 0;
	let _saveTimer = null;
	let _savePromise = null;

	// One side of a card in the editor: a text field, or a preview for formatted content (tables, lists…)
	function editorSide(c, i, side) {
		let label = side == "front" ? "Front" : "Back";
		let html = c[side + "HTML"];
		if (html) {
			return `<div><div class="field rich-field" tabindex="0" aria-label="${label} of card ${i + 1} (formatted)"><div class="rich">${html}</div></div>
				<div class="field-label rich-label">${label} · formatted <button class="link-btn" data-action="rich-to-text" data-uid="${c.uid}" data-side="${side}">Edit as plain text</button></div></div>`;
		}
		return `<div><textarea class="field" rows="1" data-field="${side}" data-uid="${c.uid}" aria-label="${label} of card ${i + 1}">${esc(c[side])}</textarea><div class="field-label">${label}</div></div>`;
	}

	// Pasting a table (or other formatting) into a card keeps it formatted
	function onEditorPaste(e) {
		let t = e.target;
		if (!t.matches || !t.matches('textarea[data-field="front"], textarea[data-field="back"]')) return;
		let dt = e.clipboardData;
		if (!dt) return;
		let html = dt.getData("text/html");
		let plain = dt.getData("text/plain");
		let source = null;
		if (html && /<(table|ul|ol)\b/i.test(html)) source = html;
		else if (FC.looksLikeHTML(plain) && /<(table|ul|ol|strong|b|em|p|br)\b/i.test(plain)) source = plain;
		if (!source) return;
		let clean = FC.sanitizeCardHTML(source);
		if (!clean) return;
		e.preventDefault();
		let c = editCard(t.dataset.uid);
		if (!c) return;
		let side = t.dataset.field;
		let before = t.value.slice(0, t.selectionStart).trim();
		let after = t.value.slice(t.selectionEnd).trim();
		let wrap = (x) => x ? `<p>${esc(x).replace(/\n/g, "<br>")}</p>` : "";
		c[side + "HTML"] = FC.sanitizeCardHTML(wrap(before) + clean + wrap(after));
		c[side] = FC.htmlToText(c[side + "HTML"]);
		scheduleSave();
		render();
	}

	function startEditor(opts = {}) {
		if (!state.edit || opts.reset !== false) {
			state.edit = {
				title: deck.title || "",
				cards: deck.cards.map(c => ({ uid: ++_uid, front: c.front, back: c.back, frontHTML: c.frontHTML || null, backHTML: c.backHTML || null, sourceKey: c.sourceKey, sourceTitle: c.sourceTitle, link: c.link || null })),
				dirty: false,
				saveState: ""
			};
		}
		if (!state.edit.cards.length || opts.addCard) {
			let uid = ++_uid;
			state.edit.cards.push({ uid, front: "", back: "", sourceKey: null, sourceTitle: null });
			state.edit.focusUID = uid;
		}
		state.edit.candidates = FC.getSourceCandidates(item);
	}

	function renderEditor() {
		let ed = state.edit;
		if (!isEditable()) {
			return `${topbar("edit")}<div class="scroll"><div class="page narrow"><div class="empty"><h2>This library is read-only</h2><p class="muted">You can study these cards, but not change them.</p></div></div></div>`;
		}
		let path = FC.getCollectionPath(item);
		let where = isNew && !deck.cards.length
			? `New Flashcard item${path ? ` in <strong>${esc(path)}</strong>` : ""}`
			: `Editing cards${path ? ` in <strong>${esc(path)}</strong>` : ""}`;
		let candidates = ed.candidates || [];
		let cardsHTML = ed.cards.map((c, i) => {
			let options = [`<option value="">No linked item</option>`];
			let found = false;
			for (let cand of candidates) {
				let sel = cand.key == c.sourceKey;
				if (sel) found = true;
				options.push(`<option value="${esc(cand.key)}"${sel ? " selected" : ""}>${esc(cand.title)}</option>`);
			}
			if (c.sourceKey && !found) {
				options.push(`<option value="${esc(c.sourceKey)}" selected>${esc(c.sourceTitle || c.sourceKey)}</option>`);
			}
			return `<div class="box ed-card" data-uid="${c.uid}">
				<div class="ed-card-head">
					<span class="num">${i + 1}</span>
					<div class="tools">
						<button class="icon-btn sq" data-action="card-up" data-uid="${c.uid}" aria-label="Move card up"${i == 0 ? " disabled" : ""}>${I.up}</button>
						<button class="icon-btn sq" data-action="card-down" data-uid="${c.uid}" aria-label="Move card down"${i == ed.cards.length - 1 ? " disabled" : ""}>${I.down}</button>
						<button class="icon-btn sq" data-action="card-delete" data-uid="${c.uid}" aria-label="Delete card">${I.trash}</button>
					</div>
				</div>
				<div class="ed-card-body">
					${editorSide(c, i, "front")}
					${editorSide(c, i, "back")}
				</div>
				<div class="ed-card-foot">
					<span class="small muted">${I.doc}</span>
					<select data-field="source" data-uid="${c.uid}" aria-label="Linked item for card ${i + 1}">${options.join("")}</select>
					${c.link ? `<span class="passage-tag">${passageButton(c, "src-link passage")}<button class="icon-btn sq tiny" data-action="unlink-passage" data-uid="${c.uid}" aria-label="Remove link to the original text" title="Remove link to the original text">×</button></span>` : ""}
				</div>
			</div>`;
		}).join("");

		if (ed.focusUID) {
			let uid = ed.focusUID;
			ed.focusUID = null;
			_afterRender.push(() => {
				let ta = app.querySelector(`textarea[data-field="front"][data-uid="${uid}"]`);
				if (ta) {
					ta.focus();
					ta.scrollIntoView({ block: "center" });
				}
			});
		}
		else if (isNew && !ed.titleFocused) {
			ed.titleFocused = true;
			_afterRender.push(() => {
				let t = app.querySelector("#deck-title");
				if (t && (!ed.title || ed.title == FC.DEFAULT_TITLE)) {
					t.focus();
					t.select();
				}
			});
		}

		return `<div class="editor-bar">
				<span class="where">${where}</span>
				<div class="actions">
					<span class="save-state" id="save-state">${esc(ed.saveState)}</span>
					<button class="btn" data-action="import-note">Import from note…</button>
					<button class="btn" data-action="import-text">Import text or CSV…</button>
					<button class="btn primary" data-action="editor-done">Done</button>
				</div>
			</div>
			<div class="scroll"><div class="page narrow">
				<div class="box title-box">
					<input id="deck-title" class="field title" data-field="title" value="${esc(ed.title)}" placeholder="${esc(FC.DEFAULT_TITLE)}" aria-label="Title">
					<div class="field-label">Title (shown as the item title in your library)</div>
				</div>
				${cardsHTML}
				<button class="add-card" data-action="editor-add">${I.plus}Add card</button>
				<p class="hint">Tab moves from front to back to the next card. Pressing Tab in the last card adds a new one. Changes save automatically.</p>
			</div></div>`;
	}

	function autoGrow(ta) {
		ta.style.height = "auto";
		ta.style.height = Math.max(32, ta.scrollHeight + 2) + "px";
	}

	function editCard(uid) {
		return state.edit.cards.find(c => c.uid == uid);
	}

	function setSaveState(text) {
		if (!state.edit) return;
		state.edit.saveState = text;
		let el = document.getElementById("save-state");
		if (el) el.textContent = text;
	}

	function scheduleSave() {
		if (!state.edit) return;
		state.edit.dirty = true;
		setSaveState("Editing…");
		if (_saveTimer) clearTimeout(_saveTimer);
		_saveTimer = setTimeout(() => {
			_saveTimer = null;
			saveEditor();
		}, 700);
	}

	async function saveEditor() {
		if (!state.edit || !isEditable()) return;
		let ed = state.edit;
		let cards = ed.cards
			.filter(c => c.front.trim() || c.back.trim())
			.map(c => ({ front: c.front.trim(), back: c.back.trim(), frontHTML: c.frontHTML || null, backHTML: c.backHTML || null, sourceKey: c.sourceKey || null, sourceTitle: c.sourceTitle || null, link: c.link || null }));
		let title = ed.title.trim() || FC.DEFAULT_TITLE;
		ed.dirty = false;
		setSaveState("Saving…");
		let p = (async () => {
			try {
				await FC.saveDeck(item, { title, cards });
				reloadDeck();
				FC.renameTabs(item, deck.title || FC.DEFAULT_TITLE);
				setSaveState(ed.dirty ? "Editing…" : "Saved");
			}
			catch (e) {
				Zotero.logError(e);
				setSaveState("Couldn't save");
			}
		})();
		_savePromise = p;
		await p;
	}

	function flushEditor() {
		if (_saveTimer) {
			clearTimeout(_saveTimer);
			_saveTimer = null;
			return saveEditor();
		}
		return _savePromise;
	}

	function onEditorInput(e) {
		let t = e.target;
		let field = t.dataset.field;
		if (!field || !state.edit) return;
		if (field == "title") {
			state.edit.title = t.value;
		}
		else {
			let c = editCard(t.dataset.uid);
			if (!c) return;
			if (field == "source") {
				if (c.sourceKey != (t.value || null)) c.link = null; // the passage belongs to the old source
				c.sourceKey = t.value || null;
				let cand = (state.edit.candidates || []).find(x => x.key == t.value);
				c.sourceTitle = cand ? cand.title : null;
			}
			else {
				c[field] = t.value;
				autoGrow(t);
			}
		}
		scheduleSave();
	}

	function addEditorCard() {
		let uid = ++_uid;
		state.edit.cards.push({ uid, front: "", back: "", sourceKey: null, sourceTitle: null });
		state.edit.focusUID = uid;
		render();
	}

	/* ---------------------------------------------------------------- */
	/* Flashcards mode                                                   */
	/* ---------------------------------------------------------------- */

	function startFlashcards(opts = {}) {
		let prev = state.fc || {};
		let fc = {
			shuffle: prev.shuffle || false,
			starredOnly: opts.onlyIDs ? false : (prev.starredOnly || false),
			backFirst: prev.backFirst || false,
			onlyIDs: opts.onlyIDs || null,
			pos: 0,
			flipped: false,
			known: [],
			learning: [],
			history: []
		};
		fc.order = flashcardOrder(fc);
		state.fc = fc;
	}

	function flashcardOrder(fc) {
		let cards = deck.cards;
		if (fc.onlyIDs) cards = cards.filter(c => fc.onlyIDs.includes(c.id));
		if (fc.starredOnly) cards = cards.filter(isStarred);
		let ids = cards.map(c => c.id);
		return fc.shuffle ? S.shuffle(ids) : ids;
	}

	function renderFlashcards() {
		let fc = state.fc;
		if (!fc) {
			startFlashcards();
			fc = state.fc;
		}
		let n = fc.order.length;
		let done = fc.pos >= n;
		let counter = n ? `${Math.min(fc.pos + 1, n)} / ${n}` : "0 / 0";
		let bar = `<div class="progress-line"><div data-w="${n ? (fc.pos / n * 100).toFixed(2) : 0}%"></div></div>`;
		let head = topbar("flashcards", `<span class="counter">${done ? `${n} / ${n}` : counter}</span>`) + bar;

		if (!n) {
			return `${head}<div class="scroll"><div class="page narrow"><div class="empty">
				<h2>${fc.starredOnly ? "No starred cards" : "No cards to study"}</h2>
				${fc.starredOnly ? `<button class="btn" data-action="fc-starred">Study all cards</button>` : ""}
			</div></div></div>`;
		}

		if (done) {
			let k = fc.known.length;
			let l = fc.learning.length;
			let total = k + l || 1;
			let title = l ? `You know ${k} of ${k + l} cards. Keep going.` : `You know all ${plural(k, "card")} in this round.`;
			return `${head}<div class="scroll"><div class="page narrow" style="max-width:720px;padding-top:40px">
				<h1 class="done-title">${esc(title)}</h1>
				<div class="panel"><div class="result-bars">
					<div class="result-row"><span style="font-weight:600;color:var(--good-ink)">Know</span><div class="track"><div class="good" data-w="${(k / total * 100).toFixed(2)}%"></div></div><span class="num">${k}</span></div>
					<div class="result-row"><span style="font-weight:600;color:var(--warn-ink)">Still learning</span><div class="track"><div class="warn" data-w="${(l / total * 100).toFixed(2)}%"></div></div><span class="num">${l}</span></div>
				</div></div>
				<div class="actions">
					${l ? `<button class="btn primary big" data-action="fc-review">Keep reviewing ${l} still learning</button>` : ""}
					<button class="btn big" data-action="fc-restart">Restart Flashcards</button>
					<button class="btn big" data-action="mode" data-mode="learn">Practise in Learn mode</button>
				</div>
			</div></div>`;
		}

		let card = cardByID(fc.order[fc.pos]);
		if (!card) {
			fc.order = fc.order.filter(id => cardByID(id));
			return renderFlashcards();
		}
		let st = statusOf(card);
		let frontSide = fc.backFirst ? card.back : card.front;
		let backSide = fc.backFirst ? card.front : card.back;
		let frontLabel = fc.backFirst ? "Back" : "Front";
		let backLabel = fc.backFirst ? "Front" : "Back";
		let src = (card.sourceKey ? `<button class="chip" data-action="source" data-key="${esc(card.sourceKey)}">${I.doc}${esc(card.sourceTitle || "Linked item")}</button>` : "")
			+ passageButton(card, "chip passage");
		return `${head}<div class="scroll"><div class="page narrow">
			<div class="counts">
				<span class="count-pill learning"><span>${fc.learning.length}</span>Still learning</span>
				<span class="count-pill know">Know<span>${fc.known.length}</span></span>
			</div>
			<button class="flip-btn" data-action="fc-flip" aria-label="Flip card">
				<div class="flip-inner${fc.flipped ? " flipped" : ""}">
					<div class="face front-face" aria-hidden="${fc.flipped}">
						<div class="face-top"><span>${frontLabel}</span><span>${st.starred ? "Starred" : ""}</span></div>
						<div class="face-text ${fc.backFirst ? "back-text" : "front-text"}${longText(frontSide) || isRich(frontSide) ? " long" : ""}">${richOrText(frontSide)}</div>
						<div class="face-bottom">Click or press Space to flip</div>
					</div>
					<div class="face back-face" aria-hidden="${!fc.flipped}">
						<div class="face-top"><span>${backLabel}</span><span>${st.starred ? "Starred" : ""}</span></div>
						<div class="face-text ${fc.backFirst ? "front-text" : "back-text"}${longText(backSide) || isRich(backSide) ? " long" : ""}">${richOrText(backSide)}</div>
						<div class="face-bottom">${src}</div>
					</div>
				</div>
			</button>
			<div class="controls">
				<div class="group">
					<button class="icon-btn" data-action="fc-prev" aria-label="Previous card" title="Previous card"${fc.pos == 0 ? " disabled" : ""}>${I.undo}</button>
					<button class="icon-btn${fc.shuffle ? " on" : ""}" data-action="fc-shuffle" aria-pressed="${fc.shuffle}" title="Shuffle">${I.shuffle}</button>
					<button class="icon-btn star-btn${st.starred ? " on" : ""}" style="width:36px;height:36px;margin:0" data-action="star" data-id="${esc(card.id)}" aria-pressed="${st.starred}" title="Star this card">${I.star}</button>
					<button class="icon-btn${fc.starredOnly ? " on" : ""}" data-action="fc-starred" aria-pressed="${fc.starredOnly}" title="Study starred cards only">${I.starList}</button>
					<button class="icon-btn${fc.backFirst ? " on" : ""}" data-action="fc-backfirst" aria-pressed="${fc.backFirst}" title="Show the back first">${I.swap}</button>
				</div>
				<div class="group">
					<button class="btn big learning" data-action="fc-learning">${I.x}Still learning</button>
					<button class="btn big know" data-action="fc-know">${I.check}Know it</button>
				</div>
			</div>
			<p class="hint">Space flips the card, ← marks still learning, → marks know it, Backspace goes back.</p>
		</div></div>`;
	}

	function fcSort(kind) {
		let fc = state.fc;
		if (!fc || fc.pos >= fc.order.length) return;
		let id = fc.order[fc.pos];
		let prev = FC.getCardProgress(item, id);
		fc.history.push({ id, prev: prev ? Object.assign({}, prev) : null });
		fc.known = fc.known.filter(x => x != id);
		fc.learning = fc.learning.filter(x => x != id);
		if (kind == "know") {
			fc.known.push(id);
			FC.updateCardProgress(item, id, { status: "mastered", streak: Math.max(2, (prev && prev.streak) || 0), correct: ((prev && prev.correct) || 0) + 1 });
		}
		else {
			fc.learning.push(id);
			FC.updateCardProgress(item, id, { status: "learning", streak: 0, wrong: ((prev && prev.wrong) || 0) + 1 });
		}
		FC.markStudied(item);
		fc.pos++;
		fc.flipped = false;
		render();
	}

	function fcPrev() {
		let fc = state.fc;
		if (!fc || fc.pos == 0) return;
		fc.pos--;
		let id = fc.order[fc.pos];
		fc.known = fc.known.filter(x => x != id);
		fc.learning = fc.learning.filter(x => x != id);
		let h = fc.history.pop();
		if (h && h.id == id) {
			let starred = isStarred(cardByID(id) || { id });
			FC.updateCardProgress(item, id, Object.assign({ status: null, streak: 0, correct: 0, wrong: 0 }, h.prev || {}, { starred }));
		}
		fc.flipped = false;
		render();
	}

	/* ---------------------------------------------------------------- */
	/* Learn mode                                                        */
	/* ---------------------------------------------------------------- */

	function startLearn(opts = {}) {
		state.ln = {
			answerSide: state.prefs.answerSide,
			round: opts.round || 1,
			queue: [],
			idx: 0,
			q: null,
			answered: null,
			score: 0,
			done: false
		};
		nextLearnRound(state.ln);
	}

	function nextLearnRound(ln) {
		let round = S.learnRound(deck.cards, statusOf, 7);
		ln.queue = round.map(c => c.id);
		ln.idx = 0;
		ln.score = 0;
		ln.done = false;
		ln.answered = null;
		ln.requeued = [];
		ln.q = null;
		if (ln.queue.length) makeLearnQuestion(ln);
	}

	function makeLearnQuestion(ln) {
		let card = cardByID(ln.queue[ln.idx]);
		if (!card) {
			ln.queue.splice(ln.idx, 1);
			if (ln.idx >= ln.queue.length) {
				ln.done = true;
				return;
			}
			return makeLearnQuestion(ln);
		}
		ln.q = S.learnQuestion(card, deck.cards, ln.answerSide, statusOf(card).streak);
		ln.answered = null;
	}

	function learnAnswer(correct, extra = {}) {
		let ln = state.ln;
		if (!ln || ln.answered) return;
		let card = ln.q.card;
		let prev = FC.getCardProgress(item, card.id);
		let snapshot = prev ? Object.assign({}, prev) : null;
		FC.updateCardProgress(item, card.id, S.nextProgress(prev, correct));
		FC.markStudied(item);
		if (correct) ln.score++;
		else {
			// Missed cards come back once more at the end of the round
			ln.requeued = ln.requeued || [];
			if (!ln.requeued.includes(card.id)) {
				ln.requeued.push(card.id);
				ln.queue.push(card.id);
			}
		}
		ln.answered = Object.assign({ correct, snapshot }, extra);
		render();
	}

	function learnOverride() {
		// "I was right": count a typed answer that was marked wrong as right
		let ln = state.ln;
		if (!ln || !ln.answered || ln.answered.correct) return;
		let card = ln.q.card;
		FC.updateCardProgress(item, card.id, S.nextProgress(ln.answered.snapshot, true));
		let qi = ln.queue.lastIndexOf(card.id);
		if (qi > ln.idx) ln.queue.splice(qi, 1);
		ln.score++;
		ln.answered = Object.assign({}, ln.answered, { correct: true, overridden: true });
		render();
	}

	function learnContinue() {
		let ln = state.ln;
		if (!ln || !ln.answered) return;
		ln.idx++;
		if (ln.idx >= ln.queue.length) {
			ln.done = true;
			ln.q = null;
		}
		else {
			makeLearnQuestion(ln);
		}
		render();
	}

	function renderLearn() {
		let ln = state.ln;
		if (!ln) {
			startLearn();
			ln = state.ln;
		}
		let stats = FC.getDeckStats(item, deck);
		let n = deck.cards.length;
		let sideBtn = `<button class="btn small" data-action="ln-side" title="Choose which side you answer with">Answer with: ${ln.answerSide == "front" ? "Front" : "Back"}</button>`;
		let head = topbar("learn", sideBtn);

		let progressBar;
		if (n <= 40) {
			let segs = deck.cards.map((c) => {
				let s = statusOf(c).status;
				return { s };
			}).sort((a, b) => ({ mastered: 0, learning: 1, new: 2 }[a.s] - { mastered: 0, learning: 1, new: 2 }[b.s]));
			progressBar = `<div class="segs">${segs.map(x => `<div class="${x.s == "mastered" ? "good" : x.s == "learning" ? "warn" : ""}"></div>`).join("")}</div>`;
		}
		else {
			progressBar = `<div class="stack-bar" style="height:8px"><div class="seg-good" data-w="${(stats.mastered / n * 100).toFixed(2)}%"></div><div class="seg-warn" data-w="${(stats.learning / n * 100).toFixed(2)}%"></div></div>`;
		}

		if (!n) {
			return `${head}<div class="scroll"><div class="page narrow"><div class="empty"><h2>No cards to study</h2></div></div></div>`;
		}

		if (!ln.queue.length) {
			return `${head}<div class="scroll"><div class="page narrow">
				<div class="section">${progressBar}</div>
				<div class="panel">
					<h1 class="done-title">You've mastered all ${plural(n, "card")}</h1>
					<p class="muted" style="margin:0">Reset your progress to go through the cards again, or check yourself with a test.</p>
					<div class="actions">
						<button class="btn primary big" data-action="ln-reset">Reset progress and start again</button>
						<button class="btn big" data-action="mode" data-mode="test">Take a test</button>
					</div>
				</div>
			</div></div>`;
		}

		let header = `<div class="section">
			<div class="section-head small"><span style="font-weight:600">Round ${ln.round}${ln.done ? "" : ` · question ${ln.idx + 1} of ${ln.queue.length}`}</span><span class="muted">${stats.mastered} of ${n} mastered</span></div>
			${progressBar}
		</div>`;

		if (ln.done) {
			let left = deck.cards.filter(c => statusOf(c).status != "mastered").length;
			return `${head}<div class="scroll"><div class="page narrow">${header}
				<div class="panel">
					<h1 class="done-title">Round ${ln.round} done: ${ln.score} of ${ln.queue.length} right</h1>
					<p class="muted" style="margin:0;max-width:62ch">${left ? "Cards you missed come back in the next round. A card counts as mastered once you get it right twice in a row." : "That was the last of them. Every card in this deck is mastered."}</p>
					<div class="actions">
						${left ? `<button class="btn primary big" data-action="ln-next-round">Continue to round ${ln.round + 1}</button>` : `<button class="btn primary big" data-action="mode" data-mode="test">Take a test</button>`}
						<button class="btn big" data-action="overview">Back to overview</button>
					</div>
				</div>
			</div></div>`;
		}

		let q = ln.q;
		let a = ln.answered;
		let ans = q.answerLabel.toLowerCase();
		let body = "";
		if (q.type == "mc") {
			body = `<div class="q-ask">Choose the matching ${ans}</div><div class="options">${q.options.map((o, i) => {
				let cls = "";
				let badge = String(i + 1);
				if (a) {
					if (o.correct) {
						cls = " right";
						badge = "✓";
					}
					else if (a.picked === i) {
						cls = " wrong";
						badge = "×";
					}
				}
				return `<button class="opt${cls}" data-action="ln-pick" data-i="${i}"${a ? " disabled" : ""}><span class="badge">${badge}</span><span>${richOrText(o.text)}</span></button>`;
			}).join("")}</div>`;
		}
		else if (q.type == "written") {
			let cls = a ? (a.correct ? " right" : " wrong") : "";
			body = `<div class="q-ask">Type the ${ans}</div>
				<div class="answer-row">
					<input id="ln-input" class="answer-input${cls}" placeholder="Type the ${ans}" autocomplete="off" value="${esc(a ? a.typed : "")}"${a ? " readonly" : ""}>
					${a ? "" : `<button class="btn primary big" data-action="ln-check">Answer</button>`}
				</div>
				${a && !a.correct ? `<div class="reveal"><span class="muted small">Correct answer</span><br>${richOrText(q.answer)}</div>` : ""}
				${a && a.correct && !a.exact && !a.overridden ? `<div class="small muted">Exact answer: ${esc(q.answer)}</div>` : ""}`;
			if (!a) {
				_afterRender.push(() => app.querySelector("#ln-input")?.focus());
			}
		}
		else if (q.type == "self") {
			body = `<div class="q-ask">Recall the ${ans}, then reveal it</div>
				${a || ln.revealed ? `<div class="reveal">${richOrText(q.answer)}</div>` : `<div><button class="btn primary big" data-action="ln-reveal">Reveal the ${ans}</button></div>`}
				${!a && ln.revealed ? `<div class="actions"><button class="btn big learning" data-action="ln-self" data-ok="0">${I.x}I didn't know</button><button class="btn big know" data-action="ln-self" data-ok="1">${I.check}I knew it</button></div>` : ""}`;
		}

		let feedback = "";
		if (a) {
			let good = a.correct;
			let msg = good
				? (a.overridden ? "Counted as right." : (q.type == "written" && !a.exact ? "Right, with a small difference." : "Nice, that's right."))
				: (a.skipped ? "No problem. You'll see this card again." : "Not quite. You'll see this card again.");
			feedback = `<div class="feedback ${good ? "good" : "bad"}">
				<strong>${msg}</strong>
				<div class="btns">
					${!good && q.type == "written" && !a.skipped ? `<button class="btn" data-action="ln-override">I was right</button>` : ""}
					<button class="btn primary" data-action="ln-continue" id="ln-continue">Continue</button>
				</div>
			</div>`;
			_afterRender.push(() => app.querySelector("#ln-continue")?.focus());
		}
		else {
			feedback = `<div class="footer-row small muted"><span>${q.type == "mc" ? "Press 1 to 4 to answer." : q.type == "written" ? "Press Enter to answer." : ""}</span><button class="btn small" data-action="ln-skip">Don't know?</button></div>`;
		}

		return `${head}<div class="scroll"><div class="page narrow">${header}
			<div class="q-card">
				<div><div class="q-label">${q.promptLabel}</div><div class="q-prompt${longText(q.prompt) ? " long" : ""}">${richOrText(q.prompt)}</div></div>
				${body}
			</div>
			${feedback}
		</div></div>`;
	}

	/* ---------------------------------------------------------------- */
	/* Test mode                                                         */
	/* ---------------------------------------------------------------- */

	function startTest(opts = {}) {
		let prev = state.ts || {};
		state.ts = {
			stage: "setup",
			count: Math.min(prev.count || 20, deck.cards.length) || deck.cards.length,
			types: prev.types || { written: true, mc: true, tf: true },
			answerSide: prev.answerSide || state.prefs.answerSide,
			questions: [],
			answers: [],
			results: null,
			started: null
		};
	}

	const TYPE_LABEL = { written: "Written", mc: "Multiple choice", tf: "True or false" };

	function renderTest() {
		let ts = state.ts;
		if (!ts) {
			startTest();
			ts = state.ts;
		}
		let n = deck.cards.length;
		if (!n) {
			return `${topbar("test")}<div class="scroll"><div class="page narrow"><div class="empty"><h2>No cards to test</h2></div></div></div>`;
		}
		if (ts.stage == "setup") return renderTestSetup();
		if (ts.stage == "taking") return renderTestTaking();
		return renderTestResults();
	}

	function renderTestSetup() {
		let ts = state.ts;
		let n = deck.cards.length;
		let check = (k) => `<label class="check"><input type="checkbox" data-ts-type="${k}"${ts.types[k] ? " checked" : ""}> ${TYPE_LABEL[k]}</label>`;
		let anyType = Object.values(ts.types).some(Boolean);
		return `${topbar("test")}<div class="scroll"><div class="page narrow" style="max-width:720px">
			<h1>Test yourself</h1>
			<div class="panel">
				<div class="settings">
					<div><div class="opt-title">Questions</div><label class="small muted"><input id="ts-count" class="num-input" type="number" min="1" max="${n}" value="${ts.count}"> of ${n}</label></div>
					<div><div class="opt-title">Question types</div>${check("written")}${check("mc")}${check("tf")}</div>
					<div><div class="opt-title">Answer with</div><div class="seg-control">
						<button data-action="ts-side" data-side="back" class="${ts.answerSide == "back" ? "on" : ""}">Back</button>
						<button data-action="ts-side" data-side="front" class="${ts.answerSide == "front" ? "on" : ""}">Front</button>
					</div></div>
				</div>
				<p class="small muted" style="margin:0">Written questions are only used for short answers. Long answers get multiple choice or true or false instead.</p>
				<div><button class="btn primary big" data-action="ts-start"${anyType ? "" : " disabled"}>Start test</button></div>
			</div>
		</div></div>`;
	}

	function renderTestTaking() {
		let ts = state.ts;
		let answered = ts.answers.filter(a => a !== undefined && a !== null && a !== "").length;
		let qs = ts.questions.map((q, qi) => {
			let ans = ts.answers[qi];
			let body = "";
			if (q.type == "written") {
				body = `<input class="answer-input" data-qi="${qi}" placeholder="Type the ${q.answerLabel.toLowerCase()}" autocomplete="off" value="${esc(ans || "")}">`;
			}
			else if (q.type == "mc") {
				body = `<div class="options">${q.options.map((o, i) => `<button class="opt${ans === i ? " picked" : ""}" data-action="ts-pick" data-qi="${qi}" data-i="${i}"><span class="badge">${String.fromCharCode(65 + i)}</span><span>${richOrText(o.text)}</span></button>`).join("")}</div>`;
			}
			else {
				body = `<div><div class="q-label" style="margin-bottom:6px">${q.answerLabel}</div><div class="tf-shown">${richOrText(q.shown)}</div></div>
					<div class="options">
						<button class="opt${ans === true ? " picked" : ""}" data-action="ts-tf" data-qi="${qi}" data-v="1"><span class="badge">T</span><span>True</span></button>
						<button class="opt${ans === false ? " picked" : ""}" data-action="ts-tf" data-qi="${qi}" data-v="0"><span class="badge">F</span><span>False</span></button>
					</div>`;
			}
			return `<div class="test-q" id="tq-${qi}">
				<div class="q-top"><span>${qi + 1} of ${ts.questions.length}</span><span>${TYPE_LABEL[q.type]}</span></div>
				<div><div class="q-label">${q.promptLabel}</div><div class="q-prompt${longText(q.prompt) ? " long" : ""}" style="font-size:${longText(q.prompt) ? 17 : 20}px">${richOrText(q.prompt)}</div></div>
				${body}
			</div>`;
		}).join("");
		return `${topbar("test", `<span class="counter" id="ts-counter">${answered} / ${ts.questions.length} answered</span>`)}
			<div class="scroll"><div class="page narrow">
				${qs}
				<div class="actions" style="justify-content:center;padding:8px 0 24px">
					<button class="btn primary big" data-action="ts-submit">Submit test</button>
				</div>
			</div></div>`;
	}

	function gradeTest() {
		let ts = state.ts;
		let results = ts.questions.map((q, qi) => {
			let a = ts.answers[qi];
			let correct = false;
			let exact = true;
			let yours = "";
			if (q.type == "written") {
				let r = S.checkAnswer(a || "", q.answer);
				correct = r.correct;
				exact = r.exact;
				yours = (a || "").trim();
			}
			else if (q.type == "mc") {
				correct = a !== undefined && a !== null && q.options[a] && q.options[a].correct;
				yours = a !== undefined && a !== null && q.options[a] ? q.options[a].text : "";
			}
			else {
				correct = a === q.truth;
				yours = a === true ? "True" : a === false ? "False" : "";
			}
			return { q, correct: !!correct, exact, yours, overridden: false };
		});
		for (let r of results) {
			let prev = FC.getCardProgress(item, r.q.card.id);
			FC.updateCardProgress(item, r.q.card.id, S.nextProgress(prev, r.correct));
		}
		FC.markStudied(item);
		ts.results = results;
		ts.finished = Date.now();
		ts.stage = "results";
	}

	function renderTestResults() {
		let ts = state.ts;
		let rs = ts.results;
		let right = rs.filter(r => r.correct).length;
		let total = rs.length;
		let pct = total ? Math.round(right / total * 100) : 0;
		let C = 2 * Math.PI * 54;
		let mins = Math.max(1, Math.round((ts.finished - ts.started) / 60000));
		let parts = ["written", "mc", "tf"].map(t => {
			let of = rs.filter(r => r.q.type == t);
			if (!of.length) return "";
			let ok = of.filter(r => r.correct).length;
			return `<div class="result-row"><span>${TYPE_LABEL[t]}</span><div class="track"><div data-w="${(ok / of.length * 100).toFixed(2)}%"></div></div><span class="num">${ok} / ${of.length}</span></div>`;
		}).join("");
		let missed = rs.map((r, i) => ({ r, i })).filter(x => !x.r.correct);
		let missedIDs = Array.from(new Set(missed.map(x => x.r.q.card.id)));
		let review = missed.map(({ r, i }) => {
			let q = r.q;
			let prompt = q.type == "tf" ? `${q.prompt}\n\n${q.answerLabel}: ${q.shown}` : q.prompt;
			let rightText = q.type == "tf" ? `${q.truth ? "True" : "False"}. ${q.answerLabel}: ${q.answer}` : q.answer;
			return `<div class="test-q">
				<div class="q-top"><span>${TYPE_LABEL[q.type]}</span><span>${q.card.sourceTitle ? esc(q.card.sourceTitle) : ""}</span></div>
				<div class="q-prompt long">${esc(prompt)}</div>
				<div class="cmp">
					<div class="yours"><div class="lbl">Your answer</div>${esc(r.yours || "No answer")}</div>
					<div class="right"><div class="lbl">Correct answer</div>${richOrText(rightText)}</div>
				</div>
				${q.type == "written" && r.yours ? `<div><button class="btn small" data-action="ts-override" data-i="${i}">I was right</button></div>` : ""}
			</div>`;
		}).join("");
		return `${topbar("test", `<button class="btn small" data-action="ts-new">New test</button>`)}
			<div class="scroll"><div class="page">
				<div class="two-col">
					<div class="side panel">
						<div class="score">
							<svg width="128" height="128" viewBox="0 0 128 128" role="img" aria-label="Score ${pct} percent">
								<circle class="ring-track" cx="64" cy="64" r="54" fill="none" stroke-width="12"/>
								<circle class="ring-val" cx="64" cy="64" r="54" fill="none" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(C * pct / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 64 64)"/>
								<text class="ring-text" x="64" y="73" text-anchor="middle">${pct}%</text>
							</svg>
							<div><h1 style="font-size:24px">${right} of ${total} right</h1><div class="muted" style="margin-top:6px">Finished in ${plural(mins, "min")}</div></div>
						</div>
						<div class="result-bars">${parts}</div>
						<div style="display:flex;flex-direction:column;gap:8px">
							${missedIDs.length ? `<button class="btn primary big" data-action="ts-study-missed">Study the ${plural(missedIDs.length, "missed card")}</button>` : ""}
							<button class="btn big" data-action="ts-retake">Retake this test</button>
						</div>
					</div>
					<div class="main">
						<h2>${missed.length ? "Answers to review" : "Every answer was right"}</h2>
						${review || `<div class="panel"><p style="margin:0">Nice work. Try a new test or move on to another deck.</p></div>`}
					</div>
				</div>
			</div></div>`;
	}


	/* ---------------------------------------------------------------- */
	/* Publish on the web (GitHub Pages)                                 */
	/* ---------------------------------------------------------------- */

	const PUB = FC.Publish;

	function publishSection() {
		if (!PUB) return "";
		let p = state.pub;
		let busy = PUB.isBusy(item);
		let configured = PUB.isConfigured();
		let rec = configured ? PUB.getRecord(item) : null;
		let settingsBtn = `<button class="icon-btn sq" data-action="pub-settings" title="Publishing settings" aria-label="Publishing settings">${I.gear}</button>`;
		let body, buttons;
		if (!configured) {
			body = `<p class="small muted" style="margin:0">Put this set on your own GitHub Pages site to study it on your phone or share it with a link. Set up publishing once, then publish any Flashcard with one click.</p>`;
			buttons = `<button class="btn primary" data-action="pub-settings">Set up publishing…</button>`;
		}
		else if (!rec) {
			body = `<p class="small muted" style="margin:0">Not published. Publishing puts the cards on <a href="${esc(PUB.siteURL())}" data-action="pub-open" data-url="${esc(PUB.siteURL())}">${esc(PUB.siteURL().replace(/^https?:\/\//, ""))}</a>, where anyone with the link can study them.</p>`;
			buttons = `<button class="btn primary" data-action="pub-publish"${busy ? " disabled" : ""}>${I.globe}Publish</button>${settingsBtn}`;
		}
		else {
			let url = PUB.deckURL(rec.id);
			let changed = PUB.hasChanges(item, deck);
			body = `<div class="pub-line"><span class="pill mastered">Published</span><span class="small muted">${esc(relTime(rec.publishedAt))}${changed ? " · <strong>cards changed since then</strong>" : ""}</span></div>
				<div class="pub-url"><a href="${esc(url)}" data-action="pub-open" data-url="${esc(url)}">${esc(url.replace(/^https?:\/\//, ""))}</a></div>`;
			buttons = `<button class="btn${changed ? " primary" : ""}" data-action="pub-publish"${busy ? " disabled" : ""}>${changed ? "Publish changes" : "Publish again"}</button>
				<button class="btn" data-action="pub-copy">${I.link}Copy link</button>
				<button class="btn ghost" data-action="pub-unpublish"${busy ? " disabled" : ""}>Unpublish</button>${settingsBtn}`;
		}
		let note = p.error
			? `<div class="pub-msg error" role="alert">${esc(p.error)}</div>`
			: busy || p.status
				? `<div class="pub-msg" role="status">${esc(p.status || "Working…")}</div>`
				: p.done ? `<div class="pub-msg ok" role="status">${esc(p.done)}</div>` : "";
		return `<section class="section pub" aria-label="Publish on the web">
			<div class="section-head"><h2>${I.globe} On the web</h2></div>
			<div class="pub-box">
				<div class="pub-text">${body}${note}</div>
				<div class="actions">${buttons}</div>
			</div>
		</section>`;
	}

	function rerenderOverview() {
		if (state.view == "overview" && !modalRoot.firstChild) {
			let y = app.querySelector(".scroll")?.scrollTop || 0;
			render();
			let sc = app.querySelector(".scroll");
			if (sc) sc.scrollTop = y;
		}
	}

	function pubStatus(text) {
		state.pub.status = text;
		state.pub.error = "";
		state.pub.done = "";
		let el = app.querySelector(".pub-msg");
		if (el && !el.classList.contains("error")) el.textContent = text;
		else rerenderOverview();
	}

	async function doPublish() {
		if (!PUB.isConfigured() || !(await PUB.hasToken())) {
			settingsModal({ thenPublish: true });
			return;
		}
		await flushEditor();
		reloadDeck();
		if (!deck.cards.length) {
			state.pub = { status: "", error: "Add some cards before publishing.", done: "" };
			rerenderOverview();
			return;
		}
		let first = !PUB.getRecord(item);
		state.pub = { status: "Publishing…", error: "", done: "" };
		let pending = PUB.publish(item, { onStatus: pubStatus });
		rerenderOverview();
		try {
			let res = await pending;
			PUB.copyLink(res.id);
			state.pub = { status: "", error: "", done: `${first ? "Published" : "Updated"}. The link is copied. GitHub Pages can take a minute or two to show the change.` };
		}
		catch (e) {
			Zotero.logError(e);
			state.pub = { status: "", error: e.message || String(e), done: "" };
		}
		rerenderOverview();
	}

	async function doUnpublish() {
		let ok = Services.prompt.confirm(mainWin, "Unpublish", `Remove “${deck.title || FC.DEFAULT_TITLE}” from your flashcards site? Links to it will stop working. The cards stay in Zotero.`);
		if (!ok) return;
		state.pub = { status: "Unpublishing…", error: "", done: "" };
		let pending = PUB.unpublish(item, { onStatus: pubStatus });
		rerenderOverview();
		try {
			await pending;
			state.pub = { status: "", error: "", done: "Unpublished. It can take a minute or two to disappear from the site." };
		}
		catch (e) {
			Zotero.logError(e);
			state.pub = { status: "", error: e.message || String(e), done: "" };
		}
		rerenderOverview();
	}

	const TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

	async function settingsModal({ thenPublish } = {}) {
		let s = PUB.getSettings();
		let hasToken = await PUB.hasToken();
		let repo = s.owner && s.repo ? `${s.owner}/${s.repo}` : "";
		openModal(`<div class="modal-head">Publishing settings<button class="icon-btn sq" data-action="modal-close" aria-label="Close">${I.x}</button></div>
			<div class="modal-body pub-form">
				<p class="small muted" style="margin:0">Flashcards you publish go to a GitHub repository that GitHub Pages turns into a website. The site is public: anyone with a link can see the sets you publish.</p>
				<label>Repository<input id="pub-repo" type="text" placeholder="your-name/flashcards" value="${esc(repo)}" spellcheck="false"></label>
				<label>Branch <span class="muted">(optional)</span><input id="pub-branch" type="text" placeholder="the repository's default branch" value="${esc(s.branch)}" spellcheck="false"></label>
				<label>GitHub token
					<input id="pub-token" type="password" placeholder="${hasToken ? "Saved. Paste a new token to replace it." : "github_pat_…"}" autocomplete="off" spellcheck="false">
					<span class="small muted">A fine-grained token for this one repository with <strong>Contents: Read and write</strong>. <a href="${TOKEN_URL}" data-action="pub-open" data-url="${TOKEN_URL}">Create a token on GitHub</a></span>
				</label>
				<div class="pub-more">
					<label>Site name<input id="pub-title" type="text" placeholder="Flashcards" value="${esc(s.siteTitle)}"></label>
					<label>Site address <span class="muted">(only for a custom domain)</span><input id="pub-site" type="text" placeholder="https://your-name.github.io/flashcards/" value="${esc(s.siteURL)}" spellcheck="false"></label>
				</div>
				<div class="pub-msg" id="pub-test-msg" role="status"></div>
			</div>
			<div class="modal-foot">
				${PUB.isConfigured() ? `<button class="btn ghost" data-action="pub-update-site" style="margin-right:auto" title="Upload the website files again">Update website files</button>` : ""}
				<button class="btn" data-action="pub-test">Test connection</button>
				<button class="btn" data-action="modal-close">Cancel</button>
				<button class="btn primary" data-action="pub-save" data-then-publish="${thenPublish ? "1" : ""}">${thenPublish ? "Save and publish" : "Save"}</button>
			</div>`,
		(m) => {
			(m.querySelector(repo ? "#pub-token" : "#pub-repo")).focus();
		});
	}

	function readSettingsForm() {
		let m = modalRoot.querySelector(".modal");
		let val = id => m.querySelector(id).value.trim();
		let parsed = PUB.parseRepo(val("#pub-repo"));
		if (!parsed) throw new Error("Enter the repository as owner/name, for example your-name/flashcards.");
		return {
			owner: parsed.owner,
			repo: parsed.repo,
			branch: val("#pub-branch"),
			siteTitle: val("#pub-title"),
			siteURL: val("#pub-site"),
			token: val("#pub-token")
		};
	}

	function settingsMsg(text, kind) {
		let el = modalRoot.querySelector("#pub-test-msg");
		if (!el) return;
		el.className = "pub-msg" + (kind ? " " + kind : "");
		el.textContent = text;
	}

	async function testSettings() {
		let f;
		try {
			f = readSettingsForm();
		}
		catch (e) {
			settingsMsg(e.message, "error");
			return;
		}
		settingsMsg("Connecting to GitHub…");
		try {
			let token = f.token || await PUB.getToken();
			let info = await PUB.testConnection(Object.assign({}, f, { token }));
			settingsMsg(`Connected to ${info.fullName} (branch ${info.branch}). The site will be at ${info.pagesURL}`, "ok");
		}
		catch (e) {
			settingsMsg(e.message || String(e), "error");
		}
	}

	async function saveSettings(thenPublish) {
		let f;
		try {
			f = readSettingsForm();
		}
		catch (e) {
			settingsMsg(e.message, "error");
			return;
		}
		let old = PUB.getSettings();
		if (old.owner && (old.owner.toLowerCase() != f.owner.toLowerCase() || old.repo.toLowerCase() != f.repo.toLowerCase())) {
			let ok = Services.prompt.confirm(mainWin, "Change repository", "Sets you already published stay in the old repository. In the new one they show as not published. Continue?");
			if (!ok) return;
		}
		PUB.saveSettings(f);
		if (f.token) await PUB.setToken(f.token);
		if (!(await PUB.hasToken())) {
			settingsMsg("Add a GitHub token to publish.", "error");
			return;
		}
		closeModal();
		state.pub = { status: "", error: "", done: "" };
		if (thenPublish) {
			await doPublish();
		}
		else {
			rerenderOverview();
		}
	}

	async function updateSiteFiles() {
		settingsMsg("Uploading the website files…");
		try {
			let url = await PUB.updateSite();
			settingsMsg(`Website files updated. ${url}`, "ok");
		}
		catch (e) {
			settingsMsg(e.message || String(e), "error");
		}
	}

	/* ---------------------------------------------------------------- */
	/* Modals                                                            */
	/* ---------------------------------------------------------------- */

	function openModal(html, onMount) {
		setHTML(modalRoot, `<div class="modal-backdrop" data-action="modal-close-bg"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`);
		if (onMount) onMount(modalRoot.querySelector(".modal"));
	}

	function closeModal() {
		modalRoot.replaceChildren();
	}

	function importFromNoteModal() {
		let notes = FC.getImportableNotes(item);
		if (!notes.length) {
			openModal(`<div class="modal-head">Import from note<button class="icon-btn sq" data-action="modal-close" aria-label="Close">${I.x}</button></div>
				<div class="modal-body"><p style="margin:0">There are no notes in this collection to import from.</p></div>
				<div class="modal-foot"><button class="btn" data-action="modal-close">Close</button></div>`);
			return;
		}
		openModal(`<div class="modal-head">Import from note<button class="icon-btn sq" data-action="modal-close" aria-label="Close">${I.x}</button></div>
			<div class="modal-body">
				<label for="imp-note" class="small muted">Note</label>
				<select id="imp-note">${notes.map(n => `<option value="${n.id}">${esc(n.title)}</option>`).join("")}</select>
				<div class="preview" id="imp-preview"></div>
				<p class="small muted" style="margin:0">Works with a two-column table, with “Question? Answer” lines, with “Term – definition” lines, or with a question line followed by its answer.</p>
			</div>
			<div class="modal-foot"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="imp-note-go">Import cards</button></div>`,
		(m) => {
			let sel = m.querySelector("#imp-note");
			let upd = () => {
				let note = Zotero.Items.get(parseInt(sel.value));
				let cards = note ? FC.cardsFromNote(note) : [];
				m.querySelector("#imp-preview").textContent = cards.length
					? `${plural(cards.length, "card")} found. First: “${cards[0].front.slice(0, 80)}”`
					: "No cards found in this note.";
			};
			sel.addEventListener("change", upd);
			upd();
		});
	}

	function importTextModal() {
		openModal(`<div class="modal-head">Import text or CSV<button class="icon-btn sq" data-action="modal-close" aria-label="Close">${I.x}</button></div>
			<div class="modal-body">
				<p class="small muted" style="margin:0">One card per line: front and back separated by a tab, a comma or a semicolon. Quizlet's export and CSV files from spreadsheets both work.</p>
				<textarea id="imp-text" placeholder="ZZZS, Zavod za zdravstveno zavarovanje Slovenije"></textarea>
				<div class="actions"><button class="btn small" data-action="imp-file">Choose a file…</button></div>
				<div class="preview" id="imp-text-preview">No cards yet.</div>
			</div>
			<div class="modal-foot"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="imp-text-go">Import cards</button></div>`,
		(m) => {
			let ta = m.querySelector("#imp-text");
			let upd = () => {
				let cards = FC.cardsFromText(ta.value);
				m.querySelector("#imp-text-preview").textContent = cards.length ? `${plural(cards.length, "card")} found.` : "No cards yet.";
			};
			ta.addEventListener("input", upd);
			ta.focus();
		});
	}

	function appendImported(cards) {
		if (!cards.length) return;
		if (state.view != "edit") {
			startEditor();
			state.view = "edit";
		}
		let ed = state.edit;
		// Drop the trailing empty card the editor adds
		ed.cards = ed.cards.filter(c => c.front.trim() || c.back.trim());
		for (let c of cards) {
			ed.cards.push({ uid: ++_uid, front: c.front, back: c.back, frontHTML: c.frontHTML || null, backHTML: c.backHTML || null, sourceKey: c.sourceKey || null, sourceTitle: c.sourceTitle || null, link: c.link || null });
		}
		closeModal();
		render();
		scheduleSave();
		setSaveState(`Imported ${plural(cards.length, "card")}`);
	}

	async function pickFile(save) {
		const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
		let fp = new FilePicker();
		fp.init(mainWin, save ? "Export cards" : "Import cards", save ? fp.modeSave : fp.modeOpen);
		fp.appendFilter("CSV / text", "*.csv; *.tsv; *.txt");
		fp.appendFilters(fp.filterAll);
		if (save) {
			fp.defaultString = (deck.title || "flashcards").replace(/[\\/:*?"<>|]+/g, "-") + ".csv";
			fp.defaultExtension = "csv";
		}
		let rv = await fp.show();
		if (rv == fp.returnOK || rv == fp.returnReplace) return fp.file;
		return null;
	}

	/* ---------------------------------------------------------------- */
	/* Events                                                            */
	/* ---------------------------------------------------------------- */

	const actions = {
		"overview": () => show("overview"),
		"edit": () => show("edit"),
		"add-card": () => show("edit", { addCard: true }),
		"mode": (el) => show(el.dataset.mode),
		"goto-library": async () => {
			mainWin.Zotero_Tabs.select("zotero-pane");
			await mainWin.ZoteroPane.selectItem(item.id);
		},
		"source": (el) => FC.selectSource(item, el.dataset.key, mainWin),
		"pub-settings": () => settingsModal(),
		"pub-publish": () => doPublish(),
		"pub-unpublish": () => doUnpublish(),
		"pub-copy": () => {
			let rec = PUB.getRecord(item);
			if (!rec) return;
			PUB.copyLink(rec.id);
			state.pub = { status: "", error: "", done: "Link copied." };
			rerenderOverview();
		},
		"pub-open": (el) => Zotero.launchURL(el.dataset.url),
		"pub-test": () => testSettings(),
		"pub-save": (el) => saveSettings(el.dataset.thenPublish == "1"),
		"pub-update-site": () => updateSiteFiles(),
		"passage": (el) => FC.openLink(el.dataset.url).catch(e => Zotero.logError(e)),
		"rich-to-text": (el) => {
			let c = editCard(el.dataset.uid);
			if (!c) return;
			c[el.dataset.side + "HTML"] = null;
			scheduleSave();
			render();
		},
		"unlink-passage": (el) => {
			let c = editCard(el.dataset.uid);
			if (!c) return;
			c.link = null;
			scheduleSave();
			render();
		},
		"star": (el) => {
			let id = el.dataset.id;
			let card = cardByID(id);
			if (!card) return;
			FC.updateCardProgress(item, id, { starred: !isStarred(card) });
			render();
		},
		"export": async () => {
			let path = await pickFile(true);
			if (!path) return;
			await Zotero.File.putContentsAsync(path, FC.cardsToCSV(deck.cards));
		},
		"reset-progress": () => {
			let ok = Services.prompt.confirm(mainWin, "Reset progress", `Reset your progress for all ${plural(deck.cards.length, "card")} in “${deck.title}”? Stars are kept.`);
			if (!ok) return;
			FC.resetProgress(item);
			state.ln = null;
			render();
		},

		// Editor
		"editor-add": () => addEditorCard(),
		"editor-done": async () => {
			await flushEditor();
			reloadDeck();
			state.edit = null;
			state.view = "overview";
			render();
		},
		"card-up": (el) => moveCard(el.dataset.uid, -1),
		"card-down": (el) => moveCard(el.dataset.uid, 1),
		"card-delete": (el) => {
			state.edit.cards = state.edit.cards.filter(c => c.uid != el.dataset.uid);
			render();
			scheduleSave();
		},
		"import-note": () => importFromNoteModal(),
		"import-text": () => importTextModal(),
		"imp-note-go": () => {
			let sel = modalRoot.querySelector("#imp-note");
			let note = sel && Zotero.Items.get(parseInt(sel.value));
			appendImported(note ? FC.cardsFromNote(note) : []);
		},
		"imp-text-go": () => {
			let ta = modalRoot.querySelector("#imp-text");
			appendImported(FC.cardsFromText(ta ? ta.value : ""));
		},
		"imp-file": async () => {
			let path = await pickFile(false);
			if (!path) return;
			let text = await Zotero.File.getContentsAsync(path);
			let ta = modalRoot.querySelector("#imp-text");
			if (ta) {
				ta.value = text;
				ta.dispatchEvent(new Event("input"));
			}
		},
		"modal-close": () => closeModal(),
		"modal-close-bg": (el, e) => {
			if (e.target === el) closeModal();
		},

		// Flashcards
		"fc-flip": () => {
			state.fc.flipped = !state.fc.flipped;
			let inner = app.querySelector(".flip-inner");
			if (inner) {
				inner.classList.toggle("flipped", state.fc.flipped);
			}
			else {
				render();
			}
		},
		"fc-know": () => fcSort("know"),
		"fc-learning": () => fcSort("learning"),
		"fc-prev": () => fcPrev(),
		"fc-shuffle": () => {
			let fc = state.fc;
			fc.shuffle = !fc.shuffle;
			let head = fc.order.slice(0, fc.pos);
			let rest = fc.order.slice(fc.pos);
			if (fc.shuffle) {
				rest = S.shuffle(rest);
			}
			else {
				let idx = new Map(deck.cards.map((c, i) => [c.id, i]));
				rest.sort((a, b) => idx.get(a) - idx.get(b));
			}
			fc.order = head.concat(rest);
			fc.flipped = false;
			render();
		},
		"fc-starred": () => {
			let fc = state.fc;
			fc.starredOnly = !fc.starredOnly;
			fc.onlyIDs = null;
			startFlashcards();
			render();
		},
		"fc-backfirst": () => {
			state.fc.backFirst = !state.fc.backFirst;
			state.fc.flipped = false;
			render();
		},
		"fc-review": () => {
			let ids = state.fc.learning.slice();
			startFlashcards({ onlyIDs: ids });
			render();
		},
		"fc-restart": () => {
			state.fc.onlyIDs = null;
			startFlashcards();
			render();
		},

		// Learn
		"ln-pick": (el) => {
			let ln = state.ln;
			if (!ln || ln.answered) return;
			let i = parseInt(el.dataset.i);
			learnAnswer(!!ln.q.options[i].correct, { picked: i });
		},
		"ln-check": () => submitLearnWritten(),
		"ln-reveal": () => {
			state.ln.revealed = true;
			render();
		},
		"ln-self": (el) => {
			state.ln.revealed = false;
			learnAnswer(el.dataset.ok == "1", {});
		},
		"ln-skip": () => {
			let ln = state.ln;
			if (!ln || ln.answered) return;
			ln.revealed = false;
			learnAnswer(false, { skipped: true, picked: -1, typed: "" });
		},
		"ln-override": () => learnOverride(),
		"ln-continue": () => learnContinue(),
		"ln-next-round": () => {
			let ln = state.ln;
			ln.round++;
			nextLearnRound(ln);
			render();
		},
		"ln-side": () => {
			state.prefs.answerSide = state.prefs.answerSide == "front" ? "back" : "front";
			let round = state.ln ? state.ln.round : 1;
			startLearn({ round });
			render();
		},
		"ln-reset": () => {
			FC.resetProgress(item);
			startLearn();
			render();
		},

		// Test
		"ts-side": (el) => {
			state.ts.answerSide = el.dataset.side;
			render();
		},
		"ts-start": () => {
			let ts = state.ts;
			let count = parseInt(app.querySelector("#ts-count")?.value) || ts.count;
			ts.count = Math.max(1, Math.min(count, deck.cards.length));
			let types = Object.keys(ts.types).filter(k => ts.types[k]);
			ts.questions = S.buildTest(deck.cards, { count: ts.count, types, answerSide: ts.answerSide });
			ts.answers = new Array(ts.questions.length);
			ts.stage = "taking";
			ts.started = Date.now();
			render();
		},
		"ts-pick": (el) => {
			let qi = parseInt(el.dataset.qi);
			state.ts.answers[qi] = parseInt(el.dataset.i);
			updateTestQuestion(qi);
		},
		"ts-tf": (el) => {
			let qi = parseInt(el.dataset.qi);
			state.ts.answers[qi] = el.dataset.v == "1";
			updateTestQuestion(qi);
		},
		"ts-submit": () => {
			let ts = state.ts;
			let unanswered = ts.questions.length - ts.answers.filter(a => a !== undefined && a !== null && a !== "").length;
			if (unanswered) {
				let ok = Services.prompt.confirm(mainWin, "Submit test", `You haven't answered ${plural(unanswered, "question")}. Submit anyway?`);
				if (!ok) return;
			}
			gradeTest();
			render();
			app.querySelector(".scroll")?.scrollTo(0, 0);
		},
		"ts-override": (el) => {
			let r = state.ts.results[parseInt(el.dataset.i)];
			if (!r || r.correct) return;
			r.correct = true;
			r.overridden = true;
			let cp = FC.getCardProgress(item, r.q.card.id) || {};
			FC.updateCardProgress(item, r.q.card.id, { status: "learning", wrong: Math.max(0, (cp.wrong || 1) - 1), correct: (cp.correct || 0) + 1, streak: 1 });
			render();
		},
		"ts-study-missed": () => {
			let ids = Array.from(new Set(state.ts.results.filter(r => !r.correct).map(r => r.q.card.id)));
			startFlashcards({ onlyIDs: ids });
			state.view = "flashcards";
			render();
		},
		"ts-retake": () => {
			let ts = state.ts;
			ts.questions = S.buildTest(deck.cards, { count: ts.questions.length, types: Object.keys(ts.types).filter(k => ts.types[k]), answerSide: ts.answerSide });
			ts.answers = new Array(ts.questions.length);
			ts.results = null;
			ts.stage = "taking";
			ts.started = Date.now();
			render();
			app.querySelector(".scroll")?.scrollTo(0, 0);
		},
		"ts-new": () => {
			startTest();
			render();
		}
	};

	function updateTestQuestion(qi) {
		let ts = state.ts;
		let box = app.querySelector(`#tq-${qi}`);
		if (!box) return render();
		let ans = ts.answers[qi];
		for (let b of box.querySelectorAll("[data-action='ts-pick']")) {
			b.classList.toggle("picked", parseInt(b.dataset.i) === ans);
		}
		for (let b of box.querySelectorAll("[data-action='ts-tf']")) {
			b.classList.toggle("picked", (b.dataset.v == "1") === ans);
		}
		updateTestCounter();
	}

	function updateTestCounter() {
		let ts = state.ts;
		let el = app.querySelector("#ts-counter");
		if (el) {
			let answered = ts.answers.filter(a => a !== undefined && a !== null && a !== "").length;
			el.textContent = `${answered} / ${ts.questions.length} answered`;
		}
	}

	function submitLearnWritten() {
		let ln = state.ln;
		if (!ln || ln.answered || ln.q.type != "written") return;
		let input = app.querySelector("#ln-input");
		let typed = input ? input.value : "";
		if (!typed.trim()) return;
		let r = S.checkAnswer(typed, ln.q.answer);
		learnAnswer(r.correct, { typed, exact: r.exact });
	}

	function moveCard(uid, dir) {
		let cards = state.edit.cards;
		let i = cards.findIndex(c => c.uid == uid);
		let j = i + dir;
		if (i < 0 || j < 0 || j >= cards.length) return;
		[cards[i], cards[j]] = [cards[j], cards[i]];
		render();
		scheduleSave();
		app.querySelector(`[data-action="${dir < 0 ? "card-up" : "card-down"}"][data-uid="${uid}"]`)?.focus();
	}

	document.addEventListener("click", (e) => {
		let el = e.target.closest("[data-action]");
		if (!el || el.disabled) return;
		let fn = actions[el.dataset.action];
		if (!fn) return;
		e.preventDefault();
		Promise.resolve(fn(el, e)).catch(err => Zotero.logError(err));
	});

	app.addEventListener("paste", onEditorPaste);
	app.addEventListener("input", (e) => {
		let t = e.target;
		if (t.id == "card-search") {
			state.search = t.value;
			filterRows();
			return;
		}
		if (state.view == "edit") {
			onEditorInput(e);
			return;
		}
		if (t.dataset.qi !== undefined && state.ts) {
			state.ts.answers[parseInt(t.dataset.qi)] = t.value;
			updateTestCounter();
		}
	});

	app.addEventListener("change", (e) => {
		let t = e.target;
		if (state.view == "edit" && t.tagName == "SELECT") {
			onEditorInput(e);
		}
		if (t.dataset.tsType && state.ts) {
			state.ts.types[t.dataset.tsType] = t.checked;
			let any = Object.values(state.ts.types).some(Boolean);
			let btn = app.querySelector("[data-action='ts-start']");
			if (btn) btn.disabled = !any;
		}
		if (t.id == "ts-count" && state.ts) {
			state.ts.count = Math.max(1, Math.min(parseInt(t.value) || 1, deck.cards.length));
		}
	});

	document.addEventListener("keydown", (e) => {
		if (e.defaultPrevented) return;
		if (modalRoot.firstChild) {
			if (e.key == "Escape") {
				closeModal();
				e.preventDefault();
			}
			return;
		}
		let t = e.target;
		let inField = t && (t.tagName == "INPUT" || t.tagName == "TEXTAREA" || t.tagName == "SELECT");

		// Editor: Tab in the last back field adds a card
		if (state.view == "edit" && e.key == "Tab" && !e.shiftKey && t.tagName == "TEXTAREA" && t.dataset.field == "back") {
			let last = state.edit.cards[state.edit.cards.length - 1];
			if (last && String(last.uid) == t.dataset.uid) {
				e.preventDefault();
				addEditorCard();
			}
			return;
		}
		if (state.view == "learn" && state.ln) {
			let ln = state.ln;
			if (t && t.id == "ln-input" && e.key == "Enter") {
				e.preventDefault();
				if (!ln.answered) submitLearnWritten();
				else learnContinue();
				return;
			}
			if (inField || e.metaKey || e.ctrlKey || e.altKey) return;
			if (ln.answered && e.key == "Enter" && !(t && t.tagName == "BUTTON")) {
				e.preventDefault();
				learnContinue();
				return;
			}
			if (!ln.answered && ln.q && ln.q.type == "mc" && /^[1-9]$/.test(e.key)) {
				let i = parseInt(e.key) - 1;
				if (i < ln.q.options.length) {
					e.preventDefault();
					learnAnswer(!!ln.q.options[i].correct, { picked: i });
				}
			}
			return;
		}
		if (state.view == "flashcards" && state.fc && !inField && !e.metaKey && !e.ctrlKey && !e.altKey) {
			let fc = state.fc;
			if (fc.pos >= fc.order.length) return;
			if (e.key == " " || e.key == "ArrowUp" || e.key == "ArrowDown") {
				e.preventDefault();
				actions["fc-flip"]();
			}
			else if (e.key == "ArrowRight") {
				e.preventDefault();
				fcSort("know");
			}
			else if (e.key == "ArrowLeft") {
				e.preventDefault();
				fcSort("learning");
			}
			else if (e.key == "Backspace") {
				e.preventDefault();
				fcPrev();
			}
			else if (e.key == "s" || e.key == "S") {
				let card = cardByID(fc.order[fc.pos]);
				if (card) {
					FC.updateCardProgress(item, card.id, { starred: !isStarred(card) });
					render();
				}
			}
		}
	});

	// Save before the tab goes away
	window.addEventListener("unload", () => {
		if (_saveTimer) {
			clearTimeout(_saveTimer);
			_saveTimer = null;
			saveEditor();
		}
	});

	/* ---------------------------------------------------------------- */
	/* Public API (used by the main window)                              */
	/* ---------------------------------------------------------------- */

	window.FlashcardsApp = {
		show,
		getState: () => state,
		onExternalChange(extra) {
			if (extra && extra.flashcardsSave) return;
			if (state.view == "edit" && state.edit && (state.edit.dirty || _saveTimer)) return;
			reloadDeck();
			if (state.view == "edit") {
				startEditor();
				render();
			}
			else if (state.view == "overview") {
				render();
			}
		}
	};

	if (state.view == "edit") {
		startEditor();
	}
	render();
	app.focus();
})();
