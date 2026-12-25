// Problem rule: one problem on the Dashboard while at least `atLeast` machines are paused by hand.
export async function problems(summary, ctx) {
    const machines = summary?.machines;
    if (!machines?.paused || machines.paused < ctx.settings.atLeast) return [];
    const live = await ctx.get('/api/live');
    return [{
        key: 'paused', // the same key is the same problem, so Mark fixed and Snooze keep working when the number changes
        title: 'Machines paused',
        loss: `${machines.paused} of ${machines.total} machines`,
        body: 'Turn on the ones you still need.',
        machines: (live.factories ?? []).filter((m) => m.state === 'paused').map((m) => m.id), // for the list and Show on map
    }];
}
