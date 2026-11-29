/* Zotero Flashcards: study logic (no DOM, no Zotero; unit-testable) */
var FlashcardsStudy = (function () {
	const SHORT_ANSWER_MAX = 60;

	function normalize(s) {
		return String(s || "")
			.normalize("NFD")
			.replace(/[̀-ͯ]/g, "")
			.toLowerCase()
			.replace(/[^\p{L}\p{N}\s]/gu, " ")
			.replace(/\s+/g, " ")
			.trim();
	}

	function levenshtein(a, b) {
		if (a === b) return 0;
		if (!a.length) return b.length;
		if (!b.length) return a.length;
		let prev = new Array(b.length + 1);
		for (let j = 0; j <= b.length; j++) prev[j] = j;
		for (let i = 1; i <= a.length; i++) {
			let cur = [i];
			for (let j = 1; j <= b.length; j++) {
				cur[j] = Math.min(
					prev[j] + 1,
					cur[j - 1] + 1,
					prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
				);
			}
			prev = cur;
		}
		return prev[b.length];
	}

	function allowedTypos(len) {
		if (len <= 4) return 0;
		if (len <= 10) return 1;
		return 2;
	}

	/**
	 * @return {{correct: boolean, exact: boolean}}
	 */
	function checkAnswer(input, expected) {
		let raw = String(input || "").trim();
		if (!raw) return { correct: false, exact: false };
		if (raw === String(expected || "").trim()) return { correct: true, exact: true };
		let a = normalize(raw);
		let b = normalize(expected);
		if (!a || !b) return { correct: false, exact: false };
		if (a === b) return { correct: true, exact: false };
		let d = levenshtein(a, b);
		return { correct: d <= allowedTypos(b.length), exact: false };
	}

	function rngFrom(seed) {
		let s = (seed >>> 0) || 1;
		return function () {
			s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 >>> 0;
			s ^= s + Math.imul(s ^ (s >>> 7), 61 | s) >>> 0;
			return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
		};
	}

	function shuffle(arr, rng = Math.random) {
		let a = arr.slice();
		for (let i = a.length - 1; i > 0; i--) {
			let j = Math.floor(rng() * (i + 1));
			[a[i], a[j]] = [a[j], a[i]];
		}
		return a;
	}

	function sides(card, answerSide) {
		return answerSide == "front"
			? { prompt: card.back, answer: card.front, promptLabel: "Back", answerLabel: "Front" }
			: { prompt: card.front, answer: card.back, promptLabel: "Front", answerLabel: "Back" };
	}

	function isShortAnswer(text) {
		let t = String(text || "").trim();
		return t.length > 0 && t.length <= SHORT_ANSWER_MAX && !t.includes("\n");
	}

	function distinctAnswers(cards, answerSide) {
		let seen = new Set();
		let out = [];
		for (let c of cards) {
			let a = sides(c, answerSide).answer;
			let n = normalize(a);
			if (!n || seen.has(n)) continue;
			seen.add(n);
			out.push({ card: c, text: a, norm: n });
		}
		return out;
	}

	function canMultipleChoice(cards, answerSide) {
		return distinctAnswers(cards, answerSide).length >= 2;
	}

	function makeMC(card, cards, answerSide, rng = Math.random) {
		let { prompt, answer, promptLabel, answerLabel } = sides(card, answerSide);
		let norm = normalize(answer);
		let others = distinctAnswers(cards.filter(c => c !== card), answerSide).filter(o => o.norm !== norm);
		let picks = shuffle(others, rng).slice(0, 3).map(o => ({ text: o.text, correct: false }));
		let options = shuffle([{ text: answer, correct: true }, ...picks], rng);
		return { type: "mc", card, prompt, answer, promptLabel, answerLabel, options };
	}

	function makeTF(card, cards, answerSide, rng = Math.random) {
		let { prompt, answer, promptLabel, answerLabel } = sides(card, answerSide);
		let norm = normalize(answer);
		let others = distinctAnswers(cards.filter(c => c !== card), answerSide).filter(o => o.norm !== norm);
		let truth = !others.length || rng() < 0.5;
		let shown = truth ? answer : others[Math.floor(rng() * others.length)].text;
		return { type: "tf", card, prompt, answer, promptLabel, answerLabel, shown, truth };
	}

	function makeWritten(card, answerSide) {
		let s = sides(card, answerSide);
		return Object.assign({ type: "written", card }, s);
	}

	function makeSelf(card, answerSide) {
		let s = sides(card, answerSide);
		return Object.assign({ type: "self", card }, s);
	}

	/**
	 * Pick the question type for a Learn question.
	 * New/missed cards get multiple choice first; once answered right, the
	 * learner has to produce the answer (typed if short, self-graded if long).
	 */
	function learnQuestion(card, cards, answerSide, streak, rng = Math.random) {
		let answer = sides(card, answerSide).answer;
		if (streak < 1 && canMultipleChoice(cards, answerSide)) {
			return makeMC(card, cards, answerSide, rng);
		}
		return isShortAnswer(answer) ? makeWritten(card, answerSide) : makeSelf(card, answerSide);
	}

	/**
	 * @param {Array} cards
	 * @param {Function} statusOf card -> {status, streak}
	 * @param {Number} size
	 */
	function learnRound(cards, statusOf, size = 7, rng = Math.random) {
		let pending = cards.filter(c => statusOf(c).status != "mastered");
		// Cards already in progress first, then new ones
		let learning = shuffle(pending.filter(c => statusOf(c).status == "learning"), rng);
		let fresh = pending.filter(c => statusOf(c).status != "learning");
		return learning.concat(fresh).slice(0, size);
	}

	function buildTest(cards, { count, types, answerSide }, rng = Math.random) {
		types = (types || []).filter(t => ["written", "mc", "tf"].includes(t));
		if (!types.length) types = ["mc"];
		let chosen = shuffle(cards, rng).slice(0, Math.max(1, Math.min(count || cards.length, cards.length)));
		let mcOK = canMultipleChoice(cards, answerSide);
		let questions = chosen.map((card, i) => {
			let type = types[i % types.length];
			let answer = sides(card, answerSide).answer;
			if (type == "written" && !isShortAnswer(answer)) {
				type = mcOK ? "mc" : "tf";
			}
			if (type == "mc" && !mcOK) type = isShortAnswer(answer) ? "written" : "tf";
			if (type == "written") return makeWritten(card, answerSide);
			if (type == "mc") return makeMC(card, cards, answerSide, rng);
			return makeTF(card, cards, answerSide, rng);
		});
		// Group by type like a printed test: written, multiple choice, true/false
		let order = { written: 0, mc: 1, tf: 2 };
		questions.sort((a, b) => order[a.type] - order[b.type]);
		return questions;
	}

	/** Status after an answer: two right in a row = mastered. */
	function nextProgress(prev, correct) {
		prev = prev || {};
		let streak = correct ? (prev.streak || 0) + 1 : 0;
		return {
			streak,
			correct: (prev.correct || 0) + (correct ? 1 : 0),
			wrong: (prev.wrong || 0) + (correct ? 0 : 1),
			status: correct && streak >= 2 ? "mastered" : (correct && prev.status == "mastered" ? "mastered" : "learning")
		};
	}

	return {
		SHORT_ANSWER_MAX,
		normalize,
		levenshtein,
		checkAnswer,
		rngFrom,
		shuffle,
		sides,
		isShortAnswer,
		canMultipleChoice,
		makeMC,
		makeTF,
		makeWritten,
		makeSelf,
		learnQuestion,
		learnRound,
		buildTest,
		nextProgress
	};
})();

if (typeof module != "undefined") {
	module.exports = FlashcardsStudy;
}
