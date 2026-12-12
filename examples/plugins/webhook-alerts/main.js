export async function deliver(batch, ctx) {
    for (const alert of batch) {
        await ctx.fetch('https://hooks.example.com' + ctx.settings.path, {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({title: alert.title, body: alert.body}),
        });
    }
}
