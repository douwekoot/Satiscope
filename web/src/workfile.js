// Work list files (.stsc): export and import of the Work page's own projects, phases, tasks and subtasks.
// Plain JSON, nested so nothing can dangle. Spec: docs/work-list-format.md. Pure functions, no React, tested in test/workfile.test.js.
// Rule-based suggestions are never exported; they come from the live factory.

import {PHASE_ORDER} from './shared.js';

export const FORMAT = 'satiscope-work';
export const VERSION = 1;
export const EXTENSION = '.stsc';
const MAX = {text: 500, name: 120, tasks: 5000, subtasks: 200, phases: 100, projects: 100};

const norm = (s) => String(s).trim().toLowerCase();
const BUILT_IN = PHASE_ORDER.filter((id) => id !== 'own'); // phases every list has; your own ones are nested by name
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/* Build the file's object from the stored Work state. */
export function exportWork({projects = [], phaseMap = {}, userTasks = [], extra = {}, done = {}}) {
    const task = (u) => {
        const subs = (extra[u.key]?.subs || []).map((s) => ({text: s.text, ...(s.done ? {done: true} : {})}));
        const who = extra[u.key]?.who;
        return {text: u.text, ...(done[u.key] ? {done: true} : {}), ...(BUILT_IN.includes(u.phase) ? {phase: u.phase} : {}), ...(who ? {assignee: who} : {}), ...(subs.length ? {subtasks: subs} : {})};
    };
    const projectOf = (u) => extra[u.key]?.project ?? u.project ?? 'none';
    const out = {format: FORMAT, version: VERSION, projects: [], tasks: []};
    for (const p of projects) {
        const phases = phaseMap[p.id] || [];
        const mine = userTasks.filter((u) => projectOf(u) === p.id);
        out.projects.push({
            name: p.name,
            ...(phases.length ? {
                phases: phases.map((ph) => ({
                    name: ph.label,
                    tasks: mine.filter((u) => u.phase === ph.id).map(task)
                }))
            } : {}),
            tasks: mine.filter((u) => !phases.some((ph) => ph.id === u.phase)).map(task),
        });
    }
    out.tasks = userTasks.filter((u) => !projects.some((p) => p.id === projectOf(u))).map(task);
    return out;
}

/* Read and check a file's text. Returns {ok, data, errors}; data is normalised (every task an object), errors name the path. */
export function parseWork(text) {
    const errors = [];
    let raw;
    try {
        raw = JSON.parse(String(text).replace(/^﻿/, ''));
    } catch (e) {
        return {ok: false, errors: [`The file is not valid JSON (${e.message}).`]};
    }
    if (!isObj(raw)) return {ok: false, errors: ['The file must hold one JSON object.']};
    if (raw.format !== FORMAT) return {
        ok: false,
        errors: [`"format" must be "${FORMAT}"; this is not a Satiscope work list.`]
    };
    if (!Number.isInteger(raw.version) || raw.version < 1) return {
        ok: false,
        errors: ['"version" must be a whole number, 1 or higher.']
    };
    if (raw.version > VERSION) return {
        ok: false,
        errors: [`This file is version ${raw.version}; this Satiscope reads up to version ${VERSION}. Update Satiscope.`]
    };

    const str = (v, path, max, what) => {
        if (typeof v !== 'string' || !v.trim()) {
            errors.push(`${path}: ${what} must be non-empty text.`);
            return null;
        }
        if (v.trim().length > max) {
            errors.push(`${path}: ${what} is longer than ${max} characters.`);
            return null;
        }
        return v.trim();
    };
    const list = (v, path, max) => {
        if (v == null) return [];
        if (!Array.isArray(v)) {
            errors.push(`${path}: must be a list.`);
            return [];
        }
        if (v.length > max) {
            errors.push(`${path}: more than ${max} entries.`);
            return [];
        }
        return v;
    };
    const doneOf = (v, path) => {
        if (v == null) return false;
        if (typeof v !== 'boolean') {
            errors.push(`${path}: "done" must be true or false.`);
            return false;
        }
        return v;
    };
    let taskCount = 0;
    const tasks = (v, path) => list(v, path, MAX.tasks).map((t, i) => {
        const at = `${path}[${i}]`;
        if (++taskCount > MAX.tasks) {
            if (taskCount === MAX.tasks + 1) errors.push(`More than ${MAX.tasks} tasks in total.`);
            return null;
        }
        if (typeof t === 'string') {
            const s = str(t, at, MAX.text, 'the task');
            return s ? {text: s, done: false, assignee: null, subtasks: []} : null;
        }
        if (!isObj(t)) {
            errors.push(`${at}: a task is text or an object with "text".`);
            return null;
        }
        const s = str(t.text, `${at}.text`, MAX.text, '"text"');
        const subtasks = list(t.subtasks, `${at}.subtasks`, MAX.subtasks).map((st, j) => {
            const sat = `${at}.subtasks[${j}]`;
            if (typeof st === 'string') {
                const x = str(st, sat, MAX.text, 'the subtask');
                return x ? {text: x, done: false} : null;
            }
            if (!isObj(st)) {
                errors.push(`${sat}: a subtask is text or an object with "text".`);
                return null;
            }
            const x = str(st.text, `${sat}.text`, MAX.text, '"text"');
            const d = doneOf(st.done, sat);
            return x ? {text: x, done: d} : null;
        }).filter(Boolean);
        const d = doneOf(t.done, at);
        const assignee = t.assignee == null ? null : str(t.assignee, `${at}.assignee`, MAX.name, '"assignee"');
        return s ? {text: s, done: d, assignee, subtasks, ...(BUILT_IN.includes(t.phase) ? {phase: t.phase} : {})} : null;
    }).filter(Boolean);

    const data = {projects: [], tasks: tasks(raw.tasks, 'tasks')};
    list(raw.projects, 'projects', MAX.projects).forEach((p, i) => {
        const at = `projects[${i}]`;
        if (!isObj(p)) {
            errors.push(`${at}: a project is an object with "name".`);
            return;
        }
        const name = str(p.name, `${at}.name`, MAX.name, '"name"');
        const phases = list(p.phases, `${at}.phases`, MAX.phases).map((ph, j) => {
            const pat = `${at}.phases[${j}]`;
            if (!isObj(ph)) {
                errors.push(`${pat}: a phase is an object with "name".`);
                return null;
            }
            const pn = str(ph.name, `${pat}.name`, MAX.name, '"name"');
            const t = tasks(ph.tasks, `${pat}.tasks`);
            return pn ? {name: pn, tasks: t} : null;
        }).filter(Boolean);
        const t = tasks(p.tasks, `${at}.tasks`);
        if (name) data.projects.push({name, phases, tasks: t});
    });
    return errors.length ? {ok: false, errors} : {ok: true, data, errors: []};
}

