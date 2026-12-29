/** Cereb: what a node's models are asked to be, by their name in its status. */
const ROLES: Record<string, string> = { llm: 'relecteur', judge: 'juge', ear: 'oreille' };

/** Each role and whether it is on the card now: one put away (null) comes back when it is asked for. */
export const modelRoles = (models: Record<string, unknown>): string => Object.entries(models).map(([name, slots]) =>
  `${ROLES[name] ?? name} ${!Array.isArray(slots) ? 'au repos' : slots.some((slot) => slot?.is_processing) ? 'au travail' : 'prêt'}`).join(' · ');
