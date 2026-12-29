/** Run by a person in their own Terminal: npm run set:tolthawk-token
 * Asks for a ToltHawk login, gets a token and stores it as this repository's TOLTHAWK_TOKEN secret. The password is not echoed or
 * saved, and the token is never printed. Use a ToltHawk login that can only view the public sensors, not an administrator's. */
import {spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {Writable} from 'node:stream';

const REPO='COF-RyLopez/fresno-storm-watch',SECRETS=`https://github.com/${REPO}/settings/secrets/actions/new`;
/** ToltHawk's guide does not show the reply, so accept the bare value or a single obvious field. @returns {string|null} */
export function tokenFrom(text){
 let body;try{body=JSON.parse(text);}catch{body=text;}
 const value=typeof body==='string'?body:Object.entries(body??{}).find(([k,v])=>/^(access_?)?token$/i.test(k)&&typeof v==='string')?.[1];
 const token=value?.trim().replace(/^"|"$/g,'');
 return token&&/^[\x21-\x7e]{16,8000}$/.test(token)&&!token.startsWith('<')?token:null;
}
function ask(question,hidden=false){
 return new Promise(resolve=>{
  let muted=false;
  const output=new Writable({write(chunk,encoding,done){if(!muted)process.stdout.write(chunk,encoding);done();}});
  const rl=createInterface({input:process.stdin,output,terminal:true});
  rl.question(question,answer=>{rl.close();if(hidden)process.stdout.write('\n');resolve(answer);});
  muted=hidden;
 });
}
async function main(){
 if(!process.stdin.isTTY){console.error('Run this in a Terminal window.');process.exitCode=1;return;}
 const email=(await ask('ToltHawk email: ')).trim(),password=await ask('ToltHawk password (not shown): ',true);
 const days=Number((await ask('Days until the token expires [90]: ')).trim()||90);
 if(!email||!password||!Number.isInteger(days)||days<1||days>366){console.error('An email, a password and 1 to 366 days are needed.');process.exitCode=1;return;}
 const response=await fetch('https://sensors.tolthawk.com/api/token',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({Email:email,Password:password,Expires:days}),signal:AbortSignal.timeout(30_000)});
 const token=response.ok?tokenFrom(await response.text()):null;
 if(!token){console.error(`ToltHawk did not return a token (HTTP ${response.status}). Its guide says only an Organization Administrator can get one.`);process.exitCode=1;return;}
 const until=new Date(Date.now()+days*86_400_000).toDateString();
 if(spawnSync('gh',['secret','set','TOLTHAWK_TOKEN','--repo',REPO],{input:token,stdio:['pipe','ignore','ignore']}).status===0){console.log(`Saved as the TOLTHAWK_TOKEN secret. It expires about ${until}.`);return;}
 if(spawnSync('pbcopy',{input:token}).status===0)console.log(`The token is on your clipboard. Open ${SECRETS}\nName: TOLTHAWK_TOKEN, paste it as the secret and save, then copy something else to clear it. It expires about ${until}.`);
 else{console.error('Could not reach the GitHub command line or the clipboard, so nothing was saved.');process.exitCode=1;}
}
if(import.meta.main)await main().catch(error=>{console.error(error.name==='TimeoutError'?'ToltHawk did not answer in 30 seconds.':'ToltHawk could not be reached.');process.exitCode=1;});