/* Merge a parsed file into the stored state. Nothing is removed or changed: projects and phases match by name
   (ignoring case), tasks that already exist in the same place (same text) are skipped, new ones are added. Done
   tasks in the file are checked off. Returns the new state and counts. */
export function mergeWork(state, data, now = Date.now()) {
    const projects = [...state.projects];
    const phaseMap = {...state.phaseMap};
    const userTasks = [...state.userTasks];
    const extra = {...state.extra};
    const done = {...state.done};
    const added = {projects: 0, phases: 0, tasks: 0, skipped: 0};
    let n = 0;
    const effProject = (u) => extra[u.key]?.project ?? u.project ?? 'none';
    const put = (list, projectId, phaseId) => {
        for (const t of list) {
            const phase = phaseId === 'own' ? t.phase ?? 'own' : phaseId;
            const same = userTasks.some((u) => norm(u.text) === norm(t.text) && effProject(u) === projectId && (u.phase || 'own') === phase);
            if (same) {
                added.skipped++;
                continue;
            }
            const key = `u-${now}-${n++}`;
            userTasks.push({key, text: t.text, phase, project: projectId, area: null});
            const x = {
                ...(t.assignee ? {who: t.assignee} : {}),
                ...(t.subtasks.length ? {subs: t.subtasks.map((s, i) => ({id: now + i + n * 1000, text: s.text, done: s.done}))} : {}),
            };
            if (Object.keys(x).length) extra[key] = x;
            if (t.done) done[key] = now;
            added.tasks++;
        }
    };
    put(data.tasks, 'none', 'own');
    for (const p of data.projects) {
        let proj = projects.find((x) => norm(x.name) === norm(p.name));
        if (!proj) {
            proj = {id: `p-${now}-${n++}`, name: p.name, areas: []};
            projects.push(proj);
            added.projects++;
        }
        const phases = [...(phaseMap[proj.id] || [])];
        for (const ph of p.phases) {
            let hit = phases.find((x) => norm(x.label) === norm(ph.name));
            if (!hit) {
                hit = {id: `ph-${now}-${n++}`, label: ph.name};
                phases.push(hit);
                added.phases++;
            }
            put(ph.tasks, proj.id, hit.id);
        }
        if (phases.length) phaseMap[proj.id] = phases;
        put(p.tasks, proj.id, 'own');
    }
    return {state: {projects, phaseMap, userTasks, extra, done}, added};
}
