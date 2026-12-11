import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReply, freeCell, buildOfflinePrompt, splitSpeech, splitParagraphs, speechEnd, withFiles, retryDelay } from './logic.js';

test('parseReply accepts fenced JSON', () => {
  const r = parseReply('```json\n{"speech":"ciao","board_elements":[{"type":"node"},null]}\n```');
  assert.equal(r.speech, 'ciao');
  assert.equal(r.steps[0].board_elements.length, 1);
});

test('parseReply rejects bad input', () => {
  assert.throws(() => parseReply('niente'));
  assert.throws(() => parseReply('{"board_elements":[]}'));
});

test('freeCell never overlaps', () => {
  const taken = new Set();
  assert.deepEqual(freeCell(taken, 1, 0), [1, 0]);
  assert.deepEqual(freeCell(taken, 1, 0), [1, 1]);
  assert.deepEqual(freeCell(taken, 99, -1), [0, 0]);
});

test('offline prompt includes question and ids', () => {
  const p = buildOfflinePrompt([], ['n1'], 'Pitagora?');
  assert.match(p, /n1/);
  assert.match(p, /Studente: Pitagora\?/);
});

test('splitSpeech keeps all text and starts with one sentence', () => {
  const text = 'Uno. Due! Tre?\nA) quattro';
  const chunks = splitSpeech(text);
  assert.equal(chunks[0], 'Uno.');
  assert.equal(chunks.join(' '), 'Uno. Due! Tre? A) quattro');
});

test('splitParagraphs prefers blank lines', () => {
  assert.deepEqual(splitParagraphs('Uno.\n\nA) x\nB) y'), ['Uno.', 'A) x\nB) y']);
  assert.deepEqual(splitParagraphs('Uno\nDue'), ['Uno', 'Due']);
});

test('parseReply keeps drawings with their paragraph', () => {
  const r = parseReply('{"steps":[{"speech":"Uno"},{"speech":"Due","board_elements":[{"type":"quiz"}]}]}');
  assert.equal(r.speech, 'Uno\n\nDue');
  assert.equal(r.steps[1].board_elements[0].type, 'quiz');
});

test('speechEnd cuts at the pause before the extra word', () => {
  const rate = 1000;
  const audio = [...Array(2000).fill(5000), ...Array(400).fill(0), ...Array(300).fill(5000), ...Array(60).fill(0)];
  assert.equal(speechEnd(audio, rate), 2250);
  assert.equal(speechEnd(Array(2000).fill(5000), rate), 2000);
});

test('withFiles includes every file after the question', () => {
  assert.equal(withFiles('Ciao', []), 'Ciao');
  const p = withFiles('Spiega', [{ name: 'a.md', text: 'alfa' }, { name: 'b.md', text: 'beta' }]);
  assert.match(p, /^Spiega\n[\s\S]*a\.md ---\nalfa[\s\S]*b\.md ---\nbeta$/);
});

test('retryDelay waits as long as Gemini asks', () => {
  assert.equal(retryDelay(429, 'Please retry in 33.498480869s.', 2000), 35000);
  assert.equal(retryDelay(429, 'Please retry in 3600s.', 2000), 0);
  assert.equal(retryDelay(429, undefined, 2000), 0);
  assert.equal(retryDelay(503, '', 2000), 2000);
  assert.equal(retryDelay(200, '', 2000), 0);
});
