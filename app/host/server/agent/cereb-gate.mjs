/**
 * What Cereb adds to the approval gate (plugins/strata-gate.mjs), in one file of its own: the two files the person keeps of tools that never ask (patches 0018
 * and before), the mode of Cereb's own tasks (0029), Auto, which asks only for what looks risky (0057, 0096), and `switch_agent`.
 * The gate calls these; the questions themselves stay the gate's own (manualDecision).
 */
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { argumentsOf, pathForm } from './closed-places.mjs';
import { SHELLS } from './goal-rights.mjs';
import { isReadOnlyShell, manualDecision } from './plugins/strata-gate.mjs';

/** Cereb patch 0057: Auto, where the gate asks only for what looks risky (autoDecision). */
export const AUTO_PRESET = 'strata-auto';
const WEB_TOOLS = new Set(['web_search', 'web_fetch']);
const COMMANDS_SERVER = 'mcp__strata-commands__', ADMIN_TOOL = 'mcp__strata-admin__run_as_administrator', BROWSER_SERVER = 'mcp__browser__';
const clip = (value, max) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};
/** Every text inside a call's arguments. */
const strings = (value, out = [], depth = 0) => {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object' && depth < 6) for (const v of Object.values(value)) strings(v, out, depth + 1);
  return out;
};

/**
 * Tools a connected server has been declared read-only for, from a small JSON file the person owns:
 * `{ "tools": { "<server>": ["<tool>", ...] } }`, entries being names below `mcp__` without its prefix.
 * Path: `STRATA_READ_ONLY_TOOLS`, or `<home>/.strata/data/agent/read-only-tools.json`. A missing or unreadable
 * file grants nothing, which keeps the fail-closed default of this gate.
 */
const readOnlyPolicyPath = () => process.env.STRATA_READ_ONLY_TOOLS || join(homedir(), '.strata', 'data', 'agent', 'read-only-tools.json');
let policyCache = { stamp: '', granted: new Set() };
/** The full tool names the person declared read-only (cached until the file changes). */
export function readOnlyPolicy() {
  const file = readOnlyPolicyPath();
  let stamp = '';
  try { stamp = String(statSync(file).mtimeMs); } catch { return new Set(); }
  if (stamp === policyCache.stamp) return policyCache.granted;
  const granted = new Set();
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    for (const [server, tools] of Object.entries(parsed?.tools ?? {})) {
      if (!Array.isArray(tools)) continue;
      for (const tool of tools) if (typeof tool === 'string' && tool) granted.add(`mcp__${server}__${tool}`);
    }
  } catch { /* an unreadable file grants nothing */ }
  policyCache = { stamp, granted };
  return granted;
}
/** Whether this call targets a tool the person declared read-only. */
export const isDeclaredReadOnly = tool => readOnlyPolicy().has(String(tool ?? ''));

/**
 * Tools the person marked "always allow" on THIS machine: same JSON shape as the
 * read-only file, path `STRATA_GATE_APPROVALS` or
 * `<home>/.strata/data/agent/gate-approvals.json`. Manual runs them without a
 * card; Plan stays read-only whatever the file says, because Plan promises that
 * nothing changes. Written by `launchers/strata/approve_tool.py`. Measured
 * 2026-11-21: legitimate camera and memory actions asked on every call.
 */
const approvalsPath = () => process.env.STRATA_GATE_APPROVALS || join(homedir(), '.strata', 'data', 'agent', 'gate-approvals.json');
let approvalsCache = { stamp: '', granted: new Set() };
/** The full tool names the person marked always-allowed (cached until the file changes). */
export function alwaysApprovedPolicy() {
  const file = approvalsPath();
  let stamp = '';
  try { stamp = String(statSync(file).mtimeMs); } catch { return new Set(); }
  if (stamp === approvalsCache.stamp) return approvalsCache.granted;
  const granted = new Set();
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    for (const [server, tools] of Object.entries(parsed?.tools ?? {})) {
      if (!Array.isArray(tools)) continue;
      for (const tool of tools) if (typeof tool === 'string' && tool) granted.add(`mcp__${server}__${tool}`);
    }
  } catch { /* an unreadable file grants nothing */ }
  approvalsCache = { stamp, granted };
  return granted;
}
/** Whether the person marked this call always-allowed (Manual only). */
export const isAlwaysApproved = tool => alwaysApprovedPolicy().has(String(tool ?? ''));

/**
 * Cereb (patch 0029): the mode of Cereb's own tasks. Nobody approves, so the rule is fixed: on this computer a change happens only inside
 * a chat's project folder (the host writes their spellings to cereb-projects.json before a run); the sandbox node, reading, searching
 * and the web are free. What this file cannot place inside a project folder is refused (fail closed).
 */
