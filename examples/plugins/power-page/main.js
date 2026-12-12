// Alert rule: one alert per circuit that uses more than the limit set in the plugin's options.
export function rules(summary, ctx) {
    const limit = ctx.settings.limitPct;
    return (summary?.power?.circuits ?? [])
        .filter((c) => typeof c.usagePct === 'number' && c.usagePct > limit)
        .map((c) => ({
            key: `circuit-${c.id}`,
            title: `Circuit ${c.id} is above ${limit}%`,
            body: `It uses ${Math.round(c.usagePct)}% of its capacity.`,
        }));
}
