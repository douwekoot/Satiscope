// Seven problems, of which the companion keeps five. The first one has machines to show on the map.
export async function problems(summary, ctx) {
    const live = await ctx.get('/api/live');
    return Array.from({length: 7}, (_, i) => ({
        key: `p${i + 1}`, title: `Test problem ${i + 1}`, where: 'Test place', loss: `${i + 1} parts`, body: `Do thing ${i + 1}.`,
        machines: i ? [] : (live.factories ?? []).slice(0, 2).map((m) => m.id),
    }));
}
