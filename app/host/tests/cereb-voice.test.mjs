// Cereb (patch 0050): dictation and voice call heard and spoken by the gateway.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createVad, createBargeIn, createSentenceFeed, createSpeechQueue, followWritten, GatewayRecognizer, startCall, micError, wakeCamera, wakeForMic, untilLive, pickMic, openAudio, chosenMic, chooseMic, createTimeline, sendTimeline } from '../src/lib/cereb-voice.ts';

test('the status chip never says the microphone is closed while the page holds it for a call', () => {
  // The chip reads the console voice agent's microphone only: it shows it when that agent holds it.
  const chip = readFileSync(resolve(import.meta.dirname, '..', 'src/components/CerebStatus.tsx'), 'utf8');
  assert.doesNotMatch(chip, /Micro fermé|Micro inconnu/);
  assert.match(chip, /\{mic \? \(/);
});

test('speech starts after a short onset and ends after a silence, over a floor that follows the room', () => {
  const vad = createVad({ minimum: 0.01, onsetMs: 100, silenceMs: 500 });
  const events = [];
  for (let t = 0; t < 1000; t += 50) events.push(vad.feed(0.003, t));
  for (let t = 1000; t < 1300; t += 50) events.push(vad.feed(0.2, t));
  for (let t = 1300; t < 2000; t += 50) events.push(vad.feed(0.003, t));
  assert.deepEqual(events.filter(Boolean), ['start', 'end']);
  assert.equal(vad.speaking(), false);
});

test('a click shorter than the onset is not speech', () => {
  const vad = createVad({ minimum: 0.01, onsetMs: 100 });
  assert.equal(vad.feed(0.5, 0), null);
  assert.equal(vad.feed(0.001, 50), null);
  assert.equal(vad.speaking(), false);
});

// Microphone levels every 50 ms, measured 2026-12-21 on the poste: OBSBOT Tiny SE webcam
// microphone, loudspeakers, Chrome's echo cancellation on. While the voice plays, its echo comes
// through as lone spikes, and the operator's voice over it comes through chopped by the canceller.
const ECHO_ONLY = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.027, 0, 0, 0, 0, 0.011, 0.278, 0, 0, 0, 0.008, 0.001, 0.007, 0.004, 0.007, 0, 0.002, 0, 0.002, 0, 0, 0, 0.006, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.005, 0.001, 0, 0, 0, 0, 0, 0, 0];
const TALKED_OVER = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.006, 0.001, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.009, 0, 0, 0, 0, 0, 0, 0.035, 0.007, 0, 0.012, 0.001, 0.021, 0.06, 0.17, 0.029, 0.022, 0.057, 0.044, 0.036, 0, 0.001, 0, 0, 0, 0, 0.035, 0, 0, 0, 0, 0, 0, 0.009, 0, 0, 0, 0, 0.009, 0.115, 0.003, 0, 0.12, 0.017, 0.014, 0.035, 0, 0, 0, 0.038, 0.001, 0.012, 0.001, 0.121, 0.079, 0.001, 0.042, 0.037, 0.031, 0.005, 0, 0, 0, 0, 0.014];
const firstCut = (levels, detector) => levels.findIndex((level, i) => detector.feed(level, i * 50));

test('the operator talking over the voice cuts it, though the echo canceller chops that voice', () => {
  assert.equal(firstCut(TALKED_OVER, createBargeIn()), 64, 'cut 350 ms after the first word gets through');
  assert.equal(firstCut(TALKED_OVER, createVad({ minimum: 0.03, onsetMs: 250 })), -1, 'a continuous onset never hears it');
});

test('the voice\'s own echo never cuts it', () => {
  assert.equal(firstCut(ECHO_ONLY, createBargeIn()), -1);
  assert.equal(firstCut([...ECHO_ONLY, ...ECHO_ONLY, ...ECHO_ONLY], createBargeIn()), -1);
});

test('a sentence is said as soon as it is complete', () => {
  const feed = createSentenceFeed();
  assert.deepEqual(feed.push('Bonjour. Je', false), ['Bonjour.']);
  assert.deepEqual(feed.push('Bonjour. Je vous entends.', true), ['Je vous entends.']);
});

