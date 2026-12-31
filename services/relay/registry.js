// The count of shares on the relay: anyone can make one, so there is a cap on how many there are and how many are new
// each day. A share is counted only after its host has signed (share.js).
export const MAX_SHARES = 2000; // times what one share may keep stays inside the free 5 GB for real sizes
export const MAX_NEW_PER_DAY = 100;

export class Registry {
    constructor(storage, {now = Date.now, maxShares = MAX_SHARES, maxNew = MAX_NEW_PER_DAY} = {}) {
        this.storage = storage;
        this.now = now;
        this.maxShares = maxShares;
        this.maxNew = maxNew;
    }

    async admit(id) {
        if (await this.storage.get(`s:${id}`)) return true;
        const day = new Date(this.now()).toISOString().slice(0, 10);
        const count = (await this.storage.get('count')) ?? 0;
        const today = await this.storage.get('day');
        const made = today?.day === day ? today.n : 0;
        if (count >= this.maxShares || made >= this.maxNew) return false;
        await this.storage.put({[`s:${id}`]: 1, count: count + 1, day: {day, n: made + 1}});
        return true;
    }

    async release(id) {
        if (!await this.storage.get(`s:${id}`)) return;
        await this.storage.delete(`s:${id}`);
        await this.storage.put('count', Math.max(0, ((await this.storage.get('count')) ?? 1) - 1));
    }
}
