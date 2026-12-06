/*
 * Zotero Flashcards: publish Flashcard sets to a GitHub Pages site.
 *
 * The site is a static web app (content/site/) that reads sets from
 * decks/<id>.json and the list of sets from decks/index.json. Publishing a
 * set writes its JSON and updates the index through the GitHub contents API;
 * unpublishing deletes the JSON and removes it from the index. The web app
 * files themselves are uploaded on the first publish and whenever the copy
 * bundled with the plugin changes.
 *
 * Settings live in Zotero's prefs (extensions.zotero-flashcards.github.*);
 * the token is kept in Zotero's password store when it is available.
 */

(function () {
	const FC = Zotero.Flashcards;
	const PREF = "extensions.zotero-flashcards.";
	const API = "https://api.github.com";
	const LOGIN_ORIGIN = "chrome://zotero-flashcards";
	const LOGIN_REALM = "GitHub token";
	const SITE_DIR = "chrome://zotero-flashcards/content/site/";
	// Bundled file -> path in the repository
	const SITE_FILES = [
		["index.html", "index.html"],
		["app.js", "app.js"],
		["app.css", "app.css"],
		["favicon.svg", "favicon.svg"],
		["nojekyll", ".nojekyll"]
	];
	const SITE_MARKER = "fc-site.json";

	const P = {};
	FC.Publish = P;

	function win() {
		return Zotero.getMainWindow();
	}
	function g(name) {
		return typeof globalThis[name] != "undefined" ? globalThis[name] : win()[name];
	}

	/* ---------------------------------------------------------------- */
	/* Settings                                                          */
	/* ---------------------------------------------------------------- */

	function getPref(name, def = "") {
		let v = Zotero.Prefs.get(PREF + name, true);
		return v === undefined || v === null ? def : v;
	}
	function setPref(name, value) {
		if (value === "" || value === null || value === undefined) Zotero.Prefs.clear(PREF + name, true);
		else Zotero.Prefs.set(PREF + name, value, true);
	}

	P.getSettings = function () {
		return {
			owner: getPref("github.owner"),
			repo: getPref("github.repo"),
			branch: getPref("github.branch"),
			siteURL: getPref("github.siteURL"),
			siteTitle: getPref("github.siteTitle")
		};
	};

	P.saveSettings = function (s) {
		setPref("github.owner", String(s.owner || "").trim());
		setPref("github.repo", String(s.repo || "").trim());
		setPref("github.branch", String(s.branch || "").trim());
		setPref("github.siteURL", String(s.siteURL || "").trim());
		setPref("github.siteTitle", String(s.siteTitle || "").trim());
	};

	/** "owner/name", a github.com URL or a Pages URL -> { owner, repo } */
	P.parseRepo = function (text) {
		let t = String(text || "").trim().replace(/\.git$/, "").replace(/\/+$/, "");
		let m = t.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)/)
			|| t.match(/^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/);
		if (m) return { owner: m[1], repo: m[2] };
		m = t.match(/^(?:https?:\/\/)?([A-Za-z0-9-]+)\.github\.io(?:\/([A-Za-z0-9._-]+))?$/i);
		if (m) return { owner: m[1], repo: m[2] || `${m[1]}.github.io` };
		return null;
	};

	P.isConfigured = function () {
		let s = P.getSettings();
		return !!(s.owner && s.repo);
	};

	/** Address of the published site, ending in "/" */
	P.siteURL = function (s = P.getSettings()) {
		if (s.siteURL) {
			let u = s.siteURL.trim();
			if (!/^https?:\/\//i.test(u)) u = "https://" + u;
			return u.replace(/\/*$/, "/");
		}
		if (!s.owner || !s.repo) return "";
		let owner = s.owner.toLowerCase();
		if (s.repo.toLowerCase() == `${owner}.github.io`) return `https://${owner}.github.io/`;
		return `https://${owner}.github.io/${s.repo}/`;
	};

	P.deckURL = function (id) {
		return P.siteURL() + "#/d/" + encodeURIComponent(id);
	};

	/* Token: Zotero's password store, or a pref if that isn't available */

	function loginInfo(token) {
		let li = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(Ci.nsILoginInfo);
		li.init(LOGIN_ORIGIN, null, LOGIN_REALM, "github", token, "", "");
		return li;
	}

	async function findLogins() {
		let lm = Services.logins;
		if (lm.searchLoginsAsync) {
			return lm.searchLoginsAsync({ origin: LOGIN_ORIGIN, httpRealm: LOGIN_REALM });
		}
		return lm.findLogins(LOGIN_ORIGIN, null, LOGIN_REALM);
	}

	P.getToken = async function () {
		try {
			let logins = await findLogins();
			if (logins && logins.length) return logins[0].password;
		}
		catch (e) {
			Zotero.logError(e);
		}
		return getPref("github.token") || "";
	};

	P.setToken = async function (token) {
		token = String(token || "").trim();
		let stored = false;
		try {
			for (let l of (await findLogins()) || []) Services.logins.removeLogin(l);
			if (token) {
				if (Services.logins.addLoginAsync) await Services.logins.addLoginAsync(loginInfo(token));
				else Services.logins.addLogin(loginInfo(token));
			}
			stored = true;
		}
		catch (e) {
			Zotero.logError(e);
		}
		setPref("github.token", stored ? "" : token);
	};

	P.hasToken = async function () {
		return !!(await P.getToken());
	};

	/* ---------------------------------------------------------------- */
	/* GitHub contents API                                               */
	/* ---------------------------------------------------------------- */

	function utf8ToBase64(str) {
		let bytes = new (g("TextEncoder"))().encode(str);
		let bin = "";
		for (let i = 0; i < bytes.length; i += 0x8000) {
			bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
		}
		return g("btoa")(bin);
	}

	function base64ToUTF8(b64) {
		let bin = g("atob")(String(b64 || "").replace(/\s+/g, ""));
		let bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		return new (g("TextDecoder"))().decode(bytes);
	}
	P._utf8ToBase64 = utf8ToBase64;
	P._base64ToUTF8 = base64ToUTF8;

	class GitHubError extends Error {
		constructor(message, status, data) {
			super(message);
			this.name = "GitHubError";
			this.status = status;
			this.data = data;
		}
	}
	P.GitHubError = GitHubError;

	// Overridable for tests
	P._request = async function (method, url, { headers, body }) {
		let xhr = await Zotero.HTTP.request(method, url, {
			headers,
			body,
			successCodes: false,
			timeout: 60000,
			errorDelayMax: 0
		});
		let data = null;
		try {
			data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
		}
		catch (e) {}
		return { status: xhr.status, data };
	};

	async function api(ctx, method, path, body) {
		let url = API + path;
		let headers = {
			"Accept": "application/vnd.github+json",
			"Authorization": `Bearer ${ctx.token}`,
			"X-GitHub-Api-Version": "2022-11-28"
		};
		if (body !== undefined) headers["Content-Type"] = "application/json";
		let res;
		try {
			res = await P._request(method, url, { headers, body: body === undefined ? undefined : JSON.stringify(body) });
		}
		catch (e) {
			throw new GitHubError("Couldn't reach GitHub. Check your internet connection.", 0);
		}
		return res;
	}

	function explain(res, what) {
		let msg = (res.data && res.data.message) || `HTTP ${res.status}`;
		if (res.status == 401) return new GitHubError("GitHub didn't accept the token. It may have expired; create a new one in Publishing settings.", 401, res.data);
		if (res.status == 403) {
			if (/rate limit/i.test(msg)) return new GitHubError("GitHub's rate limit was reached. Try again in a few minutes.", 403, res.data);
			return new GitHubError(`The token isn't allowed to ${what}. Give it "Contents: Read and write" access to the repository.`, 403, res.data);
		}
		if (res.status == 404) return new GitHubError("The repository wasn't found, or the token can't see it. Check the repository name and the token's repository access.", 404, res.data);
		return new GitHubError(`GitHub couldn't ${what}: ${msg}`, res.status, res.data);
	}

	function repoPath(ctx, path) {
		return `/repos/${encodeURIComponent(ctx.owner)}/${encodeURIComponent(ctx.repo)}${path}`;
	}

	function contentsPath(ctx, file) {
		return repoPath(ctx, "/contents/" + file.split("/").map(encodeURIComponent).join("/"));
	}

	async function getFile(ctx, file) {
		let res = await api(ctx, "GET", contentsPath(ctx, file) + "?ref=" + encodeURIComponent(ctx.branch));
		if (res.status == 404) {
			// Missing file, or a missing repository/branch: tell them apart
			if (!ctx.checked) await checkRepo(ctx);
			return null;
		}
		if (res.status != 200) throw explain(res, `read ${file}`);
		if (Array.isArray(res.data)) throw new GitHubError(`${file} is a folder in the repository.`, 409);
		return { sha: res.data.sha, text: base64ToUTF8(res.data.content) };
	}

	async function putFile(ctx, file, text, sha, message) {
		let body = { message, content: utf8ToBase64(text), branch: ctx.branch };
		if (sha) body.sha = sha;
		let res = await api(ctx, "PUT", contentsPath(ctx, file), body);
		if (res.status == 200 || res.status == 201) return res.data && res.data.content ? res.data.content.sha : null;
		if (res.status == 409 || (res.status == 422 && /sha/i.test(res.data?.message || ""))) {
			throw new GitHubError("conflict", 409, res.data);
		}
		throw explain(res, `save ${file}`);
	}

	async function deleteFile(ctx, file, sha, message) {
		let res = await api(ctx, "DELETE", contentsPath(ctx, file), { message, sha, branch: ctx.branch });
		if (res.status == 200 || res.status == 404) return;
		if (res.status == 409 || res.status == 422) throw new GitHubError("conflict", 409, res.data);
		throw explain(res, `delete ${file}`);
	}

	async function checkRepo(ctx) {
		let res = await api(ctx, "GET", repoPath(ctx, ""));
		if (res.status != 200) throw explain(res, "open the repository");
		ctx.checked = true;
		ctx.info = res.data;
		if (res.data.permissions && res.data.permissions.push === false) {
			throw new GitHubError("The token can read the repository but not write to it. Give it \"Contents: Read and write\" access.", 403);
		}
		if (!ctx.branch) ctx.branch = res.data.default_branch || "main";
		if (res.data.size !== 0 || ctx.branch != res.data.default_branch) {
			let b = await api(ctx, "GET", repoPath(ctx, "/branches/" + encodeURIComponent(ctx.branch)));
			if (b.status == 404 && res.data.size !== 0) {
				throw new GitHubError(`The branch “${ctx.branch}” doesn't exist in ${ctx.owner}/${ctx.repo}. Leave Branch empty to use the default branch.`, 404);
			}
		}
		return res.data;
	}

	async function context(settings) {
		let s = settings || P.getSettings();
		if (!s.owner || !s.repo) throw new GitHubError("Set up publishing first: choose the GitHub repository for your site.", 0);
		let token = s.token !== undefined ? s.token : await P.getToken();
		if (!token) throw new GitHubError("Add a GitHub token in Publishing settings first.", 0);
		let ctx = { owner: s.owner, repo: s.repo, branch: s.branch || "", token, checked: false };
		if (!ctx.branch) await checkRepo(ctx);
		return ctx;
	}

	/** Check the settings; returns a short description of the repository */
	P.testConnection = async function (settings) {
		let ctx = await context(settings);
		let info = ctx.checked ? ctx.info : await checkRepo(ctx);
		return {
			fullName: info.full_name,
			private: !!info.private,
			branch: ctx.branch,
			defaultBranch: info.default_branch,
			pagesURL: P.siteURL(Object.assign({}, P.getSettings(), settings || {}))
		};
	};

	/* ---------------------------------------------------------------- */
	/* Published state (per Flashcard item, local)                       */
	/* ---------------------------------------------------------------- */

	function deckKey(item) {
		return `${item.libraryID}/${item.key}`;
	}

	function loadRecords() {
		try {
			return JSON.parse(getPref("published", "{}")) || {};
		}
		catch (e) {
			return {};
		}
	}
	function saveRecords(r) {
		setPref("published", JSON.stringify(r));
	}

	P.getRecord = function (item) {
		let r = loadRecords()[deckKey(item)];
		if (!r) return null;
		let s = P.getSettings();
		// A record for another repository doesn't count
		if (r.repo && r.repo.toLowerCase() != `${s.owner}/${s.repo}`.toLowerCase()) return null;
		return r;
	};

	function setRecord(item, rec) {
		let r = loadRecords();
		if (rec) r[deckKey(item)] = rec;
		else delete r[deckKey(item)];
		saveRecords(r);
	}

	/** Id of a set on the site: the item key, plus the group for group libraries */
	P.deckID = function (item) {
		let rec = P.getRecord(item);
		if (rec && rec.id) return rec.id;
		let lib = Zotero.Libraries.get(item.libraryID);
		let prefix = lib && lib.libraryType == "group" ? `g${lib.groupID}-` : "";
		return (prefix + item.key).toLowerCase();
	};

	/* ---------------------------------------------------------------- */
	/* Deck JSON                                                         */
	/* ---------------------------------------------------------------- */

	P.deckJSON = function (item, deck) {
		deck = deck || FC.parseDeck(item);
		let cards = deck.cards.map((c) => {
			let out = { id: c.id, front: c.front || "", back: c.back || "" };
			let fh = c.frontHTML ? FC.sanitizeCardHTML(c.frontHTML) : "";
			let bh = c.backHTML ? FC.sanitizeCardHTML(c.backHTML) : "";
			if (fh) out.frontHTML = fh;
			if (bh) out.backHTML = bh;
			return out;
		});
		return {
			format: "zotero-flashcards-deck",
			version: 1,
			id: P.deckID(item),
			title: deck.title || FC.DEFAULT_TITLE,
			collection: FC.getCollectionPath(item),
			cards
		};
	};

	/** Fingerprint of what would be published, to spot unpublished changes */
	P.contentHash = function (item, deck) {
		let j = P.deckJSON(item, deck);
		return FC.hash(JSON.stringify([j.title, j.collection, j.cards]));
	};

	P.hasChanges = function (item, deck) {
		let rec = P.getRecord(item);
		return !!(rec && rec.hash != P.contentHash(item, deck));
	};

	/* ---------------------------------------------------------------- */
	/* Site files                                                        */
	/* ---------------------------------------------------------------- */

	async function bundledSite() {
		let files = [];
		for (let [src, dest] of SITE_FILES) {
			let text = await Zotero.File.getContentsFromURLAsync(SITE_DIR + src);
			files.push({ path: dest, text: String(text ?? "") });
		}
		let fingerprint = FC.hash(files.map(f => f.path + "\u0000" + f.text).join("\u0001"));
		return { files, fingerprint };
	}

	/** Upload the web app if it is missing or older than the bundled copy */
	async function ensureSite(ctx, { force } = {}) {
		let site = await bundledSite();
		let marker = await getFile(ctx, SITE_MARKER);
		let current = null;
		try {
			current = marker ? JSON.parse(marker.text) : null;
		}
		catch (e) {}
		if (!force && current && current.fingerprint == site.fingerprint) return false;
		if (!marker) {
			let existing = await getFile(ctx, "index.html");
			if (existing && !/Zotero Flashcards web/.test((await getFile(ctx, "app.js"))?.text || "")) {
				throw new GitHubError(`${ctx.owner}/${ctx.repo} already has its own index.html. Use an empty repository for your flashcards site.`, 409);
			}
		}
		for (let f of site.files) {
			let old = await getFile(ctx, f.path);
			if (old && old.text === f.text) continue;
			await putFile(ctx, f.path, f.text, old && old.sha, `Update flashcards site (${f.path})`);
		}
		let info = JSON.stringify({ app: "zotero-flashcards", fingerprint: site.fingerprint, plugin: FC.version || "", updated: new Date().toISOString() }, null, 2) + "\n";
		await putFile(ctx, SITE_MARKER, info, marker && marker.sha, "Update flashcards site");
		return true;
	}

	P.updateSite = async function () {
		let ctx = await context();
		await ensureSite(ctx, { force: true });
		await updateIndex(ctx, idx => idx, "Update flashcards index");
		return P.siteURL();
	};

	/* ---------------------------------------------------------------- */
	/* Index                                                             */
	/* ---------------------------------------------------------------- */

	const INDEX = "decks/index.json";

	function emptyIndex() {
		return { format: "zotero-flashcards-index", version: 1, title: "", decks: [] };
	}

	// Read-modify-write with a retry when someone else changed it meanwhile
	async function updateIndex(ctx, change, message) {
		for (let attempt = 0; ; attempt++) {
			let file = await getFile(ctx, INDEX);
			let idx = emptyIndex();
			if (file) {
				try {
					idx = Object.assign(emptyIndex(), JSON.parse(file.text));
				}
				catch (e) {}
				if (!Array.isArray(idx.decks)) idx.decks = [];
			}
			idx = change(idx) || idx;
			idx.title = P.getSettings().siteTitle || idx.title || "Flashcards";
			idx.updated = new Date().toISOString();
			let text = JSON.stringify(idx, null, 1) + "\n";
			if (file && file.text === text) return idx;
			try {
				await putFile(ctx, INDEX, text, file && file.sha, message);
				return idx;
			}
			catch (e) {
				if (e.status == 409 && attempt < 3) continue;
				throw e;
			}
		}
	}

	async function putWithRetry(ctx, file, text, message) {
		for (let attempt = 0; ; attempt++) {
			let old = await getFile(ctx, file);
			if (old && old.text === text) return;
			try {
				await putFile(ctx, file, text, old && old.sha, message);
				return;
			}
			catch (e) {
				if (e.status == 409 && attempt < 3) continue;
				throw e;
			}
		}
	}

	/* ---------------------------------------------------------------- */
	/* Publish / unpublish                                               */
	/* ---------------------------------------------------------------- */

	let _busy = new Set();
	P.isBusy = function (item) {
		return _busy.has(deckKey(item));
	};

	P.publish = async function (item, { onStatus } = {}) {
		let key = deckKey(item);
		if (_busy.has(key)) throw new GitHubError("This set is already being published.", 0);
		_busy.add(key);
		try {
			let status = (t) => onStatus && onStatus(t);
			status("Connecting to GitHub…");
			let ctx = await context();
			if (!ctx.checked) await checkRepo(ctx);
			status("Checking the website files…");
			await ensureSite(ctx);
			let deck = FC.parseDeck(item);
			let json = P.deckJSON(item, deck);
			let now = new Date().toISOString();
			json.updated = now;
			let id = json.id;
			status("Uploading the cards…");
			await putWithRetry(ctx, `decks/${id}.json`, JSON.stringify(json, null, 1) + "\n", `Publish “${json.title}”`);
			status("Updating the library…");
			await updateIndex(ctx, (idx) => {
				let entry = { id, title: json.title, collection: json.collection, cards: json.cards.length, updated: now };
				let i = idx.decks.findIndex(d => d && d.id == id);
				if (i >= 0) idx.decks[i] = entry;
				else idx.decks.push(entry);
			}, `Add “${json.title}” to the library`);
			let rec = {
				id,
				repo: `${ctx.owner}/${ctx.repo}`,
				publishedAt: Date.now(),
				hash: P.contentHash(item, deck),
				cards: json.cards.length
			};
			setRecord(item, rec);
			return { id, url: P.deckURL(id), record: rec };
		}
		finally {
			_busy.delete(key);
		}
	};

	P.unpublish = async function (item, { onStatus } = {}) {
		let key = deckKey(item);
		if (_busy.has(key)) throw new GitHubError("This set is busy. Try again in a moment.", 0);
		_busy.add(key);
		try {
			let status = (t) => onStatus && onStatus(t);
			let id = P.deckID(item);
			status("Connecting to GitHub…");
			let ctx = await context();
			if (!ctx.checked) await checkRepo(ctx);
			status("Removing from the library…");
			await updateIndex(ctx, (idx) => {
				idx.decks = idx.decks.filter(d => d && d.id != id);
			}, "Remove a set from the library");
			status("Deleting the cards…");
			for (let attempt = 0; ; attempt++) {
				let file = await getFile(ctx, `decks/${id}.json`);
				if (!file) break;
				try {
					await deleteFile(ctx, `decks/${id}.json`, file.sha, "Unpublish a flashcard set");
					break;
				}
				catch (e) {
					if (e.status == 409 && attempt < 3) continue;
					throw e;
				}
			}
			setRecord(item, null);
		}
		finally {
			_busy.delete(key);
		}
	};

	/** Forget the local published state without touching GitHub */
	P.forget = function (item) {
		setRecord(item, null);
	};

	P.copyLink = function (id) {
		let url = P.deckURL(id);
		Zotero.Utilities.Internal.copyTextToClipboard(url);
		return url;
	};
})();
