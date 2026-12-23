// Game icon of an item, from /api/icon/<name> (src/icons.js: FRM's Icons folder, cached by the companion).
// Shows nothing when the game has no icon for it, so text-only rows stay as they were.
import {useState} from 'react';
import {useCompanion} from './companion.jsx';

const missing = new Set(); // names that answered 404 this session: not asked again

export function ItemIcon({name, size = 16, style}) {
    const [, bump] = useState(0);
    const guest = !!useCompanion()?.guest; // the share port serves no icons, and each try counts against the friend's limit
    if (guest || window.satiscopeDemo || !name || missing.has(name)) return null;
    return <img src={`/api/icon/${encodeURIComponent(name)}`} alt="" width={size} height={size} loading="lazy"
                style={{verticalAlign: '-3px', marginRight: 6, flex: 'none', ...style}}
                onError={() => {
                    missing.add(name);
                    bump((x) => x + 1);
                }}/>;
}
