// ---------------------------------------------------------------------------
//  app.js - interfaz de la aplicacion web del organo aeolus.
//
//  Esto es solo la UI: los controles, el teclado en pantalla y la conexion
//  Web MIDI. Todo el audio lo lleva el componente aeolus-wasm, que corre el
//  motor en el hilo de audio; aqui nunca se toca el worklet directamente.
//
//  Copyright (C) 2026 aeolus-core contributors
//  Licensed under GPL-3.0
// ---------------------------------------------------------------------------

import { AeolusEngine } from './aeolus/index.js';

// Lo sustituye scripts/build.sh al empaquetar dist/. El componente lo anade
// como ?v= al processor y al .wasm: sin eso un navegador empareja tan tranquilo
// un processor cacheado con un app.js nuevo, y el desajuste aparece como
// funciones del motor que faltan, no como un error.
const BUILD_ID = '__BUILD_ID__';

const state = {
  audio: null,
  engine: null,
  spec: null,
  midi: null,
  midiInput: null,
  // Which division computer-keyboard and on-screen notes go to. MIDI hardware
  // is routed by the engine itself, using each division's channel mask.
  activeDivision: 0,
  // event.code -> { note, division } for keys held on the computer keyboard
  heldNotes: new Map(),
  // division index -> { board, keysByNote, lo, hi }
  keyboards: new Map(),
};

// Familias de registro que declara el motor (AeolusStopType en la API C).
const STOP_TYPE_REED = 3;

const el = (id) => document.getElementById(id);
const log = (msg) => {
  const box = el('log');
  box.textContent = msg;
};

// --- audio graph -----------------------------------------------------------

async function start() {
  if (state.audio) return;

  el('start').disabled = true;
  log('Cargando el motor...');

  // 'interactive' pide al navegador el buffer mas pequeno que quiera darnos.
  state.audio = new AudioContext({ latencyHint: 'interactive' });

  try {
    // Resuelve cuando el motor esta listo: son unos segundos, porque genera
    // la onda de cada tubo.
    log('Generando las ondas de los tubos (unos segundos)...');

    state.engine = await AeolusEngine.create(state.audio, {
      baseUrl: './aeolus/',
      version: BUILD_ID,
      volume: parseFloat(el('volume').value),
      reverbWet: parseFloat(el('wet').value),
      reverbIR: 0,
    });
  } catch (err) {
    log('Error del motor: ' + (err && err.message ? err.message : err));
    el('start').disabled = false;
    return;
  }

  state.engine.connect(state.audio.destination);
  state.engine.addEventListener('voices', (e) => {
    el('voices').textContent = String(e.detail);
  });
  state.engine.addEventListener('error', (e) => {
    log('Error del motor: ' + e.detail);
  });

  await state.audio.resume();

  state.spec = state.engine.spec;

  // Cada division escucha en omni de fabrica, asi que una nota haria sonar el
  // organo entero y los teclados no serian independientes.
  state.engine.assignChannelsPerDivision();

  buildStopControls();
  buildIRList();
  reportLatency();
  initMidi();

  const stops = state.spec.divisions.reduce((n, d) => n + d.stops.length, 0);
  log(`${state.spec.version} listo - ${state.spec.divisions.length} divisiones, ${stops} registros`);
}

function reportLatency() {
  const ctx = state.audio;
  // baseLatency is the AudioContext's own buffering; outputLatency adds what
  // the OS/device costs on top, and is not available everywhere.
  const base = (ctx.baseLatency || 0) * 1000;
  const output = (ctx.outputLatency || 0) * 1000;
  el('latency').textContent = output
    ? `${base.toFixed(1)} ms buffer + ${output.toFixed(1)} ms output @ ${ctx.sampleRate} Hz`
    : `${base.toFixed(1)} ms buffer @ ${ctx.sampleRate} Hz`;
}

// --- stops -----------------------------------------------------------------

