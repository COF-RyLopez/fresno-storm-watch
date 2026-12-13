/** File side of the forecast archive: read existing record keys, append new NDJSON lines. */
import {readdir,readFile,appendFile,mkdir} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {recordKey} from './forecast-archive.mjs';

/** @param {string} name flag such as --archive @param {string} fallback @returns {string} */
export function argValue(name,fallback){const i=process.argv.indexOf(name);return i>0&&process.argv[i+1]?process.argv[i+1]:fallback;}

/** @param {string} root archive folder @returns {Promise<string[]>} every .ndjson path under root, relative */
export async function archiveFiles(root){
  const out=[];
  for(const kind of await readdir(root).catch(()=>[])){
    const files=await readdir(join(root,kind)).catch(()=>[]);
    for(const f of files)if(f.endsWith('.ndjson'))out.push(join(kind,f));
  }
  return out.sort();
}

/** @param {string} root @param {(record:object)=>boolean} [filter] @returns {Promise<object[]>} */
export async function readArchive(root,filter=()=>true){
  const out=[];
  for(const f of await archiveFiles(root))for(const line of (await readFile(join(root,f),'utf8')).split('\n'))if(line.trim()){const r=JSON.parse(line);if(filter(r))out.push(r);}
  return out;
}

/** @param {string} root @returns {Promise<Set<string>>} */
export async function readArchiveKeys(root){return new Set((await readArchive(root)).map(recordKey));}

/** @param {string} root @param {Map<string,object[]>} byPath @returns {Promise<number>} records written */
export async function appendRecords(root,byPath){
  let n=0;
  for(const [path,records] of byPath){
    const file=join(root,path);await mkdir(dirname(file),{recursive:true});
    records.sort((a,b)=>a.issued-b.issued);
    await appendFile(file,records.map(r=>JSON.stringify(r)).join('\n')+'\n','utf8');n+=records.length;
  }
  return n;
}
