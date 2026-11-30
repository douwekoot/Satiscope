// Links between Work tasks and map pins. A task has `pins: [pinId]` (the older `pin: pinId` is read as one pin).
export const pinsOf = (t) => (Array.isArray(t?.pins) ? t.pins : t?.pin ? [t.pin] : []);
export const hasPin = (t, id) => pinsOf(t).includes(id);
