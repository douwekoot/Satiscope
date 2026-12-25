import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {SaveEntity} from '@etothepii/satisfactory-file-parser';
import {markersFromPins, applyMarkers, writePinsSave, PIN_CATEGORY} from '../src/ingamepins.js';
import {entity, madeUpSave} from './helpers/madeupsave.js';

const other = {type: 'MapMarker', properties: {CategoryName: {value: 'Factories'}, Name: {value: 'Rotors'}}};
const ours = {type: 'MapMarker', properties: {CategoryName: {value: PIN_CATEGORY}, Name: {value: 'old'}}};
const fakeSave = () => ({levels: [{objects: [{typePath: '/Script/FactoryGame.FGMapManager', instanceName: 'Persistent_Level:PersistentLevel.MapManager', properties: {mMapMarkers: {values: [other, ours]}}}]}]});

test('pins become marker specs in cm; drawings and bad pins are skipped', () => {
    const {markers, skipped} = markersFromPins([
        {id: 'a', x: -812.5, y: 2250.86, title: 'Hub', kind: 'Base'},
        {id: 'b', x: 1, y: 2, title: 'Mind the gap', kind: 'Danger'},
        {id: 'c', x: 1, y: 2, title: '', kind: 'Note'},
        {id: 'd', x: 1, y: 2, title: 'Box', shape: 'rect'},
        {id: 'e', x: 'x', y: 2, title: 'Bad'}
    ]);
    assert.equal(skipped, 3);
    assert.deepEqual(markers.map((m) => [m.name, m.x, m.y, m.stamp]), [['Hub', -81250, 225086, false], ['Mind the gap', 100, 200, true]]);
});

test('applyMarkers replaces only our own category and keeps the rest', () => {
    const save = fakeSave();
    const r = applyMarkers(save, markersFromPins([{id: 'a', x: 1, y: 2, title: 'Hub', kind: 'Note'}]).markers);
    assert.deepEqual(r, {added: 1, removed: 1, kept: 1});
    const list = save.levels[0].objects[0].properties.mMapMarkers.values;
    assert.equal(list[0], other);
    const m = list[1].properties;
    assert.equal(m.Name.value, 'Hub');
    assert.equal(m.CategoryName.value, PIN_CATEGORY);
    assert.equal(m.Location.value.properties.X.value, 100);
    assert.equal(m.markerGuid.value.length, 4);
});

test('applyMarkers refuses a save without a marker list', () => {
    assert.throws(() => applyMarkers({levels: [{objects: []}]}, []), /no map marker list/);
});

test('writePinsSave refuses a save with an object the parser cannot read', async (t) => {
    const real = SaveEntity.SerializeData;
    t.mock.method(SaveEntity, 'SerializeData', (w, o) => {
        if (!o.instanceName.endsWith('Modded')) return real(w, o);
        w.writeInt32(0x7fffffff);
        w.writeInt32(12345);
    });
    const {dir, file} = await madeUpSave([entity('/Mod/Build_Mod.Build_Mod_C', 'Modded', 1, 2, 3)]);
    t.mock.restoreAll();
    t.mock.method(console, 'warn', () => {});
    const before = await readFile(file);
    await assert.rejects(writePinsSave({srcFile: file, pins: [{id: 'a', x: 1, y: 2, title: 'Hub', kind: 'Note'}], outDir: dir}), /read string/);
    assert.deepEqual(await readdir(dir), ['World.sav']);
    assert.deepEqual(await readFile(file), before);
});
