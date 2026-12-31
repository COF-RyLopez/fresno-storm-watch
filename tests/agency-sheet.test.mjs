import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {PDFDocument,PDFName} from 'pdf-lib';
import {reportRecipients} from '../site/lib/agency-report.js';
import {agencyFile,agencySheet} from '../site/lib/agency-sheet.js';
import {whoToCall} from '../site/lib/watch-areas.js';
import {cityPdf} from '../command/src/city-pdf.ts';

const contacts=JSON.parse(await readFile(new URL('../site/data/water-contacts.json',import.meta.url),'utf8'));
const now=Date.parse('2026-12-30T14:48:00Z'),H=3600000,href='https://cof-rylopez.github.io/fresno-storm-watch/?code=secret#/watch?place=x';
const area=(key='los-gatos')=>({id:'river:'+key,key:'LGCC1',name:'Los Gatos Creek',point:[-120.47,36.21],headline:'Forecast to pass its 5.0 ft action stage Fri 1 AM. Now 2.6 ft.',source:'Source: National Weather Service river gauge and forecast.',who:whoToCall(contacts,'river:'+key)});
const level={units:'ft',observed:[{time:now-H,value:2.56}],forecast:[],stage:null};
const page=(a,to,over={})=>agencySheet({area:a,to,asks:[...to.asks,' '],by:'before Fri 1 AM',lines:['Rain at Coalinga: about 2.0 in by Sat 4 AM.'],level,title:'Los Gatos Creek near Coalinga',contacts,href,...over},now);

test('an agency page has the same asks as its email, each with a box to answer in',()=>{
 const a=area(),[to]=reportRecipients(a,contacts),s=page(a,to);
 assert.deepEqual(s.questions.map(q=>q.label.replace(' (before Fri 1 AM)','')),[...to.asks,'Is anything above wrong or missing?','Filled in by, phone, and time']);
 assert.match(s.questions[0].label,/\(before Fri 1 AM\)$/);assert.deepEqual(s.now.map(r=>[r.label,r.value]),[['Creek now','2.6 ft']]);
 assert.deepEqual(s.ahead.map(r=>[r.value,r.note]),[['Los Gatos Creek',a.headline],['Rain at Coalinga','About 2.0 in by Sat 4 AM.']]);
 assert.equal(s.link,'https://cof-rylopez.github.io/fresno-storm-watch/#/watch?place=river%3Alos-gatos');assert.doesNotMatch(JSON.stringify(s),/secret/);
 assert.equal(agencyFile(a,to,now),'los-gatos-creek-coalinga-storm-status-2026-12-30-0648.pdf');
});
test('what could not be read is said on the page',()=>{
 const a=area(),[to]=reportRecipients(a,contacts),s=page(a,to,{lines:[],alertsMissing:true});
 assert.match(s.gaps[0],/measured rain, the rain forecast/);assert.ok(s.ahead.some(r=>r.label==='Not checked'));
});
test('every agency of every area fits on one page, on a busy day, with boxes of its own',async()=>{
 const alerts=['Flood Watch','Flood Advisory','Wind Advisory','Winter Storm Warning'].map(name=>({name,alertTiming:{start:now,end:now+9e7}}));
 const sheets=Object.keys(contacts.areas).flatMap(k=>{const a=area(k);return reportRecipients(a,contacts).map(to=>page(a,to,{alerts}));});
 assert.equal(new Set(sheets.map(s=>s.id)).size,sheets.length);assert.ok(sheets.every(s=>/^[a-zA-Z0-9-]+$/.test(s.id)));
 const pdf=await PDFDocument.load(await cityPdf(sheets,null,'Agency reports')),fields=pdf.getForm().getFields();
 assert.equal(pdf.getPageCount(),sheets.length);assert.equal(fields.length,sheets.reduce((n,s)=>n+s.questions.length,0));
 for(const f of fields)for(const w of f.acroField.getWidgets())assert.ok(w.getRectangle().y>50,f.getName());
});
test('a long link stays inside the page',async()=>{
 const a={...area(),id:'burn-scar:68b988a1-c190-4f0c-9bea-a658d389d167'},[to]=reportRecipients(a,contacts),s=page(a,to,{href:'https://cof-rylopez.github.io/fresno-storm-watch/command/'});
 const pdf=await PDFDocument.load(await cityPdf([s])),notes=pdf.getPages()[0].node.Annots(),links=notes.asArray().map(r=>pdf.context.lookup(r)).filter(d=>d.get(PDFName.of('Subtype')).toString()==='/Link');
 assert.equal(links.length,1);assert.ok(links[0].get(PDFName.of('Rect')).asArray()[2].asNumber()<=572.01);
});
test('lakes and creeks past a limit bring in the owners their own record names',()=>{
 const names=k=>reportRecipients(area(k),contacts).map(p=>p.short);
 assert.deepEqual(names('san-joaquin-lower'),['Reclamation','Levee district','Friant Water','Central California Irrigation','Fresno','Mendota','Firebaugh']);
 assert.deepEqual(names('kings-lower'),['Army Corps','Kings River district','Sanger','Reedley','Kingsburg']);
});
test('an alert on the page says how sure its match is',()=>{
 const a=area(),[to]=reportRecipients(a,contacts),row=page(a,to,{alerts:[{name:'Flash Flood Warning',alertTiming:{end:now+3600000},note:'We could not tell.'}]}).ahead.find(r=>r.value==='Flash Flood Warning');
 assert.match(row.note,/\. We could not tell\.$/);
});
