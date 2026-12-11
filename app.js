import { SYSTEM_PROMPT, parseReply, freeCell, buildOfflinePrompt, splitSpeech, splitParagraphs, speechEnd, SPEECH_TAIL, withFiles, retryDelay } from './logic.js';

const MODEL = 'gemini-3.5-flash-lite';
const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';

const history = []; // {role: 'user' | 'model', text, raw}
const items = new Map(); // id -> element
const arrows = []; // {from, to, line, label}
const taken = new Set();
const columnBottom = [0, 0, 0]; // cards differ in height, so each column tracks where it ends

// --- board ---
function addItem(spec) {
  const id = String(spec.id ?? `auto${items.size}`);
  if (items.has(id)) return; // earlier elements are never overwritten
  const el = document.createElement('div');
  const shape = ['ellipse', 'diamond'].includes(spec.shape) ? spec.shape : '';
  el.className = `item ${spec.type === 'node' ? shape : spec.type}`;
  const body = document.createElement('span');
  if (spec.type === 'formula' && window.katex) {
    window.katex.render(String(spec.latex ?? ''), body, { throwOnError: false });
  } else if (spec.type === 'drawing') {
    body.append(String(spec.title ?? ''), sketch(Array.isArray(spec.shapes) ? spec.shapes : []));
  } else if (spec.type === 'quiz') {
    const options = Array.isArray(spec.options) ? spec.options : [];
    body.textContent = [`❓ ${spec.question ?? ''}`, ...options.map((o, i) => `${'ABCDEF'[i]}) ${o}`)].join('\n');
  } else if (spec.type === 'answer') {
    el.classList.add(spec.correct ? 'right' : 'wrong');
    body.textContent = `${spec.correct ? '✅' : '❌'} ${spec.text ?? ''}`;
  } else {
    body.textContent = String(spec.text ?? spec.latex ?? '');
  }
  el.append(body);
  const [col, row] = freeCell(taken, spec.col, spec.row);
  el.style.left = `${30 + col * 280}px`;
  makeDraggable(el);
  $('canvas').append(el);
  const top = Math.max(30 + row * 160, columnBottom[col]);
  el.style.top = `${top}px`;
  columnBottom[col] = top + el.offsetHeight + 40;
  items.set(id, el);
  return el;
}

// Draws the tutor's shapes one after another. Only numbers and text are taken from the reply.
function sketch(shapes) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 200 150');
  svg.setAttribute('class', 'sketch');
  const FIELDS = {
    line: ['line', 'x1', 'y1', 'x2', 'y2'],
    arrow: ['line', 'x1', 'y1', 'x2', 'y2'],
    circle: ['circle', 'cx', 'cy', 'r'],
    rect: ['rect', 'x', 'y', 'w', 'h'],
    polygon: ['polygon', 'points'],
    text: ['text', 'x', 'y'],
  };
  shapes.slice(0, 60).forEach((s, i) => {
    if (!Object.hasOwn(FIELDS, s?.kind)) return;
    const [tag, ...names] = FIELDS[s.kind];
    const el = document.createElementNS(SVG, tag);
    for (const n of names) el.setAttribute({ w: 'width', h: 'height' }[n] ?? n, String(s[n] ?? 0));
    if (tag === 'text') el.textContent = String(s.text ?? '');
    else el.setAttribute('pathLength', '1');
    if (s.kind === 'arrow') el.setAttribute('marker-end', 'url(#head)');
    el.style.animationDelay = `${i * 0.5}s`;
    svg.append(el);
  });
  return svg;
}

function addArrow(spec) {
  const from = items.get(String(spec.from));
  const to = items.get(String(spec.to));
  if (!from || !to || from === to) return;
  const line = document.createElementNS(SVG, 'line');
  line.setAttribute('marker-end', 'url(#head)');
  const label = document.createElementNS(SVG, 'text');
  label.setAttribute('text-anchor', 'middle');
  label.textContent = String(spec.label ?? '');
  $('arrows').append(line, label);
  arrows.push({ from, to, line, label });
}

// Point where the segment from the centre of `el` towards (x, y) leaves its box.
function edge(el, x, y) {
  const cx = el.offsetLeft + el.offsetWidth / 2;
  const cy = el.offsetTop + el.offsetHeight / 2;
  const t = Math.min(1, 1 / Math.max(Math.abs(x - cx) / (el.offsetWidth / 2), Math.abs(y - cy) / (el.offsetHeight / 2)));
  return [cx + (x - cx) * t, cy + (y - cy) * t];
}

