# Zotero Flashcards

Make flashcards (front and back) inside Zotero and practise them in Flashcards, Learn and Test modes.

Tested on Zotero 10.0.8 (Linux) in light and dark appearance. The manifest allows Zotero 7 to 10, but only 10 has been tested.

## Install

1. Download `zotero-flashcards.xpi`.
2. In Zotero, open **Tools › Plugins**.
3. Click the gear icon and choose **Install Plugin From File…**, then pick the .xpi.
4. No restart is needed. To remove it later, use the same Plugins window.

Before you install it into your real library, a backup of your Zotero data folder is a good idea, as with any new plugin.

## Use it

- **Create:** select a collection, click the first toolbar button (New Item) and choose **Flashcard** at the top of the menu. A new Flashcard item is added to that collection and opens in its own tab.
- **Edit:** type the title, then a Front and Back for each card. Every card can link to a source item from the same collection. Changes save automatically. Tab in the last Back field adds a new card.
- **Import:** *Import from note…* turns a note into cards. It understands a two-column table, "Question? Answer" lines, "Term – definition" lines, or a question line followed by its answer. *Import text or CSV…* accepts comma, tab or semicolon separated front/back lines.
- **Add from what you read:** select text in a PDF, EPUB or web snapshot, right-click and choose **Add to Flashcard…** (at the bottom of the menu). Pick a Flashcard (ones in the document's collections come first, or make a new one), choose whether the selected text goes on the front or the back, write the other side, and click **Add card** (or Ctrl/⌘+Enter). By default the text is also highlighted, and the card gets a "p. 12" link that opens the document right at that highlight. Right-clicking an existing highlight offers the same option. In a note, select text, right-click and choose **Add to Flashcard…** at the top of the menu; that card links back to the note.
- **Open again:** double-click the Flashcard item, or select it and click **Open Flashcard** in the right-hand pane.
- **Practise:**
  - *Flashcards:* flip with Space, → for "Know it", ← for "Still learning", Backspace to go back, S to star. Shuffle, starred-only and side swap are at the bottom.
  - *Learn:* rounds of up to 7 cards. New cards start as multiple choice (keys 1–4). Once you get one right you have to recall it (typed for short answers, self-graded for long ones). Missed cards come back at the end of the round. Two right in a row means mastered.
  - *Test:* choose the number of questions and the types (written, multiple choice, true/false), then get a score and a review of your mistakes. "I was right" accepts a typo the checker missed.
- **Export:** the overview can export the cards as CSV.
- **Publish on the web:** put a Flashcard on your own GitHub Pages site to study it on a phone or share it with a link. See below.

## Publish on the web (GitHub Pages)

Published sets appear on a small website with two screens: a **Library** of all published sets and a **Flashcard** screen to flip through one set (Space or tap to flip, → / swipe right for "Know it", ← / swipe left for "Still learning"). It works on phones, tablets and computers, in light and dark mode. Progress on the site is kept in that browser only and doesn't go back to Zotero.

**One-time setup**

1. On GitHub, create a new repository for the site, e.g. `flashcards`. It must be **public** for GitHub Pages on a free account. Tick *Add a README file* so it isn't empty. Don't add your own `index.html`: the plugin uploads the website files itself.
2. Create a fine-grained token: GitHub › Settings › Developer settings › Personal access tokens › Fine-grained tokens › **Generate new token**. *Repository access: Only select repositories* → the site repository. *Permissions › Repository permissions › Contents: Read and write* (Metadata: Read-only is added automatically). Pick an expiry you're comfortable with.
3. In Zotero, open any Flashcard, click **Set up publishing…** in the *On the web* section, enter the repository (`your-name/flashcards`) and paste the token. **Test connection**, then **Save** (or **Save and publish**).
4. After the first publish, enable Pages: repository › **Settings › Pages** › *Build and deployment: Deploy from a branch* › Branch `main`, folder `/ (root)` › Save. The site is then at `https://your-name.github.io/flashcards/`.

**Every day**

- **Publish** in a Flashcard's *On the web* section uploads it and copies its link. After you edit the cards, the section says so; click **Publish changes**. GitHub Pages needs a minute or two to show a change.
- **Copy link** gives the set's own address (`…/#/d/<id>`) to share. Anyone with the link can open it; the Library lists every published set.
- **Unpublish** deletes the set from the site. The cards stay in Zotero.

**What gets published:** the title, the collection path and each card's front and back (formatted content is sanitized again on the site). Source items, passage links, stars and your Zotero progress stay private. The token is kept in Zotero's password store; the repository settings are in Zotero's preferences. The website files come with the plugin (`src/content/site/`) and are updated in the repository automatically when a new plugin version changes them, or with **Update website files** in Publishing settings. Repository layout: `index.html`, `app.js`, `app.css`, `favicon.svg`, `.nojekyll`, `fc-site.json`, `decks/index.json` and `decks/<id>.json`.

## Light and dark mode

The plugin follows Zotero's own setting (**Settings › General › Appearance**: Light, Dark or Automatic) and switches instantly when you change it.

## Good to know

- Zotero doesn't let plugins add real item types, so a Flashcard is saved as a standalone note in a fixed table format. The plugin gives it its own icon, menu entry, tab and item pane. Because of this it **syncs normally** and stays readable as a plain table on devices without the plugin. Avoid restructuring that note by hand in the note editor; editing card text there is fine.
- Study progress (mastered, still learning, stars) is stored on this computer in `flashcards-progress.json` in your Zotero data folder. It **does not sync** between computers.
- There's no update server yet, so Zotero won't auto-update the plugin. Install a newer .xpi the same way to update.

## Build from source

The version lives in `package.json`; the build writes it into the packaged `manifest.json` and names the file after it. Needs Node.js 18 or later, no other dependencies.

```sh
npm run build        # → zotero-flashcards-<version>.xpi, e.g. zotero-flashcards-1.1.0.xpi
npm test             # unit tests for the study logic and publishing (against a fake GitHub)
```

To release a new version, change `"version"` in `package.json` and run `npm run build`. For a one-off build with another version, set the `PACKAGE_VERSION` environment variable: `PACKAGE_VERSION=1.2.0-beta npm run build`.

Layout: `src/` is the plugin itself (`manifest.json`, `bootstrap.js`, `content/`), `scripts/build.mjs` is the build, `test/` holds the tests.
