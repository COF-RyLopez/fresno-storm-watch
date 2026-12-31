/** What Fresno County's cities put on their own websites about storms: titles, dates and links only. Writes site/data/city-posts-latest.json.
 *  Reads published feeds and news lists, about every 30 minutes. A city that fails keeps its last good items and says so.
 *  Reedley, Fowler and Mendota turn automated readers away, so they are never requested. Social media is never read. */
import {CITIES,validateCityPosts} from '../site/lib/city-model.js';
import {bounded,loadPrevious,writeAtomic} from './lib/snapshot-io.mjs';

const OUTPUT=new URL('../site/data/city-posts-latest.json',import.meta.url);
const PUBLISHED='https://cof-rylopez.github.io/fresno-storm-watch/data/city-posts-latest.json';
const MAX_BYTES=3_000_000,TIMEOUT_MS=20_000,REFRESH=25*60000,KEEP=14*86400000,MAX_POSTS=4;
const civic={alerts:'RSSFeed.aspx?ModID=63&CID=All-0',posts:'RSSFeed.aspx?ModID=1&CID=All-newsflash.xml',read:'rss'};
const wordpress={posts:'feed/',read:'rss'},revize={posts:'newslist.php',read:'revize'};
/** By city name. Fresno's feed carries department news with no storm posts, but it is live, so it is read. Firebaugh's stopped in 2020 and San Joaquin's is empty. */
export const FEEDS=Object.freeze({Coalinga:civic,Kerman:civic,Kingsburg:civic,Parlier:civic,Sanger:civic,Huron:wordpress,'Orange Cove':wordpress,Fresno:wordpress,Clovis:revize,Selma:revize});

const STORM=/\b(?:storms?|stormwater|floods?|flooding|flooded|sand\s?bags?|rain(?:fall|s|y)?|weather|winds?|windy|power outages?|evacuat\w*|(?:warming|cooling) cent(?:er|re)s?|shelters?|road closures?|roads? closed|street closures?|emergency (?:alert|notice|declaration|proclamation|operations)|local emergency|snow|freez\w*|boil water)\b/i;
export const stormPost=title=>STORM.test(title)&&!/\banimal shelter|shelter (?:pets?|dogs?|cats?)|brainstorm/i.test(title);
const NAMED={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',rsquo:'’',lsquo:'‘',ldquo:'“',rdquo:'”',hellip:'…'};
const char=n=>n>31&&n<0x110000?String.fromCodePoint(n):' ';
const decode=s=>s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi,(m,h,d,n)=>h?char(parseInt(h,16)):d?char(+d):NAMED[n]??m);
/** Text of a title. Tags go before and after decoding, because some feeds escape their markup. */
const clean=s=>{const t=decode(decode(String(s??'').replace(/<!\[CDATA\[|\]\]>/g,'').replace(/<[^>]*>/g,' ')).replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();return t.length>160?t.slice(0,159)+'…':t;};
/** https on the city's own host, or null. */
const ownLink=(href,site)=>{try{const u=new URL(decode(String(href).replace(/<!\[CDATA\[|\]\]>/g,'').trim()),site),host=new URL(site).hostname,bare=h=>h.replace(/^www\./,'');if(bare(u.hostname)!==bare(host)||!/^https?:$/.test(u.protocol))return null;u.protocol='https:';u.hostname=host;u.port='';return u.href;}catch{return null;}};
const iso=(value,now)=>{const t=Date.parse(value);return Number.isFinite(t)&&t<=now+600000?new Date(t).toISOString():null;};

/** @param {string} xml @returns {{title:string,url:string,time:string|null}[]} */
export function parseRss(xml,site,now=Date.now()){
 if(!/<rss[\s>]/i.test(xml)||!/<channel[\s>]/i.test(xml))throw Error('City feed is not the expected RSS');
 return [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)].flatMap(([,b])=>{
  const field=n=>b.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`,'i'))?.[1]??'';
  const title=clean(field('title'));
  return title?[{title,url:ownLink(field('link'),site)||site,time:iso(clean(field('pubDate')),now)}]:[];
 });
}
/** Clovis and Selma publish a plain news list: a date, then a linked headline. Dates carry no hour, so noon Pacific stands for the day. */
export function parseRevize(html,site,now=Date.now()){
 const rows=[...html.matchAll(/class="news-date"[^>]*>([\s\S]*?)<\/div>([\s\S]*?)(?=class="news-date"|$)/gi)];
 if(!rows.length)throw Error('City news list has a new layout');
 return rows.flatMap(([,date,b])=>{
  const title=clean(b.match(/class="news-title"[^>]*>([\s\S]*?)<\/h\d>/i)?.[1]),day=clean(date),href=b.match(/href="([^"]*news_detail[^"]*)"/i)?.[1];
  if(!title)return [];
  const t=Date.parse(day+' 20:00 UTC');
  return [{title,url:href&&ownLink(href,site)||site,time:Number.isFinite(t)?new Date(Math.min(t,now)).toISOString():null}];
 });
}
const READ={rss:parseRss,revize:parseRevize};

/** @param {{previous?:any,fetchImpl?:typeof fetch,now?:number}} options */
export async function collectCityPosts({previous=null,fetchImpl=fetch,now=Date.now()}={}){
 const get=async url=>(await bounded(await fetchImpl(url,{headers:{accept:'application/rss+xml, text/xml, text/html'},redirect:'follow',signal:AbortSignal.timeout(TIMEOUT_MS)}),MAX_BYTES,'City site','City page too large')).toString('utf8');
 const cities=await Promise.all(CITIES.filter(c=>FEEDS[c.name]).map(async c=>{
  const feed=FEEDS[c.name],before=previous?.cities.find(p=>p.id===c.id);
  if(before?.checked&&!before.error&&now-Date.parse(before.checked)<REFRESH)return before;
  try{
   // One request at a time to any one city.
   const alerts=feed.alerts?READ[feed.read](await get(c.site+feed.alerts),c.site,now).slice(0,6):null;
   const posts=READ[feed.read](await get(c.site+feed.posts),c.site,now).filter(p=>stormPost(p.title)&&p.time&&now-Date.parse(p.time)<=KEEP)
    .sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)).slice(0,MAX_POSTS);
   return {id:c.id,checked:new Date(now).toISOString(),error:null,alerts,posts};
  }catch(error){return {id:c.id,checked:before?.checked??null,error:String(error?.message||'City site unavailable').slice(0,160),alerts:before?.alerts??null,posts:before?.posts??[]};}
 }));
 return validateCityPosts({schemaVersion:1,note:'Titles, dates and links from city websites. An empty list does not mean a city has no storm problems.',generatedAt:new Date(now).toISOString(),cities},now);
}
export async function run({output=OUTPUT,fetchImpl=fetch,now=Date.now(),log=console.log}={}){
 try{
  const previous=await loadPrevious(output,d=>validateCityPosts(d,now),'Previous city posts unavailable:',{url:PUBLISHED,future:'Published collection time is in the future.',warning:'Published city posts unavailable; using local fallback:'});
  const snapshot=await collectCityPosts({previous,fetchImpl,now});
  await writeAtomic(output,JSON.stringify(snapshot,null,2)+'\n');
  log(JSON.stringify({event:'city-posts-collection',cities:snapshot.cities.map(c=>({id:c.id,alerts:c.alerts?.length??null,posts:c.posts.length,error:c.error}))}));
  return snapshot;
 }catch(error){log(JSON.stringify({event:'city-posts-collection',published:false,error:String(error?.message).slice(0,180)}));return null;}
}
if(import.meta.main)await run();
