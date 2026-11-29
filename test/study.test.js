const S = require('../src/content/study.js');
const assert = require('assert');
let t = 0; const ok = (name, fn) => { fn(); t++; };
ok('exact', () => assert.deepStrictEqual(S.checkAnswer('NIJZ', 'NIJZ'), { correct: true, exact: true }));
ok('case/diacritics', () => assert.strictEqual(S.checkAnswer('bismarckov model', 'Bismarckov model').correct, true));
ok('diacritics', () => assert.strictEqual(S.checkAnswer('Dusevno zdravje', 'Duševno zdravje').correct, true));
ok('typo', () => assert.strictEqual(S.checkAnswer('Bismarkov model', 'Bismarckov model').correct, true));
ok('wrong', () => assert.strictEqual(S.checkAnswer('Beveridgeev model', 'Bismarckov model').correct, false));
ok('short no typo', () => assert.strictEqual(S.checkAnswer('ZZZRS', 'ZZZS').correct, false));
ok('empty', () => assert.strictEqual(S.checkAnswer('', 'x').correct, false));
const cards = [
  { id: 'a', front: 'ZZZS', back: 'Zavod za zdravstveno zavarovanje Slovenije' },
  { id: 'b', front: 'NIJZ', back: 'Nacionalni inštitut za javno zdravje' },
  { id: 'c', front: 'Bismarckov model', back: 'Prispevki' },
  { id: 'd', front: 'Beveridgeev model', back: 'Davki' },
  { id: 'e', front: 'Ravni', back: 'Primarna, sekundarna, terciarna' },
];
const rng = S.rngFrom(42);
ok('mc', () => { const q = S.makeMC(cards[0], cards, 'back', rng); assert.strictEqual(q.options.length, 4); assert.strictEqual(q.options.filter(o => o.correct).length, 1); assert.strictEqual(q.options.find(o=>o.correct).text, cards[0].back); });
ok('mc 2 cards', () => { const q = S.makeMC(cards[0], cards.slice(0,2), 'front', rng); assert.strictEqual(q.options.length, 2); });
ok('tf', () => { for (let i=0;i<20;i++){ const q = S.makeTF(cards[1], cards, 'back', rng); assert.strictEqual(q.truth, q.shown === q.answer);} });
ok('tf single', () => { const q = S.makeTF(cards[1], [cards[1]], 'back', rng); assert.strictEqual(q.truth, true); });
ok('test build', () => { const qs = S.buildTest(cards, { count: 5, types: ['written','mc','tf'], answerSide: 'front' }, rng); assert.strictEqual(qs.length, 5); assert.ok(qs.every(q => ['written','mc','tf'].includes(q.type))); });
ok('test long answers no written', () => { const long = cards.map(c => ({...c, back: c.back + ' '.repeat(1) + 'x'.repeat(70)})); const qs = S.buildTest(long, { count: 5, types: ['written'], answerSide: 'back' }, rng); assert.ok(qs.every(q => q.type !== 'written')); });
ok('learn round', () => { const st = { a: {status:'mastered'}, b: {status:'learning'} }; const r = S.learnRound(cards, c => st[c.id] || {}, 3, rng); assert.strictEqual(r[0].id, 'b'); assert.ok(!r.find(c=>c.id==='a')); assert.strictEqual(r.length, 3); });
ok('learn question types', () => { assert.strictEqual(S.learnQuestion(cards[0], cards, 'front', 0, rng).type, 'mc'); assert.strictEqual(S.learnQuestion(cards[0], cards, 'front', 1, rng).type, 'written'); assert.strictEqual(S.learnQuestion({id:'z',front:'x',back:'y'.repeat(80)}, cards, 'back', 1, rng).type, 'self'); });
ok('progress', () => { let p = S.nextProgress(null, true); assert.strictEqual(p.status, 'learning'); p = S.nextProgress(p, true); assert.strictEqual(p.status, 'mastered'); p = S.nextProgress(p, false); assert.strictEqual(p.status, 'learning'); assert.strictEqual(p.streak, 0); });
console.log('study tests passed:', t);