function buildStopControls() {
  const root = el('divisions');
  root.innerHTML = '';
  state.keyboards.clear();

  for (const division of state.spec.divisions) {
    const section = document.createElement('section');
    section.className = 'division';

    // Cabecera: el titulo va centrado en absoluto (como en el plugin), asi que
    // los controles se colocan a los lados sin pelearse con el.
    const header = document.createElement('header');

    const title = document.createElement('h2');
    title.textContent = division.name;
    header.appendChild(title);

    // El punto elige a que division va el teclado del ordenador.
    const target = document.createElement('label');
    target.className = 'target';
    target.title = 'Recibe el teclado del ordenador';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'activeDivision';
    radio.checked = division.index === state.activeDivision;
    radio.addEventListener('change', () => { state.activeDivision = division.index; });
    target.appendChild(radio);
    header.appendChild(target);

    const allOff = document.createElement('button');
    allOff.type = 'button';
    allOff.className = 'btn-alloff';
    allOff.textContent = 'All off';
    allOff.addEventListener('click', () => setDivisionStops(division, false));
    header.appendChild(allOff);

    section.appendChild(header);

    const list = document.createElement('div');
    list.className = 'stops';

    for (const stop of division.stops) {
      list.appendChild(buildDrawstop(division, stop));
    }

    section.appendChild(list);

    // Columna derecha: canal MIDI y tremulante, como la del plugin.
    const side = document.createElement('div');
    side.className = 'division-side';
    side.appendChild(buildChannelPicker(division));

    if (division.hasTremulant) {
      const trem = document.createElement('button');
      trem.type = 'button';
      trem.className = 'btn-tremulant';
      trem.textContent = 'Tremulant';
      trem.setAttribute('aria-pressed', 'false');
      trem.addEventListener('click', () => {
        const on = trem.getAttribute('aria-pressed') !== 'true';
        trem.setAttribute('aria-pressed', String(on));
        state.engine.setTremulant(division.index, on);
      });
      side.appendChild(trem);
    }

    section.appendChild(side);
    section.appendChild(buildKeyboard(division));
    root.appendChild(section);
  }
}

// Un tirador redondo: nombre arriba, pie (la longitud del tubo) debajo, tal
// como vienen del motor separados por un salto de linea.
function buildDrawstop(division, stop) {
  const button = document.createElement('button');
  button.className = 'stop';
  button.type = 'button';
  button.setAttribute('aria-pressed', String(stop.enabled));

  const parts = String(stop.name).split('\n');
  const pitch = parts.length > 1 ? parts.pop() : '';

  const name = document.createElement('span');
  name.className = 'stop-name';
  name.textContent = parts.join(' ');
  button.appendChild(name);

  if (pitch) {
    const pitchEl = document.createElement('span');
    pitchEl.className = 'stop-pitch';
    pitchEl.textContent = pitch;
    button.appendChild(pitchEl);
  }

  // La lengueteria va en rojo. El tipo lo declara el modelo de tubo; si el
  // componente es anterior a que se expusiera, simplemente no se colorea.
  if (stop.type === STOP_TYPE_REED) button.classList.add('reed');

  button.addEventListener('click', () => {
    stop.enabled = !stop.enabled;
    button.setAttribute('aria-pressed', String(stop.enabled));
    state.engine.setStop(division.index, stop.index, stop.enabled);
  });

  return button;
}

function setDivisionStops(division, enabled) {
  const section = el('divisions').querySelectorAll('section.division')[division.index];

  for (const stop of division.stops) {
    if (stop.enabled === enabled) continue;
    stop.enabled = enabled;
    state.engine.setStop(division.index, stop.index, enabled);
  }

  for (const button of section.querySelectorAll('button.stop'))
    button.setAttribute('aria-pressed', String(enabled));
}

// --- on-screen keyboards ---------------------------------------------------

// One keyboard per division, spanning that division's own compass (the pedal's
// is much shorter than the manuals'). Each sends on its division's MIDI
// channel, which is why the divisions get distinct channels at startup - with
// the stock "omni" masks every division answers every note and the keyboards
// would all play each other.