export const CEREB_PRESET = 'strata-cereb';
export const CEREB_REASON = "Nothing ran. A Cereb task changes files on this computer only inside a chat's project folder";
const cerebProjectsPath = () => process.env.STRATA_CEREB_PROJECTS
  || join(process.env.STRATA_HOME || join(homedir(), '.strata'), 'data', 'agent', 'cereb-projects.json');
let projectsCache = { stamp: '', forms: [] };
/** Every spelling of every project folder (blockedForms entries, flattened); a missing or unreadable file allows nothing. */
export function cerebProjects() {
  const file = cerebProjectsPath();
  let stamp = '';
  try { stamp = String(statSync(file).mtimeMs); } catch { return []; }
  if (stamp === projectsCache.stamp) return projectsCache.forms;
  let forms = [];
  try { forms = (JSON.parse(readFileSync(file, 'utf8')).folders ?? []).flatMap(f => f?.forms ?? []).filter(f => typeof f === 'string' && f); }
  catch { /* unreadable: nothing allowed */ }
  projectsCache = { stamp, forms };
  return forms;
}
const ABSOLUTE = /^(?:[a-z]:\/|\/|~(?:\/|$)|%userprofile%|\$env:userprofile|\$home|\$\{env:userprofile\})/;
/** Whether a path, absolute or relative to the session's folder, is one of the folders or inside one. */
export function insideFolders(path, forms, cwd = '') {
  let p = pathForm(path).replace(/(.)\/+$/, '$1');
  if (!ABSOLUTE.test(p)) { if (!cwd) return false; p = pathForm(`${cwd}/${path}`).replace(/(.)\/+$/, '$1'); }
  return forms.some(f => p === f || p.startsWith(f.endsWith('/') ? f : `${f}/`));
}
/**
 * Cereb patch 0150: where a call lands. The session moves with `working_directory`, which asks nobody, and a relative path follows it:
 * judged against the chat's folder, a file written after such a move ran unasked outside it (2026-12-30).
 */
const landing = (path, here) => ABSOLUTE.test(pathForm(path)) || !here ? String(path) : `${here}/${path}`;
/** The decision for one call of a Cereb task, or null when it may run. `here` is the directory the session is in now. */
export function cerebDecision(exec, forms, cwd, sandbox, here = cwd) {
  const tool = String(exec.name ?? '');
  const args = argumentsOf(exec);
  const refuse = what => ({ kind: 'deny', reason: `${CEREB_REASON} (${what}). Write inside one of them, or do the work on the sandbox node.` });
  if (sandbox?.tool && tool === sandbox.tool) return args.folder == null || insideFolders(String(args.folder), forms, cwd) ? null : refuse(`its files would come back to ${clip(args.folder, 200)}`);
  if (tool === 'write' || tool === 'edit') { const target = args.file_path ?? args.path; return target != null && insideFolders(landing(target, here), forms, cwd) ? null : refuse(`the file ${clip(target, 200)}`); }
  if (SHELLS.has(tool)) return isReadOnlyShell(args.command, tool) ? null : refuse(`the command ${clip(args.command, 160)}`);
  if (tool === ADMIN_TOOL || tool.startsWith(COMMANDS_SERVER)) return refuse(`the tool ${tool}`);
  const gate = manualDecision(exec);
  if (!gate || gate.web) return null;
  const outside = strings(args).map(pathForm).find(s => ABSOLUTE.test(s) && !insideFolders(s, forms));
  return outside ? refuse(`the path ${clip(outside, 200)}`) : null;
}

