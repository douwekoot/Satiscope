'use strict';

// A satiscope:// link as Windows passes it on. Any website can open one, so src/friendfactories.js checks it again.
const LINK = /^satiscope:\/\/join\/?#[\w=&.:-]{20,300}$/;

/** The friend link among the app's arguments, or null. Two of them, or anything longer, is not ours. */
function linkIn(argv) {
    const found = argv.filter((a) => /^satiscope:/i.test(a));
    return found.length === 1 && LINK.test(found[0]) ? found[0] : null;
}

module.exports = {linkIn};