const WHITE_PITCH_CLASSES = [0, 2, 4, 5, 7, 9, 11];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const isWhiteKey = (note) => WHITE_PITCH_CLASSES.includes(note % 12);
const noteLabel = (note) => `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`;

function buildKeyboard(division) {
  const wrap = document.createElement('div');
  wrap.className = 'keyboard-wrap';

  const lo = division.noteMin;
  const hi = division.noteMax;

  if (!(hi >= lo) || lo < 0) {
    wrap.textContent = 'El motor no reporta ambito tocable para esta division.';
    wrap.className = 'keyboard-wrap empty';
    return wrap;
  }

  // Start and end on white keys so the keyboard has straight edges.
  let first = lo;
  while (first > 0 && !isWhiteKey(first)) first--;
  let last = hi;
  while (last < 127 && !isWhiteKey(last)) last++;

  const whites = [];
  for (let n = first; n <= last; ++n) if (isWhiteKey(n)) whites.push(n);

  const board = document.createElement('div');
  board.className = 'keyboard';
  board.dataset.division = String(division.index);
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', `${division.name} keyboard`);

  const whiteWidth = 100 / whites.length;
  const keysByNote = new Map();

  const makeKey = (note, className) => {
    const key = document.createElement('div');
    key.className = `key ${className}`;
    key.dataset.note = String(note);
    key.title = noteLabel(note);
    if (note < lo || note > hi) key.classList.add('out-of-range');
    keysByNote.set(note, key);
    return key;
  };

  whites.forEach((note, i) => {
    const key = makeKey(note, 'white');
    key.style.left = `${i * whiteWidth}%`;
    key.style.width = `${whiteWidth}%`;

    if (note % 12 === 0) {
      const label = document.createElement('span');
      label.className = 'key-label';
      label.textContent = noteLabel(note);
      key.appendChild(label);
    }

    board.appendChild(key);
  });

  // Black keys go on top, centred on the gap between their white neighbours.
  for (let n = first; n <= last; ++n) {
    if (isWhiteKey(n)) continue;

    // Centred on the boundary between its white neighbours, and about 55% of
    // a white key wide, which is roughly the real proportion.
    const whitesBefore = whites.filter((w) => w < n).length;
    const blackWidth = whiteWidth * 0.55;
    const key = makeKey(n, 'black');
    key.style.left = `calc(${whitesBefore * whiteWidth}% - ${blackWidth / 2}%)`;
    key.style.width = `${blackWidth}%`;
    board.appendChild(key);
  }

  state.keyboards.set(division.index, { board, keysByNote, lo, hi });
  attachKeyboardPointer(board, division);

  wrap.appendChild(board);
  return wrap;
}

// Pointer handling: press to sound, drag across the keys to glissando, and
// release anywhere to stop. Pointer capture keeps the drag alive when the
// cursor leaves the board.
function attachKeyboardPointer(board, division) {
  // pointerId -> note currently held by that pointer
  const held = new Map();

  const noteAt = (event) => {
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!target || !target.classList.contains('key')) return null;
    if (!board.contains(target)) return null;
    if (target.classList.contains('out-of-range')) return null;
    return Number(target.dataset.note);
  };

  const move = (pointerId, note) => {
    const current = held.get(pointerId);
    if (current === note) return;

    if (current !== undefined && current !== null) releaseNote(division.index, current);
    if (note !== null) pressNote(division.index, note);

    if (note === null) held.delete(pointerId);
    else held.set(pointerId, note);
  };

  board.addEventListener('pointerdown', (event) => {
    // Capture can be refused (synthetic events, odd input devices). Dragging
    // off the board degrades, but the note still sounds - so don't let it throw.
    try { board.setPointerCapture(event.pointerId); } catch (err) { /* not fatal */ }
    move(event.pointerId, noteAt(event));
    event.preventDefault();
  });

  board.addEventListener('pointermove', (event) => {
    if (!held.has(event.pointerId)) return;
    move(event.pointerId, noteAt(event));
  });

  const end = (event) => {
    if (!held.has(event.pointerId)) return;
    move(event.pointerId, null);
    try {
      if (board.hasPointerCapture(event.pointerId)) board.releasePointerCapture(event.pointerId);
    } catch (err) { /* not fatal */ }
  };

  board.addEventListener('pointerup', end);
  board.addEventListener('pointercancel', end);
  board.addEventListener('contextmenu', (event) => event.preventDefault());
}

