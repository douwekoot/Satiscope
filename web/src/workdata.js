// Read-only view of the Work list for other pages (Simple mode). It repeats the Work page's rules for where a task
// belongs (project, phase) and reads the same remembered state (sc-work-*), so both always agree. Changing a task
// stays on the Work page; the one write here is the check-off.
import {useMemo} from 'react';
import {useStore} from './store.js';
import {PHASE_LABEL, PHASE_ORDER} from './pages/Work.jsx';

export function useWorkList(M) {
    const [done, setDone] = useStore('sc-work-done', {});
    const [extra] = useStore('sc-work-extra', {});
    const [projects] = useStore('sc-work-projects', []);
    const [userTasks] = useStore('sc-work-user', []);
    const [phaseMap] = useStore('sc-work-phases', {});

    const all = useMemo(() => [
        ...userTasks.map((t) => ({...t, area: t.area ? M.areaById[t.area] : null})),
        ...M.areas.flatMap((a) => (a.tasks || []).map((t, i) => ({
            area: a,
            rule: true, ...t,
            key: `${a.id}:${t.phase}:${t.key ?? i}`
        })))
            .sort((x, y) => PHASE_ORDER.indexOf(x.phase) - PHASE_ORDER.indexOf(y.phase)),
    ], [userTasks, M]);

    const projectOf = (t) => {
        const x = extra[t.key];
        if (x?.project) return x.project;
        if (t.rule) return projects.find((p) => (p.areas || []).includes(t.area.id))?.id ?? 'rules';
        return t.project || 'none';
    };
    const isCustom = (proj, id) => (phaseMap[proj] || []).some((x) => x.id === id);
    const phaseOf = (t) => {
        const proj = projectOf(t);
        const p = extra[t.key]?.phase;
        if (p && isCustom(proj, p)) return p;
        if (t.rule) return t.phase;
        return PHASE_ORDER.includes(t.phase) || isCustom(proj, t.phase) ? t.phase : 'own';
    };
    const phaseName = (id) => PHASE_LABEL[id] || (Object.values(phaseMap).flat().find((x) => x.id === id) || {}).label || id;
    const toggle = (k) => {
        const n = {...done};
        if (n[k]) delete n[k]; else n[k] = Date.now();
        setDone(n);
    };
    return {all, projects, phaseMap, done, toggle, projectOf, phaseOf, phaseName};
}

/* The groups of the list for one scope and grouping, as [title, tasks, id]. While done tasks are hidden a phase whose
   tasks are all done is left out (as on the Work page); a phase with no tasks is left out too. */
export function workGroups(W, M, {scope, group, showDone, showSug}) {
    const {all, projects, phaseMap, done, projectOf, phaseOf, phaseName} = W;
    const inScope = all.filter((t) => (scope === 'all' ? showSug || !t.rule : projectOf(t) === scope));
    const rows = inScope.filter((t) => showDone || !done[t.key]);
    let groups;
    if (group === 'area') {
        groups = [...M.areas.map((a) => [a.name, rows.filter((t) => t.area === a), a.id]), ['No area', rows.filter((t) => !t.area), 'none']];
    } else if (group === 'project' && scope === 'all') {
        groups = [...projects.map((p) => [p.name, rows.filter((t) => projectOf(t) === p.id), p.id]),
            ['Uncategorized', rows.filter((t) => projectOf(t) === 'none'), 'none'], ['Suggested', rows.filter((t) => projectOf(t) === 'rules'), 'rules']];
    } else {
        const own = Object.values(phaseMap).flat();
        groups = [...own.map((ph) => [ph.label, rows.filter((t) => phaseOf(t) === ph.id), ph.id]),
            ...PHASE_ORDER.map((p) => [phaseName(p), rows.filter((t) => phaseOf(t) === p), p])];
    }
    return {groups: groups.filter(([, r]) => r.length), open: inScope.filter((t) => !done[t.key]).length};
}
