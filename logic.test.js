import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReply, freeCell, buildOfflinePrompt, splitSpeech, splitParagraphs } from './logic.js';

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
