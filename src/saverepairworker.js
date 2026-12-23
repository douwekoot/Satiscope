// Runs one save repair job off the companion's thread: parsing a big save takes seconds.
import {parentPort, workerData} from 'node:worker_threads';
import {inspectSave, movePlayerToHub} from './saverepair.js';

const {job, args} = workerData;
try {
    parentPort.postMessage({result: await (job === 'move' ? movePlayerToHub(args) : inspectSave(args.srcFile))});
} catch (e) {
    parentPort.postMessage({error: e.message});
}
