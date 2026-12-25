// Worker thread of src/save.js readNewestSave: parses one save and sends back what the companion keeps of it.
import {parentPort, workerData} from 'node:worker_threads';
import {parseSave} from './save.js';

try {
    parentPort.postMessage({value: await parseSave(workerData.file, workerData.time)});
} catch (e) {
    parentPort.postMessage({error: e?.message ?? String(e)});
}
