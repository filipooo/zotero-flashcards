/* Zotero Flashcards: bootstrap entry point */
var chromeHandle;

function install() {}

async function startup({ id, version, rootURI }, reason) {
	await Zotero.initializationPromise;
	let aomStartup = Cc["@mozilla.org/addons/addon-manager-startup;1"]
		.getService(Ci.amIAddonManagerStartup);
	let manifestURI = Services.io.newURI(rootURI + "manifest.json");
	chromeHandle = aomStartup.registerChrome(manifestURI, [
		["content", "zotero-flashcards", "content/"]
	]);
	Services.scriptloader.loadSubScript(rootURI + "content/flashcards.js");
	Services.scriptloader.loadSubScript(rootURI + "content/capture.js");
	Services.scriptloader.loadSubScript(rootURI + "content/publish.js");
	await Zotero.Flashcards.init({ id, version, rootURI });
	for (let win of Zotero.getMainWindows()) {
		if (win.ZoteroPane) {
			Zotero.Flashcards.addToWindow(win);
		}
	}
}

function onMainWindowLoad({ window }) {
	Zotero.Flashcards?.addToWindow(window);
}

function onMainWindowUnload({ window }) {
	Zotero.Flashcards?.removeFromWindow(window);
}

async function shutdown(data, reason) {
	if (reason === APP_SHUTDOWN) {
		await Zotero.Flashcards?.flush();
		return;
	}
	if (Zotero.Flashcards) {
		await Zotero.Flashcards.flush();
		for (let win of Zotero.getMainWindows()) {
			Zotero.Flashcards.removeFromWindow(win);
		}
		Zotero.Flashcards.shutdown();
		delete Zotero.Flashcards;
	}
	if (chromeHandle) {
		chromeHandle.destruct();
		chromeHandle = null;
	}
}

function uninstall() {}