function redraw() {
  let w = 0;
  let h = 0;
  for (const el of items.values()) {
    w = Math.max(w, el.offsetLeft + el.offsetWidth + 40);
    h = Math.max(h, el.offsetTop + el.offsetHeight + 40);
  }
  $('canvas').style.width = `${w}px`;
  $('canvas').style.height = `${h}px`;
  for (const { from, to, line, label } of arrows) {
    const [x1, y1] = edge(from, to.offsetLeft + to.offsetWidth / 2, to.offsetTop + to.offsetHeight / 2);
    const [x2, y2] = edge(to, from.offsetLeft + from.offsetWidth / 2, from.offsetTop + from.offsetHeight / 2);
    Object.entries({ x1, y1, x2, y2 }).forEach(([k, v]) => line.setAttribute(k, v));
    label.setAttribute('x', (x1 + x2) / 2);
    label.setAttribute('y', (y1 + y2) / 2 - 4);
  }
}

function makeDraggable(el) {
  el.onpointerdown = (down) => {
    el.setPointerCapture(down.pointerId);
    const dx = down.clientX - el.offsetLeft;
    const dy = down.clientY - el.offsetTop;
    el.onpointermove = (move) => {
      el.style.left = `${Math.max(0, move.clientX - dx)}px`;
      el.style.top = `${Math.max(0, move.clientY - dy)}px`;
      redraw();
    };
    el.onpointerup = el.onpointercancel = () => (el.onpointermove = null);
  };
}

$('board').ondblclick = (e) => {
  if (e.target.closest('.item')) return;
  const text = prompt('Nota:');
  if (!text) return;
  const box = $('canvas').getBoundingClientRect();
  const el = addItem({ type: 'text', id: `nota${items.size}`, text });
  el.style.left = `${e.clientX - box.left}px`;
  el.style.top = `${e.clientY - box.top}px`;
  redraw();
};

function addToBoard(elements) {
  let last;
  elements.filter((e) => e.type !== 'arrow').forEach((e) => (last = addItem(e) ?? last));
  elements.filter((e) => e.type === 'arrow').forEach(addArrow);
  redraw();
  last?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// --- chat ---
function show(role, text) {
  const el = document.createElement('div');
  el.className = `msg ${role}`;
  el.textContent = text;
  $('chat').append(el);
  $('chat').scrollTop = $('chat').scrollHeight;
  return el;
}

// --- image attachment ---
let image = null; // JPEG data URL waiting to be sent

function setImage(url) {
  image = url;
  $('thumb').src = url ?? '';
  $('preview').hidden = !url;
}

// Shrinks the picture so requests stay small, and converts any format to JPEG.
async function attach(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // transparent areas would turn black in JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    setImage(canvas.toDataURL('image/jpeg', 0.85));
  } catch {
    show('error', 'Non riesco a leggere questa immagine.');
  }
}

$('attach').onclick = () => $('file').click();
$('file').onchange = () => {
  if ($('file').files[0]) attach($('file').files[0]);
  $('file').value = '';
};
$('remove').onclick = () => setImage(null);
document.addEventListener('paste', (e) => {
  const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (!file) return;
  e.preventDefault();
  attach(file);
});

// --- text files ---
let docs = []; // {name, text} waiting to be sent
// shortcut: fixed size limit, split the files into several requests if bigger notes are needed.
const MAX_DOC_CHARS = 300000;

function setDocs(list) {
  docs = list;
  $('docnames').textContent = list.map((d) => `📄 ${d.name}`).join('\n');
  $('docs').hidden = !list.length;
}

$('attachdocs').onclick = () => $('docfile').click();
$('docfile').onchange = async () => {
  const files = [...$('docfile').files];
  $('docfile').value = '';
  try {
    const added = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
    const all = [...docs.filter((d) => !added.some((a) => a.name === d.name)), ...added];
    if (all.reduce((n, d) => n + d.text.length, 0) > MAX_DOC_CHARS) {
      show('error', 'Troppo testo tutto insieme: scegli meno file.');
      return;
    }
    setDocs(all);
  } catch {
    show('error', 'Non riesco a leggere questi file.');
  }
};
$('cleardocs').onclick = () => setDocs([]);

function showQuestion(text, picture) {
  const el = show('user', text);
  if (!picture) return;
  const img = document.createElement('img');
  img.src = picture;
  img.alt = 'Immagine inviata';
  el.append(img);
}