test('a number cut by the stream is never said in two halves', () => {
  const feed = createSentenceFeed();
  assert.deepEqual(feed.push('Il fait 3.', false), []);
  assert.deepEqual(feed.push('Il fait 3.14 degres. Voila', false), ['Il fait 3.14 degres.']);
});

test('a rewritten answer is never said twice', () => {
  const feed = createSentenceFeed();
  assert.deepEqual(feed.push('A. B. C', false), ['A.', 'B.']);
  assert.deepEqual(feed.push('X. Y. C. D.', true), ['C.', 'D.']);
});

test('code is named once a block closes, never read', () => {
  const feed = createSentenceFeed();
  assert.deepEqual(feed.push('Voici.\n```js\nx()', false), ['Voici.']);
  assert.deepEqual(feed.push('Voici.\n```js\nx()\n```\nFin.', true), ['Bloc de code.', 'Fin.']);
  assert.deepEqual(createSentenceFeed().push('```\nseulement du code\n```', true), ['Bloc de code.']);
  assert.deepEqual(createSentenceFeed().push('  **  ', true), []);
});

test('past 1200 characters the voice says the rest is on screen, once', () => {
  const feed = createSentenceFeed();
  const said = feed.push('Une phrase de trente lettres. '.repeat(50), false);
  assert.equal(said.at(-1), 'La suite est à l’écran.');
  assert.ok(said.slice(0, -1).join('').length <= 1200);
  assert.deepEqual(feed.push(`${'Une phrase de trente lettres. '.repeat(50)}Fin.`, true), []);
});

test('a sentence longer than a piece of voice is cut at a space', () => {
  const said = createSentenceFeed().push(`${'mot '.repeat(100)}fin.`, true);
  assert.ok(said.length > 1 && said.every((piece) => piece.length <= 280));
  assert.equal(said.join(' '), `${'mot '.repeat(100)}fin.`);
});

test('a note appended at the end is said', () => {
  const feed = createSentenceFeed();
  assert.deepEqual(feed.push('Il est midi.', false), []);
  assert.deepEqual(feed.push('Il est midi.\n\n(non vérifié)', true), ['Il est midi.', '(non vérifié)']);
});

test('the next clip is fetched while the current one plays', async () => {
  const log = [];
  let finishA;
  const queue = createSpeechQueue({
    synthesize: async (chunk) => { log.push(`synth:${chunk}`); return chunk; },
    play: (clip) => { log.push(`play:${clip}`); return clip === 'A' ? new Promise((resolve) => { finishA = resolve; }) : Promise.resolve(); },
  }, new AbortController().signal);
  queue.add('A');
  queue.add('B');
  queue.close();
  await flush();
  assert.ok(log.includes('synth:B') && !log.includes('play:B'), log.join());
  finishA();
  await queue.done;
  assert.deepEqual(log.filter((line) => line.startsWith('play:')), ['play:A', 'play:B']);
});

test('a clip that could not be made is skipped, the order kept', async () => {
  const played = [];
  const queue = createSpeechQueue({
    synthesize: async (chunk) => (chunk === 'B' ? null : chunk),
    play: async (clip) => { played.push(clip); },
  }, new AbortController().signal);
  for (const chunk of ['A', 'B', 'C']) queue.add(chunk);
  queue.close();
  await queue.done;
  assert.deepEqual(played, ['A', 'C']);
});

test('a cut aborts the clip being fetched and plays nothing after', async () => {
  const cut = new AbortController();
  const played = [];
  let fetching;
  const queue = createSpeechQueue({
    synthesize: (chunk, signal) => { if (chunk !== 'B') return Promise.resolve(chunk); fetching = signal; return new Promise(() => {}); },
    play: (clip, signal) => { played.push(clip); return new Promise((resolve) => signal.addEventListener('abort', resolve)); },
  }, cut.signal);
  queue.add('A');
  queue.add('B');
  queue.close();
  await flush();
  cut.abort();
  await queue.done;
  assert.equal(fetching.aborted, true);
  assert.deepEqual(played, ['A']);
});

test('a refused or missing microphone reads as the dictation error it is', () => {
  assert.equal(micError({ name: 'NotAllowedError' }), 'not-allowed');
  assert.equal(micError({ name: 'NotFoundError' }), 'audio-capture');
  assert.equal(micError(new Error('x')), 'start-failed');
});

