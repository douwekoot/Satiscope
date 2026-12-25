import {test} from 'node:test';
import assert from 'node:assert/strict';
import {namedTrains} from '../src/trainnames.js';

test('unnamed trains are numbered oldest first, your names stay', () => {
    const out = namedTrains([
        {ID: 'BP_Train_C_2145', Name: 'Train'},
        {ID: 'BP_Train_C_2147', Name: 'Train'},
        {ID: 'BP_Train_C_2146', Name: 'Coal Express'},
    ]);
    assert.deepEqual(out.map((t) => t.Name), ['Train 3', 'Train 1', 'Coal Express']);
});
