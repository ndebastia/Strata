// Cereb patch 0042: the text a turn writes after a tool call starts a new paragraph.

/**
 * The text of a delta that resumes the answer after a tool ran.
 *
 * The model's steps are separate messages; the turn's answer is their text put end to end, so
 * "Je génère l'image maintenant." and "Voilà : ..." came out as "maintenant.Voilà" in the stored
 * answer, its copy and the next turn's history (seen 2026-12-16). A paragraph break goes in only
 * where the two pieces would touch: never at the start of the answer, never twice.
 */
export function resumeText(written, text, afterTool) {
  if (!afterTool || !written || !text) return text;
  if (/\s$/.test(written) || /^\s/.test(text)) return text;
  return '\n\n' + text;
}
