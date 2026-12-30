/* مداد — برمجة تشات جي بي تي | SPDX-License-Identifier: GPL-3.0-only */
// Continuously resample microphone input to 16 kHz; emit 80 ms mono PCM frames.
class MidadMicrophone extends AudioWorkletProcessor {
 constructor(){super();this.ratio=sampleRate/16000;this.offset=0;this.prev=0;this.frame=[];this.port.onmessage=e=>{if(e.data?.type==='flush'){this.send();this.port.postMessage({type:'flushed',id:e.data.id})}}}
 send(){if(this.frame.length){const x=Float32Array.from(this.frame);this.frame=[];this.port.postMessage(x,[x.buffer])}}
 process(inputs){const c=inputs[0]?.[0];if(!c?.length)return true;let t=this.offset;
  while(t<c.length-1){const k=Math.floor(t),a=k<0?this.prev:c[k],b=c[k+1];this.frame.push(a+(b-a)*(t-k));t+=this.ratio}
  this.offset=t-c.length;this.prev=c[c.length-1];
  if(this.frame.length>=1280)this.send()
  return true
 }
}
registerProcessor('midad-mic',MidadMicrophone)