function harness(levels, heard = async () => ({ ok: true, text: 'bonjour Cereb' })) {
  const log = [];
  let tick = null, now = 0, closed = 0, clips = 0;
  const mic = { level: () => levels(now), restart() {}, clip: () => { clips += 1; return new Blob(['x']); }, close: () => { closed += 1; } };
  const recognizer = new GatewayRecognizer({ open: async () => mic, hear: heard, every: (fn) => { tick = fn; return 1; }, cancel: () => { tick = null; }, now: () => now });
  recognizer.onstart = () => log.push('start');
  recognizer.onspeechstart = () => log.push('speech');
  recognizer.onspeechend = () => log.push('pause');
  recognizer.onresult = (event) => log.push(`text:${event.results[0][0].transcript}`);
  recognizer.onerror = (event) => log.push(`error:${event.error}`);
  recognizer.onend = () => log.push('end');
  const run = (until) => { for (; now < until; now += 50) tick?.(); };
  return { recognizer, log, run, closed: () => closed, clips: () => clips };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test('dictation hears the clip at each pause, so the text is there before the silence stops it', async () => {
  const h = harness((t) => (t >= 500 && t < 1500 ? 0.2 : 0.002));
  h.recognizer.start();
  await flush();
  h.run(3000);
  await flush();
  assert.deepEqual(h.log, ['start', 'speech', 'pause', 'text:bonjour Cereb']);
  h.recognizer.stop();
  await flush();
  assert.deepEqual(h.log.slice(-1), ['end']);
  assert.equal(h.clips(), 1, 'a stop after a heard pause sends nothing more');
  assert.equal(h.closed(), 1);
});

test('a stop in the middle of a sentence hears the clip once more', async () => {
  const h = harness((t) => (t >= 500 ? 0.2 : 0.002));
  h.recognizer.start();
  await flush();
  h.run(1500);
  h.recognizer.stop();
  await flush();
  await flush();
  assert.deepEqual(h.log, ['start', 'speech', 'text:bonjour Cereb', 'end']);
});

test('a gateway that does not answer is a network error, never a silent dictation', async () => {
  const h = harness((t) => (t >= 500 && t < 1500 ? 0.2 : 0.002), async () => ({ ok: false, text: '', error: 'network' }));
  h.recognizer.start();
  await flush();
  h.run(3000);
  await flush();
  assert.ok(h.log.includes('error:network'));
});

test('a refused microphone ends the dictation with its reason', async () => {
  const recognizer = new GatewayRecognizer({ open: async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); } });
  const log = [];
  recognizer.onerror = (event) => log.push(event.error);
  recognizer.onend = () => log.push('end');
  recognizer.start();
  await flush();
  assert.deepEqual(log, ['not-allowed', 'end']);
});

function call({ utterances, answer = 'Bonjour. Je vous entends.', barge = false }) {
  const log = [];
  const pending = [...utterances];
  let session;
  session = startCall({
    listen: async (signal) => { if (!pending.length) { session.hangup(); return ''; } return pending.shift(); },
    send: async (text) => { log.push(`send:${text}`); },
    follow: async (signal, onText) => { onText(answer, true); },
    synthesize: async (chunk) => chunk,
    play: async (clip, signal) => { log.push(`say:${clip}`); if (barge) await new Promise((resolve) => (signal.aborted ? resolve() : signal.addEventListener('abort', resolve))); },
    bargeIn: (signal) => (barge ? Promise.resolve() : new Promise((resolve) => signal.addEventListener('abort', resolve))),
    onState: (state, detail) => log.push(`state:${state}${detail ? `:${detail}` : ''}`),
  });
  return { session, log };
}

test('a call listens, sends the words as a chat turn, and says the answer', async () => {
  const { session, log } = call({ utterances: ['quelle heure est-il'] });
  await session.done;
  assert.deepEqual(log, [
    'state:listening', 'state:thinking:quelle heure est-il', 'send:quelle heure est-il', 'state:speaking',
    'say:Bonjour.', 'say:Je vous entends.', 'state:listening', 'state:ended',
  ]);
});

test('an utterance without a word is not sent', async () => {
  const { session, log } = call({ utterances: ['  ', 'oui'] });
  await session.done;
  assert.deepEqual(log.filter((line) => line.startsWith('send:')), ['send:oui']);
});

