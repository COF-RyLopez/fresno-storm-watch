import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';

const root=new URL('../',import.meta.url),read=path=>readFile(new URL(path,root),'utf8');
const plain=text=>text.replace(/<[^>]+>/g,'').replaceAll('&amp;','&').replace(/\s+/g,' ').trim();
const guide=await read('site/how-to.html'),app=await read('command/index.html'),answers=await read('command/src/weather-answers.ts');
const named=new Set([...guide.matchAll(/<b>([\s\S]*?)<\/b>/g)].map(m=>plain(m[1])));
/** A pull request fails here. On main it only warns, because a failed test there stops the storm data from being published (2026-12-30). */
const must=(ok,text)=>{if(process.env.GITHUB_REF!=='refs/heads/main')assert(ok,text);else if(!ok)console.log(`::warning file=site/how-to.html::${text}`);};

test('every name the how-to guide gives is still in Command',async()=>{
 const sources=await Promise.all((await readdir(new URL('command/src/',root))).filter(n=>n.endsWith('.ts')).map(n=>read('command/src/'+n)));
 const command=[app.replaceAll('&amp;','&').replace(/\s+/g,' '),...sources].join(' ');
 assert(named.size>30);
 for(const name of named)must(command.includes(name),`The guide says “${name}”, which Command no longer shows. Update site/how-to.html.`);
});
test('the guide covers every weather layer and every Explore button',()=>{
 const layers=[...answers.matchAll(/\{ id: "[^"]+", name: "([^"]+)"/g)].map(m=>m[1]);
 const explore=[...app.matchAll(/<button id="explore-[^"]+">([\s\S]*?)<\/button>/g)].map(m=>plain(m[1]));
 assert(layers.length>=8&&explore.length>=15);
 for(const name of [...layers,...explore])must(named.has(name),`“${name}” is new in Command. Add it to site/how-to.html and change its date.`);
});
test('links in the printed part are full addresses, so a PDF works wherever it was made',()=>{
 const links=[...guide.match(/<main>[\s\S]*<\/main>/)[0].matchAll(/href="([^"]*)"/g)].map(m=>m[1]);
 assert(links.length>=1);
 for(const link of links)must(link.startsWith('https://'),`The guide links to “${link}”. Use the full https address.`);
});
test('Command links to the guide and to its print window',()=>{
 assert(app.includes('href="../how-to.html"')&&app.includes('href="../how-to.html#print"'));
});
