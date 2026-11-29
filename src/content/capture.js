/*
 * Zotero Flashcards: "Add to Flashcard" from the reader.
 *
 * Adds an "Add to Flashcard…" entry to the reader's right-click menu when
 * text is selected, and to the right-click menu of existing annotations.
 * The new card links back to the passage: by default the selection is
 * highlighted, and the card stores a zotero://open-pdf link to that
 * highlight, so it opens the document right at the text.
 */

(function (FC) {
	const DIALOG_URL = "chrome://zotero-flashcards/content/add.html";
	const MENU_LABEL = "Add to Flashcard…";
	const DEFAULT_COLOR = "#ffd400";

	let _pluginID = null;
	let _handlers = [];
	let _pending = new Map();
	let _pendingSeq = 0;

	FC.initCapture = function (pluginID) {
		_pluginID = pluginID;
		if (!Zotero.Reader || typeof Zotero.Reader.registerEventListener != "function") return;
		let viewHandler = (event) => {
			try {
				let { reader, append } = event;
				let sel = FC.getReaderSelection(reader);
				if (!sel || !sel.text) return;
				append({
					label: MENU_LABEL,
					onCommand: () => {
						FC.openAddDialog({ reader, selection: sel }).catch(e => Zotero.logError(e));
					}
				});
			}
			catch (e) {
				Zotero.logError(e);
			}
		};
		let annotationHandler = (event) => {
			try {
				let { reader, params, append } = event;
				let ids = Array.from(params.ids || []);
				if (ids.length != 1) return;
				let attachment = Zotero.Items.get(reader.itemID);
				let ann = attachment && Zotero.Items.getByLibraryAndKey(attachment.libraryID, ids[0]);
				if (!ann || !ann.isAnnotation() || !(ann.annotationText || ann.annotationComment)) return;
				append({
					label: MENU_LABEL,
					onCommand: () => {
						FC.openAddDialog({ reader, annotation: ann }).catch(e => Zotero.logError(e));
					}
				});
			}
			catch (e) {
				Zotero.logError(e);
			}
		};
		FC.initNoteCapture();
		_handlers = [["createViewContextMenu", viewHandler], ["createAnnotationContextMenu", annotationHandler]];
		for (let [type, handler] of _handlers) {
			Zotero.Reader.registerEventListener(type, handler, pluginID);
		}
	};

	FC.shutdownCapture = function () {
		FC.shutdownNoteCapture();
		if (!Zotero.Reader) return;
		for (let [type, handler] of _handlers) {
			try {
				Zotero.Reader.unregisterEventListener(type, handler);
			}
			catch (e) {}
		}
		_handlers = [];
		for (let win of Services.wm.getEnumerator("zotero:flashcards-add")) {
			try {
				win.close();
			}
			catch (e) {}
		}
	};

	/** The reader's current text selection, as plain data, or null. */
	FC.getReaderSelection = function (reader) {
		let ir = reader && reader._internalReader;
		if (!ir || !ir._state) return null;
		let st = ir._state;
		let popup = st.primaryViewSelectionPopup || st.secondaryViewSelectionPopup;
		let raw = popup && popup.annotation;
		let secondary = !!(popup && !st.primaryViewSelectionPopup);
		if (!raw) {
			// The selection popup can be hidden while text is still selected
			// (e.g. after scrolling), so ask the view that has the selection.
			for (let view of [ir._lastView, ir._primaryView, ir._secondaryView]) {
				try {
					if (view && view._selectionRanges && view._selectionRanges.length
							&& typeof view._getAnnotationFromSelectionRanges == "function") {
						raw = view._getAnnotationFromSelectionRanges(view._selectionRanges, "highlight");
						if (raw) {
							secondary = view === ir._secondaryView;
							break;
						}
					}
				}
				catch (e) {}
			}
		}
		if (!raw) return null;
		let json = reader._iframeWindow.wrappedJSObject.JSON.stringify(raw);
		let a = JSON.parse(json);
		let text = cleanText(a.text);
		if (!text) return null;
		return {
			text,
			position: a.position,
			pageLabel: a.pageLabel || "",
			sortIndex: a.sortIndex,
			color: a.color || DEFAULT_COLOR,
			annotation: a,
			secondary
		};
	};

	function cleanText(text) {
		return String(text || "")
			// join words hyphenated across PDF lines
			.replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2")
			.replace(/\s+/g, " ")
			.trim();
	}
	FC.cleanSelectionText = cleanText;

	function libraryPath(libraryID) {
		let lib = Zotero.Libraries.get(libraryID);
		return lib && lib.libraryType == "group" ? `groups/${lib.groupID}` : "library";
	}

	/** zotero://open-pdf link that opens the attachment at an annotation or position. */
	FC.makePassageLink = function (attachment, { annotationKey, position, pageLabel, readerType } = {}) {
		let params = new URLSearchParams();
		let pageIndex = position && Number.isInteger(position.pageIndex) ? position.pageIndex : null;
		if (pageIndex !== null) params.set("page", String(pageIndex + 1));
		if (annotationKey) {
			params.set("annotation", annotationKey);
		}
		else if (position && position.type == "FragmentSelector" && position.value) {
			params.set("cfi", position.value);
		}
		else if (position && position.type == "CssSelector" && position.value) {
			params.set("sel", position.value);
		}
		let query = params.toString();
		let url = `zotero://open-pdf/${libraryPath(attachment.libraryID)}/items/${attachment.key}${query ? "?" + query : ""}`;
		let label;
		if (pageLabel) label = `p. ${pageLabel}`;
		else if (pageIndex !== null) label = `p. ${pageIndex + 1}`;
		else label = readerType == "epub" ? "Open in book" : "Open passage";
		return { url, label };
	};

	/** Open a card's passage link in the reader. */
	FC.openLink = async function (url) {
		let m = String(url).match(/^zotero:\/\/open-pdf\/(?:library|groups\/(\d+))\/items\/([A-Z0-9]{8})(?:\?(.*))?$/);
		if (!m) return false;
		let libraryID = m[1]
			? Zotero.Groups.getLibraryIDFromGroupID(parseInt(m[1]))
			: Zotero.Libraries.userLibraryID;
		let item = Zotero.Items.getByLibraryAndKey(libraryID, m[2]);
		if (!item) {
			Zotero.warn("Flashcards: linked attachment not found " + url);
			return false;
		}
		let p = new URLSearchParams(m[3] || "");
		let location = {};
		if (p.get("page")) location.pageIndex = parseInt(p.get("page")) - 1;
		if (p.get("annotation")) location.annotationID = p.get("annotation");
		if (p.get("cfi")) {
			location.position = {
				type: "FragmentSelector",
				conformsTo: "http://www.idpf.org/epub/linking/cfi/epub-cfi.html",
				value: p.get("cfi")
			};
		}
		else if (p.get("sel")) {
			location.position = { type: "CssSelector", value: p.get("sel") };
		}
		await Zotero.Reader.open(item.id, Object.keys(location).length ? location : null);
		return true;
	};

	/** Create a highlight for the current selection, the same way the reader's Highlight button does. */
	FC.highlightSelection = function (reader, sel) {
		let ir = reader._internalReader;
		let cwin = reader._iframeWindow.wrappedJSObject;
		let a = Object.assign({}, sel.annotation, {
			type: "highlight",
			color: sel.color || DEFAULT_COLOR
		});
		delete a.id;
		let saved = ir._annotationManager.addAnnotation(cwin.JSON.parse(JSON.stringify(a)));
		if (!saved || !saved.id) return null;
		try {
			ir.setSelectedAnnotations(cwin.JSON.parse("[]"));
		}
		catch (e) {}
		return String(saved.id);
	};

	/** Flashcard items to offer for a document: ones in the document's collections first, then the rest of the library. */
	FC.getDeckChoices = async function (libraryID, contextItem) {
		let colIDs = new Set(contextItem ? contextItem.getCollections() : []);
		let s = new Zotero.Search();
		s.libraryID = libraryID;
		s.addCondition("itemType", "is", "note");
		s.addCondition("note", "contains", FC.MARKER);
		s.addCondition("deleted", "false");
		let ids = await s.search();
		let items = await Zotero.Items.getAsync(ids);
		let near = [];
		let other = [];
		for (let item of items) {
			if (!FC.isDeck(item) || item.parentItemID) continue;
			let deck = FC.parseDeck(item);
			let entry = {
				id: item.id,
				title: deck.title || FC.DEFAULT_TITLE,
				count: deck.cards.length,
				path: FC.getCollectionPath(item),
				dateModified: item.dateModified
			};
			(item.getCollections().some(id => colIDs.has(id)) ? near : other).push(entry);
		}
		let byDate = (a, b) => (b.dateModified || "").localeCompare(a.dateModified || "");
		near.sort(byDate);
		other.sort(byDate);
		return { near, other };
	};

	/** The collection a new Flashcard should go in for this document. */
	FC.collectionForNewDeck = function (contextItem) {
		let win = Zotero.getMainWindow();
		let selected = null;
		try {
			let row = win.ZoteroPane.getCollectionTreeRow();
			if (row && row.isCollection() && row.ref.libraryID == contextItem.libraryID) selected = row.ref;
		}
		catch (e) {}
		let own = contextItem ? contextItem.getCollections() : [];
		if (selected && own.includes(selected.id)) return selected;
		if (own.length) return Zotero.Collections.get(own[0]);
		return selected;
	};

	/** Append a card to a Flashcard item (or create one), keeping everything else intact. */
	FC.addCard = async function ({ deckItemID, newDeck, card }) {
		let item;
		if (deckItemID) {
			item = Zotero.Items.get(deckItemID);
			if (!item || !FC.isDeck(item)) throw new Error("Flashcard item not found");
			let deck = FC.parseDeck(item);
			deck.cards.push(card);
			await FC.saveDeck(item, deck);
		}
		else {
			item = new Zotero.Item("note");
			item.libraryID = newDeck.libraryID;
			item.setNote(FC.serializeDeck({ title: newDeck.title || FC.DEFAULT_TITLE, cards: [card] }, newDeck.libraryID));
			if (newDeck.collectionID) item.addToCollection(newDeck.collectionID);
			await item.saveTx();
		}
		return item;
	};

	/**
	 * Open the "Add to Flashcard" dialog.
	 * From the reader: {reader, selection} or {reader, annotation}.
	 * From a note: {note, text, win}.
	 */
	FC.openAddDialog = async function ({ reader, selection, annotation, note, text: noteText, html: noteHTML, win }) {
		let attachment = reader ? Zotero.Items.get(reader.itemID) : null;
		let base = attachment || note;
		if (!base) return;
		let parentWin = (reader && reader._window) || win || Zotero.getMainWindow();
		if (!base.library.editable) {
			Services.prompt.alert(parentWin, "Add to Flashcard", "This library is read-only, so cards can't be added here.");
			return;
		}
		// The item the card is linked to, and the item whose collections we look at
		let source, context;
		if (note) {
			source = note;
			context = note.parentItem || note;
		}
		else {
			source = attachment.parentItem || attachment;
			context = source;
		}
		let richHTML = note && noteHTML ? noteHTML : null;
		if (richHTML) noteText = FC.htmlToText(richHTML);
		let text = note ? String(noteText || "").replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim() : (selection ? selection.text : cleanText(annotation.annotationText));
		let comment = annotation ? (annotation.annotationComment || "").trim() : "";
		let pageLabel = selection ? selection.pageLabel : (annotation ? annotation.annotationPageLabel || "" : "");
		let position = selection ? selection.position : (annotation ? safeJSON(annotation.annotationPosition) : null);
		let choices = await FC.getDeckChoices(base.libraryID, context);
		let col = FC.collectionForNewDeck(context);
		let sourceTitle = note
			? (note.getNoteTitle() || "Untitled note")
			: (source.getDisplayTitle() || attachment.getDisplayTitle());
		let contextTitle = context.isNote() ? (context.getNoteTitle() || "") : context.getDisplayTitle();
		let ctx = {
			text,
			comment,
			pageLabel,
			fromNote: !!note,
			readerType: reader ? reader.type : null,
			hasAnnotation: !!annotation,
			canHighlight: !!selection,
			sourceTitle,
			sourceKey: source.key,
			choices,
			lastDeckID: FC._lastDeckID || null,
			newDeckTitle: contextTitle || FC.DEFAULT_TITLE,
			newDeckWhere: col ? collectionPath(col) : (base.library.name || "My Library"),
			answerSide: FC._lastAnswerSide || "back",
			highlight: FC._lastHighlight !== false
		};
		let id = String(++_pendingSeq);
		let done = Zotero.Promise.defer();
		_pending.set(id, {
			ctx,
			submit: async (form) => {
				let link = null;
				if (reader) {
					if (annotation) {
						link = FC.makePassageLink(attachment, { annotationKey: annotation.key, position, pageLabel, readerType: reader.type });
					}
					else if (form.highlight) {
						let key = FC.highlightSelection(reader, selection);
						link = FC.makePassageLink(attachment, { annotationKey: key, position, pageLabel, readerType: reader.type });
					}
					else {
						link = FC.makePassageLink(attachment, { position, pageLabel, readerType: reader.type });
					}
				}
				let card = {
					front: form.front.trim(),
					back: form.back.trim(),
					// The selected note content stays formatted on its side unless it was edited
					frontHTML: richHTML && form.front.trim() == text ? richHTML : null,
					backHTML: richHTML && form.back.trim() == text ? richHTML : null,
					sourceKey: source.key,
					sourceTitle,
					link
				};
				let item = await FC.addCard({
					deckItemID: form.deckItemID || null,
					newDeck: form.deckItemID ? null : {
						libraryID: base.libraryID,
						collectionID: col ? col.id : null,
						title: form.newTitle
					},
					card
				});
				FC._lastDeckID = item.id;
				FC._lastAnswerSide = form.answerSide;
				if (reader && !annotation) FC._lastHighlight = form.highlight;
				if (form.openAfter) {
					await FC.openDeck(item, { win: Zotero.getMainWindow() });
				}
				let deck = FC.parseDeck(item);
				return { title: deck.title || FC.DEFAULT_TITLE, count: deck.cards.length };
			},
			close: () => {
				_pending.delete(id);
				done.resolve();
			}
		});
		parentWin.openDialog(DIALOG_URL + "?id=" + id, "", "chrome,dialog,centerscreen,resizable,width=560,height=650");
		return done.promise;
	};

	/* Note editor: right-click on selected text in any note */
	let _origOpenPopup = null;
	FC.initNoteCapture = function () {
		let proto = Zotero.EditorInstance && Zotero.EditorInstance.prototype;
		if (!proto || typeof proto._openPopup != "function" || _origOpenPopup) return;
		_origOpenPopup = proto._openPopup;
		proto._openPopup = function (...args) {
			try {
				let note = this._item;
				let sel = this._iframeWindow && this._iframeWindow.getSelection();
				let text = sel ? cleanText(sel.toString()) : "";
				// Keep tables, lists and bold text from the note
				let html = null;
				try {
					if (sel && sel.rangeCount) {
						let box = this._iframeWindow.document.createElement("div");
						for (let i = 0; i < sel.rangeCount; i++) box.appendChild(sel.getRangeAt(i).cloneContents());
						if (box.querySelector("table, ul, ol, strong, b, em, i")) html = FC.sanitizeCardHTML(box.innerHTML) || null;
					}
				}
				catch (e) {}
				let popup = this._popup;
				if (text && note && note.isNote && note.isNote() && !FC.isDeck(note) && popup) {
					let win = popup.ownerGlobal;
					if (popup._flashcardsOnShowing) popup.removeEventListener("popupshowing", popup._flashcardsOnShowing);
					let onShowing = function (event) {
						if (event.target != popup) return;
						popup.removeEventListener("popupshowing", onShowing);
						popup._flashcardsOnShowing = null;
						let doc = popup.ownerDocument;
						let mi = doc.createXULElement("menuitem");
						mi.setAttribute("label", MENU_LABEL);
						mi.className = "zotero-flashcards-note-menuitem";
						mi.addEventListener("command", () => {
							FC.openAddDialog({ note, text, html, win }).catch(e => Zotero.logError(e));
						});
						let sep = doc.createXULElement("menuseparator");
						popup.insertBefore(sep, popup.firstChild);
						popup.insertBefore(mi, sep);
					};
					popup._flashcardsOnShowing = onShowing;
					popup.addEventListener("popupshowing", onShowing);
				}
			}
			catch (e) {
				Zotero.logError(e);
			}
			return _origOpenPopup.apply(this, args);
		};
	};

	FC.shutdownNoteCapture = function () {
		if (_origOpenPopup && Zotero.EditorInstance) {
			Zotero.EditorInstance.prototype._openPopup = _origOpenPopup;
		}
		_origOpenPopup = null;
	};

	FC._getPendingAdd = function (id) {
		return _pending.get(String(id)) || null;
	};

	function collectionPath(col) {
		let parts = [];
		while (col) {
			parts.unshift(col.name);
			col = col.parentID ? Zotero.Collections.get(col.parentID) : null;
		}
		return parts.join(" › ");
	}

	function safeJSON(s) {
		try {
			return JSON.parse(s);
		}
		catch (e) {
			return null;
		}
	}
})(Zotero.Flashcards);