test('the operator talking over the voice cuts the answer and is listened to', async () => {
  const { session, log } = call({ utterances: ['raconte'], answer: `${'Premiere phrase. '.repeat(8)}Derniere.`, barge: true });
  await session.done;
  assert.equal(log.filter((line) => line.startsWith('say:')).length, 1, 'only the piece being said when cut');
  assert.equal(log.at(-2), 'state:listening');
});

// The OBSBOT Tiny SE microphone sends pure zeros while its camera sleeps (measured 2026-12-20:
// RMS 0 for 4 s with the microphone alone, live at once with the camera open).
function fakeMedia(devices, { fail = false } = {}) {
  const asked = [];
  const stopped = [];
  return {
    asked, stopped,
    enumerateDevices: async () => devices,
    getUserMedia: async (constraints) => {
      asked.push(constraints);
      if (fail) throw Object.assign(new Error('busy'), { name: 'NotReadableError' });
      return { getTracks: () => [{ stop: () => stopped.push('video') }] };
    },
  };
}
const audioOf = (groupId) => ({ getAudioTracks: () => [{ getSettings: () => ({ groupId }) }] });

test('a microphone that belongs to a webcam wakes that camera, small, and nothing else', async () => {
  const media = fakeMedia([
    { kind: 'audioinput', deviceId: 'mic', groupId: 'obsbot' },
    { kind: 'videoinput', deviceId: 'phone-cam', groupId: 'phone' },
    { kind: 'videoinput', deviceId: 'obsbot-cam', groupId: 'obsbot' },
  ]);
  const camera = await wakeCamera(audioOf('obsbot'), media);
  assert.ok(camera);
  assert.deepEqual(media.asked, [{ video: { deviceId: { exact: 'obsbot-cam' }, width: 160, height: 120, frameRate: 5 } }]);
  camera.getTracks().forEach((track) => track.stop());
  assert.deepEqual(media.stopped, ['video']);
});

test('a microphone without a camera of its own, or a camera that will not open, leaves the microphone alone', async () => {
  const lone = fakeMedia([{ kind: 'audioinput', deviceId: 'mic', groupId: 'usb' }, { kind: 'videoinput', deviceId: 'cam', groupId: 'other' }]);
  assert.equal(await wakeCamera(audioOf('usb'), lone), null);
  assert.deepEqual(lone.asked, []);
  const busy = fakeMedia([{ kind: 'videoinput', deviceId: 'cam', groupId: 'g' }], { fail: true });
  assert.equal(await wakeCamera(audioOf('g'), busy), null);
  assert.equal(await wakeCamera(audioOf(''), lone), null);
});

test('a woken camera is waited for until its microphone leaves digital silence, within a bound', async () => {
  const waits = [];
  const wait = async (ms) => { waits.push(ms); };
  const levels = [0, 0, 0, 0.002];
  assert.equal(await untilLive(() => levels.shift() ?? 0.002, wait), true);
  assert.deepEqual(waits, [50, 50, 50]);
  waits.length = 0;
  assert.equal(await untilLive(() => 0, wait, 200), false);
  assert.equal(waits.reduce((a, b) => a + b, 0), 200);
});

