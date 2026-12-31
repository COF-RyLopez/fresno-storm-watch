import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FEEDS,failedFeeds,restore} from '../scripts/keep-published.mjs';

const sha=text=>createHash('sha256').update(text).digest('hex');
/** Serve `files` as the published site and restore `id` into an empty folder. */
async function run(id,files){
  const folder=await mkdtemp(join(tmpdir(),'keep-')),data=pathToFileURL(folder+'/');
  const fetchImpl=async url=>{const path=new URL(url).pathname.replace('/fresno-storm-watch/data/','');return path in files?new Response(files[path]):new Response('',{status:404});};
  try{
    const from=await restore(id,{fetchImpl,data}).catch(error=>error);
    const names=(await readdir(folder,{recursive:true,withFileTypes:true})).filter(e=>e.isFile()).map(e=>e.name).sort();
    return {from,names,read:name=>readFile(join(folder,name),'utf8')};
  }finally{setTimeout(()=>rm(folder,{recursive:true,force:true}),1000).unref();}
}

test('no collection step can stop the deploy, and each says what to do when it fails',async()=>{
  const workflow=await readFile(new URL('../.github/workflows/pages.yml',import.meta.url),'utf8');
  const verify=workflow.slice(workflow.indexOf('\n  verify:'),workflow.indexOf('\n  deploy:'));
  const steps=verify.split(/^      - /m).slice(1).filter(s=>s.includes("github.ref == 'refs/heads/main'")&&/^        run:/m.test(s));
  const ids=[];
  for(const step of steps){
    const name=step.split('\n')[0];
    assert.match(step,/^        continue-on-error: true$/m,name);
    if(step.includes('keep-published.mjs'))continue;
    const id=/^        id: (\S+)$/m.exec(step)?.[1];
    assert.ok(id&&Object.hasOwn(FEEDS,id),`${name} needs an id listed in FEEDS`);
    if(id!=='google-tiles')assert.match(step,/^        timeout-minutes: \d$/m,`${name} could hang the deploy`);
    ids.push(id);
  }
  assert.deepEqual([...ids].sort(),Object.keys(FEEDS).sort());
  // The map bundle copies the other feeds, so they are put back before it is built, and it is put back before anything reads it.
  const at=text=>{const i=verify.indexOf(text);assert.ok(i>0,text);return i;};
  const [first,second]=[...verify.matchAll(/run: node scripts\/keep-published\.mjs( map-pilot)?$/gm)];
  assert.ok(!first[1]&&second[1]);
  for(const id of ids.filter(id=>!['map-pilot','weather-replay','scar-estimate'].includes(id)))assert.ok(at(`id: ${id}\n`)<first.index,id);
  assert.ok(first.index<at('id: scar-estimate\n'),'the estimate reads the burn scar feed, so that is put back first');
  assert.ok(first.index<at('id: map-pilot\n')&&at('id: map-pilot\n')<second.index&&second.index<at('id: weather-replay\n')&&second.index<at('Upload public site only'));
});

test('only failed feed steps are handled',()=>{
  const steps={hrrr:{outcome:'failure'},wind:{outcome:'success'},mrms:{outcome:'cancelled'},snodas:{outcome:'skipped'},other:{outcome:'failure'}};
  assert.deepEqual(failedFeeds(steps),['hrrr','mrms']);
  assert.deepEqual(failedFeeds(steps,['map-pilot']),[]);
  assert.deepEqual(failedFeeds({}),[]);
});

test('a published feed returns unchanged with every file it names, keeping its own date',async()=>{
  const index=JSON.stringify({generatedAt:'2026-12-24T12:00:00Z',frames:[{file:'a.json'},{file:'b.json'}],total:'total-24h.json'});
  const {from,names,read}=await run('mrms',{'mrms/latest.json':index,'mrms/a.json':'A','mrms/b.json':'B','mrms/total-24h.json':'T'});
  assert.equal(from,'2026-12-24T12:00:00Z');
  assert.deepEqual(names,['a.json','b.json','latest.json','total-24h.json']);
  assert.equal(await read('mrms/latest.json'),index);
});

test('nothing is written when the published set is incomplete, altered, unsafe or itself a failure notice',async()=>{
  const pdf=text=>({'hanford-briefing.json':JSON.stringify({document:{sha256:sha('good'),previews:[]}}),'hanford-briefing-current.pdf':text});
  assert.deepEqual((await run('briefing',pdf('good'))).names,['hanford-briefing-current.pdf','hanford-briefing.json']);
  for(const [id,files,reason] of [
    ['briefing',pdf('changed'),/does not match/],
    ['hrrr',{'hrrr/latest.json':JSON.stringify({frames:[{file:'gone.json'}]})},/HTTP 404/],
    ['hrrr',{'hrrr/latest.json':JSON.stringify({frames:[{file:'../../../x.json'}]})},/Unexpected file name/],
    ['hrrr',{'hrrr/latest.json':JSON.stringify({schemaVersion:1,error:'HRRR collection failed'})},/marked unavailable/],
    ['wind',{},/HTTP 404/],
    ['wind',{'wind-latest.json':'<html>'},/JSON/]]){
    const {from,names}=await run(id,files);
    assert.match(String(from),reason);assert.deepEqual(names,[]);
  }
});

test('forecast clouds are put back with both the county copy and the coarser one around it',async()=>{
  const index={frames:[{file:'a.gz',sha256:sha('near'),wide:{file:'a-wide.gz',sha256:sha('far')}},{file:'b.gz',sha256:sha('old')}]};
  const files={'hrrr-clouds/latest.json':JSON.stringify(index),'hrrr-clouds/a.gz':'near','hrrr-clouds/a-wide.gz':'far','hrrr-clouds/b.gz':'old'};
  assert.deepEqual((await run('hrrr-clouds',files)).names,['a-wide.gz','a.gz','b.gz','latest.json']);
});
