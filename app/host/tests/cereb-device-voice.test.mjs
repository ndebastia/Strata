// Cereb (patch 0063): when the voice of the gateway is late or fails, the device's own voice may say the piece.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceVoice, deviceVoiceChoice, chooseDeviceVoice, plainWords, sayOnDevice, wakeDeviceVoice, withDeviceVoice } from '../src/lib/cereb-device-voice.ts';

const VOICES = [
  { name: 'Google français', lang: 'fr-FR', localService: false, default: false },
  { name: 'Samantha', lang: 'en-US', localService: true, default: true },
  { name: 'Amélie', lang: 'fr_CA', localService: true, default: false },
];
const never = () => new Promise(() => {});
const open = () => new AbortController().signal;

test('only a French voice that lives on the device is used: the text goes to nobody else', () => {
  assert.equal(deviceVoice(VOICES)?.name, 'Amélie');
  assert.equal(deviceVoice(VOICES.slice(0, 2)), null);
});

test('the voice of the gateway is kept when it comes in time', async () => {
  const say = withDeviceVoice(async () => 'clip', { allowed: () => true, voice: () => VOICES[2], waitMs: 50 });
  assert.equal(await say('Bonjour.', open()), 'clip');
});

test('a failed or late piece is said by the device, and the late request is dropped', async () => {
  const failed = withDeviceVoice(async () => null, { allowed: () => true, voice: () => VOICES[2], waitMs: 50 });
  assert.deepEqual(await failed('Bonjour.', open()), { say: 'Bonjour.' });
  let asked;
  const late = withDeviceVoice((_chunk, signal) => { asked = signal; return never(); }, { allowed: () => true, voice: () => VOICES[2], waitMs: 10 });
  assert.deepEqual(await late('Bonjour.', open()), { say: 'Bonjour.' });
  assert.equal(asked.aborted, true);
});

test('without the agreement of the person the gateway is waited for, and the choice is offered', async () => {
  let offered = 0;
  const say = withDeviceVoice(() => new Promise((done) => setTimeout(() => done('clip'), 40)), { allowed: () => false, voice: () => VOICES[2], waitMs: 5, onMissed: () => { offered += 1; } });
  assert.equal(await say('Bonjour.', open()), 'clip');
  assert.equal(offered, 1);
});

test('nothing is offered on a device that has no such voice', async () => {
  let offered = 0;
  const say = withDeviceVoice(async () => null, { allowed: () => true, voice: () => null, waitMs: 5, onMissed: () => { offered += 1; } });
  assert.equal(await say('Bonjour.', open()), null);
  assert.equal(offered, 0);
});

test('a call that is cut says nothing more', async () => {
  const cut = new AbortController();
  const say = withDeviceVoice((_chunk, signal) => new Promise((done) => signal.addEventListener('abort', () => done(null))), { allowed: () => true, voice: () => VOICES[2], waitMs: 1000 });
  const said = say('Bonjour.', cut.signal);
  cut.abort();
  assert.equal(await said, null);
  let cancelled = 0;
  const talk = new AbortController();
  const speaking = sayOnDevice('Bonjour.', VOICES[2], talk.signal, () => {}, { speak() {}, cancel() { cancelled += 1; } }, (text) => ({ text }));
  talk.abort();
  await speaking;
  assert.equal(cancelled, 1);
});

test('the device says the words, never the marks', async () => {
  assert.equal(plainWords('## **Paris** : voir [le plan](https://a.b/c) et `x = 1`.'), 'Paris : voir le plan et x = 1.');
  const said = [];
  let heard = 0;
  await sayOnDevice('**Oui.**', VOICES[2], open(), () => { heard += 1; }, { speak(u) { said.push(u); u.onstart(); u.onend(); }, cancel() {} }, (text) => ({ text }));
  assert.deepEqual([said[0].text, said[0].lang, said[0].voice.name, heard], ['Oui.', 'fr-CA', 'Amélie', 1]);
});

test('the tap opens the voice even before the browser has listed its voices', () => {
  const said = [];
  let asked = 0;
  wakeDeviceVoice({ speak: (u) => said.push(u.text), getVoices: () => { asked += 1; return []; } }, (text) => ({ text }));
  assert.deepEqual([said, asked], [[''], 1]);
});

test('the choice is kept per device, and asked only while none was made', () => {
  const kept = new Map();
  const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, value); } };
  assert.equal(deviceVoiceChoice(storage), null);
  chooseDeviceVoice(true, storage);
  assert.equal(deviceVoiceChoice(storage), true);
  chooseDeviceVoice(false, storage);
  assert.equal(deviceVoiceChoice(storage), false);
});
