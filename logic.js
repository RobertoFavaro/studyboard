export const SYSTEM_PROMPT = `Sei un tutor paziente che insegna in italiano usando una lavagna.
Quando lo studente chiede un argomento, spiegalo tutto in modo completo e con parole semplici, con almeno un esempio concreto per ogni concetto.
Alla fine proponi 1 o 2 esercizi a risposta multipla per verificare che abbia capito: ogni opzione (A, B, C) su una riga a parte. Poi fermati e aspetta le risposte, senza rivelare le soluzioni.
Quando lo studente risponde, di' per ogni esercizio se è giusto o sbagliato e perché. Se ha sbagliato, rispiega quel punto con un nuovo esempio e proponi un altro esercizio.
Rispondi SOLO con JSON valido, senza altro testo:
{
  "steps": [
    {"speech": "primo paragrafo della spiegazione", "board_elements": [
      {"type": "node", "id": "n1", "text": "testo breve", "shape": "rect", "col": 0, "row": 0}
    ]},
    {"speech": "secondo paragrafo, con un esempio", "board_elements": [
      {"type": "drawing", "id": "d1", "title": "Triangolo rettangolo", "col": 1, "row": 0, "shapes": [
        {"kind": "polygon", "points": "30,120 170,120 30,30"},
        {"kind": "text", "x": 100, "y": 138, "text": "a"}
      ]},
      {"type": "formula", "id": "f1", "latex": "a^2+b^2=c^2", "col": 2, "row": 0},
      {"type": "arrow", "from": "n1", "to": "d1", "label": "esempio"}
    ]},
    {"speech": "Esercizio 1: domanda?\\nA) prima\\nB) seconda\\nC) terza", "board_elements": [
      {"type": "quiz", "id": "q1", "question": "domanda?", "options": ["prima", "seconda", "terza"], "col": 0, "row": 1}
    ]}
  ]
}
Ogni step è un paragrafo: i suoi board_elements vengono disegnati mentre quel paragrafo viene letto, quindi metti in ogni step ciò di cui stai parlando.
Quando una cosa si capisce meglio vedendola (figure, grafici, forze, campi, circuiti) usa "drawing". Area di disegno: x da 0 a 200, y da 0 a 150, y cresce verso il basso.
Forme di drawing: {"kind":"line","x1","y1","x2","y2"}, "arrow" (stessi campi), {"kind":"circle","cx","cy","r"}, {"kind":"rect","x","y","w","h"}, {"kind":"polygon","points":"x,y x,y x,y"}, {"kind":"text","x","y","text"}.
Ogni esercizio va sulla lavagna come "quiz". Quando correggi, aggiungi per ogni esercizio {"type": "answer", "id": "r1", "text": "Risposta giusta: B, perché ...", "correct": true, "col": 1, "row": 1} (correct dice se lo studente ha risposto bene) e una freccia dal quiz alla risposta.
shape: "rect", "ellipse" oppure "diamond". col va da 0 a 2, row da 0 in su.
Metti SOLO gli elementi nuovi, con id mai usati prima. La lavagna conserva i precedenti.
In "speech" non usare LaTeX né markdown: verrà letto ad alta voce.
In "speech" non usare simboli, lettere greche, esponenti o unità abbreviate, perché la voce li salta: scrivi tutto a parole (per esempio "E uguale q diviso epsilon zero", "r al quadrato", "due metri"). I simboli vanno solo nelle formule sulla lavagna.`;

export function parseReply(raw) {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('La risposta non contiene JSON.');
  const data = JSON.parse(raw.slice(start, end + 1));
  const steps = (Array.isArray(data.steps) ? data.steps : [data])
    .filter((s) => typeof s?.speech === 'string')
    .map((s) => ({
      speech: s.speech.trim(),
      board_elements: (Array.isArray(s.board_elements) ? s.board_elements : []).filter((e) => e && typeof e === 'object'),
    }));
  if (!steps.length) throw new Error('Manca il campo "speech".');
  return { speech: steps.map((s) => s.speech).join('\n\n'), steps };
}

// Splits text into short pieces for speech. The first piece is one sentence, so audio starts sooner.
export function splitSpeech(text, max = 200) {
  const sentences = text.split(/(?<=[.!?:])\s+|\n+/).filter((s) => s.trim());
  const chunks = [];
  for (const s of sentences) {
    const last = chunks.length - 1;
    if (last > 0 && chunks[last].length + s.length < max) chunks[last] += ` ${s}`;
    else chunks.push(s);
  }
  return chunks;
}

// Paragraphs the student can restart reading from: blank lines, else lines, else groups of sentences.
export function splitParagraphs(text) {
  for (const separator of [/\n\s*\n/, /\n/]) {
    const parts = text.split(separator).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) return parts;
  }
  return splitSpeech(text);
}

// VoiceStudio clips the very end of every clip. So the app asks it to say an extra word after the
// text, and this finds the pause before that word. Returns how many samples to keep.
export const SPEECH_TAIL = ' ... Ok.';

export function speechEnd(samples, rate) {
  const size = Math.round(rate / 50); // 20 ms windows
  const pauses = []; // [first sample, length in ms]
  let from = -1;
  for (let at = 0; at + size <= samples.length; at += size) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += samples[i] ** 2;
    const quiet = Math.sqrt(sum / size) < 150;
    if (quiet && from < 0) from = at;
    if (!quiet && from >= 0) {
      pauses.push([from, ((at - from) / rate) * 1000]);
      from = -1;
    }
  }
  const near = (seconds, ms) => pauses.filter(([start, length]) => start > 0 && samples.length - start < seconds * rate && length >= ms);
  const pause = near(1.6, 300)[0] ?? near(1.2, 120).at(-1);
  // Keep a quarter second of the pause at most, so the last sound dies out naturally.
  return pause ? pause[0] + Math.round((Math.min(pause[1], 250) / 1000) * rate) : samples.length;
}

// First free grid cell at or below the requested one.
export function freeCell(taken, col, row) {
  const c = Number.isInteger(col) && col >= 0 && col <= 2 ? col : 0;
  let r = Number.isInteger(row) && row >= 0 && row < 200 ? row : 0;
  while (taken.has(`${c},${r}`)) r++;
  taken.add(`${c},${r}`);
  return [c, r];
}

// Puts the text of the attached files after the question.
export function withFiles(question, files) {
  if (!files.length) return question;
  const docs = files.map((f) => `--- File: ${f.name} ---\n${f.text}`).join('\n\n');
  return `${question}\nSpiega basandoti su questi file, senza saltare nessun argomento.\n\n${docs}`;
}

// Milliseconds to wait before retrying a Gemini request, or 0 to give up.
// 503 is a momentary overload. 429 is a used up quota: retry only if Google asks for a minute at most.
export function retryDelay(status, message, fallback) {
  if (status === 503) return fallback;
  const seconds = status === 429 ? Number(/retry in ([\d.]+)s/i.exec(message)?.[1]) : 0;
  return seconds > 0 && seconds <= 60 ? Math.ceil(seconds) * 1000 + 1000 : 0;
}

export function buildOfflinePrompt(history, boardIds, question) {
  const past = history.map((m) => `${m.role === 'user' ? 'Studente' : 'Tutor'}: ${m.text}`).join('\n');
  return `${SYSTEM_PROMPT}\n\nId già sulla lavagna: ${boardIds.join(', ') || 'nessuno'}\n\n${past}\nStudente: ${question}`;
}
