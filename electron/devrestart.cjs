// From source only: restarting the companion switches sharing off and ends its tunnel, and a new tunnel address can take
// many minutes to work. So a restart asked for while sharing is on waits until it is off.

/**
 * @param sharing async () => is sharing on? No answer counts as off, so a broken companion still restarts
 * @param restart runs once sharing is off, however often it was asked for
 * @returns ask()
 */
function restartWhenNotSharing({sharing, restart, everyMs = 5000, log = () => {}}) {
    let waiting = false;
    return async function ask() {
        if (waiting) return;
        waiting = true;
        let told = false;
        while (await sharing().catch(() => false)) {
            if (!told) log('source changed; the companion restarts when sharing is off');
            told = true;
            await new Promise((r) => setTimeout(r, everyMs));
        }
        waiting = false;
        restart();
    };
}

module.exports = {restartWhenNotSharing};
