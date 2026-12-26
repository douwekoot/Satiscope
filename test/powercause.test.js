import {test} from 'node:test';
import assert from 'node:assert/strict';
import {markPower} from '../src/powercause.js';
import {saveFacts} from '../src/savefacts.js';
import {SaveWriter} from './helpers/savefactory.js';

test('a save tells a missing wire, a switch that is off and a grid without a generator apart', () => {
    const w = new SaveWriter();
    const make = () => w.building('Build_ConstructorMk1_C');
    const [on, behind, dead, loose] = [make(), make(), make(), w.building('Build_ConstructorMk1_C', {powered: false})];
    const gen = w.building('Build_GeneratorCoal_C');
    const sw = w.building('Build_PowerSwitch_C', {powered: null, props: {mBuildingTag: {value: 'Steel'}}});
    w.part(`${gen}.powerInfo`, 'FGPowerInfoComponent', {mDynamicProductionCapacity: {value: 75}});
    w.circuit(1, [`${gen}.PowerInput`, `${on}.PowerInput`, `${sw}.PowerConnection1`]);
    w.circuit(2, [`${behind}.PowerInput`, `${sw}.PowerConnection2`]);
    w.circuit(3, [`${dead}.PowerInput`]);
    const why = Object.fromEntries(saveFacts(w.objects).machines.map((m) => [m.id, m.noPower]));
    assert.equal(why[on], undefined);
    assert.deepEqual(why[behind], {why: 'switch', name: 'Steel'});
    assert.deepEqual(why[dead], {why: 'source'});
    assert.deepEqual(why[loose], {why: 'wire'});
});

test('live data: a switch that is off explains a stopped machine on a circuit without power', () => {
    const at = (CircuitID, IsProducing = false) => ({IsProducing, PowerInfo: {CircuitID, CircuitGroupID: CircuitID < 0 ? -1 : CircuitID}});
    const getFactory = [at(1, true), at(2), at(-1), at(3)];
    markPower({
        getFactory,
        getPower: [{CircuitGroupID: 1, AssociatedCircuits: [1], PowerCapacity: 75}],
        getSwitches: [{SwitchTag: 'Steel', IsOn: false, Primary: 1, Secondary: 2}],
    });
    assert.deepEqual(getFactory.map((m) => m.NoPower), [undefined, {why: 'switch', name: 'Steel'}, {why: 'wire'}, undefined]);
});
