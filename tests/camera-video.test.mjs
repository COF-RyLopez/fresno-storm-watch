import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCameraVideo} from '../site/lib/camera-video.js';

const fakeVideo=()=>{const on={};return {hidden:true,paused:true,currentTime:0,addEventListener:(n,f)=>{on[n]=f;},fire:n=>on[n]?.(),pause(){},load(){},removeAttribute(){},
  canPlayType:()=>'maybe',async play(){this.paused=false;}};};
const URL_OK='https://wzmedia.dot.ca.gov/D6/c22.stream/playlist.m3u8';

test('starting a video never first reports it as closed, so the picture that was tapped stays open',async()=>{
  const video=fakeVideo(),said=[],player=createCameraVideo(video,(text,active)=>said.push([text,active]));
  await player.play(URL_OK);
  assert.deepEqual(said[0],['Starting the live video…',true]);
  assert.ok(said.every(([,active])=>active));
  video.fire('waiting');assert.ok(!said.some(([text])=>/Waiting/.test(text)),'the first wait is still the start');
  video.fire('playing');assert.match(said.at(-1)[0],/^Live video/);
  player.stop();assert.deepEqual(said.at(-1),['',false]);assert.equal(video.hidden,true);
});
test('a video that fails closes and says how to try again',async()=>{
  const video=fakeVideo(),said=[],player=createCameraVideo(video,(text,active)=>said.push([text,active]));
  await player.play(URL_OK);video.fire('error');
  assert.equal(said.at(-1)[1],false);assert.match(said.at(-1)[0],/not available right now\. Tap the picture to try again\.$/);assert.equal(player.active,false);
  await player.play('https://example.com/x.m3u8');assert.equal(said.at(-1)[1],false);
});
test('the camera picture is the play button: no second player or play link beside it',async()=>{
  const source=await readFile(new URL('../command/src/camera-panel.ts',import.meta.url),'utf8');
  assert.doesNotMatch(source,/"Play video"/);assert.match(source,/stage\.append\(video\)/);
});
