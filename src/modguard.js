// Linux and Steam Deck: the one process that puts our mod in the game, run by the satiscope-guard user service
// (src/guardservice.js). The service also takes the mod out before every start and after every stop, so it is only in
// the game while this runs, in Game Mode too.
import {loadConfig} from './config.js';
import {watchMod} from './modinstall.js';

if (!process.env.SATISCOPE_GUARD) {
    // Run by hand, nothing would take the mod out again.
    console.log('modguard.js is run by the satiscope-guard service.');
    process.exit(1);
}
const cfg = loadConfig();
watchMod({
    enabled: cfg.gameMod !== false, fetch: () => loadConfig().updates?.enabled !== false, guarded: () => true,
    log: (line) => console.log(line),
});
setInterval(() => {}, 60 * 60 * 1000); // watchMod's own timers don't keep a process alive
