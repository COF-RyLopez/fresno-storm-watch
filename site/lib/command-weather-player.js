import {createWeatherFrameCache} from './weather-frame-cache.js';

const WAITING=300;
/** Serial published-frame playback. Keep a few frames, never skip a gap or loop time. With `glide`, each frame moves into the
 *  next over that many milliseconds and playback has no stops; a pause settles on a published frame. */
/**
 * @template Frame, Value
 * @param {import("../../command/src/module-contracts.ts").PlaybackOptions<Frame, Value>} options
 * @returns {import("../../command/src/module-contracts.ts").ForecastPlayback}
 */
export function createForecastPlayback({frames,load,render,validate=async()=>{},changed=()=>{},available=()=>true,
  reducedMotion=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  dwell=1800,glide=()=>0,ahead=1,settle=()=>{},firstPlayable=0,startAt=firstPlayable,schedule=setTimeout,cancel=clearTimeout}) {
  const cache=createWeatherFrameCache(ahead+2);
  const gliding=()=>reducedMotion()?0:glide();
  let generation=0,selectionVersion=0,index=-1,playing=false,destroyed=false,timer,presenting;
  const report=(status,error)=>changed({status,error,playing,index,count:frames.length});
  function pause(){if(playing)settle();generation++;playing=false;cancel(timer);cache.cancelPending();if(!destroyed)report('paused');}
  const valid=run=>!destroyed&&generation===run;
  const read=at=>cache.get(at,signal=>load(frames[at],signal));
  /** Fetch and check a frame before it is needed, so the move into it starts on time. */
  const ready=async at=>{const value=await read(at);await validate(value,frames[at]);return value;};
  const warm=at=>{for(let i=at;i<=Math.min(frames.length-1,at+ahead-1);i++)void ready(i).catch(()=>{});};
  async function show(at,run,durationMs) {
    const selection=selectionVersion;
    if(at<0||at>=frames.length||!valid(run))return false;
    try {
      const value=await read(at);
      if(!valid(run))return false;
      await validate(value,frames[at]);
      if(!valid(run))return false;
      const drawing=Promise.resolve(render(value,frames[at],at,durationMs?{durationMs}:{}));if(durationMs)warm(at+1);presenting=drawing;
      try{await drawing;}finally{if(presenting===drawing)presenting=undefined;}
      if(destroyed||selection!==selectionVersion)return false;
      index=at;
      if(!valid(run)){if(!playing)report('paused');return false;}
      return true;
    } catch(error) {
      if(valid(run)){playing=false;cancel(timer);report('error',error);}
      return false;
    }
  }
  async function prepare(run) {
    if(!valid(run)||!playing)return false;
    if(!available()){pause();return false;}
    if(index>=frames.length-1){playing=false;report('paused');return false;}
    if(gliding()){
      // The next move begins as this one ends. Say so only when the network, not the map, is holding it up.
      const waiting=setTimeout(()=>{if(valid(run)&&playing)report('buffering');},WAITING);
      try{await ready(index+1);}
      catch(error){if(valid(run)){playing=false;report('error',error);}return false;}
      finally{clearTimeout(waiting);}
      if(!valid(run)||!playing)return false;
      report('playing');
      queueMicrotask(()=>void advance(run));return true;
    }
    // Start the dwell clock while prefetching, instead of adding fetch time to every frame.
    timer=schedule(()=>advance(run),dwell);
    try {await read(index+1);}
    catch(error){if(valid(run)){playing=false;cancel(timer);report('error',error);}return false;}
    if(!valid(run)||!playing)return false;
    if(!available()){pause();return false;}
    report('playing');return true;
  }
  async function advance(run) {
    if(!valid(run)||!playing)return;
    if(!available()){pause();return;}
    const durationMs=gliding();
    if(!durationMs)report('buffering');
    if(await show(index+1,run,durationMs))await prepare(run);
  }
  return {
    get playing(){return playing;},
    async select(at){selectionVersion++;pause();const run=generation;report('loading');const ok=await show(at,run);if(ok)report('paused');return ok;},
    async play({automatic=false}={}) {
      if(destroyed||playing||frames.length-firstPlayable<2||!available()||automatic&&reducedMotion())return false;
      pause();const run=generation;playing=true;report('buffering');
      // Pause may finish one in-flight visual transition. Resume from its committed frame.
      if(presenting){try{await presenting;}catch{/* show owns presentation errors. */}if(!valid(run)||!playing)return false;}
      if(index<firstPlayable||index>=frames.length-1){if(!await show(startAt,run)){if(valid(run))playing=false;return false;}}
      return prepare(run);
    },
    pause,
    destroy(){selectionVersion++;pause();destroyed=true;cache.clear();},
  };
}
