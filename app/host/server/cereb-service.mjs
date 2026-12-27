/**
 * Cereb (patch 0081): the page's door to the stack as a manual service. Cereb's own `launchers/service.py` reads the state and runs the
 * verbs; this file only carries them. The host of the operator alone has it (CEREB_SERVICE, set by start_strata.ps1), never a relative's,
 * and the daily entry (:8080) refuses to relay a command. Every call is a short program: what it starts lives apart from this host.
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';

export const VERBS = ['demarrer', 'veille', 'redemarrer', 'arreter'];
export const JOURNALS = ['moteur', 'passerelle', 'memoire', 'travailleur', 'page'];
const STATE_MS = 1000;

function ask(argv, { root, run = spawn, limitMs = 20000 }) {
  return new Promise((resolve, reject) => {
    const child = run(join(root, '.venv-stack', 'Scripts', 'python.exe'), ['-m', 'launchers.service', ...argv, '--json'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('launchers/service.py ne répond pas.')); }, limitMs);
    child.stdout.on('data', part => { out += part; });
    child.stderr.on('data', part => { err += part; });
    child.on('error', failure => { clearTimeout(timer); reject(failure); });
    // `exit`, not `close`: the launcher a verb starts keeps running after its caller.
    child.on('exit', () => setImmediate(() => {
      clearTimeout(timer);
      try { resolve(JSON.parse(out)); } catch { reject(new Error((err || out || 'launchers/service.py n’a rien répondu.').trim().slice(-400))); }
    }));
  });
}

/** Null when this host commands nothing. */
export function createCerebService({ env = process.env, run, now = Date.now } = {}) {
  const root = env.CEREB_ROOT;
  if (env.CEREB_SERVICE !== '1' || !root) return null;
  const options = { root, ...(run ? { run } : {}) };
  let reading = null, readAt = 0;
  return {
    /** The state; several pages asking together share one reading. */
    state() {
      if (!reading || now() - readAt > STATE_MS) { readAt = now(); reading = ask(['statut'], options); reading.catch(() => { reading = null; }); }
      return reading;
    },
    act(verb, force = false) {
      if (!VERBS.includes(verb)) return Promise.reject(new Error('Commande inconnue.'));
      reading = null;
      return ask([verb, ...(force ? ['--force'] : [])], options);
    },
    autostart(on) { reading = null; return ask(['ouverture', on ? 'oui' : 'non'], options); },
    journal(name) { return JOURNALS.includes(name) ? ask(['journal', name, '-n', '120'], options) : Promise.reject(new Error('Journal inconnu.')); },
  };
}
