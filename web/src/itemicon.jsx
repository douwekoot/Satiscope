// Game icon of an item, from /api/icon/<name> (src/icons.js: local cache, filled on demand from the wiki or FRM's Icons folder).
// Shows nothing when the game has no icon for it, so text-only rows stay as they were.
import {useState} from 'react';
import {useCompanion} from './companion.jsx';

// Names that failed: { until, wait }. Asked again after a minute, then after twice as long each time, at most an hour:
// the companion may only have been restarting, or FRM had not written the icon yet.
const missing = new Map();

export function ItemIcon({name, size = 16, style}) {
    const [, bump] = useState(0);
    const guest = !!useCompanion()?.guest; // the share port serves no icons, and each try counts against the friend's limit
    if (guest || !name || missing.get(name)?.until > Date.now()) return null;
    return <img src={`/api/icon/${encodeURIComponent(name)}`} alt="" width={size} height={size} loading="lazy"
                style={{verticalAlign: '-3px', marginRight: 6, flex: 'none', ...style}}
                onError={() => {
                    const old = missing.get(name);
                    if (!(old?.until > Date.now())) { // the same icon can stand on the page more than once
                        const wait = Math.min(3600e3, old ? old.wait * 2 : 60e3);
                        missing.set(name, {until: Date.now() + wait, wait});
                    }
                    bump((x) => x + 1);
                }}/>;
}
