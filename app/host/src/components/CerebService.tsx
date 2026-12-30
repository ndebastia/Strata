import { Pill } from './cereb-ui';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/client';
import { command, offered, PART_LABEL, PART_TEXT, PHASE_TEXT, serviceLine, useService, type PartState, type Phase, type Verb } from '../lib/cereb-service';
import { Btn, Dialog, Select } from './ui';
import { card, mono } from './CerebKit';

/**
 * Cereb (patch 0081): start, pause and stop the whole stack, from the desktop window and the administration page. "Mettre en veille" frees
 * the graphics card and keeps this page, which can then start Cereb again; "Tout arrêter" takes the page and the window down too.
 */
const VERB_TEXT: Record<Verb, string> = { demarrer: 'Démarrer', veille: 'Mettre en veille', redemarrer: 'Redémarrer', arreter: 'Tout arrêter' };
const VERB_TIP: Record<Verb, string> = {
  demarrer: 'Lance ce qui manque : moteur, passerelle, mémoire, travailleur (environ 45 s)',
  veille: 'Arrête le moteur, la passerelle, la mémoire et le travailleur ; cette page reste, pour redémarrer',
  redemarrer: 'Met en veille, puis démarre',
  arreter: 'Arrête aussi cette page et la fenêtre ; on redémarre par l’icône Cereb',
};
const CONFIRM: Partial<Record<Verb, string>> = {
  veille: 'Une réponse en cours sera coupée, et l’entrée 8080 ne répondra plus, ici comme à distance, jusqu’au prochain démarrage.',
  redemarrer: 'Une réponse en cours sera coupée. Cereb revient en une minute environ.',
  arreter: 'Tout s’arrête, cette page comprise. Pour redémarrer : l’icône Cereb du bureau, ou la commande cereb.',
};
/** Green runs, amber moves or was stopped on purpose, red is missing while nothing brings it. */
type Light = 'ok' | 'warn' | 'danger';
const PHASE_TONE: Record<Phase, Light> = { marche: 'ok', demarrage: 'warn', arret: 'warn', partiel: 'danger', veille: 'warn' };
const partTone = (part: PartState, phase: Phase): Light => (part === 'marche' ? 'ok' : part === 'absent' && phase === 'partiel' ? 'danger' : 'warn');

