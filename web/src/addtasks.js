// Add to Work for the pages that make tasks from the factory's state (Resources, Plans). Pure, tested in
// test/addtasks.test.js.

/* Is this task on the Work list and still to do? A ticked one is not: the same shortage can come back. */
export const isOpenTask = (tasks, done, key) => !done[key] && tasks.some((t) => t.key === key);

/* The Work list with `add` on it: a new task is appended, one ticked off earlier is opened again with its new text. */
export function addTasks(tasks, done, add) {
    const want = new Map(add.filter((t) => !isOpenTask(tasks, done, t.key)).map((t) => [t.key, t]));
    const nd = Object.fromEntries(Object.entries(done).filter(([k]) => !want.has(k)));
    const kept = tasks.map((t) => (want.has(t.key) ? {...t, text: want.get(t.key).text} : t));
    for (const t of tasks) want.delete(t.key);
    return {tasks: [...kept, ...want.values()], done: nd};
}
