/*
 * Zotero Flashcards: core module.
 *
 * A Flashcard item is a standalone Zotero note in a fixed, human-readable
 * format (a title, a Front/Back/Source table and a marker line). Because it
 * is an ordinary note it lives in collections and syncs like any other item,
 * and the cards stay readable even without the plugin. The plugin gives these
 * notes their own icon, a "Flashcard" entry in the New Item menu, and opens
 * them in a Zotero tab for studying.
 *
 * Study progress (mastered / still learning, stars) is kept locally in
 * flashcards-progress.json in the Zotero data directory.
 */

Zotero.Flashcards = new function () {
	const MARKER = "Zotero Flashcards deck";
	const MARKER_LINE = "Zotero Flashcards deck. Open this item with the Flashcards plugin to study it.";
	const ICON_NAME = "flashcard";
	const TAB_TYPE = "flashcards";
	const CONTENT = "chrome://zotero-flashcards/content/";
	const DEFAULT_TITLE = "Untitled Flashcard";

	this.MARKER = MARKER;
	this.DEFAULT_TITLE = DEFAULT_TITLE;

	let _rootURI = null;
	let _origIconName = null;
	let _progress = null;
	let _progressPath = null;
	let _saveTimer = null;
	let _notifierID = null;
	let _windows = new Set();

	/* ------------------------------------------------------------------ */
	/* Lifecycle                                                           */
	/* ------------------------------------------------------------------ */

	this.init = async function ({ id, version, rootURI }) {
		_rootURI = rootURI;
		this.version = version;
		_progressPath = PathUtils.join(Zotero.DataDirectory.dir, "flashcards-progress.json");
		await this._loadProgress();

		// Give Flashcard notes their own icon everywhere Zotero shows item-type icons
		_origIconName = Zotero.Item.prototype.getItemTypeIconName;
		let self = this;
		Zotero.Item.prototype.getItemTypeIconName = function (...args) {
			try {
				if (self.isDeck(this)) {
					return ICON_NAME;
				}
			}
			catch (e) {}
			return _origIconName.apply(this, args);
		};

		_notifierID = Zotero.Notifier.registerObserver({
			notify: (event, type, ids, extraData) => this._onItemNotify(event, type, ids, extraData)
		}, ["item"], "flashcards");

		if (this.initCapture) this.initCapture(id);
	};

	this.shutdown = function () {
		if (this.shutdownCapture) this.shutdownCapture();
		if (_origIconName) {
			Zotero.Item.prototype.getItemTypeIconName = _origIconName;
			_origIconName = null;
		}
		if (_notifierID) {
			Zotero.Notifier.unregisterObserver(_notifierID);
			_notifierID = null;
		}
	};

	this.flush = async function () {
		if (_saveTimer) {
			clearTimeout(_saveTimer);
			_saveTimer = null;
			await this._saveProgress();
		}
	};

	/* ------------------------------------------------------------------ */
	/* Window integration                                                  */
	/* ------------------------------------------------------------------ */

	this.addToWindow = function (win) {
		if (!win || !win.ZoteroPane || win.__zoteroFlashcards) return;
		let doc = win.document;
		let state = { cleanups: [] };
		win.__zoteroFlashcards = state;
		_windows.add(win);

		// Stylesheet: icon for the Flashcard item type
		let link = doc.createElementNS("http://www.w3.org/1999/xhtml", "link");
		link.id = "zotero-flashcards-style";
		link.rel = "stylesheet";
		link.href = CONTENT + "zotero-pane.css";
		doc.documentElement.appendChild(link);
		state.cleanups.push(() => link.remove());

		// New Item menu: add "Flashcard" at the top
		let addButton = doc.getElementById("zotero-tb-add");
		let popup = addButton && addButton.querySelector("menupopup");
		if (popup) {
			let onShowing = (event) => {
				if (event.target !== popup) return;
				this._ensureMenuItems(win, popup);
			};
			popup.addEventListener("popupshowing", onShowing);
			state.cleanups.push(() => {
				popup.removeEventListener("popupshowing", onShowing);
				popup.querySelectorAll(".zotero-flashcards-menu").forEach(el => el.remove());
			});
		}

		// Double-click / Enter on a Flashcard item opens it in a tab
		let ZoteroPane = win.ZoteroPane;
		let origViewItems = ZoteroPane.viewItems;
		ZoteroPane.viewItems = async function (items, event, options) {
			let decks = items.filter(item => Zotero.Flashcards.isDeck(item));
			if (decks.length) {
				for (let deck of decks) {
					await Zotero.Flashcards.openDeck(deck, { win });
				}
				let rest = items.filter(item => !decks.includes(item));
				if (!rest.length) return;
				return origViewItems.call(this, rest, event, options);
			}
			return origViewItems.call(this, items, event, options);
		};
		state.cleanups.push(() => {
			ZoteroPane.viewItems = origViewItems;
		});

		// Item pane: show a Flashcard summary instead of the raw note editor
		let itemPane = doc.getElementById("zotero-item-pane");
		if (itemPane && typeof itemPane.renderNoteEditor == "function") {
			let origRender = itemPane.renderNoteEditor;
			itemPane.renderNoteEditor = function (item) {
				if (Zotero.Flashcards.isDeck(item)) {
					try {
						this.setItemPaneMessage(Zotero.Flashcards._buildItemPaneSummary(win, item));
						return true;
					}
					catch (e) {
						Zotero.logError(e);
					}
				}
				return origRender.call(this, item);
			};
			state.cleanups.push(() => {
				itemPane.renderNoteEditor = origRender;
			});
		}

		// Refresh the item tree so existing Flashcard notes pick up their icon
		try {
			ZoteroPane.itemsView?.refreshAndMaintainSelection?.();
		}
		catch (e) {}
	};

	this.removeFromWindow = function (win) {
		let state = win && win.__zoteroFlashcards;
		if (!state) return;
		// Close our tabs
		try {
			let tabs = win.Zotero_Tabs;
			let ids = tabs._tabs.filter(t => t.type == TAB_TYPE).map(t => t.id);
			if (ids.length) tabs.close(ids);
		}
		catch (e) {
			Zotero.logError(e);
		}
		for (let fn of state.cleanups.reverse()) {
			try {
				fn();
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		delete win.__zoteroFlashcards;
		_windows.delete(win);
		try {
			win.ZoteroPane.itemsView?.refreshAndMaintainSelection?.();
		}
		catch (e) {}
	};

	this._ensureMenuItems = function (win, popup) {
		let doc = win.document;
		if (popup.querySelector(".zotero-flashcards-menu")) return;
		let menuitem = doc.createXULElement("menuitem");
		menuitem.id = "zotero-flashcards-new-item";
		menuitem.className = "zotero-flashcards-menu menuitem-iconic";
		menuitem.setAttribute("label", "Flashcard");
		menuitem.setAttribute("tooltiptext", "");
		menuitem.addEventListener("command", () => {
			this.createDeck(win).catch(e => Zotero.logError(e));
		});
		let sep = doc.createXULElement("menuseparator");
		sep.className = "zotero-flashcards-menu";
		popup.prepend(menuitem, sep);
	};

	this._buildItemPaneSummary = function (win, item) {
		let doc = win.document;
		let deck = this.parseDeck(item);
		let NS = "http://www.w3.org/1999/xhtml";
		let box = doc.createElementNS(NS, "div");
		box.className = "zotero-flashcards-summary";
		let icon = doc.createElementNS(NS, "div");
		icon.className = "zotero-flashcards-summary-icon";
		let title = doc.createElementNS(NS, "div");
		title.className = "zotero-flashcards-summary-title";
		title.textContent = deck.title || DEFAULT_TITLE;
		let meta = doc.createElementNS(NS, "div");
		meta.className = "zotero-flashcards-summary-meta";
		let stats = this.getDeckStats(item, deck);
		meta.textContent = `Flashcard · ${this.plural(deck.cards.length, "card")} · ${stats.mastered} mastered`;
		let button = doc.createElementNS(NS, "button");
		button.className = "zotero-flashcards-summary-open";
		button.textContent = "Open Flashcard";
		button.addEventListener("click", () => this.openDeck(item, { win }));
		box.append(icon, title, meta, button);
		return box;
	};

	/* ------------------------------------------------------------------ */
	/* Deck format                                                         */
	/* ------------------------------------------------------------------ */

	this.isDeck = function (item) {
		if (!item || !item.isNote || !item.isNote()) return false;
		let html;
		try {
			html = item.getNote();
		}
		catch (e) {
			return false;
		}
		return typeof html == "string" && html.includes(MARKER);
	};

	this.escapeHTML = function (str) {
		return String(str ?? "")
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;");
	};

	function cellHTML(text) {
		return Zotero.Flashcards.escapeHTML(text).replace(/\r?\n/g, "<br>");
	}

	this.itemURI = function (libraryID, key) {
		let lib = Zotero.Libraries.get(libraryID);
		if (lib && lib.libraryType == "group") {
			return `zotero://select/groups/${lib.groupID}/items/${key}`;
		}
		return `zotero://select/library/items/${key}`;
	};

	/* ------------------------------------------------------------------ */
	/* Rich card content (tables, lists, bold…)                            */
	/* ------------------------------------------------------------------ */

	const RICH_TAGS = new Set(["table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption",
		"p", "br", "strong", "b", "em", "i", "u", "s", "sub", "sup", "code", "pre",
		"ul", "ol", "li", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "span", "div", "hr"]);
	const STRUCTURE_SELECTOR = "table, ul, ol, strong, b, em, i, u, s, sub, sup, code, pre, blockquote, h1, h2, h3, h4, h5, h6, hr";
	const DROP_TAGS = new Set(["script", "style", "iframe", "object", "embed", "link", "meta", "template", "svg", "math", "img", "video", "audio", "input", "button", "select", "textarea", "form"]);

	// Does a plain-text value contain HTML markup (e.g. a table pasted as code)?
	this.looksLikeHTML = function (text) {
		return /<\s*(table|tr|td|th|p|br|strong|b|em|i|ul|ol|li|div|span|h[1-6])\b[^>]*>/i.test(String(text || ""));
	};

	// Keep only a safe set of formatting tags; returns "" when nothing is left
	this.sanitizeCardHTML = function (html) {
		let doc = new DOMParser().parseFromString("<!DOCTYPE html><body>" + String(html || "") + "</body>", "text/html");
		let out = doc.createElement("div");
		let copy = (src, dest) => {
			for (let node of Array.from(src.childNodes)) {
				if (node.nodeType == 3) {
					dest.appendChild(doc.createTextNode(node.nodeValue));
				}
				else if (node.nodeType == 1) {
					let tag = node.localName;
					if (DROP_TAGS.has(tag)) continue;
					if (RICH_TAGS.has(tag)) {
						let el = doc.createElement(tag);
						if (tag == "td" || tag == "th") {
							for (let a of ["colspan", "rowspan"]) {
								let v = node.getAttribute(a);
								if (v && /^\d{1,2}$/.test(v)) el.setAttribute(a, v);
							}
						}
						copy(node, el);
						dest.appendChild(el);
					}
					else {
						copy(node, dest); // unwrap unknown elements, keep their text
					}
				}
			}
		};
		copy(doc.body, out);
		return out.textContent.trim() || out.querySelector("table, hr") ? out.innerHTML.trim() : "";
	};

	// Readable plain text for rich content (search, typing answers, other devices)
	this.htmlToText = function (html) {
		let doc = new DOMParser().parseFromString("<!DOCTYPE html><body>" + String(html || "") + "</body>", "text/html");
		let walk = (node) => {
			if (node.nodeType == 3) return node.nodeValue.replace(/\s+/g, " ");
			if (node.nodeType != 1) return "";
			let tag = node.localName;
			if (tag == "br") return "\n";
			if (tag == "table") {
				return "\n" + Array.from(node.querySelectorAll("tr"))
					.filter(tr => tr.closest("table") == node)
					.map(tr => Array.from(tr.children).map(c => walk(c).replace(/\s*\n\s*/g, " ").trim()).join(" | "))
					.join("\n") + "\n";
			}
			let inner = Array.from(node.childNodes).map(walk).join("");
			if (tag == "li") return "\n- " + inner.trim();
			if (/^(p|div|h[1-6]|blockquote|pre|ul|ol|tr)$/.test(tag)) return "\n" + inner + "\n";
			return inner;
		};
		return walk(doc.body).replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
	};

	// Text and (optional) rich HTML of one side of a card, from a deck table cell
	function readCell(cell) {
		if (!cell) return { text: "", html: null };
		if (cell.querySelector(STRUCTURE_SELECTOR)) {
			let html = Zotero.Flashcards.sanitizeCardHTML(cell.innerHTML);
			if (html) return { text: Zotero.Flashcards.htmlToText(html), html };
		}
		let text = cellText(cell);
		if (Zotero.Flashcards.looksLikeHTML(text)) {
			let html = Zotero.Flashcards.sanitizeCardHTML(text);
			if (html) return { text: Zotero.Flashcards.htmlToText(html), html };
		}
		return { text, html: null };
	}

	this.serializeDeck = function (deck, libraryID) {
		let rows = deck.cards.map((card) => {
			let src = "";
			if (card.sourceKey) {
				src = `<a href="${this.escapeHTML(this.itemURI(libraryID, card.sourceKey))}">${this.escapeHTML(card.sourceTitle || card.sourceKey)}</a>`;
			}
			if (card.link && card.link.url) {
				// Link to the passage the card came from (opens the reader at the highlight)
				src += `${src ? " · " : ""}<a href="${this.escapeHTML(card.link.url)}">${this.escapeHTML(card.link.label || "Open passage")}</a>`;
			}
			let front = card.frontHTML ? this.sanitizeCardHTML(card.frontHTML) : "";
			let back = card.backHTML ? this.sanitizeCardHTML(card.backHTML) : "";
			return `<tr><td>${front || cellHTML(card.front)}</td><td>${back || cellHTML(card.back)}</td><td>${src}</td></tr>`;
		}).join("");
		return '<div data-schema-version="9">'
			+ `<h1>${this.escapeHTML(deck.title || DEFAULT_TITLE)}</h1>`
			+ "<table><tbody>"
			+ "<tr><th>Front</th><th>Back</th><th>Source</th></tr>"
			+ rows
			+ "</tbody></table>"
			+ `<p>${this.escapeHTML(MARKER_LINE)}</p>`
			+ "</div>";
	};

	function cellText(cell) {
		if (!cell) return "";
		let clone = cell.cloneNode(true);
		for (let br of clone.querySelectorAll("br")) {
			br.replaceWith("\n");
		}
		// Paragraphs inside cells (note editor may add them) become lines
		let parts = [];
		let blocks = clone.querySelectorAll("p, li, div");
		if (blocks.length) {
			for (let b of blocks) {
				if (!b.querySelector("p, li, div")) parts.push(b.textContent);
			}
			return parts.join("\n").trim();
		}
		return clone.textContent.trim();
	}

	this.parseDeck = function (item) {
		let html = item.getNote();
		let parser = new DOMParser();
		let doc = parser.parseFromString(html, "text/html");
		let h = doc.querySelector("h1, h2, h3");
		let title = h ? h.textContent.trim() : "";
		let cards = [];
		let table = doc.querySelector("table");
		if (table) {
			// Only the deck table's own rows: a card may contain a table of its own
			let rows = Array.from(table.querySelectorAll("tr")).filter(tr => tr.closest("table") == table);
			for (let row of rows) {
				let cells = Array.from(row.children).filter(c => c.localName == "td" || c.localName == "th");
				if (!cells.length) continue;
				let isHeader = cells.every(c => c.localName == "th")
					|| (cellText(cells[0]).toLowerCase() == "front" && cellText(cells[1]).toLowerCase() == "back");
				if (isHeader) continue;
				let f = readCell(cells[0]);
				let b = readCell(cells[1]);
				let front = f.text;
				let back = b.text;
				if (!front && !back) continue;
				let sourceKey = null;
				let sourceTitle = null;
				let passage = null;
				for (let a of (cells[2] ? cells[2].querySelectorAll("a[href]") : [])) {
					let href = a.getAttribute("href");
					if (/^zotero:\/\/open-pdf\//.test(href)) {
						if (!passage) passage = { url: href, label: a.textContent.trim() };
						continue;
					}
					let m = href.match(/\/items\/([A-Z0-9]{8})/);
					if (m && !sourceKey) {
						sourceKey = m[1];
						sourceTitle = a.textContent.trim();
					}
				}
				cards.push({ front, back, frontHTML: f.html, backHTML: b.html, sourceKey, sourceTitle, link: passage });
			}
		}
		this.assignCardIDs(cards);
		return { title, cards };
	};

	// Stable-ish card ids so progress survives reordering and unrelated edits
	this.assignCardIDs = function (cards) {
		let seen = new Map();
		for (let card of cards) {
			let base = this.hash(card.front + "\u0000" + card.back);
			let n = seen.get(base) || 0;
			seen.set(base, n + 1);
			card.id = n ? `${base}-${n}` : base;
		}
		return cards;
	};

	this.hash = function (str) {
		// FNV-1a 32-bit, as base36
		let h = 0x811c9dc5;
		for (let i = 0; i < str.length; i++) {
			h ^= str.charCodeAt(i);
			h = Math.imul(h, 0x01000193);
		}
		return (h >>> 0).toString(36);
	};

	this.saveDeck = async function (item, deck) {
		let html = this.serializeDeck(deck, item.libraryID);
		if (item.getNote() === html) return false;
		item.setNote(html);
		await item.saveTx({
			notifierData: {
				autoSyncDelay: Zotero.Notes.AUTO_SYNC_DELAY,
				flashcardsSave: true
			}
		});
		return true;
	};

	/* ------------------------------------------------------------------ */
	/* Creating and opening                                                */
	/* ------------------------------------------------------------------ */

	this.createDeck = async function (win, { title, cards } = {}) {
		let ZoteroPane = win.ZoteroPane;
		let rows = ZoteroPane.getCollectionTreeRows ? ZoteroPane.getCollectionTreeRows() : [ZoteroPane.getCollectionTreeRow()];
		if (new Set(rows.map(r => r.ref.libraryID)).size > 1) return null;
		if (!ZoteroPane.canEdit()) {
			ZoteroPane.displayCannotEditLibraryMessage();
			return null;
		}
		let libraryID = ZoteroPane.getSelectedLibraryIDs
			? ZoteroPane.getSelectedLibraryIDs()[0]
			: ZoteroPane.getSelectedLibraryID();
		let item = new Zotero.Item("note");
		item.libraryID = libraryID;
		item.setNote(this.serializeDeck({ title: title || DEFAULT_TITLE, cards: cards || [] }, libraryID));
		if (rows.every(row => row.isCollection())) {
			for (let row of rows) {
				item.addToCollection(row.ref.id);
			}
		}
		await item.saveTx();
		try {
			await ZoteroPane.selectItem(item.id);
		}
		catch (e) {}
		await this.openDeck(item, { win, view: "edit", isNew: true });
		return item;
	};

	this.openDeck = async function (item, { win, view, isNew } = {}) {
		win = win || Zotero.getMainWindow();
		let Zotero_Tabs = win.Zotero_Tabs;
		// Reuse an open tab for the same item
		let existing = Zotero_Tabs._tabs.find(t => t.type == TAB_TYPE && t.data && t.data.deckItemID == item.id);
		if (existing) {
			Zotero_Tabs.select(existing.id);
			if (view) {
				let frame = win.document.getElementById(existing.id)?.querySelector("iframe");
				frame?.contentWindow?.FlashcardsApp?.show(view);
			}
			return existing.id;
		}
		let deck = this.parseDeck(item);
		let params = new URLSearchParams({
			itemID: String(item.id),
			view: view || "overview"
		});
		if (isNew) params.set("isNew", "1");
		let { id, container } = Zotero_Tabs.add({
			type: TAB_TYPE,
			title: deck.title || DEFAULT_TITLE,
			data: { deckItemID: item.id, icon: ICON_NAME },
			select: true
		});
		container.setAttribute("flex", "1");
		let doc = win.document;
		let iframe = doc.createElementNS("http://www.w3.org/1999/xhtml", "iframe");
		iframe.className = "zotero-flashcards-frame";
		iframe.setAttribute("flex", "1");
		iframe.setAttribute("src", CONTENT + "deck.html?" + params.toString());
		container.appendChild(iframe);
		return id;
	};

	this.renameTabs = function (item, title) {
		for (let win of _windows) {
			try {
				let tabs = win.Zotero_Tabs;
				for (let t of tabs._tabs) {
					if (t.type == TAB_TYPE && t.data && t.data.deckItemID == item.id && t.title != title) {
						t.title = title;
						tabs._update();
					}
				}
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
	};

	// The item pane doesn't re-render a selected note when it changes, so
	// refresh the Flashcard summary ourselves (title, card count, mastered).
	let _refreshTimer = null;
	let _refreshIDs = new Set();
	this._refreshItemPanes = function (ids) {
		for (let id of ids) _refreshIDs.add(id);
		if (_refreshTimer) return;
		_refreshTimer = setTimeout(() => {
			_refreshTimer = null;
			let pending = _refreshIDs;
			_refreshIDs = new Set();
			for (let win of _windows) {
				try {
					let pane = win.document.getElementById("zotero-item-pane");
					let data = pane?.data;
					if (data && data.length == 1 && pending.has(data[0].id) && this.isDeck(data[0])) {
						pane.render();
					}
				}
				catch (e) {
					Zotero.logError(e);
				}
			}
		}, 250);
	};

	this._onItemNotify = function (event, type, ids, extraData) {
		if (event == "delete" || event == "trash") {
			for (let win of _windows) {
				try {
					let tabs = win.Zotero_Tabs;
					let close = tabs._tabs.filter(t => t.type == TAB_TYPE && ids.includes(t.data?.deckItemID)).map(t => t.id);
					if (close.length) tabs.close(close);
				}
				catch (e) {}
			}
			return;
		}
		if (event != "modify") return;
		this._refreshItemPanes(ids);
		for (let win of _windows) {
			try {
				let tabs = win.Zotero_Tabs;
				for (let t of tabs._tabs) {
					if (t.type != TAB_TYPE || !ids.includes(t.data?.deckItemID)) continue;
					let item = Zotero.Items.get(t.data.deckItemID);
					if (!item) continue;
					if (!this.isDeck(item)) continue;
					let deck = this.parseDeck(item);
					this.renameTabs(item, deck.title || DEFAULT_TITLE);
					let frame = win.document.getElementById(t.id)?.querySelector("iframe");
					frame?.contentWindow?.FlashcardsApp?.onExternalChange?.(extraData?.[item.id]);
				}
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
	};

	/* ------------------------------------------------------------------ */
	/* Progress                                                            */
	/* ------------------------------------------------------------------ */

	this._loadProgress = async function () {
		_progress = { version: 1, decks: {} };
		try {
			if (await IOUtils.exists(_progressPath)) {
				let data = await IOUtils.readJSON(_progressPath);
				if (data && data.decks) _progress = data;
			}
		}
		catch (e) {
			Zotero.logError(e);
		}
	};

	this._saveProgress = async function () {
		try {
			await IOUtils.writeJSON(_progressPath, _progress, { tmpPath: _progressPath + ".tmp" });
		}
		catch (e) {
			Zotero.logError(e);
		}
	};

	this._scheduleSave = function () {
		if (_saveTimer) clearTimeout(_saveTimer);
		_saveTimer = setTimeout(() => {
			_saveTimer = null;
			this._saveProgress();
		}, 800);
	};

	function deckKey(item) {
		return `${item.libraryID}/${item.key}`;
	}

	this.getDeckProgress = function (item) {
		let key = deckKey(item);
		if (!_progress.decks[key]) {
			_progress.decks[key] = { lastStudied: null, cards: {} };
		}
		return _progress.decks[key];
	};

	this.getCardProgress = function (item, cardID) {
		return this.getDeckProgress(item).cards[cardID] || null;
	};

	this.updateCardProgress = function (item, cardID, changes) {
		let dp = this.getDeckProgress(item);
		let cp = dp.cards[cardID] || { status: null, streak: 0, correct: 0, wrong: 0, starred: false };
		Object.assign(cp, changes);
		dp.cards[cardID] = cp;
		this._scheduleSave();
		this._refreshItemPanes([item.id]);
		return cp;
	};

	this.markStudied = function (item) {
		this.getDeckProgress(item).lastStudied = Date.now();
		this._scheduleSave();
	};

	this.resetProgress = function (item) {
		let dp = this.getDeckProgress(item);
		for (let id of Object.keys(dp.cards)) {
			let starred = dp.cards[id].starred;
			dp.cards[id] = { status: null, streak: 0, correct: 0, wrong: 0, starred };
		}
		this._scheduleSave();
		this._refreshItemPanes([item.id]);
	};

	this.statusOf = function (item, cardID) {
		let cp = this.getCardProgress(item, cardID);
		return (cp && cp.status) || "new";
	};

	this.getDeckStats = function (item, deck) {
		deck = deck || this.parseDeck(item);
		let stats = { total: deck.cards.length, mastered: 0, learning: 0, new: 0, starred: 0 };
		for (let card of deck.cards) {
			let cp = this.getCardProgress(item, card.id);
			let status = (cp && cp.status) || "new";
			stats[status]++;
			if (cp && cp.starred) stats.starred++;
		}
		stats.lastStudied = this.getDeckProgress(item).lastStudied;
		return stats;
	};

	/* ------------------------------------------------------------------ */
	/* Helpers                                                             */
	/* ------------------------------------------------------------------ */

	this.plural = function (n, word) {
		return `${n} ${word}${n == 1 ? "" : "s"}`;
	};

	this.getCollectionPath = function (item) {
		let ids = item.getCollections();
		if (!ids.length) return "";
		let col = Zotero.Collections.get(ids[0]);
		let parts = [];
		while (col) {
			parts.unshift(col.name);
			col = col.parentID ? Zotero.Collections.get(col.parentID) : null;
		}
		return parts.join(" › ");
	};

	// Items that can be linked as a card's source: regular items in the deck's collections
	this.getSourceCandidates = function (item) {
		let out = [];
		let seen = new Set();
		for (let colID of item.getCollections()) {
			let col = Zotero.Collections.get(colID);
			if (!col) continue;
			for (let child of col.getChildItems(false, false)) {
				if (seen.has(child.id)) continue;
				seen.add(child.id);
				if (child.deleted) continue;
				if (child.isRegularItem() || (child.isAttachment() && !child.parentItemID) || (child.isNote() && !child.parentItemID && !this.isDeck(child))) {
					out.push({ key: child.key, title: child.getDisplayTitle() || "(untitled)" });
				}
			}
		}
		let collation = Zotero.getLocaleCollation();
		out.sort((a, b) => collation.compareString(1, a.title, b.title));
		return out;
	};

	this.selectSource = async function (item, sourceKey, win) {
		win = win || Zotero.getMainWindow();
		let src = Zotero.Items.getByLibraryAndKey(item.libraryID, sourceKey);
		if (!src) return;
		win.Zotero_Tabs.select("zotero-pane");
		await win.ZoteroPane.selectItem(src.id);
	};

	// Turn a note such as "Vprašanja za izpit" into cards. Supported layouts:
	// - a two-column table (front | back)
	// - "Question? Answer" or "Term - definition" / "Term: definition" lines
	// - a line ending in "?" followed by the answer lines
	this.cardsFromNote = function (noteItem) {
		let html = noteItem.getNote();
		let doc = new DOMParser().parseFromString(html, "text/html");
		let cards = [];
		let table = doc.querySelector("table");
		if (table) {
			for (let row of table.querySelectorAll("tr")) {
				let cells = Array.from(row.children);
				if (cells.length < 2 || cells.every(c => c.localName == "th")) continue;
				let front = cellText(cells[0]);
				let back = cellText(cells[1]);
				if (front || back) cards.push({ front, back, sourceKey: null, sourceTitle: null });
			}
			if (cards.length) return cards;
		}
		let lines = [];
		for (let el of doc.body.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6")) {
			if (el.querySelector("p, li")) continue;
			let t = el.textContent.replace(/\s+/g, " ").trim();
			if (t) lines.push({ text: t, heading: /^h[1-6]$/.test(el.localName) });
		}
		if (lines.length && lines[0].heading) lines.shift(); // note title
		let current = null;
		let flush = () => {
			if (current && (current.front || current.back.length)) {
				cards.push({ front: current.front, back: current.back.join("\n"), sourceKey: null, sourceTitle: null });
			}
			current = null;
		};
		for (let { text } of lines) {
			let qa = text.match(/^(.+?\?)\s+(.+)$/);
			let dash = text.match(/^(.{1,60}?)\s+[-–—]\s+(.+)$/);
			let sep = text.match(/^(.{1,120}?)\s+[-–—:]\s+(.+)$/) || text.match(/^(.{1,120}?):\s+(.+)$/);
			if (text.endsWith("?")) {
				flush();
				current = { front: text, back: [] };
			}
			else if (qa) {
				flush();
				cards.push({ front: qa[1], back: qa[2], sourceKey: null, sourceTitle: null });
			}
			else if (current && current.back.length && dash) {
				// "Term – definition" after an answer starts a new card
				flush();
				cards.push({ front: dash[1], back: dash[2], sourceKey: null, sourceTitle: null });
			}
			else if (current) {
				current.back.push(text);
			}
			else if (sep) {
				cards.push({ front: sep[1], back: sep[2], sourceKey: null, sourceTitle: null });
			}
			else {
				flush();
				current = { front: text, back: [] };
			}
		}
		flush();
		return cards.filter(c => c.front);
	};

	this.getImportableNotes = function (item) {
		let out = [];
		let seen = new Set();
		let colIDs = item.getCollections();
		let candidates = [];
		for (let colID of colIDs) {
			let col = Zotero.Collections.get(colID);
			if (col) candidates.push(...col.getChildItems(false, false));
		}
		for (let child of candidates) {
			if (seen.has(child.id)) continue;
			seen.add(child.id);
			if (child.deleted) continue;
			if (child.isNote() && !this.isDeck(child)) {
				out.push({ id: child.id, title: child.getNoteTitle() || "(untitled note)" });
			}
			if (child.isRegularItem()) {
				for (let noteID of child.getNotes()) {
					let n = Zotero.Items.get(noteID);
					if (n && !seen.has(n.id)) {
						seen.add(n.id);
						out.push({ id: n.id, title: `${n.getNoteTitle() || "(untitled note)"} (in ${child.getDisplayTitle()})` });
					}
				}
			}
		}
		return out;
	};

	// CSV / TSV parsing for imports: "front,back" per line, or tab-separated, or Quizlet's default export
	this.cardsFromText = function (text) {
		let cards = [];
		text = String(text || "").replace(/\r\n?/g, "\n");
		let lines = text.split("\n").filter(l => l.trim());
		if (!lines.length) return cards;
		let delim = lines.some(l => l.includes("\t")) ? "\t" : (lines.some(l => l.includes(";")) && !lines.some(l => l.includes(",")) ? ";" : ",");
		let rows = delim == "\t" ? lines.map(l => l.split("\t")) : parseCSV(text, delim);
		for (let row of rows) {
			if (row.length < 2) continue;
			let front = row[0].trim();
			let back = row.slice(1).join(delim == "\t" ? "\t" : ", ").trim();
			if (!front && !back) continue;
			if (front.toLowerCase() == "front" && back.toLowerCase().startsWith("back")) continue;
			cards.push({ front, back, sourceKey: null, sourceTitle: null });
		}
		return cards;
	};

	function parseCSV(text, delim) {
		let rows = [];
		let row = [];
		let field = "";
		let inQuotes = false;
		for (let i = 0; i < text.length; i++) {
			let c = text[i];
			if (inQuotes) {
				if (c == '"') {
					if (text[i + 1] == '"') {
						field += '"';
						i++;
					}
					else {
						inQuotes = false;
					}
				}
				else {
					field += c;
				}
			}
			else if (c == '"' && field === "") {
				inQuotes = true;
			}
			else if (c == delim) {
				row.push(field);
				field = "";
			}
			else if (c == "\n") {
				row.push(field);
				rows.push(row);
				row = [];
				field = "";
			}
			else {
				field += c;
			}
		}
		if (field !== "" || row.length) {
			row.push(field);
			rows.push(row);
		}
		return rows.filter(r => r.some(f => f.trim()));
	}

	this.cardsToCSV = function (cards) {
		let q = s => '"' + String(s || "").replace(/"/g, '""') + '"';
		return "Front,Back\n" + cards.map(c => `${q(c.front)},${q(c.back)}`).join("\n") + "\n";
	};
};