/** Ask before anything that stops, name the bench that would be cut, then run the verb. */
function useCommand(reload: () => void) {
  const [asked, setAsked] = useState<{ verb: Verb; bench?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async (verb: Verb, force = false) => {
    setBusy(true); setProblem(''); setAsked(null);
    try {
      const said = await command(verb, force);
      if (!said.ok && said.bench) setAsked({ verb, bench: said.bench });
      else if (!said.ok) setProblem(said.error ?? 'La commande a échoué.');
    } catch (failure) { setProblem(failure instanceof Error ? failure.message : 'La commande a échoué.'); }
    setBusy(false); reload();
  };
  const dialog = <Dialog open={asked !== null} compact title={asked ? `${VERB_TEXT[asked.verb]} ?` : ''} onClose={() => setAsked(null)}
    actions={asked ? <><Btn onClick={() => setAsked(null)}>Annuler</Btn><Btn variant="danger" onClick={() => void send(asked.verb, asked.bench !== undefined)}>{asked.bench ? 'Couper quand même' : VERB_TEXT[asked.verb]}</Btn></> : null}>
    <p>{asked?.bench ? `Un banc mesure en ce moment (${asked.bench}). Ce qu’il a déjà mesuré cette fois sera perdu.` : asked ? CONFIRM[asked.verb] : ''}</p>
  </Dialog>;
  return { busy, problem, dialog, ask: (verb: Verb) => { if (CONFIRM[verb]) setAsked({ verb }); else void send(verb); } };
}

/** Whether Cereb has just come back whole: said in green for six seconds, so that a start ends with an answer. */
function useBack(phase: Phase | undefined): boolean {
  const before = useRef(phase);
  const [back, setBack] = useState(false);
  useEffect(() => {
    const returned = phase === 'marche' && before.current !== undefined && before.current !== 'marche';
    before.current = phase;
    setBack(returned);
    if (!returned) return undefined;
    const timer = window.setTimeout(() => setBack(false), 6000);
    return () => window.clearTimeout(timer);
  }, [phase]);
  return back;
}

/** The line across the top while Cereb is not whole. */
export function CerebServiceBar() {
  const { state, now, reload } = useService();
  const { busy, problem, dialog, ask } = useCommand(reload);
  const back = useBack(state?.phase);
  const line = serviceLine(state, now);
  if (!line && back) return <div className="connbar" data-state="ok" role="status"><span className="connbar__dot" /><span className="connbar__text">{PHASE_TEXT.marche}.</span></div>;
  if (!line || !state) return null;
  const starts = state.phase === 'veille' || state.phase === 'partiel';
  return <div className="connbar" data-state={problem || state.phase === 'partiel' ? 'offline' : 'connecting'} role="status">
    <span className="connbar__dot" /><span className="connbar__text">{problem || line}</span>
    {starts ? <Btn size="sm" disabled={busy} title={VERB_TIP.demarrer} onClick={() => ask('demarrer')}>Démarrer</Btn> : null}{dialog}
  </div>;
}

function Journal() {
  const [name, setName] = useState('passerelle');
  const [text, setText] = useState<string | null>(null);
  const read = async (wanted: string) => {
    setName(wanted);
    try { setText((await api.get<{ text: string }>(`/api/service/journal?nom=${wanted}`)).text); }
    catch (failure) { setText(failure instanceof Error ? failure.message : 'Journal illisible.'); }
  };
  return <div style={{ marginTop: 10 }}>
    <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
      <Select ariaLabel="Journal" value={name} onChange={value => void read(value)}
        options={[...Object.entries(PART_LABEL).map(([value, label]) => ({ value, label })), { value: 'page', label: 'Page' }]} />
      <Btn size="sm" onClick={() => (text === null ? void read(name) : setText(null))}>{text === null ? 'Voir le journal' : 'Fermer le journal'}</Btn>
    </span>
    {text !== null ? <pre style={{ ...mono, maxHeight: 320, overflow: 'auto', margin: '8px 0 0' }} tabIndex={0} aria-label={`Journal ${name}`}>{text}</pre> : null}
  </div>;
}

/** The whole service on one card: state, commands, start at sign-in, journals. */
export function CerebServiceCard() {
  const { state, now, reload } = useService();
  const { busy, problem, dialog, ask } = useCommand(reload);
  const [refused, setRefused] = useState('');
  if (!state) return null;
  const autostart = async () => {
    try { const said = await api.post<{ ok: boolean; error?: string }>('/api/service', { autostart: !state.autostart }); setRefused(said.ok ? '' : said.error ?? 'Le choix n’a pas été enregistré.'); }
    catch (failure) { setRefused(failure instanceof Error ? failure.message : 'Le choix n’a pas été enregistré.'); }
    reload();
  };
  const line = serviceLine(state, now);
  const whole = state.phase === 'marche';
  return <section style={{ ...card, margin: '0 0 12px' }} aria-label="Service Cereb">
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <strong>Service</strong>
      <Pill tone={PHASE_TONE[state.phase]} dot>{PHASE_TEXT[state.phase]}</Pill>
      {whole ? <span className="small muted">{state.parts.map(part => PART_LABEL[part.name] ?? part.label).join(', ')}</span> : null}
      <span style={{ flex: 1 }} />
      {offered(state.phase).map((verb, index) => <Btn key={verb} size="sm" variant={index ? 'secondary' : 'primary'} disabled={busy} title={VERB_TIP[verb]} onClick={() => ask(verb)}>{VERB_TEXT[verb]}</Btn>)}
    </div>
    {whole && !state.bench ? null : <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0 0' }}>
      {whole ? null : state.parts.map(part => <Pill key={part.name} tone={partTone(part.state, state.phase)} dot>{PART_LABEL[part.name] ?? part.label} : {PART_TEXT[part.state]}</Pill>)}
      {state.bench ? <Pill tone="warn" dot>Un banc mesure : {state.bench}</Pill> : null}
    </div>}
    {line && state.phase === 'demarrage' ? <p className="small muted" style={{ margin: '8px 0 0' }}>{line}</p> : null}
    <details className="st-collapse" style={{ marginTop: 8 }}><summary>Ouverture de session et journaux<span className="st-chev">▾</span></summary><div className="st-collapse__body">
    <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      <button className="st-toggle" role="switch" aria-checked={state.autostart} aria-label="Ouvrir Cereb à l’ouverture de session" onClick={() => void autostart()} />
      <span>Ouvrir Cereb à l’ouverture de session</span>
    </label>
    <Journal /></div></details>
    {problem || refused ? <p className="inline-error" role="alert">{problem || refused}</p> : null}
    {dialog}
  </section>;
}
