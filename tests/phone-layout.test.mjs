import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {UPRIGHT_PHONE} from '../command/src/phone-layout.ts';
import {answerLines} from '../command/src/weather-answers.ts';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const css=await read('command/src/style.css'),html=await read('command/index.html'),layout=await read('command/src/phone-layout.ts');

test('the phone layout in the page and in the styles start at the same size',()=>{
 assert(css.includes(`@media ${UPRIGHT_PHONE} {`));
});
test('every part the phone layout moves or uses is in the page',()=>{
 for(const [,id] of layout.matchAll(/\$\("([\w-]+)"\)/g))assert(html.includes(`id="${id}"`),id);
 for(const [,id] of layout.matchAll(/, "([\w-]+)"\]/g))assert(html.includes(`id="${id}"`),id);
});
test('parts only a phone has stay hidden everywhere else',()=>{
 assert.match(css,/\.phone-only,calcite-sheet:not\(:defined\) \{ display:none; \}/);
 for(const id of ['phone-menu-open','top-alert','phone-answer','phone-key','phone-fit','attention-map'])assert.match(html,new RegExp(`id="${id}"[^>]*class="phone-only`),id);
});
test('the answer fits two lines: the amount with its heaviest hours, or the headline with what it is about',()=>{
 const rain={state:'expected',headline:'Rain by Fri 4 AM',detail:'Up to 2.8 in by Mon 4 AM',at:1};
 assert.deepEqual(answerLines({...rain,extra:'Heaviest Fri 4 AM – 10 AM'},'rain'),['Up to 2.8 in by Mon 4 AM','Heaviest Fri 4 AM – 10 AM']);
 assert.deepEqual(answerLines(rain,'rain'),['Rain by Fri 4 AM','Up to 2.8 in by Mon 4 AM']);
 // A wind alert can expect more than the grid shows, so it is never dropped.
 assert.deepEqual(answerLines({state:'expected',headline:'Gusts to 21 mph',detail:'Shaver Lake, Fri 9 AM',at:1,extra:'Blizzard Warning'},'wind'),['Gusts to 21 mph. Shaver Lake, Fri 9 AM','Blizzard Warning']);
});