let replayLast = () => {}; // rereads the last paragraph of the latest tutor answer

function readFrom(paragraphs, i, onPart) {
  $('voice').checked = true;
  drawRest();
  speak(paragraphs.slice(i), (part) => onPart(i + part));
}

function showReply(paragraphs, onPart) {
  const el = document.createElement('div');
  el.className = 'msg model';
  paragraphs.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'para';
    b.title = 'Leggi da qui';
    b.textContent = p;
    b.onclick = () => readFrom(paragraphs, i, onPart);
    el.append(b);
  });
  replayLast = () => readFrom(paragraphs, paragraphs.length - 1, onPart);
  $('replay').disabled = false;
  $('chat').append(el);
  $('chat').scrollTop = $('chat').scrollHeight;
  return [...el.children];
}

$('replay').onclick = () => replayLast();

const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const player = new Audio();
let speechId = 0; // bumped on every stop, so a late TTS reply is dropped

let paused = false;

function setPaused(value) {
  paused = value;
  $('pause').textContent = paused ? '▶ Riprendi' : '⏸ Pausa';
}

// Marks what is being read: the paragraph in the chat and its cards on the board.
function highlight(elements) {
  document.querySelectorAll('.speaking').forEach((el) => el.classList.remove('speaking'));
  elements.forEach((el) => el.classList.add('speaking'));
  elements.find((el) => el.classList.contains('item'))?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function stopSpeaking() {
  highlight([]);
  speechId++;
  player.pause();
  player.onended?.(); // releases a loop waiting for the current piece
  window.speechSynthesis?.cancel();
  window.speechSynthesis?.resume(); // cancel() alone leaves the synthesizer paused
  setPaused(false);
}

$('pause').onclick = () => {
  setPaused(!paused);
  if (paused) {
    player.pause();
    window.speechSynthesis?.pause();
  } else {
    if (player.src && !player.ended) player.play().catch(() => {});
    window.speechSynthesis?.resume();
  }
};

// onPart(i) runs when paragraph i starts being read.
async function speak(paragraphs, onPart = () => {}) {
  stopSpeaking();
  const all = () => onPart(Infinity);
  if (!$('voice').checked) return all();
  const [engine, name] = $('voicename').value.split(':');
  if (engine === 'vs' || (engine === 'gemini' && $('key').value.trim())) {
    const id = speechId;
    // VoiceStudio speaks sentence by sentence; Gemini gets a paragraph at a time to spare its request quota.
    const chunks = paragraphs.flatMap((p, part) => (engine === 'vs' ? splitSpeech(p) : [p]).map((text) => ({ text, part })));
    const synth = async ({ text: chunk }) =>
      engine === 'vs' ? voiceStudioSpeech(chunk, name) : `data:audio/wav;base64,${await geminiSpeech(chunk, name)}`;
    let i = 0;
    try {
      let next = synth(chunks[0]);
      for (; i < chunks.length; i++) {
        const src = await next;
        if (id !== speechId) return;
        if (i + 1 < chunks.length) {
          next = synth(chunks[i + 1]); // prepared while the current piece plays
          next.catch(() => {}); // the error surfaces at the await above
        }
        player.src = src;
        onPart(chunks[i].part);
        const finished = new Promise((resolve) => (player.onended = resolve));
        // AbortError only means Pause was pressed while the audio was starting.
        if (!paused) await player.play().catch((err) => { if (err.name !== 'AbortError') throw err; });
        await finished;
        if (id !== speechId) return;
      }
      return all();
    } catch (err) {
      if (id !== speechId) return;
      show('error', `Voce non disponibile, uso quella del browser. ${err.message}`);
      const from = chunks[i]?.part ?? 0;
      return browserSpeak(paragraphs.slice(from), (part) => onPart(from + part));
    }
  }
  browserSpeak(paragraphs, onPart);
}

async function geminiSpeech(text, voice) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': $('key').value.trim() },
    body: JSON.stringify({
      model: TTS_MODEL,
      input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice }] },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${data.error?.message ?? res.statusText}`);
  const audio = data.steps?.flatMap((s) => s.content ?? []).find((c) => c.type === 'audio');
  if (!audio) throw new Error('Nessun audio nella risposta.');
  return audio.data;
}

async function voiceStudioSpeech(text, voice) {
  const res = await fetch('/vs/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'omnivoice', input: text.slice(0, 4096 - SPEECH_TAIL.length) + SPEECH_TAIL, voice, language: 'it', response_format: 'wav', num_step: 12 }),
  });
  if (!res.ok) throw new Error(`VoiceStudio ${res.status}: è aperto?`);
  return URL.createObjectURL(trimWav(await res.arrayBuffer()));
}

// Removes the extra word from a 16-bit mono WAV.
function trimWav(buffer) {
  const view = new DataView(buffer);
  let at = 12; // first chunk after the RIFF header
  while (at + 8 < buffer.byteLength && view.getUint32(at) !== 0x64617461) at += 8 + view.getUint32(at + 4, true); // 'data'
  const start = at + 8;
  if (start >= buffer.byteLength) return new Blob([buffer], { type: 'audio/wav' });
  const samples = new Int16Array(buffer.slice(start, start + ((buffer.byteLength - start) & ~1)));
  const bytes = speechEnd(samples, view.getUint32(24, true)) * 2;
  view.setUint32(4, start + bytes - 8, true);
  view.setUint32(at + 4, bytes, true);
  return new Blob([buffer.slice(0, start + bytes)], { type: 'audio/wav' });
}

let studioVoices = []; // stays empty when VoiceStudio is not running
async function loadStudioVoices() {
  const res = await fetch('/vs/voices');
  if (res.status !== 200) return;
  const data = await res.json();
  const list = Array.isArray(data) ? data : (data.voices ?? data.data ?? []);
  // OpenAI aliases all sound like the default voice, so they are left out.
  studioVoices = [{ id: 'default', name: 'predefinita' }, ...list.filter((v) => v.type !== 'openai_alias').map((v) => (typeof v === 'string' ? { id: v, name: v } : { id: v.id ?? v.voice_id, name: v.name ?? v.id ?? v.voice_id })).filter((v) => v.id && v.id !== 'default')];
  loadVoices();
}

function browserSpeak(paragraphs, onPart) {
  if (!window.speechSynthesis) return onPart(Infinity);
  paragraphs.forEach((text, i) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'it-IT';
    u.voice = speechSynthesis.getVoices().find((v) => v.name === $('voicename').value) ?? null;
    u.onstart = () => onPart(i);
    if (i === paragraphs.length - 1) u.onend = () => highlight([]);
    speechSynthesis.speak(u);
  });
}

// Neural voices ("Natural" in Edge, "Google" in Chrome) sound far better than the Windows ones, so list them first.
function loadVoices() {
  const rank = (v) => (/natural/i.test(v.name) ? 0 : /google/i.test(v.name) ? 1 : 2);
  const voices = (window.speechSynthesis?.getVoices() ?? []).filter((v) => v.lang.startsWith('it')).sort((a, b) => rank(a) - rank(b));
  const gemini = ['Kore', 'Puck', 'Aoede', 'Charon'].map((n) => new Option(`Gemini ${n} (naturale)`, `gemini:${n}`));
  const studio = studioVoices.map((v) => new Option(`VoiceStudio ${v.name}`, `vs:${v.id}`));
  $('voicename').replaceChildren(...studio, ...gemini, ...voices.map((v) => new Option(v.name, v.name)));
  const saved = localStorage.getItem('voiceName');
  if ([...$('voicename').options].some((o) => o.value === saved)) $('voicename').value = saved;
}
loadVoices();
loadStudioVoices().catch((err) => show('error', `VoiceStudio: ${err.message}`));
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = loadVoices;
$('voicename').onchange = () => {
  localStorage.setItem('voiceName', $('voicename').value);
  drawRest();
  speak(['Ciao, questa è la mia voce.']);
};

let drawRest = () => {}; // draws whatever the current explanation has not reached yet

function handleReply(raw) {
  const reply = parseReply(raw);
  history.push({ role: 'model', text: reply.speech, raw });
  drawRest();
  const { steps } = reply;
  let drawn = 0;
  const drawUpTo = (part) => {
    while (drawn <= part && drawn < steps.length) addToBoard(steps[drawn++].board_elements);
  };
  drawRest = () => drawUpTo(Infinity);
  const paragraphs = steps.length > 1 ? steps.map((s) => s.speech) : splitParagraphs(reply.speech);
  let buttons = [];
  const onPart = (part) => {
    drawUpTo(part);
    // Infinity means the reading is over.
    const cards = (steps[part]?.board_elements ?? []).filter((e) => e.type !== 'arrow').map((e) => items.get(String(e.id)));
    highlight([buttons[part], ...cards].filter(Boolean));
  };
  buttons = showReply(paragraphs, onPart);
  speak(paragraphs, onPart);
}

async function askGemini(question, picture) {
  const contents = [...history, { role: 'user', text: question, image: picture }].map((m) => ({
    role: m.role,
    parts: [
      { text: m.raw ?? m.text },
      ...(m.image ? [{ inlineData: { mimeType: 'image/jpeg', data: m.image.split(',')[1] } }] : []),
    ],
  }));
  const request = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': $('key').value.trim() },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      generationConfig: { responseMimeType: 'application/json' },
    }),
  };
  let res;
  let data;
  for (const wait of [2000, 5000, 10000, 0]) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, request);
    data = await res.json().catch(() => ({}));
    const delay = retryDelay(res.status, data.error?.message, wait);
    if (!wait || !delay) break;
    if (res.status === 429) show('model', `Limite gratuito di Gemini raggiunto: riprovo da solo tra ${delay / 1000} secondi.`);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${data.error?.message ?? res.statusText}`);
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
}