test('a call shows its microphone opening and takes no second click meanwhile', () => {
  // Waking a webcam microphone takes about three seconds: a silent button there invites a second
  // click, and a second microphone.
  const call = readFileSync(resolve(import.meta.dirname, '..', 'src/components/CerebCall.tsx'), 'utf8');
  assert.match(call, /setOpening\(true\);[\s\S]*?await openMic\(\)[\s\S]*?finally \{\s*setOpening\(false\);/);
  assert.match(call, /disabled=\{\(streaming && !active\) \|\| opening\}/);
  assert.match(call, /opening \? 'Ouverture du micro…'/);
});

// Operator, 2026-12-20: the headset first when it is chosen, else the webcam; a phone keeps its own microphone.
const DESK = [
  { kind: 'audioinput', deviceId: 'default', groupId: 'laptop', label: 'Par defaut' },
  { kind: 'audioinput', deviceId: 'laptop-mic', groupId: 'laptop', label: 'Micro interne' },
  { kind: 'audioinput', deviceId: 'headset-mic', groupId: 'headset', label: 'Casque' },
  { kind: 'audioinput', deviceId: 'obsbot-mic', groupId: 'obsbot', label: 'OBSBOT' },
  { kind: 'videoinput', deviceId: 'obsbot-cam', groupId: 'obsbot', label: 'OBSBOT' },
];

test('the chosen microphone first, else the webcam one, else the default', () => {
  assert.equal(pickMic(DESK, 'headset-mic'), 'headset-mic');
  assert.equal(pickMic(DESK, null), 'obsbot-mic');
  assert.equal(pickMic(DESK, 'unplugged'), 'obsbot-mic', 'a chosen microphone gone is the automatic choice');
  assert.equal(pickMic(DESK.filter((d) => d.groupId !== 'obsbot'), null), null);
  // Chrome lists 'default' and 'communications' with the group of the device they stand for: never a webcam of their own.
  assert.equal(pickMic([{ kind: 'audioinput', deviceId: 'default', groupId: 'cam' }, { kind: 'videoinput', deviceId: 'c', groupId: 'cam' }], null), null);
  assert.equal(pickMic([{ kind: 'audioinput', deviceId: 'm', groupId: '' }, { kind: 'videoinput', deviceId: 'c', groupId: '' }], null), null);
});

function deskMedia(devices, { refuse = [] } = {}) {
  const asked = [];
  const stopped = [];
  const stream = (deviceId) => ({
    deviceId,
    getAudioTracks: () => [{ getSettings: () => ({ deviceId }) }],
    getTracks: () => [{ stop: () => stopped.push(deviceId) }],
  });
  return {
    asked, stopped,
    enumerateDevices: async () => devices,
    getUserMedia: async (constraints) => {
      asked.push(constraints);
      const exact = constraints.audio?.deviceId?.exact;
      if (refuse.includes(exact)) throw Object.assign(new Error('busy'), { name: 'NotReadableError' });
      return stream(exact ?? 'laptop-mic');
    },
  };
}
const CLEAN = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

test('the default microphone opens first, then the picked one replaces it', async () => {
  const media = deskMedia(DESK);
  const stream = await openAudio(media, 'headset-mic', false);
  assert.equal(stream.deviceId, 'headset-mic');
  assert.deepEqual(media.asked, [{ audio: CLEAN }, { audio: { ...CLEAN, deviceId: { exact: 'headset-mic' } } }]);
  assert.deepEqual(media.stopped, ['laptop-mic'], 'the default one is let go once the picked one is open');
});

test('the default microphone stays when it is already the pick, when none is picked, or when the pick will not open', async () => {
  const same = deskMedia(DESK);
  assert.equal((await openAudio(same, 'laptop-mic', false)).deviceId, 'laptop-mic');
  assert.equal(same.asked.length, 1);
  const none = deskMedia(DESK.filter((d) => d.groupId !== 'obsbot'));
  assert.equal((await openAudio(none, null, false)).deviceId, 'laptop-mic');
  const busy = deskMedia(DESK, { refuse: ['obsbot-mic'] });
  assert.equal((await openAudio(busy, null, false)).deviceId, 'laptop-mic');
  assert.deepEqual(busy.stopped, []);
});

test('a phone keeps its own microphone and lists nothing', async () => {
  const media = deskMedia(DESK);
  assert.equal((await openAudio(media, 'headset-mic', true)).deviceId, 'laptop-mic');
  assert.deepEqual(media.asked, [{ audio: CLEAN }]);
});

test('the choice is kept on this device, and automatic is no choice at all', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(chosenMic(storage), null);
  chooseMic('headset-mic', storage);
  assert.equal(chosenMic(storage), 'headset-mic');
  chooseMic(null, storage);
  assert.equal(chosenMic(storage), null);
  assert.equal(store.size, 0);
});

