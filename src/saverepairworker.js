// Runs one save repair job off the companion's thread: parsing a big save takes seconds.
import {parentPort, workerData} from 'node:worker_threads';
import {inspectSave, movePlayerToHub, removePlayer} from './saverepair.js';

const {job, args} = workerData;
try {
    const jobs = {inspect: () => inspectSave(args.srcFile), move: () => movePlayerToHub(args), remove: () => removePlayer(args)};
    parentPort.postMessage({result: await jobs[job]()});
} catch (e) {
    parentPort.postMessage({error: e.message});
}
