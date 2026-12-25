// What you do with a doctor diagnosis, kept in the browser like the Dashboard's problem list:
// - Resolve, Snooze and Dismiss use the same remembered list as Mark fixed, Snooze and Dismiss (`sc-hidden`, key
//   `doc-<diagnosis key>`), so a diagnosis hidden here is hidden on the Dashboard too.
//   Resolve ends when the doctor stops reporting the diagnosis (it returns as new if it comes back). Snooze ends at
//   its time, default 1 hour (setting `sc-doc-snooze`, minutes, on the Settings page). Dismiss stays until restored.
// - Each fix has a stable key (`fix:<diagnosis>:<n>`): its tick is the Work page's check-off (`sc-work-done`), and
//   "Add to Work" makes the Work task with that key. When every fix of a diagnosis is ticked the diagnosis resolves
//   by itself (`useDoctorLifecycle`, mounted once in the app shell so it works from any page).
import {useEffect} from 'react';
import {App as AntApp, Button} from 'antd';
import dayjs from 'dayjs';
import {useStore} from './store.js';
import {undoHidden} from './hidden.js';
import {doctorGone, followSeen, staleTicks} from './doctorseen.js';
import {canWriteBoard} from './boardstore.js';
import {useCompanion} from './companion.jsx';

export const SNOOZE_OPTIONS = [[15, '15 minutes'], [60, '1 hour'], [240, '4 hours'], [1440, '1 day']];
export const SNOOZE_DEFAULT = 60;
export const fixKey = (diag, i) => `fix:${diag}:${i}`;
export const hidKey = (diag) => `doc-${diag}`;
export const hiddenNow = (h, now = Date.now()) => !!h && !(h.how === 'snoozed' && h.at && h.at <= now);
/* A snooze as it is stored: the time of day to show and the moment it ends. */
export const snoozeUntil = (mins) => {
    const at = dayjs().add(mins, 'minute');
    return {label: at.format('HH:mm'), at: at.valueOf()};
};
export const minLabel = (m) => (SNOOZE_OPTIONS.find(([v]) => v === m) || [m, `${m} min`])[1];
export const isEitherFix = (d) => (d?.fixes?.length || 0) > 1 && d.fixes.slice(1).some(([w]) => /^Or\b/i.test(w || ''));
const HOW = {fixed: 'Marked fixed', snoozed: 'Snoozed', hidden: 'Dismissed'};
export const HOW_LABEL = HOW;

/* Resolve, snooze, dismiss and restore one diagnosis, each with a message and Undo. */
export function useDoctorActions() {
    const {message} = AntApp.useApp();
    const [hid, setHid] = useStore('sc-hidden', {});
    const [snoozeMin] = useStore('sc-doc-snooze', SNOOZE_DEFAULT);
    const apply = (d, how, until, text) => {
        const next = {...hid, [hidKey(d.key)]: {how, until: until?.label, at: until?.at}};
        const undo = undoHidden(hid, next, setHid);
        setHid(next);
        const mk = `doc-${how}-${Date.now()}`;
        message[how === 'fixed' ? 'success' : 'info']({
            key: mk, duration: 6,
            content: <span><b>{HOW[how]}.</b> {text} <Button size="small" type="link" onClick={() => {
                undo();
                message.destroy(mk);
            }}>Undo</Button></span>,
        });
    };
    const resolve = (d) => apply(d, 'fixed', null, 'It comes back if the doctor still finds it.');
    const snooze = (d, mins = snoozeMin) => {
        const until = snoozeUntil(mins);
        apply(d, 'snoozed', until, `Hidden until ${until.label}.`);
    };
    const dismiss = (d) => apply(d, 'hidden', null, 'Hidden until you restore it.');
    const restore = (d) => {
        const n = {...hid};
        delete n[hidKey(d.key)];
        setHid(n);
    };
    return {hid, resolve, snooze, dismiss, restore, snoozeMin};
}