$('form').onsubmit = async (e) => {
  e.preventDefault();
  const picture = image;
  const files = docs;
  const question = $('input').value.trim() || (files.length ? 'Spiegami tutto quello che c’è in questi file.' : picture ? 'Spiegami questa immagine.' : '');
  if (!question || $('send').disabled) return;
  const message = withFiles(question, files); // what the AI reads
  const shown = [question, ...files.map((f) => `📄 ${f.name}`)].join('\n'); // what the chat shows

  if ($('offline').checked) {
    const prompt = buildOfflinePrompt(history, [...items.keys()], message);
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      show('error', 'Copia negli appunti non riuscita.');
      return;
    }
    history.push({ role: 'user', text: message });
    showQuestion(shown, picture);
    show('model', `Prompt copiato. Incollalo in una chat AI${picture ? ', allega lì anche l’immagine' : ''}, poi incolla qui sotto la risposta.`);
    setImage(null);
    setDocs([]);
    $('input').value = '';
    return;
  }

  if (!$('key').value.trim()) {
    $('settings').open = true;
    show('error', 'Inserisci la API key di Gemini oppure attiva la modalità offline.');
    return;
  }

  showQuestion(shown, picture);
  $('input').value = '';
  setImage(null);
  setDocs([]);
  $('send').disabled = true;
  try {
    const raw = await askGemini(message, picture);
    history.push({ role: 'user', text: message, image: picture });
    handleReply(raw);
  } catch (err) {
    show('error', err.message);
    $('input').value = question;
    setImage(picture);
    setDocs(files);
  } finally {
    $('send').disabled = false;
  }
};

