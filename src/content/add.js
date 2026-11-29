/* Zotero Flashcards: "Add to Flashcard" dialog (opened from the reader's right-click menu) */
(function () {
	"use strict";
	const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
	const FC = Zotero.Flashcards;
	const id = new URLSearchParams(location.search).get("id");
	const pending = FC && FC._getPendingAdd(id);
	const isMac = Zotero.isMac;

	function esc(s) {
		return String(s == null ? "" : s)
			.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
	}

	const parser = new DOMParser();
	function setHTML(el, html) {
		let parsed = parser.parseFromString("<!DOCTYPE html><body>" + html + "</body>", "text/html");
		let frag = document.createDocumentFragment();
		for (let n of Array.from(parsed.body.childNodes)) frag.appendChild(document.adoptNode(n));
		el.replaceChildren(frag);
	}

	let state = null;

	window.addEventListener("load", () => {
		let app = document.getElementById("app");
		if (!pending) {
			setHTML(app, `<h1>Add to Flashcard</h1><p class="muted">This dialog is no longer connected to the document. Close it and try again from the reader.</p><div class="foot"><div class="actions"><button class="btn" id="cancel">Close</button></div></div>`);
			document.getElementById("cancel").addEventListener("click", () => window.close());
			return;
		}
		let ctx = pending.ctx;
		let all = ctx.choices.near.concat(ctx.choices.other);
		let initialDeck = all.find(d => d.id == ctx.lastDeckID) ? ctx.lastDeckID
			: (ctx.choices.near[0] ? ctx.choices.near[0].id : "new");
		let side = ctx.answerSide == "front" ? "front" : "back";
		state = {
			deck: String(initialDeck),
			side,
			front: side == "front" ? ctx.text : (ctx.comment || ""),
			back: side == "back" ? ctx.text : (ctx.comment || ""),
			newTitle: ctx.newDeckTitle,
			highlight: ctx.highlight,
			openAfter: false,
			busy: false,
			error: ""
		};
		render();
	});

	window.addEventListener("unload", () => {
		pending && pending.close();
	});

	function deckOptions() {
		let ctx = pending.ctx;
		let opt = d => `<option value="${d.id}"${String(d.id) == state.deck ? " selected" : ""}>${esc(d.title)} (${d.count} ${d.count == 1 ? "card" : "cards"})${d.path ? " · " + esc(d.path) : ""}</option>`;
		let html = "";
		if (ctx.choices.near.length) {
			html += `<optgroup label="In this document's collections">${ctx.choices.near.map(opt).join("")}</optgroup>`;
		}
		if (ctx.choices.other.length) {
			html += `<optgroup label="${ctx.choices.near.length ? "Other Flashcards" : "Flashcards"}">${ctx.choices.other.map(opt).join("")}</optgroup>`;
		}
		html += `<option value="new"${state.deck == "new" ? " selected" : ""}>New Flashcard…</option>`;
		return html;
	}

	function render() {
		let ctx = pending.ctx;
		let app = document.getElementById("app");
		let srcLine = [ctx.sourceTitle, ctx.pageLabel ? `p. ${ctx.pageLabel}` : ""].filter(Boolean).join(" · ");
		let linkNote = ctx.fromNote
			? `<div class="hint">The card will link to this note.</div>`
			: ctx.hasAnnotation
			? `<div class="hint">The card will link to this highlight.</div>`
			: `<label class="check"><input type="checkbox" id="highlight"${state.highlight ? " checked" : ""}> <span>Highlight the text in the document, so the card opens right at it</span></label>`;
		setHTML(app, `
			<h1>Add to Flashcard</h1>
			<div>
				<div class="quote" id="quote">${esc(ctx.text)}</div>
				<div class="quote-src">${esc(srcLine)}</div>
			</div>
			<div>
				<label class="lbl" for="deck">Flashcard</label>
				<select id="deck">${deckOptions()}</select>
			</div>
			<div id="new-wrap" class="${state.deck == "new" ? "" : "hidden"}">
				<label class="lbl" for="new-title">Title of the new Flashcard</label>
				<input type="text" id="new-title" value="${esc(state.newTitle)}">
				<div class="hint">It will be added to ${esc(ctx.newDeckWhere)}.</div>
			</div>
			<div class="row">
				<span class="small muted">Selected text goes on the</span>
				<span class="seg-control" role="group" aria-label="Side for the selected text">
					<button type="button" data-side="front" class="${state.side == "front" ? "on" : ""}" aria-pressed="${state.side == "front"}">Front</button>
					<button type="button" data-side="back" class="${state.side == "back" ? "on" : ""}" aria-pressed="${state.side == "back"}">Back</button>
				</span>
			</div>
			<div>
				<label class="lbl" for="front">Front</label>
				<textarea id="front" rows="2" placeholder="${state.side == "back" ? "Write the question or term" : ""}">${esc(state.front)}</textarea>
			</div>
			<div>
				<label class="lbl" for="back">Back</label>
				<textarea id="back" rows="4" placeholder="${state.side == "front" ? "Write the answer" : ""}">${esc(state.back)}</textarea>
			</div>
			${linkNote}
			<label class="check"><input type="checkbox" id="open-after"${state.openAfter ? " checked" : ""}> <span>Open the Flashcard after adding</span></label>
			<div class="error" id="error" role="alert">${esc(state.error)}</div>
			<div class="foot">
				<span class="hint">${isMac ? "⌘" : "Ctrl"}+Enter to add</span>
				<div class="actions">
					<button class="btn" id="cancel">Cancel</button>
					<button class="btn primary" id="add"${state.busy ? " disabled" : ""}>Add card</button>
				</div>
			</div>`);

		let $ = sel => document.querySelector(sel);
		$("#deck").addEventListener("change", (e) => {
			state.deck = e.target.value;
			$("#new-wrap").classList.toggle("hidden", state.deck != "new");
			if (state.deck == "new") $("#new-title").select();
		});
		$("#new-title").addEventListener("input", e => state.newTitle = e.target.value);
		$("#front").addEventListener("input", e => state.front = e.target.value);
		$("#back").addEventListener("input", e => state.back = e.target.value);
		$("#highlight")?.addEventListener("change", e => state.highlight = e.target.checked);
		$("#open-after").addEventListener("change", e => state.openAfter = e.target.checked);
		for (let b of document.querySelectorAll("[data-side]")) {
			b.addEventListener("click", () => setSide(b.dataset.side));
		}
		$("#cancel").addEventListener("click", () => window.close());
		$("#add").addEventListener("click", submit);
		// Focus the side the user still has to write
		let target = state.side == "back" ? $("#front") : $("#back");
		if (target.value) target = $("#add");
		target.focus();
	}

	// Move the selected text to the other side, keeping whatever the user wrote
	function setSide(side) {
		if (side == state.side) return;
		[state.front, state.back] = [state.back, state.front];
		state.side = side;
		render();
	}

	async function submit() {
		if (state.busy) return;
		let front = state.front.trim();
		let back = state.back.trim();
		if (!front || !back) {
			state.error = !front ? "Write the front of the card." : "Write the back of the card.";
			render();
			document.getElementById(!front ? "front" : "back").focus();
			return;
		}
		if (state.deck == "new" && !state.newTitle.trim()) {
			state.error = "Give the new Flashcard a title.";
			render();
			return;
		}
		state.busy = true;
		state.error = "";
		try {
			let result = await pending.submit({
				deckItemID: state.deck == "new" ? null : parseInt(state.deck),
				newTitle: state.newTitle.trim(),
				front,
				back,
				answerSide: state.side,
				highlight: pending.ctx.canHighlight && state.highlight,
				openAfter: state.openAfter
			});
			setHTML(document.getElementById("app"), `
				<div class="done" role="status">
					<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-7"/></svg>
					<h1>Added to ${esc(result.title)}</h1>
					<div class="muted small">${result.count} ${result.count == 1 ? "card" : "cards"} in this Flashcard</div>
				</div>`);
			setTimeout(() => window.close(), 1100);
		}
		catch (e) {
			Zotero.logError(e);
			state.busy = false;
			state.error = "The card couldn't be added: " + (e.message || e);
			render();
		}
	}

	window.addEventListener("keydown", (e) => {
		if (e.key == "Escape") {
			e.preventDefault();
			window.close();
		}
		else if (e.key == "Enter" && (isMac ? e.metaKey : e.ctrlKey) && state && !state.busy) {
			e.preventDefault();
			submit();
		}
	});
})();
