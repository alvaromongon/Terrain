import { TASKS, type Plan, type Task } from '../tribe/rules';

/**
 * El reparto tras mover `delta` personas en una tarea, sin pasar de `people`. Si la gente ha menguado, sobra de
 * las últimas tareas.
 */
export function movePlan(plan: Plan, task: Task, delta: number, people: number): Plan {
  const next = { ...plan };
  let over = TASKS.reduce((a, t) => a + next[t], 0) - people;
  for (const t of [...TASKS].reverse()) {
    const cut = Math.min(next[t], Math.max(0, over));
    next[t] -= cut;
    over -= cut;
  }
  const free = people - TASKS.reduce((a, t) => a + next[t], 0);
  next[task] += Math.max(-next[task], Math.min(delta, free));
  return next;
}
