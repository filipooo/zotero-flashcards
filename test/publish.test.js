// Tests for content/publish.js against an in-memory GitHub (contents API).
// Run with: node test/publish.test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src", "content");

function makeEnv() {
	const prefs = new Map();
	const clipboard = [];
	const errors = [];
	// Fake repository: path -> { text, sha }
	const repo = { files: new Map(), commits: 0, defaultBranch: "main", private: false, push: true };
	let shaN = 0;

	function b64(s) {
		return Buffer.from(s, "utf8").toString("base64").replace(/(.{60})/g, "$1\n");
	}

	async function request(method, url, { headers, body }) {
		assert.equal(headers.Authorization, "Bearer tok123");
		let u = new URL(url);
		assert.equal(u.origin, "https://api.github.com");
		let p = decodeURIComponent(u.pathname);
		let data = body ? JSON.parse(body) : null;
		if (p == "/repos/filip/flash") {
			return { status: 200, data: { full_name: "filip/flash", private: repo.private, default_branch: repo.defaultBranch, size: repo.files.size ? 10 : 0, permissions: { push: repo.push } } };
		}
		if (p.startsWith("/repos/filip/flash/branches/")) {
			return p.endsWith("/" + repo.defaultBranch) ? { status: 200, data: {} } : { status: 404, data: { message: "Branch not found" } };
		}
		let m = p.match(/^\/repos\/filip\/flash\/contents\/(.+)$/);
		if (!m) return { status: 404, data: { message: "Not Found" } };
		let file = m[1];
		let cur = repo.files.get(file);
		if (method == "GET") {
			assert.equal(u.searchParams.get("ref"), "main");
			return cur ? { status: 200, data: { sha: cur.sha, content: b64(cur.text) } } : { status: 404, data: { message: "Not Found" } };
		}
		assert.equal(data.branch, "main");
		if (method == "PUT") {
			if (cur && data.sha != cur.sha) return { status: 409, data: { message: "sha does not match" } };
			if (!cur && data.sha) return { status: 422, data: { message: "sha wasn't supplied" } };
			let sha = "s" + (++shaN);
			repo.files.set(file, { text: Buffer.from(data.content, "base64").toString("utf8"), sha });
			repo.commits++;
			return { status: cur ? 200 : 201, data: { content: { sha } } };
		}
		if (method == "DELETE") {
			if (!cur) return { status: 404, data: { message: "Not Found" } };
			if (data.sha != cur.sha) return { status: 409, data: { message: "sha does not match" } };
			repo.files.delete(file);
			repo.commits++;
			return { status: 200, data: {} };
		}
		throw new Error("unexpected " + method);
	}

	const FC = {
		DEFAULT_TITLE: "Untitled Flashcard",
		version: "1.2.0",
		hash(str) {
			let h = 0x811c9dc5;
			for (let i = 0; i < str.length; i++) {
				h ^= str.charCodeAt(i);
				h = Math.imul(h, 0x01000193);
			}
			return (h >>> 0).toString(36);
		},
		sanitizeCardHTML: html => String(html).replace(/<script[\s\S]*?<\/script>/g, ""),
		getCollectionPath: () => "SFU II › Zdravstveno varstvo",
		parseDeck: item => item._deck
	};

	const Zotero = {
		Flashcards: FC,
		Prefs: {
			get: (k) => prefs.get(k),
			set: (k, v) => prefs.set(k, v),
			clear: (k) => prefs.delete(k)
		},
		getMainWindow: () => ({}),
		Libraries: { get: id => (id == 2 ? { libraryType: "group", groupID: 77 } : { libraryType: "user" }) },
		File: { getContentsFromURLAsync: async url => fs.readFileSync(path.join(SRC, "site", url.split("/content/site/")[1]), "utf8") },
		Utilities: { Internal: { copyTextToClipboard: t => clipboard.push(t) } },
		logError: e => errors.push(e),
		HTTP: { request: () => { throw new Error("real network not allowed in tests"); } }
	};
	const Services = { logins: { findLogins() { throw new Error("no login manager"); } } };
	const ctx = vm.createContext({ Zotero, Services, TextEncoder, TextDecoder, btoa, atob, Uint8Array, JSON, Date, Error, Promise, Array, String, Object, Map, Set, encodeURIComponent, Math, URL, console });
	vm.runInContext(fs.readFileSync(path.join(SRC, "publish.js"), "utf8"), ctx, { filename: "publish.js" });
	FC.Publish._request = request;
	return { P: FC.Publish, prefs, repo, clipboard, errors };
}

