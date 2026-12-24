/** Cereb (patch 0010): which catalogue version is the engine that answers, when no instance of this page started it. */
interface ServedFamily { family: string; title: string; sizes: readonly { id: string; model: string }[] }

export function servedSize(serving: { model?: string | null } | null | undefined, families: readonly ServedFamily[],
  installed: readonly { model: string; model_name?: string | null }[] | null | undefined): { family: string; id: string; label: string } | null {
  const name = serving?.model;
  if (!name) return null;
  const id = installed?.find(m => m.model_name === name)?.model ?? name;
  for (const f of families) {
    const size = f.sizes.find(s => s.id === id);
    if (size) return { family: f.family, id: size.id, label: `${f.title} ${size.model}` };
  }
  return null;
}
