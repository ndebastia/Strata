// Cereb (patch 0041): what Cereb's gateway knows of one finished chat turn: the memories it put in front of the model (the chip
// under the answer), its decisions (what a thumb on the answer teaches, patch 0059) and the settings it was served with (patch 0157).
const KINDS = new Set(['identite', 'fait', 'rappel']);
const NOTHING = Object.freeze({ memories: [], decisions: [], folded: 0, context: null, settings: null });
const SETTERS = new Set(['cereb', 'appelant', 'moteur']);
const PARTS = ['consignes', 'outils', 'memoire', 'echanges', 'resultats', 'lu', 'fenetre', 'replie', 'retires'];

/** What filled the window on the turn (patch 0074), or null when the gateway did not measure it. */
function windowOf(raw) {
  if (!raw || !(Number(raw.lu) > 0)) return null;
  return Object.fromEntries(PARTS.map(part => [part, Math.max(0, Math.round(Number(raw[part]) || 0))]));
}

/** What the engine received on the turn's last step (patch 0157), or null when the gateway kept none or names no level. */
function settingsOf(raw) {
  if (!raw || typeof raw.effort !== 'string' || !/^[a-z]{1,12}$/.test(raw.effort)) return null;
  const temperature = typeof raw.temperature === 'number' && Number.isFinite(raw.temperature) ? raw.temperature : null;
  return { effort: raw.effort, short: raw.short === true, temperature, temperatureBy: SETTERS.has(raw.temperature_by) ? raw.temperature_by : 'moteur' };
}

/**
 * The gateway's reading of the turn that asked `text` since `since` (ms): at most 8 memories {kind, text}, identity, facts and recalls
 * only (the thread is the conversation's own context, not a memory found), the turn's decision ids, and the tokens compaction folded
 * away (the counter adds them to what the engine read), what filled the window and the settings served. Nothing without a gateway, for a command, or when the gateway does not answer: this never delays or breaks a turn.
 */
export async function turnReading(root, text, since, { fetcher = fetch, timeoutMs = 3000 } = {}) {
  if (!root || typeof text !== 'string' || !text.trim() || text.trim().startsWith('/')) return NOTHING;
  try {
    const answer = await fetcher(`${root}/api/turns/memories`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, since_ms: since }), signal: AbortSignal.timeout(timeoutMs),
    });
    if (!answer.ok) return NOTHING;
    const read = await answer.json();
    const memories = (Array.isArray(read?.memories) ? read.memories : [])
      .filter(m => m && KINDS.has(m.kind) && typeof m.text === 'string' && m.text.trim())
      .slice(0, 8).map(m => ({ kind: m.kind, text: m.text.trim().slice(0, 120) }));
    const decisions = (Array.isArray(read?.decisions) ? read.decisions : []).filter(d => typeof d === 'string' && d).slice(0, 64);
    return { memories, decisions, folded: Math.max(0, Number(read?.folded) || 0), context: windowOf(read?.context), settings: settingsOf(read?.settings) };
  } catch {
    return NOTHING;
  }
}