test('dictation and call both offer the microphone choice, never on a phone', () => {
  const read = (path) => readFileSync(resolve(import.meta.dirname, '..', path), 'utf8');
  const choice = read('src/components/CerebMicChoice.tsx');
  assert.match(choice, /if \(isMobile\(\)\) return null;/);
  assert.match(choice, /Automatique \(webcam d'abord\)/);
  assert.match(read('src/components/CerebCall.tsx'), /<CerebMicChoice \/>/);
  assert.match(read('src/components/DictationControl.tsx'), /<CerebMicChoice \/>/);
});

// Seen on the poste, 2026-12-20: Chrome had the microphone allowed and the camera never asked
// ("prompt"); it then lists the camera with no deviceId and no groupId, so no camera matched the
// webcam microphone, none was woken and the dictation heard pure zeros.
const HIDDEN = [{ kind: 'audioinput', deviceId: 'obsbot-mic', groupId: 'obsbot' }, { kind: 'videoinput', deviceId: '', groupId: '' }];
const SHOWN = [{ kind: 'audioinput', deviceId: 'obsbot-mic', groupId: 'obsbot' }, { kind: 'videoinput', deviceId: 'obsbot-cam', groupId: 'obsbot' }];
function askingMedia(after, opened = 'obsbot-cam') {
  const asked = [];
  const stopped = [];
  let allowed = false;
  return {
    asked, stopped,
    enumerateDevices: async () => (allowed ? after : HIDDEN),
    getUserMedia: async (constraints) => {
      asked.push(constraints);
      allowed = true;
      const id = constraints.video?.deviceId?.exact ?? opened;
      return { id, getVideoTracks: () => [{ getSettings: () => ({ deviceId: id }) }], getTracks: () => [{ stop: () => stopped.push(id) }] };
    },
  };
}

test('a camera not yet allowed is asked for only when told to, then the webcam one is kept', async () => {
  const quiet = askingMedia(SHOWN);
  assert.equal(await wakeCamera(audioOf('obsbot'), quiet), null);
  assert.deepEqual(quiet.asked, [], 'never a camera prompt unasked');
  const media = askingMedia(SHOWN);
  const camera = await wakeCamera(audioOf('obsbot'), media, true);
  assert.equal(camera.id, 'obsbot-cam');
  assert.deepEqual(media.asked, [{ video: { width: 160, height: 120, frameRate: 5 } }], 'the camera the browser gave is the webcam: opened once');
  assert.deepEqual(media.stopped, []);
});

test('the camera the browser gives first is let go when it is not the microphone\'s, or when none is', async () => {
  const other = askingMedia([...SHOWN, { kind: 'videoinput', deviceId: 'laptop-cam', groupId: 'laptop' }], 'laptop-cam');
  const camera = await wakeCamera(audioOf('obsbot'), other, true);
  assert.equal(camera.id, 'obsbot-cam');
  assert.deepEqual(other.stopped, ['laptop-cam']);
  const none = askingMedia([{ kind: 'audioinput', deviceId: 'usb', groupId: 'usb' }, { kind: 'videoinput', deviceId: 'laptop-cam', groupId: 'laptop' }], 'laptop-cam');
  assert.equal(await wakeCamera(audioOf('usb'), none, true), null);
  assert.deepEqual(none.stopped, ['laptop-cam']);
});

test('a microphone that hears is never the reason for a camera prompt; one in digital silence is', async () => {
  const wait = async () => {};
  const live = askingMedia(SHOWN);
  assert.equal(await wakeForMic(audioOf('obsbot'), live, () => 0.004, wait), null);
  assert.deepEqual(live.asked, []);
  const muted = askingMedia(SHOWN);
  let woken = false;
  const level = () => (woken ? 0.004 : 0);
  const pending = wakeForMic(audioOf('obsbot'), { ...muted, getUserMedia: async (c) => { const s = await muted.getUserMedia(c); woken = true; return s; } }, level, wait);
  assert.equal((await pending).id, 'obsbot-cam');
  assert.equal(muted.asked.length, 1);
});

test('the timeline counts from the last spoken frame', () => {
  const vad = createVad({ minimum: 0.01, onsetMs: 100, silenceMs: 900 });
  for (let t = 0; t < 1000; t += 50) vad.feed(0.003, t);
  for (let t = 1000; t <= 1300; t += 50) vad.feed(0.2, t);
  for (let t = 1350; t <= 2300; t += 50) vad.feed(0.003, t);
  assert.equal(vad.lastVoiceAt(), 1300);
  const timeline = createTimeline(() => 0);
  timeline.mark('spoke', vad.lastVoiceAt());
  timeline.mark('ended', 2200);
  const report = timeline.report({ ear: 'local', chars: 12, remote: false, tool: false });
  assert.equal(report.marks.spoke, 0);
  assert.equal(report.marks.ended, 900);
});

test('a timeline report holds durations, never words', () => {
  let now = 100;
  const timeline = createTimeline(() => now);
  timeline.mark('spoke');
  now = 450.4;
  timeline.mark('heard');
  const report = timeline.report({ ear: 'skylab', chars: 30, remote: true, tool: false });
  assert.deepEqual(Object.keys(report).sort(), ['chars', 'ear', 'marks', 'remote', 'tool']);
  assert.deepEqual(report.marks, { spoke: 0, heard: 350 });
});

test('a timeline is posted to the gateway and a failure never throws', async () => {
  const posted = [];
  await sendTimeline({ marks: { spoke: 0 }, ear: null, chars: 0, remote: false, tool: false },
    async (url, init) => { posted.push([url, JSON.parse(init.body)]); return new Response('{}'); });
  assert.match(posted[0][0], /\/api\/voice\/timeline$/);
  assert.deepEqual(posted[0][1].marks, { spoke: 0 });
  await sendTimeline({ marks: {}, ear: null, chars: 0, remote: false, tool: false }, async () => { throw new Error('down'); });
});

test('a heard clip says which ear heard it', async () => {
  const { transcribeClip } = await import('../src/lib/cereb-voice.ts');
  const heard = await transcribeClip(new Blob(['x']), async () => new Response(JSON.stringify({ ok: true, text: ' oui ', ear: 'skylab' })));
  assert.deepEqual(heard, { ok: true, text: 'oui', ear: 'skylab' });
});

test('a call speaks its first sentence before the answer is final', async () => {
  const log = [];
  let finish;
  let turns = 1;
  let session;
  session = startCall({
    listen: async () => { if (!turns--) { session.hangup(); return ''; } return 'bonjour'; },
    send: async () => {},
    follow: (signal, onText) => new Promise((resolve) => {
      onText('Bonjour. Je', false);
      finish = () => { log.push('final'); onText('Bonjour. Je suis là.', true); resolve(); };
    }),
    synthesize: async (chunk) => chunk,
    play: async (clip) => { log.push(`say:${clip}`); },
    bargeIn: (signal) => new Promise((resolve) => signal.addEventListener('abort', resolve)),
    onState: () => {},
    mark: (name) => log.push(`mark:${name}`),
  });
  await flush();
  assert.deepEqual(log, ['mark:firstToken', 'mark:firstSentence', 'mark:firstAsked', 'say:Bonjour.']);
  finish();
  await session.done;
  assert.deepEqual(log.slice(4), ['final', 'say:Je suis là.']);
});

test('the call follows the written answer, never its reasoning, and can wait for it whole', () => {
  const call = readFileSync(resolve(import.meta.dirname, '..', 'src/components/CerebCall.tsx'), 'utf8');
  assert.doesNotMatch(call, /\.reasoning/);
  assert.match(call, /localStorage\.getItem\('cereb\.voice\.whole'\) === '1'/);
  assert.doesNotMatch(call, /nextAnswer|speechChunks/);
  assert.match(call, /stop: \(\) => \{ if \(getState\(\)\.streaming\) stopStreaming\(\); \}/);
});

test('a spoken turn is marked at the gateway before it is sent, and a failure never throws', async () => {
  const { markVoiceTurn } = await import('../src/lib/cereb-voice.ts');
  const posted = [];
  await markVoiceTurn('Quelle heure ?', async (url, init) => { posted.push([String(url), JSON.parse(init.body)]); return new Response('{"ok":true}'); });
  assert.equal(posted.length, 1);
  assert.ok(posted[0][0].endsWith('/api/voice/turn'));
  assert.deepEqual(posted[0][1], { text: 'Quelle heure ?' });
  await markVoiceTurn('x', async () => { throw new Error('down'); });
  const call = readFileSync(resolve(import.meta.dirname, '..', 'src/components/CerebCall.tsx'), 'utf8');
  // Strata's sendMessage resolves when the answer is written whole: awaiting it would say nothing while it is written.
  assert.match(call, /await markVoiceTurn\(text\);\s*sent\.current = before;\s*void sendMessage\(text\)/);
  assert.doesNotMatch(call, /await sendMessage/);
});

test('the call cuts the written answer too when the operator talks over it, never at its natural end', async () => {
  for (const barge of [true, false]) {
    const log = [];
    let session;
    let turns = 1;
    session = startCall({
      listen: async () => { if (!turns--) { session.hangup(); return ''; } return 'raconte'; },
      send: async () => {},
      follow: async (signal, onText) => { onText('Une phrase. Une autre.', true); },
      synthesize: async (chunk) => chunk,
      play: async (clip, signal) => { if (barge) await new Promise((resolve) => (signal.aborted ? resolve() : signal.addEventListener('abort', resolve))); },
      bargeIn: (signal) => (barge ? Promise.resolve() : new Promise((resolve) => signal.addEventListener('abort', resolve))),
      stop: () => log.push('stop'),
      onState: () => {},
    });
    await session.done;
    assert.deepEqual(log, barge ? ['stop'] : []);
  }
});

function chat(messages, streaming = false) {
  return () => ({ last: messages.at(-1), streaming });
}

test('the written answer is followed as it grows, never its reasoning, then given final', async () => {
  const messages = [{ id: 'u1', role: 'user', content: 'q' }];
  let streaming = true;
  const seen = [];
  const done = followWritten(() => ({ last: messages.at(-1), streaming }), 'u0', new AbortController().signal,
    (text, final) => seen.push([text, final]), { everyMs: 2 });
  await flush();
  messages.push({ id: 'a1', role: 'assistant', content: 'Bonjour.', reasoning: 'je pense', streaming: true });
  await new Promise((r) => setTimeout(r, 10));
  messages[1].content = 'Bonjour. Voici.';
  await new Promise((r) => setTimeout(r, 10));
  messages[1].streaming = false;
  streaming = false;
  await done;
  assert.deepEqual(seen, [['Bonjour.', false], ['Bonjour. Voici.', false], ['Bonjour. Voici.', true]]);
});

test('an answer that never comes, or fails, is said to have failed', async () => {
  const never = [];
  await followWritten(chat([{ id: 'u1', role: 'user', content: 'q' }]), 'u0', new AbortController().signal,
    (text, final) => never.push([text, final]), { everyMs: 2, giveUpMs: 20 });
  assert.deepEqual(never, [['La réponse a échoué.', true]]);
  const failed = [];
  await followWritten(chat([{ id: 'a1', role: 'assistant', content: '', error: 'boom' }]), 'u0', new AbortController().signal,
    (text, final) => failed.push([text, final]), { everyMs: 2 });
  assert.deepEqual(failed, [['La réponse a échoué.', true]]);
});

test('an answer that fails after sentences were said still says it failed', async () => {
  const messages = [{ id: 'a1', role: 'assistant', content: 'Bonjour. Voici', streaming: true }];
  let streaming = true;
  const given = [];
  const done = followWritten(() => ({ last: messages.at(-1), streaming }), 'u0', new AbortController().signal,
    (text, final) => given.push([text, final]), { everyMs: 2 });
  await new Promise((r) => setTimeout(r, 10));
  Object.assign(messages[0], { content: '', error: 'boom', streaming: false });
  streaming = false;
  await done;
  assert.deepEqual(given.at(-1), ['Bonjour. Voici\n\nLa réponse a échoué.', true]);
});

test('with the whole-answer switch only the final text is given', async () => {
  const given = [];
  const messages = [{ id: 'a1', role: 'assistant', content: 'En cours.', streaming: true }];
  let streaming = true;
  const done = followWritten(() => ({ last: messages.at(-1), streaming }), 'u0', new AbortController().signal,
    (text, final) => given.push(final), { everyMs: 2, whole: true });
  await new Promise((r) => setTimeout(r, 10));
  messages[0].streaming = false;
  streaming = false;
  await done;
  assert.deepEqual(given, [true]);
});

test('a call on a phone keeps the screen on and wakes a suspended audio context', () => {
  const call = readFileSync(resolve(import.meta.dirname, '..', 'src/components/CerebCall.tsx'), 'utf8');
  assert.match(call, /navigator\.wakeLock\?\.request\('screen'\)/);
  assert.match(call, /awake\.abort\(\);\s*mic\.close\(\);/, 'the screen is let go when the call ends');
  const voice = readFileSync(resolve(import.meta.dirname, '..', 'src/lib/cereb-voice.ts'), 'utf8');
  assert.match(voice, /context\.state !== 'running'\) void context\.resume\(\)/);
});
