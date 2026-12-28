import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseRenderer,switchHref,switchLabel,fallbackNote,MODULE} from '../command/src/renderer.ts';

test('the flat standard map is the default on every device',()=>{
  assert.deepEqual(chooseRenderer(''),{id:'maplibre',reason:'default'});
  assert.deepEqual(chooseRenderer('?renderer=nonsense'),{id:'maplibre',reason:'default'});
  assert.equal(MODULE.maplibre,'watch-terrain-map');assert.equal(MODULE.three,'county-scene-map');
});
test('?renderer= picks either map by name',()=>{
  assert.deepEqual(chooseRenderer('?renderer=maplibre'),{id:'maplibre',reason:'requested'});
  assert.deepEqual(chooseRenderer('?renderer=three'),{id:'three',reason:'requested'});
});
test('the switch link names the other map explicitly and keeps other parameters and the place',()=>{
  assert.equal(switchHref('/command/','','#gauge-1','three'),'/command/?renderer=maplibre#gauge-1');
  assert.equal(switchHref('/command/','?exercise=1&renderer=maplibre','','maplibre'),'/command/?exercise=1&renderer=three');
  assert.equal(switchLabel('three'),'Use the standard map');
  assert.equal(switchLabel('maplibre'),'Use the 3D map');
});
test('a failed 3D map says so; a chosen or default map says nothing',()=>{
  assert.match(fallbackNote('failed'),/could not start/);
  for(const r of ['default','requested'])assert.equal(fallbackNote(r),'');
});
test('the 3D ground is the Overture map by default; ?ground=aerial shows air photos, and the switch keeps the place',async()=>{
  const {chooseGround,groundSwitchHref,groundSwitchLabel}=await import('../command/src/renderer.ts');
  assert.equal(chooseGround(''),'map');
  assert.equal(chooseGround('?ground=aerial'),'aerial');
  assert.equal(chooseGround('?ground=nonsense'),'map');
  assert.equal(groundSwitchHref('/command/','?renderer=three','#gauge-1','map'),'/command/?renderer=three&ground=aerial#gauge-1');
  assert.equal(groundSwitchHref('/command/','?ground=aerial','','aerial'),'/command/');
  assert.match(groundSwitchLabel('map'),/aerial/);
  assert.match(groundSwitchLabel('aerial'),/map ground/);
});
