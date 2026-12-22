// Tip rule: one tip when at least `atLeast` machines are paused by hand.
export function tips(summary, ctx) {
    const machines = summary?.machines;
    if (!machines?.paused || machines.paused < ctx.settings.atLeast) return [];
    return [{
        topic: 'paused', // the same topic is not repeated for 30 minutes, even when the number changes
        severity: 1,
        text: `${machines.paused} of ${machines.total} machines are paused: turn on the ones you still need.`,
    }];
}
