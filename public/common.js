// Shared by the map and the tips page: reference marks for notes, number formatting.
'use strict';

// Timetable-style reference marks. The same mark sits on the sheet and on the map.
const MARKS = {
  power: '†',   // no power, fuse, power near the limit
  idle: '○',    // idle machines: the same ring the map draws
  train: '§',   // train stopped or derailed
  storage: '¶', // storage full
  supply: '*',  // item short
};
function markFor(tip) {
  if (tip.source === 'ai') return 'AI';
  const t = String(tip.topic || '');
  if (/^machine:unpowered|^fuse|^power/.test(t)) return MARKS.power;
  if (/^machine:idle/.test(t)) return MARKS.idle;
  if (/^train/.test(t)) return MARKS.train;
  if (/^storage/.test(t)) return MARKS.storage;
  if (/^item/.test(t)) return MARKS.supply;
  return '·';
}
const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
const plural = (n, word) => `${fmtInt(n)} ${word}${n === 1 ? '' : 's'}`;
const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

// One note row: mark, text, time. Built with textContent only.
function noteItem(tip, fresh) {
  const li = document.createElement('li');
  const m = document.createElement('span');
  const mk = markFor(tip);
  m.className = mk === 'AI' ? 'mark ai' : 'mark';
  m.textContent = mk;
  m.setAttribute('aria-hidden', 'true');
  const p = document.createElement('span');
  p.textContent = tip.text;
  const time = document.createElement('time');
  time.className = 'num';
  time.dateTime = new Date(tip.time).toISOString();
  time.textContent = fmtTime(tip.time);
  li.append(m, p, time);
  if (fresh) li.classList.add('fresh');
  return li;
}
