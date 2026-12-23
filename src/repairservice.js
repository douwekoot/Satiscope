// Save repair behind GET and POST /api/repair: which saves there are, who is in one, and moving a player to the HUB.
// A save is named by its path inside the save folder and only ever looked up in the folder's own list.
import path from 'node:path';
import {Worker} from 'node:worker_threads';
import {defaultSaveDir, saveFiles} from './save.js';

const LISTED = 15;

/** A refusal the page shows as it is (409), unlike a fault. */
export class RepairRefused extends Error {}

function inWorker(job, args) {
    return new Promise((resolve, reject) => {
        const w = new Worker(new URL('./saverepairworker.js', import.meta.url), {workerData: {job, args}});
        w.once('message', (m) => (m.error ? reject(new RepairRefused(m.error)) : resolve(m.result)));
        w.once('error', reject);
        w.once('exit', () => reject(new Error('The repair stopped before it was done')));
    });
}

export class SaveRepair {
    constructor({saveDir = defaultSaveDir(), backups = null} = {}) {
        this.saveDir = saveDir ? path.resolve(saveDir) : null;
        this.backups = backups; // SaveBackups: the original is copied into its folder before a repair
        this.busy = false;
    }

    async #files() {
        if (!this.saveDir) return [];
        const files = await saveFiles(this.saveDir).catch(() => []);
        return files.slice(0, LISTED).map((f) => ({...f, id: path.relative(this.saveDir, f.file).split(path.sep).join('/')}));
    }

    async list() {
        const saves = (await this.#files()).map((f) => ({id: f.id, name: path.basename(f.file, '.sav'), time: f.time}));
        return {saves, problem: this.backups?.problem() ?? null};
    }

    async #one(job) {
        if (this.busy) throw new RepairRefused('Another save is still being read');
        this.busy = true;
        try {
            return await job();
        } finally {
            this.busy = false;
        }
    }

    async #file(id) {
        const found = (await this.#files()).find((f) => f.id === id);
        if (!found) throw new RepairRefused('No such save');
        return found.file;
    }

    inspect(id) {
        return this.#one(async () => inWorker('inspect', {srcFile: await this.#file(id)}));
    }

    move(id, playerId) {
        return this.#one(async () => {
            const why = this.backups ? this.backups.problem() : 'No backups in this companion';
            if (why) throw new RepairRefused(why);
            const srcFile = await this.#file(id);
            const r = await inWorker('move', {
                srcFile, playerId, outDir: path.dirname(srcFile), backupDir: path.join(this.backups.root, 'before-repair')
            });
            return {name: path.basename(r.file, '.sav'), to: r.to};
        });
    }
}

/** --demo: one made-up save, nothing read or written. */
export class DemoSaveRepair {
    async list() {
        return {saves: [{id: 'demo/Demo world.sav', name: 'Demo world', time: Date.now() - 300000}], problem: null};
    }

    async inspect() {
        return {hub: {x: 0, y: 0, z: 20}, players: [{id: 'demo-1', x: 1900, y: 980, z: -900}, {id: 'demo-2', x: 30, y: 18, z: 24}]};
    }

    async move() {
        return {name: 'Demo world (repaired)', to: {x: 0, y: 0, z: 25}};
    }
}
