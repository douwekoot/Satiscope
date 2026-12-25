// Move a stuck player to the HUB in a COPY of a save.
//   node scripts/repair-save.js <save.sav>                 list the players
//   node scripts/repair-save.js <save.sav> <player id>     write "<save> (repaired).sav" beside it
//   add --remove to remove that player, with everything they carry, instead of moving them
import path from 'node:path';
import {inspectSave, movePlayerToHub, removePlayer} from '../src/saverepair.js';
import {gameRunning} from '../src/game.js';
import {USER_DIR} from '../src/config.js';

const remove = process.argv.includes('--remove');
const [srcFile, playerId] = process.argv.slice(2).filter((a) => a !== '--remove');
if (!srcFile) {
    console.error('usage: node scripts/repair-save.js <save.sav> [player id [--remove]]');
    process.exit(1);
}
try {
    if (!playerId) console.dir(await inspectSave(srcFile), {depth: null});
    else {
        if (process.platform === 'win32' && await gameRunning(true)) throw new Error('close Satisfactory first');
        console.log(await (remove ? removePlayer : movePlayerToHub)({
            srcFile, playerId, outDir: path.dirname(path.resolve(srcFile)), backupDir: USER_DIR ? path.join(USER_DIR, 'backups', 'before-repair') : undefined
        }));
    }
} catch (e) {
    console.error(e.message);
    process.exit(1);
}