function item(key, title, cards, libraryID = 1) {
	return { key, libraryID, _deck: { title, cards } };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("parseRepo accepts owner/name, URLs and Pages addresses", () => {
	const { P } = makeEnv();
	assert.deepEqual({ ...P.parseRepo("filip/flash") }, { owner: "filip", repo: "flash" });
	assert.deepEqual({ ...P.parseRepo("https://github.com/filip/flash.git") }, { owner: "filip", repo: "flash" });
	assert.deepEqual({ ...P.parseRepo("filip.github.io/flash") }, { owner: "filip", repo: "flash" });
	assert.deepEqual({ ...P.parseRepo("https://filip.github.io") }, { owner: "filip", repo: "filip.github.io" });
	assert.equal(P.parseRepo("not a repo"), null);
});

test("site URL: project site, user site and custom domain", () => {
	const { P } = makeEnv();
	assert.equal(P.siteURL({ owner: "Filip", repo: "flash" }), "https://filip.github.io/flash/");
	assert.equal(P.siteURL({ owner: "Filip", repo: "filip.github.io" }), "https://filip.github.io/");
	assert.equal(P.siteURL({ owner: "f", repo: "x", siteURL: "cards.example.org" }), "https://cards.example.org/");
});

test("base64 round trip keeps UTF-8 (č, š, ž, emoji)", () => {
	const { P } = makeEnv();
	let s = "Zdravstveno varstvo: čšž ČŠŽ – “quotes” 🧠";
	assert.equal(P._base64ToUTF8(P._utf8ToBase64(s)), s);
});

test("publish uploads the site, the deck and the index; unpublish removes them", async () => {
	const { P, repo, clipboard } = makeEnv();
	P.saveSettings({ owner: "filip", repo: "flash", branch: "", siteTitle: "" });
	await P.setToken("tok123");
	assert.equal(await P.getToken(), "tok123");
	assert.ok(P.isConfigured());

	let a = item("ABCD1234", "Zdravstveno zavarovanje", [
		{ id: "c1", front: "ZZZS", back: "Zavod za zdravstveno zavarovanje Slovenije" },
		{ id: "c2", front: "Table", back: "a | b", backHTML: "<table><tr><td>a</td><td>b</td></tr></table><script>x()</script>" }
	]);
	let statuses = [];
	let res = await P.publish(a, { onStatus: t => statuses.push(t) });
	assert.equal(res.id, "abcd1234");
	assert.equal(res.url, "https://filip.github.io/flash/#/d/abcd1234");
	assert.ok(statuses.length >= 3);
	for (let f of ["index.html", "app.js", "app.css", "favicon.svg", ".nojekyll", "fc-site.json", "decks/abcd1234.json", "decks/index.json"]) {
		assert.ok(repo.files.has(f), "missing " + f);
	}
	let deck = JSON.parse(repo.files.get("decks/abcd1234.json").text);
	assert.equal(deck.title, "Zdravstveno zavarovanje");
	assert.equal(deck.collection, "SFU II › Zdravstveno varstvo");
	assert.equal(deck.cards.length, 2);
	assert.ok(!deck.cards[1].backHTML.includes("script"));
	assert.equal(deck.cards[0].frontHTML, undefined);
	let idx = JSON.parse(repo.files.get("decks/index.json").text);
	assert.equal(idx.title, "Flashcards");
	assert.equal(idx.decks.length, 1);
	assert.equal(idx.decks[0].cards, 2);

	let rec = P.getRecord(a);
	assert.equal(rec.id, "abcd1234");
	assert.equal(P.hasChanges(a), false);

	// Second set, from a group library
	let b = item("ZZZZ9999", "Group set", [{ id: "x", front: "Q", back: "A" }], 2);
	let rb = await P.publish(b);
	assert.equal(rb.id, "g77-zzzz9999");
	idx = JSON.parse(repo.files.get("decks/index.json").text);
	assert.deepEqual(idx.decks.map(d => d.id), ["abcd1234", "g77-zzzz9999"]);

	// Site files are not uploaded again when unchanged
	let commits = repo.commits;
	a._deck.cards.push({ id: "c3", front: "New", back: "Card" });
	assert.equal(P.hasChanges(a), true);
	await P.publish(a);
	assert.equal(repo.commits - commits, 2, "only the deck and the index change");
	assert.equal(JSON.parse(repo.files.get("decks/abcd1234.json").text).cards.length, 3);
	assert.equal(P.hasChanges(a), false);

	// Unpublish
	await P.unpublish(a);
	assert.ok(!repo.files.has("decks/abcd1234.json"));
	idx = JSON.parse(repo.files.get("decks/index.json").text);
	assert.deepEqual(idx.decks.map(d => d.id), ["g77-zzzz9999"]);
	assert.equal(P.getRecord(a), null);

	P.copyLink(rb.id);
	assert.equal(clipboard.pop(), "https://filip.github.io/flash/#/d/g77-zzzz9999");
});

test("index update retries after a conflicting change", async () => {
	const env = makeEnv();
	const { P, repo } = env;
	P.saveSettings({ owner: "filip", repo: "flash" });
	await P.setToken("tok123");
	await P.publish(item("AAAA1111", "One", [{ id: "1", front: "a", back: "b" }]));
	// Make the first index write conflict once (someone else wrote meanwhile)
	let orig = P._request;
	let tripped = false;
	P._request = async (method, url, opts) => {
		if (method == "PUT" && url.endsWith("decks/index.json") && !tripped) {
			tripped = true;
			let cur = repo.files.get("decks/index.json");
			let idx = JSON.parse(cur.text);
			idx.decks.push({ id: "other", title: "Other", cards: 1 });
			repo.files.set("decks/index.json", { text: JSON.stringify(idx), sha: "external" });
		}
		return orig(method, url, opts);
	};
	await P.publish(item("BBBB2222", "Two", [{ id: "1", front: "c", back: "d" }]));
	let ids = JSON.parse(repo.files.get("decks/index.json").text).decks.map(d => d.id).sort();
	assert.deepEqual(ids, ["aaaa1111", "bbbb2222", "other"]);
});

test("refuses to overwrite someone else's site and explains token problems", async () => {
	const { P, repo } = makeEnv();
	P.saveSettings({ owner: "filip", repo: "flash" });
	await P.setToken("tok123");
	repo.files.set("index.html", { text: "<h1>My blog</h1>", sha: "x1" });
	await assert.rejects(P.publish(item("CCCC3333", "T", [{ id: "1", front: "a", back: "b" }])), /already has its own index\.html/);
	repo.files.delete("index.html");
	repo.push = false;
	await assert.rejects(P.publish(item("CCCC3333", "T", [{ id: "1", front: "a", back: "b" }])), /not write/);
});

test("needs settings and a token", async () => {
	const { P } = makeEnv();
	await assert.rejects(P.publish(item("DDDD4444", "T", [])), /Set up publishing/);
	P.saveSettings({ owner: "filip", repo: "flash" });
	await assert.rejects(P.publish(item("DDDD4444", "T", [])), /token/);
});

(async () => {
	let failed = 0;
	for (let [name, fn] of tests) {
		try {
			await fn();
			console.log("ok   " + name);
		}
		catch (e) {
			failed++;
			console.log("FAIL " + name + "\n     " + (e.stack || e));
		}
	}
	console.log(failed ? `${failed} failed` : `all ${tests.length} passed`);
	process.exit(failed ? 1 : 0);
})();
