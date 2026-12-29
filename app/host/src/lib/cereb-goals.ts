/** Cereb (patch 0127): a goal of Cereb (gateway /api/goals) as the pages that ask the person about it read it. */
export interface HeldGoal { id: string; title: string; status?: string; proposal?: string; source?: string; applied?: number }
export const heldGoals = <T extends HeldGoal>(goals: readonly T[] | undefined): T[] => (goals ?? []).filter(goal => goal.status === 'en attente' && goal.proposal)
  .sort((a, b) => Number(!!a.applied) - Number(!!b.applied));   // what still asks comes before what waits for its measure
/** Those the person has not answered yet. */
export const askingGoals = <T extends HeldGoal>(goals: readonly T[] | undefined): T[] => heldGoals(goals).filter(goal => !goal.applied);