function pressNote(divisionIndex, note) {
  state.engine.noteOn(note, divisionChannel(divisionIndex));
  highlightKey(divisionIndex, note, true);
}

function releaseNote(divisionIndex, note) {
  state.engine.noteOff(note, divisionChannel(divisionIndex));
  highlightKey(divisionIndex, note, false);
}

function highlightKey(divisionIndex, note, on) {
  const board = state.keyboards.get(divisionIndex);
  if (!board) return;

  const key = board.keysByNote.get(note);
  if (key) key.classList.toggle('held', on);
}

// Reflect notes arriving from hardware MIDI on whichever divisions listen to
// that channel, so the on-screen keyboards show what the engine is doing.
function highlightFromMidi(channel, note, on) {
  if (!state.spec) return;

  for (const division of state.spec.divisions)
    if (division.midiMask & (1 << (channel - 1)))
      highlightKey(division.index, note, on);
}

function releaseAllKeys() {
  for (const [, board] of state.keyboards)
    for (const [, key] of board.keysByNote) key.classList.remove('held');
}

// --- MIDI channel assignment ----------------------------------------------

function buildChannelPicker(division) {
  const label = document.createElement('label');
  label.className = 'field';

  const caption = document.createElement('div');
  caption.textContent = 'Canal MIDI';
  label.appendChild(caption);

  const select = document.createElement('select');

  const omni = document.createElement('option');
  omni.value = 'omni';
  omni.textContent = 'omni';
  select.appendChild(omni);

  for (let ch = 1; ch <= 16; ++ch) {
    const option = document.createElement('option');
    option.value = String(ch);
    option.textContent = `ch ${ch}`;
    select.appendChild(option);
  }

  select.value = channelSelectValue(division.midiMask);

  select.addEventListener('change', () => {
    division.midiMask = select.value === 'omni' ? 0xFFFF : (1 << (Number(select.value) - 1));
    state.engine.setDivisionMidiMask(division.index, division.midiMask);
  });

  label.appendChild(select);
  return label;
}

function channelSelectValue(mask) {
  for (let ch = 1; ch <= 16; ++ch)
    if (mask === (1 << (ch - 1))) return String(ch);

  return 'omni';
}

function setAllStops(enabled) {
  if (!state.engine) return;   // los controles existen antes de que cargue el motor

  // El componente actualiza su propio spec, asi que aqui solo hay que reflejarlo.
  state.engine.setAllStops(enabled);

  for (const button of document.querySelectorAll('button.stop'))
    button.setAttribute('aria-pressed', String(enabled));
}

function buildIRList() {
  const select = el('ir');
  select.innerHTML = '';

  state.spec.irs.forEach((name, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = name;
    if (index === state.spec.currentIR) option.selected = true;
    select.appendChild(option);
  });
}

// --- MIDI ------------------------------------------------------------------

async function initMidi() {
  if (!navigator.requestMIDIAccess) {
    el('midi-status').textContent = 'Este navegador no soporta Web MIDI';
    return;
  }

  try {
    state.midi = await navigator.requestMIDIAccess();
  } catch (err) {
    el('midi-status').textContent = 'Acceso MIDI denegado';
    return;
  }

  state.midi.onstatechange = refreshMidiInputs;
  refreshMidiInputs();
}

function refreshMidiInputs() {
  const select = el('midi-input');
  const previous = select.value;
  select.innerHTML = '';

  const inputs = [...state.midi.inputs.values()];

  if (inputs.length === 0) {
    el('midi-status').textContent = 'Sin entradas MIDI: conecta un teclado';
    const option = document.createElement('option');
    option.textContent = '(ninguna)';
    select.appendChild(option);
    return;
  }

  for (const input of inputs) {
    const option = document.createElement('option');
    option.value = input.id;
    option.textContent = input.name;
    select.appendChild(option);
  }

  select.value = inputs.some((i) => i.id === previous) ? previous : inputs[0].id;
  connectMidiInput(select.value);
}