/* Watches the doctor: resolves a diagnosis when all its fixes are ticked, and tidies up when it goes away. */
export function useDoctorLifecycle() {
    const {message} = AntApp.useApp();
    const c = useCompanion();
    const doc = c.live?.doctor;
    const [done, setDone] = useStore('sc-work-done', {});
    const [hid, setHid] = useStore('sc-hidden', {});
    const [auto, setAuto] = useStore('sc-doc-auto', {});
    const [seen, setSeen] = useStore('sc-doc-seen', null);
    const sig = JSON.stringify([(doc?.diagnoses || []).map((d) => [d.key, d.fixes?.length]), doc?.pendingKeys, seen, done, hid, auto, !!doc?.paused, Math.floor(Date.now() / 60000)]);
    useEffect(() => {
        if (!doc) return;
        const list = doc.diagnoses || [];
        // A diagnosis that comes back starts clean: ticks from before this time are forgotten.
        const ns = followSeen(doc, seen);
        const stale = staleTicks(ns, done);
        const nd = {...done};
        for (const f of stale) delete nd[f];
        const fixed = (d) => d.fixes?.length && (isEitherFix(d)
            ? d.fixes.some((_, i) => nd[fixKey(d.key, i)])
            : d.fixes.every((_, i) => nd[fixKey(d.key, i)]));
        let nh = hid;
        let na = auto;
        let hidChanged = false;
        let doneChanged = stale.length > 0;
        let autoChanged = false;
        const resolved = [];
        for (const d of list) {
            if (!auto[d.key] && !hid[hidKey(d.key)] && fixed(d)) {
                if (!hidChanged) {
                    nh = {...nh};
                    na = {...na};
                    hidChanged = true;
                    autoChanged = true;
                }
                nh[hidKey(d.key)] = {how: 'fixed'};
                na[d.key] = true;
                resolved.push(d);
            }
        }
        // A diagnosis that is gone (and the game running) is over: forget its ticks so it starts clean if it comes back.
        if (!doc.paused) {
            for (const k of Object.keys(auto)) {
                if (!doctorGone(doc, k)) continue;
                if (!autoChanged) {
                    na = {...na};
                    autoChanged = true;
                }
                delete na[k];
                for (const f of Object.keys(nd)) if (f.startsWith(`fix:${k}:`)) {
                    delete nd[f];
                    doneChanged = true;
                }
            }
        }
        // Resolved ends when the doctor stops reporting it; a snooze ends at its time.
        for (const [k, v] of Object.entries(nh)) {
            if (!k.startsWith('doc-')) continue;
            if ((v.how === 'fixed' && doctorGone(doc, k.slice(4))) || (v.how === 'snoozed' && v.at && v.at <= Date.now())) {
                if (!hidChanged || nh === hid) {
                    nh = {...nh};
                    hidChanged = true;
                }
                delete nh[k];
            }
        }
        if (doneChanged && canWriteBoard()) setDone(nd);
        if (hidChanged) setHid(nh);
        if (autoChanged) setAuto(na);
        if (ns !== seen) setSeen(ns);
        resolved.forEach((d) => {
            const mk = `doc-auto-${d.key}`;
            message.success({
                key: mk, duration: 6,
                content: <span><b>Marked fixed.</b> {isEitherFix(d) ? `A fix for ${d.title} is done.` : `All fixes for ${d.title} are done.`} <Button size="small" type="link"
                                                                                          onClick={() => {
                                                                                              const h = {...nh};
                                                                                              delete h[hidKey(d.key)];
                                                                                              setHid(h);
                                                                                              const dn = {...nd};
                                                                                              d.fixes.forEach((_, i) => delete dn[fixKey(d.key, i)]);
                                                                                              setDone(dn);
                                                                                              const a = {...na};
                                                                                              delete a[d.key];
                                                                                              setAuto(a);
                                                                                              message.destroy(mk);
                                                                                          }}>Undo</Button></span>,
            });
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sig]);
}
