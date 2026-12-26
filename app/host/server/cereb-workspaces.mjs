// Cereb (patch 0061): two folders of the same name are told apart by the folder above them.
import { basename, dirname } from 'node:path';

/** The name a folder is listed under: its own, with the folder above it when another entry already bears it. */
export function nameApart(path, others) {
  const own = basename(path) || path;
  if (!others.some((w) => w.name === own)) return own;
  const above = basename(dirname(path)) || dirname(path);
  const named = `${own} (${above})`;
  return others.some((w) => w.name === named) ? path : named;
}

/** The saved list with its later duplicates renamed; a name the person gave (not the folder's own) is kept. */
export function namesApart(list) {
  return list.reduce((kept, w) => {
    const twin = w.name === basename(w.path) && kept.some((other) => other.name === w.name);
    return [...kept, twin ? { ...w, name: nameApart(w.path, kept) } : w];
  }, []);
}

/**
 * Cereb (patch 0073): the list after its first folder moved to `target`. The entry keeps its id and its name, and the folder
 * it leaves becomes an earlier one (`aliases`), the rule the host already follows when it leaves the app's own folder:
 * the chats saved under it stay listed.
 */
export function rootMoved(list, target) {
  const [root, ...others] = list;
  if (!root) throw new Error('No workspace to move.');
  if (root.path === target) return list;
  if (others.some((w) => w.path === target)) throw new Error('That folder is already in your workspaces.');
  const aliases = [...new Set([...(root.aliases ?? []), root.path])].filter((p) => p !== target);
  return [{ ...root, path: target, aliases }, ...others];
}