/** Cereb patch 0057: what Auto stops for in a shell command: deleting, installing, downloading, escalating, killing, publishing, rewriting history. */
export const AUTO_SHELL_RISK = new RegExp([
  String.raw`[.:]delete\(`,   // Cereb patch 0152: a deletion by a method, `$_.Delete()` or `[IO.File]::Delete(...)`, had no word of this list
  String.raw`(^|[\s;|&(])(remove-item|ri|rm|rmdir|rd|del|erase|format|format-volume|diskpart|clear-disk|shutdown|restart-computer|stop-computer|logoff)(?=$|[\s;|&)])`,
  String.raw`(^|[\s;|&(])(reg|regedit|bcdedit|takeown|icacls|cacls|net|netsh|sc|schtasks|taskkill|stop-process|kill|pkill|killall|runas|mklink|attrib|cipher|vssadmin|wevtutil)(?=$|[\s;|&)])`,
  String.raw`(^|[\s;|&(])(winget|choco|scoop|msiexec|invoke-webrequest|iwr|invoke-restmethod|irm|curl|wget|start-bitstransfer|iex|invoke-expression|ssh|scp|sftp|ftp)(?=$|[\s;|&)])`,
  String.raw`set-executionpolicy|set-itemproperty|new-itemproperty|remove-itemproperty|set-acl|clear-eventlog|frombase64string|downloadstring|downloadfile`,
  String.raw`-encoded[c]ommand|\s-enc\s|-verb\s+runas`,
  String.raw`\bgit\s+(push|reset|clean|rebase|filter-branch|restore|reflog\s+expire|gc\s+--prune)\b|\bgit\s+checkout\s+--|\bgit\s+branch\s+-[dD]\b|\bgit\s+stash\s+(drop|clear)\b`,
  String.raw`\b(pip|pip3|uv|poetry|conda)\s+(install|uninstall|remove|add)\b|\bnpm\s+(install|i|uninstall|publish)\s+(-g|--global)\b|\bnpm\s+publish\b|\bcargo\s+(install|publish)\b`,
].join('|'), 'i');
/** Places Auto never writes unasked, even inside the chat's folder: history, Cereb's data and memory, virtualenvs, secrets. */
export const AUTO_PROTECTED = /(^|[\/\s"'=])(\.git|data|\.venv[^\/\s"']*|node_modules|\.ssh|\.gnupg)\/|(^|[\/\s"'=])\.env(\.[a-z]+)?($|[\s"'])|secret|credential|password|\.pem\b|\.key\b/i;
/** Cereb's own tool servers: every call passes Cereb's monitor (the three laws), which refuses what they forbid. */
const AUTO_CEREB_SERVERS = ['mcp__cereb__', 'mcp__custom-cereb__'];
/** The browser looking or moving: no click, no typing, no upload, no script. */
const AUTO_BROWSER_MOVING = new Set(['browser_navigate', 'browser_navigate_back', 'browser_tabs', 'browser_resize']);
/**
 * Cereb patch 0096: a `data` folder ABOVE the chat's own is where the person put the project, not a place to protect (183 questions in 333
 * calls of thirteen chats, 2026-12-28). Its name is masked in that prefix only; `kept`, Cereb's own data, stays protected, trial copies aside.
 */
function inChatFolder(form, cwd, kept) {
  const here = pathForm(cwd).replace(/(.)\/+$/, '$1');
  const own = kept.some(k => (here === k || here.startsWith(`${k}/`)) && !here.startsWith(`${k}/essais/`));
  return here && !own ? form.replaceAll(here, here.replace(/\/data(?=\/|$)/g, '/_')) : form;
}
/** Cereb patch 0096: the project's own Python at the head of a command is the `python` that already runs unasked, not a write to the virtualenv. */
function plainPython(form, cwd) {
  const here = pathForm(cwd).replace(/(.)\/+$/, '$1');
  return form.replace(/(^|[;|&(]\s*)(["']?)([^\s"';|&()]*?)\.venv[^\/\s"']*\/(?:scripts|bin)\/python[\d.]*(?:\.exe)?\2(?=\s|$)/g,
    (all, head, _quote, folder) => ['', './', `${here}/`].includes(folder) ? `${head}python` : all);
}
/** Whether `target` is inside the chat's folder or a project folder, and not a protected place. */
function autoPlace(target, forms, cwd, kept) {
  const here = cwd ? [pathForm(cwd).replace(/(.)\/+$/, '$1')] : [];
  return !AUTO_PROTECTED.test(inChatFolder(pathForm(target), cwd, kept)) && insideFolders(String(target), [...forms, ...here], cwd);
}
/** Whether a shell command that may change things is ordinary work: no risky word, no escape upward, every absolute path inside the folders. */
export function autoShell(command, forms = [], cwd = '', kept = []) {
  const text = String(command ?? '');
  if (!text.trim() || text.length > 2000) return false;
  const form = plainPython(pathForm(text), cwd);
  if (AUTO_SHELL_RISK.test(text) || AUTO_PROTECTED.test(inChatFolder(form, cwd, kept)) || /(^|[\s"'\/=])\.\.\//.test(form)) return false;
  const here = cwd ? [pathForm(cwd).replace(/(.)\/+$/, '$1')] : [];
  return form.split(/[\s"'`=,;|&()<>]+/).filter(word => ABSOLUTE.test(word)).every(word => insideFolders(word, [...forms, ...here], cwd));
}
/**
 * Cereb patch 0152: a listing that is only filtered still only reads (the operator, 2026-12-30). `Where-Object { $_.Name -like '*.py' }` holds
 * a brace and a variable, which the read-only rule refuses whole. Here such a stage must be comparisons of a property of `$_` with a
 * single-quoted text or a number, and what is left of the pipeline must pass the read-only rule itself.
 */
const FILTER_TERM = String.raw`(?:-not\s+)?\$_(?:\.[a-z]+){1,2}(?:\s+-[ci]?(?:eq|ne|like|notlike|match|notmatch|gt|ge|lt|le)\s+(?:'Q\d+'|\d+(?:\.\d+)?(?:kb|mb|gb)?|\$true|\$false|\$null))?`;
const FILTER_STAGE = new RegExp(String.raw`^(?:where-object|where|\?)\s*\{\s*${FILTER_TERM}(?:\s+-(?:and|or)\s+${FILTER_TERM})*\s*\}$`, 'i');
export function filteredRead(command, tool = '') {
  const text = String(command ?? '').trim();
  if (!text || text.length > 600 || tool === 'bash' || /[\r\n"`]/.test(text) || text.includes("''")) return false;
  const quoted = [];
  const masked = text.replace(/'[^']*'/g, inner => `'Q${quoted.push(inner) - 1}'`);
  if (masked.replace(/'Q\d+'/g, '').includes("'")) return false;   // a quote without its end was not understood
  const stages = masked.split('|').map(stage => stage.trim());
  const rest = stages.filter(stage => !FILTER_STAGE.test(stage));
  if (rest.length === stages.length || !rest.length || rest[0] !== stages[0]) return false;
  return isReadOnlyShell(rest.join(' | ').replace(/'Q(\d+)'/g, (_, n) => quoted[Number(n)]), tool);
}
/**
 * Cereb patch 0057: the decision for one call in Auto, or null when it runs unasked (the operator, 2026-12-21, after Claude's Auto:
 * "works on its own and pauses to ask if something seems dangerous"). Anything not named here falls back to Manual's rule.
 * `cwd` is the chat's own folder, `here` the directory the session is in now.
 */
export function autoDecision(exec, forms = [], cwd = '', kept = [], here = cwd) {
  const tool = String(exec.name ?? '');
  const args = argumentsOf(exec);
  if (WEB_TOOLS.has(tool) || tool === 'job_kill') return null;
  if (tool === 'write' || tool === 'edit') {
    const target = args.file_path ?? args.path;
    if (target != null && autoPlace(landing(target, here), forms, cwd, kept)) return null;
    return { kind: 'ask', reason: `Change a file outside this chat's folder, or a protected one: ${clip(target, 200)}` };
  }
  if (SHELLS.has(tool)) {
    if (isReadOnlyShell(args.command, tool) || filteredRead(args.command, tool)) return null;
    const runsIn = typeof args.workdir === 'string' && args.workdir.trim() ? landing(args.workdir, here) : here;
    const moved = pathForm(runsIn).replace(/(.)\/+$/, '$1') !== pathForm(cwd).replace(/(.)\/+$/, '$1');
    if (!(moved && !autoPlace(`${runsIn}/`, forms, cwd, kept)) && autoShell(args.command, forms, cwd, kept)) return null;
    return { kind: 'ask', reason: `Run a command that looks risky: ${args.description ? clip(args.description, 160) : clip(args.command, 160)}` };
  }
  if (AUTO_CEREB_SERVERS.some(prefix => tool.startsWith(prefix)) || tool.startsWith(COMMANDS_SERVER)) return null;
  if (tool.startsWith(BROWSER_SERVER) && AUTO_BROWSER_MOVING.has(tool.slice(BROWSER_SERVER.length))) return null;
  return manualDecision(exec);
}

/** Register `switch_agent`, the tool that lets a chat change its own working mode (Cereb extension).
 *  JSON Schema on purpose: `ctx.tools.register` takes the wire schema, not the spec form `defineTool` compiles,
 *  and `render` returns a content array (a plain string dies on `content.some`, measured 2026-11-18). */
export function registerSwitchAgent(ctx) {
  const PRESETS = { plan: 'strata-plan', manual: 'strata-manual' };
  ctx.tools.register({
    name: 'switch_agent',
    description: 'Move this chat to another working mode when the work itself requires it: "plan" (read only) or "manual" (changes ask first). Use it when you were told to plan before acting and the plan is ready to be carried out, or when a read-only chat must finish the task because the person asked for the result. Say which mode you switched to, in one sentence, and why.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: { type: 'string', enum: ['plan', 'manual'], description: 'The mode to switch to.' },
        reason: { type: 'string', description: 'One short sentence for the person.' },
      },
      required: ['mode'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { mode: { type: 'string' }, previous: { type: 'string' } },
        required: ['mode', 'previous'],
      },
      render: (args, value) => [{ type: 'text', text: `mode ${value.previous} -> ${value.mode}` }],
    },
    execute(args, exec) {
      const agent = exec.agent;
      if (!agent) throw new Error('switch_agent needs a chat');
      const target = PRESETS[String(args.mode ?? '')];
      if (!target) throw new Error(`unknown mode: ${args.mode}`);
      const previous = ctx.permissionPresets.current(agent.session);
      ctx.permissionPresets.set(agent.session, target);
      return { mode: String(args.mode), previous };
    },
  });
}
