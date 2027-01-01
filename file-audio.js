/* مداد — برمجة تشات جي بي تي | SPDX-License-Identifier: GPL-3.0-only */
'use strict';
(() => {
 const T=value=>globalThis.MidadI18n?.t(value)??value;
 const TARGET=16000, CHUNK=80000, INPUT_BLOCK=65536;
 const cancelled=()=>new DOMException(T('أُلغيت العملية'),'AbortError');
 function check(signal){if(signal?.aborted)throw cancelled()}
 // MIME first (an audio-only MP4/M4A should use the audio player); extensions help when mobile pickers omit MIME.
 function isVideoFile(file){
  const type=String(file?.type||'').toLowerCase();
  if(type.startsWith('video/'))return true;
  if(type.startsWith('audio/'))return false;
  return /\.(mp4|m4v|mov|qt|mkv|webm|avi|mpg|mpeg|ts|mts|m2ts|3gp|3g2)$/i.test(String(file?.name||''));
 }
 class NoAudioTrackError extends Error {
  constructor(){super(T('لا يحتوي الملف على مسار صوتي. اختر فيديو يحتوي على كلام مسموع أو ملفًا صوتيًا.'));this.name='NoAudioTrackError'}
 }
 // Weighted-area resampling preserves phase across all decoder packets, including non-integer rates.
 // Downmix and emit bounded blocks; no allocation proportional to complete recording length.
 class Resampler {
  constructor(chunkSize=CHUNK){
   this.chunkSize=chunkSize;this.buffer=new Float32Array(chunkSize);this.used=0;
   this.remaining=1;this.sum=0;this.count=0;
  }
  emit(value,ready){
   this.buffer[this.used++]=Number.isFinite(value)?value:0;this.count++;
   if(this.used===this.chunkSize){ready.push(this.buffer);this.buffer=new Float32Array(this.chunkSize);this.used=0}
  }
  push(planes,rate){
   if(!Number.isFinite(rate)||rate<=0||!planes.length)throw Error(T('بيانات صوتية غير صالحة'));
   const length=planes[0].length;if(planes.some(p=>p.length!==length))throw Error(T('قنوات صوتية غير متطابقة'));
   const ready=[],width=TARGET/rate,channels=planes.length;
   if(rate===TARGET&&Math.abs(this.remaining-1)<1e-10){
    for(let offset=0;offset<length;){
     const count=Math.min(length-offset,this.chunkSize-this.used),start=this.used;
     if(channels===1){
      this.buffer.set(planes[0].subarray(offset,offset+count),start);
      for(let i=start;i<start+count;i++)if(!Number.isFinite(this.buffer[i]))this.buffer[i]=0;
     }else{
      for(let i=0;i<count;i++){let value=0;for(let c=0;c<channels;c++)value+=planes[c][offset+i];value/=channels;this.buffer[start+i]=Number.isFinite(value)?value:0}
     }
     offset+=count;this.used+=count;this.count+=count;
     if(this.used===this.chunkSize){ready.push(this.buffer);this.buffer=new Float32Array(this.chunkSize);this.used=0}
    }
    return ready;
   }
   for(let i=0;i<length;i++){
    let v=0;for(let c=0;c<channels;c++)v+=planes[c][i];v/=channels;
    let left=width;
    while(left>1e-10){const part=Math.min(left,this.remaining);this.sum+=v*part;this.remaining-=part;left-=part;
     if(this.remaining<1e-10){this.emit(this.sum,ready);this.sum=0;this.remaining=1}
    }
   }
   return ready;
  }
  flush(){
   const ready=[];
   if(this.remaining<1-1e-10){this.emit(this.sum/(1-this.remaining),ready);this.remaining=1;this.sum=0}
   if(this.used){ready.push(this.buffer.slice(0,this.used));this.used=0}
   return ready;
  }
 }
 // The URL is only read from this browser, never sent to an intermediary.
 class RemoteMediaError extends Error {
  constructor(message){super(message);this.name='RemoteMediaError'}
 }
 const loopback=host=>['localhost','127.0.0.1','[::1]'].includes(host);
 function validateRemoteUrl(value){
  let url;try{url=new URL(String(value).trim())}catch{throw new RemoteMediaError(T('أدخل رابطًا مباشرًا كاملًا يبدأ بـ https://'))}
  if(url.username||url.password)throw new RemoteMediaError(T('الروابط التي تحتوي على اسم مستخدم أو كلمة مرور غير مدعومة.'));
  const localDevelopment=(!globalThis.location||loopback(globalThis.location.hostname))&&loopback(url.hostname);
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&localDevelopment))throw new RemoteMediaError(T('استخدم رابط HTTPS مباشرًا وآمنًا للملف.'));
  if(/\.(m3u8?|mpd)$/i.test(url.pathname))throw new RemoteMediaError(T('روابط البث الحي وقوائم التشغيل غير مدعومة؛ استخدم رابط ملف صوت أو فيديو مباشرًا.'));
  const host=url.hostname.toLowerCase();
  if(host==='youtu.be'||host==='youtube.com'||host.endsWith('.youtube.com')||host==='youtube-nocookie.com'||host.endsWith('.youtube-nocookie.com'))throw new RemoteMediaError(T('هذا رابط صفحة يوتيوب وليس رابط ملف وسائط مباشرًا. استخدم ملفًا لديك إذن باستخدامه.'));
  url.hash='';
  return url.href;
 }
 function remoteError(error){
  if(error instanceof NoAudioTrackError||error instanceof RemoteMediaError||error?.name==='AbortError')return error;
  // Library errors may contain the full URL (including a private signed query). Keep it out of UI.
  return new RemoteMediaError(T('تعذرت قراءة الملف من الرابط. تأكد من أنه ملف صوت أو فيديو مباشر، ومن الاتصال ودعم الترميز وطلبات القراءة الجزئية (Range).'));
 }
 async function remoteFetch(resource,init){
  let response;
  try{
   response=await fetch(resource,{...init,mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
  }catch(error){
   if(init?.signal?.aborted)throw cancelled();
   throw new RemoteMediaError(T('تعذر الاتصال بالرابط أو أن الموقع لا يسمح بقراءة الملف من مداد (CORS). تحقق من الرابط والاتصال أو استخدم الملف المحلي.'));
  }
  const reject=message=>{void response.body?.cancel().catch(()=>{});throw new RemoteMediaError(message)};
  if(response.status!==416&&!response.ok){
   if(response.status===401||response.status===403)reject(T('الرابط محمي أو انتهت صلاحيته. يلزم رابط مباشر يسمح بالقراءة دون تسجيل الدخول.'));
   if(response.status===404)reject(T('لم يعثر الموقع على الملف (404). تحقق من الرابط.'));
   reject(T('لم يسمح الموقع بقراءة الملف (HTTP ')+response.status+').');
  }
  if(response.status===416)return response;
  const type=(response.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase();
  if(type==='text/html'||type==='application/xhtml+xml'||type==='application/json'||type==='application/xml'||type==='text/xml')reject(T('الرابط يؤدي إلى صفحة أو رد غير وسائطي، وليس ملف صوت أو فيديو مباشرًا.'));
  if(/mpegurl|dash\+xml/.test(type))reject(T('قوائم التشغيل والبث الحي غير مدعومة؛ استخدم رابط ملف وسائط مباشرًا.'));
  return response;
 }
 async function prepareIncremental(source,signal,library){
  check(signal);
  const kit=library||await import('./vendor/mediabunny/mediabunny.min.mjs');
  check(signal);
  // Only self-contained, file-based formats. Explicitly exclude remote playlists.
  const formats=[kit.MP4,kit.QTFF,kit.MP3,kit.WAVE,kit.OGG,kit.FLAC,kit.ADTS,kit.MATROSKA,kit.WEBM,kit.MPEG_TS].filter(Boolean);
  const remote=typeof source==='string';
  const input=new kit.Input({formats,source:remote
   ?new kit.UrlSource(source,{maxCacheSize:8*1024*1024,parallelism:1,requestInit:{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'},fetchFn:remoteFetch,getRetryDelay:()=>null,handleUnhandledError:()=>{}})
   :new kit.BlobSource(source,{maxCacheSize:8*1024*1024})});
  const stop=()=>{try{input.dispose()}catch{}};
  signal?.addEventListener('abort',stop,{once:true});
  try{
   const track=await input.getPrimaryAudioTrack();check(signal);
   if(!track)throw new NoAudioTrackError();
   if(!await track.canDecode())throw remote?new RemoteMediaError(T('ترميز الصوت في الرابط غير متاح للقارئ التدريجي في هذا المتصفح. جرّب متصفحًا حديثًا أو ملفًا محليًا.')):Error(T('ترميز المسار الصوتي غير متاح للقارئ التدريجي'));
   let duration=0;
   try{const d=await input.getDurationFromMetadata([track]);if(Number.isFinite(d)&&d>0)duration=d}catch{}
   check(signal);
   // Don’t follow any child URLs: the formats above exclude playlists.
   let video=false;if(remote)video=!!await input.getPrimaryVideoTrack();
   check(signal);
   return {sink:new kit.AudioSampleSink(track),duration,video,close:()=>{signal?.removeEventListener('abort',stop);stop()}};
  }catch(err){signal?.removeEventListener('abort',stop);stop();throw err}
 }
 async function inspectUrl(raw,{signal,library}={}){
  const url=validateRemoteUrl(raw);let reader;
  try{
   reader=await prepareIncremental(url,signal,library);check(signal);
   return {url,duration:reader.duration,video:reader.video};
  }catch(error){check(signal);throw remoteError(error)}
  finally{reader?.close()}
 }
 async function processFile(file,options={}){
  if(!file||!file.size)throw Error(T('الملف المختار فارغ'));
  return processMedia(file,options)
 }
 async function processUrl(raw,options={}){
  const url=validateRemoteUrl(raw);
  try{return await processMedia(url,{...options,preferred:'auto'})}
  catch(error){check(options.signal);throw remoteError(error)}
 }
 async function processMedia(file,{signal,onMode=()=>{},onChunk,library,preferred='auto'}={}){
  const remote=typeof file==='string';
  if(typeof onChunk!=='function')throw Error(T('لا يوجد مستقبل للصوت'));
  const resampler=new Resampler();let sent=0,decoded=0,total=0,reader=null,ctx=null,scratch=[],lastYield=performance.now();
  const yieldToUI=async()=>{if(!globalThis.document||globalThis.document.visibilityState==='hidden')return;if(performance.now()-lastYield>=20){await new Promise(resolve=>setTimeout(resolve,0));lastYield=performance.now();check(signal)}};
  const send=async x=>{check(signal);const frames=x.length;if(!frames)return;await onChunk(x,{seconds:(sent+frames)/TARGET,total});sent+=frames;check(signal)};
  const push=async(planes,rate)=>{for(const x of resampler.push(planes,rate))await send(x)};
  try{
   if(preferred!=='native'){
    try{reader=await prepareIncremental(file,signal,library)}catch(err){check(signal);if(remote||err instanceof NoAudioTrackError)throw err;onMode('fallback',0,err)}
   }
   if(reader){
    total=reader.duration;onMode('incremental',total);
    for await(const sample of reader.sink.samples()){
     try{
      check(signal);const rate=sample.sampleRate,n=sample.numberOfFrames,channels=sample.numberOfChannels;
      if(scratch.length!==channels)scratch=Array.from({length:channels},()=>new Float32Array(INPUT_BLOCK));
      for(let offset=0;offset<n;offset+=INPUT_BLOCK){
       check(signal);const count=Math.min(INPUT_BLOCK,n-offset),planes=[];
       for(let c=0;c<channels;c++){const p=scratch[c].subarray(0,count);sample.copyTo(p,{format:'f32-planar',planeIndex:c,frameOffset:offset,frameCount:count});planes.push(p)}
       await push(planes,rate);decoded+=count;await yieldToUI();
      }
     }finally{sample.close()}
    }
   }else{
    // Compatibility path for codecs without a supported WebCodecs decoder, still feed the ASR in bounded blocks.
    // Native Web Audio may require the complete decoded recording in memory; prefer the incremental path.
    check(signal);onMode('native',0);
    const AC=globalThis.AudioContext||globalThis.webkitAudioContext;if(!AC)throw Error(T('لا يتوفر قارئ صوت متوافق في هذا المتصفح'));
    try{ctx=new AC({sampleRate:TARGET})}catch{ctx=new AC()}
    let audio;
    try{audio=await ctx.decodeAudioData(await file.arrayBuffer())}
    catch(err){
     check(signal);
     if(isVideoFile(file))throw Error(T('تعذرت قراءة المسار الصوتي للفيديو بهذا المتصفح. جرّب القراءة التلقائية، أو متصفحًا حديثًا، أو فيديو بترميز صوت AAC أو Opus مدعوم. قد يكون الفيديو بلا صوت.'));
     throw err;
    }
    check(signal);
    total=audio.duration;onMode('native',total);
    for(let offset=0;offset<audio.length;offset+=INPUT_BLOCK){
     check(signal);const end=Math.min(audio.length,offset+INPUT_BLOCK),planes=[];
     for(let c=0;c<audio.numberOfChannels;c++)planes.push(audio.getChannelData(c).subarray(offset,end));
     await push(planes,audio.sampleRate);decoded+=end-offset;await yieldToUI();
    }
   }
   if(!decoded)throw Error(T('لم يتم العثور على عينات صوتية قابلة للقراءة'));
   for(const x of resampler.flush())await send(x);
   return {seconds:sent/TARGET,mode:reader?'incremental':'native'};
  }finally{reader?.close();if(ctx)try{await ctx.close()}catch{}}
 }
 globalThis.MidadFileAudio=Object.freeze({Resampler,processFile,isVideoFile,validateRemoteUrl,inspectUrl,processUrl,TARGET,CHUNK});
})();
