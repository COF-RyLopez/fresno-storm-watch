import { cameraMediaUrl } from './camera-model.js';

/** @param {HTMLVideoElement} video @param {Function} report @returns {object} One on-demand stream; no unattended playback. */
export function createCameraVideo(video, report) {
  let hls=null, generation=0, timeout, watchdog, lastProgress=0, lastTime=-1, running=false;
  const halt=()=>{
    generation++;running=false;clearTimeout(timeout);clearInterval(watchdog);
    hls?.destroy();hls=null;video.pause();video.removeAttribute('src');video.load();video.hidden=true;
  };
  const stop=(message='')=>{halt();report(message,false);};
  const fail=message=>stop(`${message} Tap the picture to try again.`);
  video.addEventListener('playing',()=>{
    if(!running)return;clearTimeout(timeout);lastProgress=Date.now();report('Live video. It can run behind, so check the time on it.',true);
  });
  video.addEventListener('pause',()=>{if(running)report('Paused. This is not the current view.',true);});
  video.addEventListener('waiting',()=>{if(running&&lastTime>=0)report('Waiting for more video…',true);});
  video.addEventListener('ended',()=>{if(running)fail('The video ended.');});
  video.addEventListener('error',()=>{if(running)fail('Caltrans video is not available right now.');});
  video.addEventListener('timeupdate',()=>{if(running&&video.currentTime>lastTime){lastTime=video.currentTime;lastProgress=Date.now();}});
  const play=async url=>{
    halt();const safe=cameraMediaUrl(url,'video');if(!safe){report('This camera has no video address Command can use.',false);return;}
    const token=generation;running=true;lastTime=-1;lastProgress=Date.now();
    video.hidden=false;video.muted=true;report('Starting the live video…',true);
    timeout=setTimeout(()=>{if(token===generation)fail('Caltrans video did not answer.');},25_000);
    watchdog=setInterval(()=>{if(running&&!video.paused&&Date.now()-lastProgress>20_000)fail('The video froze.');},5_000);
    try {
      const {default:Hls}=await import('../vendor/hls-1.7.3.light.js');
      if(token!==generation)return;
      // Prefer MSE playback: some Chromium builds advertise native HLS but fail it.
      if(Hls.isSupported()){
        hls=new Hls({enableWorker:false,maxBufferLength:15,backBufferLength:0,liveSyncDurationCount:3});
        hls.on(Hls.Events.ERROR,(_event,data)=>{if(data.fatal&&token===generation)fail('Caltrans video is not available right now.');});
        hls.loadSource(safe);hls.attachMedia(video);
      }else if(video.canPlayType('application/vnd.apple.mpegurl'))video.src=safe;
      else throw new Error('HLS video is unsupported');
      await video.play();
    } catch(error) {
      if(token===generation){
        if(error.name==='NotAllowedError')report('Press Play on the picture to begin.',true);
        else fail('The video could not start.');
      }
    }
  };
  return {play,stop,get active(){return running;}};
}