function connectMidiInput(id) {
  if (state.midiInput) state.midiInput.onmidimessage = null;

  const input = state.midi.inputs.get(id);
  if (!input) return;

  state.midiInput = input;
  input.onmidimessage = onMidiMessage;
  el('midi-status').textContent = 'Escuchando en ' + input.name;
}

function onMidiMessage(event) {
  const [status, data1 = 0, data2 = 0] = event.data;

  // System realtime (clock, active sensing) would only add message traffic.
  if (status >= 0xF0) return;

  state.engine.midi(status, data1, data2);

  const command = status & 0xF0;
  const channel = (status & 0x0F) + 1;

  if (command === 0x90 && data2 > 0) highlightFromMidi(channel, data1, true);
  else if (command === 0x80 || (command === 0x90 && data2 === 0)) highlightFromMidi(channel, data1, false);
}

// --- computer keyboard -----------------------------------------------------

// Two rows of a QWERTY keyboard laid out as one octave and a bit, starting at
// C3, so the engine can be tried without any hardware attached.
const KEY_NOTES = {
  KeyA: 48, KeyW: 49, KeyS: 50, KeyE: 51, KeyD: 52, KeyF: 53, KeyT: 54,
  KeyG: 55, KeyY: 56, KeyH: 57, KeyU: 58, KeyJ: 59, KeyK: 60, KeyO: 61,
  KeyL: 62, KeyP: 63, Semicolon: 64, Quote: 65,
};

function divisionChannel(divisionIndex) {
  const division = state.spec.divisions[divisionIndex];
  const mask = division ? division.midiMask : 0;

  for (let i = 0; i < 16; ++i)
    if (mask & (1 << i)) return i + 1;

  return 1;   // never channel 0: it skips the division's key state
}

function onKeyDown(event) {
  if (event.repeat || !state.spec) return;
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;

  const base = KEY_NOTES[event.code];
  if (base === undefined) return;
  if (state.heldNotes.has(event.code)) return;

  // Remember the note and division actually played: transposing or switching
  // division while a key is held must not strand it sounding.
  const held = { note: base + 12 * octaveShift(), division: state.activeDivision };
  state.heldNotes.set(event.code, held);

  pressNote(held.division, held.note);
  event.preventDefault();
}

function onKeyUp(event) {
  const held = state.heldNotes.get(event.code);
  if (!held) return;

  state.heldNotes.delete(event.code);
  releaseNote(held.division, held.note);
  event.preventDefault();
}

function octaveShift() {
  return parseInt(el('octave').value, 10);
}

// --- wiring ----------------------------------------------------------------

el('start').addEventListener('click', start);
el('panic').addEventListener('click', () => {
  state.heldNotes.clear();
  releaseAllKeys();
  if (state.engine) state.engine.allNotesOff();
});
el('all-on').addEventListener('click', () => setAllStops(true));
el('all-off').addEventListener('click', () => setAllStops(false));

el('volume').addEventListener('input', (e) => {
  const value = parseFloat(e.target.value);
  el('volume-value').textContent = value.toFixed(2);
  state.engine.setVolume(value);
});

el('wet').addEventListener('input', (e) => {
  const value = parseFloat(e.target.value);
  el('wet-value').textContent = value.toFixed(2);
  state.engine.setReverbWet(value);
});

el('ir').addEventListener('change', (e) => {
  state.engine.setReverbIR(parseInt(e.target.value, 10));
});

el('limiter').addEventListener('change', (e) => {
  state.engine.setLimiter(e.target.checked);
});

el('midi-input').addEventListener('change', (e) => connectMidiInput(e.target.value));

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', () => {
  state.heldNotes.clear();
  releaseAllKeys();
  if (state.engine) state.engine.allNotesOff();
});
