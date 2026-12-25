// The game calls every train "Train" until you name it. Unnamed ones are numbered by id, so the list, the map, alerts
// and analytics all call the same train the same thing. Ids count down as the game builds, so the oldest is Train 1.
const numberOf = (t) => Number(/\d+$/.exec(String(t.ID ?? ''))?.[0] ?? 0);

/** FRM getTrains with every unnamed train renamed "Train 1", "Train 2", ... */
export function namedTrains(list) {
    if (!Array.isArray(list)) return list;
    const order = list.filter((t) => t && typeof t === 'object').sort((a, b) => numberOf(b) - numberOf(a));
    const names = new Map(order.map((t, i) => [t, !t.Name || t.Name === 'Train' ? `Train ${i + 1}` : t.Name]));
    return list.map((t) => (names.has(t) ? {...t, Name: names.get(t)} : t));
}