$('input').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('form').requestSubmit();
  }
};

$('apply').onclick = () => {
  try {
    handleReply($('paste').value);
    $('paste').value = '';
  } catch (err) {
    show('error', `Risposta non valida: ${err.message}`);
  }
};

// --- settings ---
$('key').value = localStorage.getItem('geminiKey') ?? '';
$('key').oninput = () => localStorage.setItem('geminiKey', $('key').value.trim());
$('offline').checked = localStorage.getItem('offline') === '1';
$('offlinebox').hidden = !$('offline').checked;
$('offline').onchange = () => {
  localStorage.setItem('offline', $('offline').checked ? '1' : '0');
  $('offlinebox').hidden = !$('offline').checked;
};
function setDark(on) {
  $('dark').checked = on;
  document.documentElement.classList.toggle('dark', on);
}
setDark(localStorage.getItem('dark') === '1');
$('dark').onchange = () => {
  localStorage.setItem('dark', $('dark').checked ? '1' : '0');
  setDark($('dark').checked);
};
$('voice').onchange = () => {
  if ($('voice').checked) return;
  stopSpeaking();
  drawRest();
};

// --- microphone ---
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!Recognition) {
  $('mic').disabled = true;
  $('mic').title = 'Riconoscimento vocale non supportato: usa Chrome o Edge.';
} else {
  const rec = new Recognition();
  rec.lang = 'it-IT';
  let listening = false;
  rec.onstart = () => { listening = true; $('mic').setAttribute('aria-pressed', 'true'); };
  rec.onend = () => { listening = false; $('mic').setAttribute('aria-pressed', 'false'); };
  rec.onerror = (e) => show('error', `Microfono: ${e.error}`);
  rec.onresult = (e) => {
    $('input').value = e.results[0][0].transcript;
    $('form').requestSubmit();
  };
  $('mic').onclick = () => {
    if (listening) return rec.stop();
    stopSpeaking();
    rec.start();
  };
}
