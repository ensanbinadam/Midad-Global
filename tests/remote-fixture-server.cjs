/* مداد — fixtures served from a second origin. Synthetic media only. */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
function wave(seconds=12){
 const frames=16000*seconds,b=Buffer.alloc(44+frames*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);
 for(let i=0;i<frames;i++)b.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/16000)*4096),44+i*2);
 return b
}
const hugeSeconds=5571,hugeBytes=44+hugeSeconds*32000*2;
const hugeHeader=Buffer.alloc(44);hugeHeader.write('RIFF');hugeHeader.writeUInt32LE(hugeBytes-8,4);hugeHeader.write('WAVEfmt ',8);hugeHeader.writeUInt32LE(16,16);hugeHeader.writeUInt16LE(1,20);hugeHeader.writeUInt16LE(1,22);hugeHeader.writeUInt32LE(32000,24);hugeHeader.writeUInt32LE(64000,28);hugeHeader.writeUInt16LE(2,32);hugeHeader.writeUInt16LE(16,34);hugeHeader.write('data',36);hugeHeader.writeUInt32LE(hugeBytes-44,40);
const fixtures={
 '/huge.wav':{bytes:hugeHeader,type:'audio/wav',virtualLength:hugeBytes},
 '/tone.wav':{bytes:wave(),type:'audio/wav'},
 '/sequential.wav':{bytes:wave(),type:'audio/wav',sequential:true},
 '/slow.wav':{bytes:wave(60),type:'audio/wav',slow:true},
 '/blocked.wav':{bytes:wave(),type:'audio/wav',blocked:true},
 '/tone.mp3':{bytes:fs.readFileSync(path.join(__dirname,'fixtures','audio-tone.mp3')),type:'audio/mpeg'},
 '/tone.m4a':{bytes:fs.readFileSync(path.join(__dirname,'fixtures','audio-tone.m4a')),type:'audio/mp4'},
 '/video.mp4':{bytes:fs.readFileSync(path.join(__dirname,'fixtures','video-aac.mp4')),type:'video/mp4'},
 '/video.webm':{bytes:fs.readFileSync(path.join(__dirname,'fixtures','video-opus.webm')),type:'video/webm'},
 '/silent-video.mp4':{bytes:fs.readFileSync(path.join(__dirname,'fixtures','video-no-audio.mp4')),type:'video/mp4'},
 '/page':{bytes:Buffer.from('<html>Not a media file</html>'),type:'text/html'},
 '/playlist':{bytes:Buffer.from('#EXTM3U\n#EXTINF:1,\n/blocked.wav'),type:'application/vnd.apple.mpegurl'},
 '/private':{bytes:Buffer.from('private'),type:'text/plain',status:403},
};
async function createRemoteServer(){
 const requests=[],stats={hugeBytes,hugeSent:0},server=http.createServer((req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname,media=fixtures[route];
  requests.push({path:route,range:req.headers.range,cookie:req.headers.cookie,referer:req.headers.referer,origin:req.headers.origin});
  if(!media?.blocked){res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Expose-Headers','Content-Range, Content-Length, Accept-Ranges');res.setHeader('Access-Control-Allow-Headers','range');res.setHeader('Access-Control-Allow-Methods','GET, HEAD, OPTIONS')}
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
  if(!media){res.writeHead(404);return res.end()}
  if(media.status){res.writeHead(media.status);return res.end(media.bytes)}
  const {bytes,type}=media,length=media.virtualLength||bytes.length;let start=0,end=length-1;
  res.setHeader('Content-Type',type);
  if(!media.sequential){
   res.setHeader('Accept-Ranges','bytes');
   const m=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
   if(m){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+length});return res.end()}}
   if(m){res.statusCode=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+length)}
  }
  res.setHeader('Content-Length',end-start+1);
  if(req.method==='HEAD')return res.end();
  if(media.virtualLength){
   let pos=start;
   const timer=setInterval(()=>{
    if(pos>end){clearInterval(timer);res.end();return}
    if(res.writableNeedDrain)return;
    const next=Math.min(end+1,pos+65536),chunk=Buffer.alloc(next-pos);
    if(pos<bytes.length)bytes.copy(chunk,0,pos,Math.min(bytes.length,next));
    stats.hugeSent+=chunk.length;res.write(chunk);pos=next;
   },2);
   res.on('close',()=>clearInterval(timer));
  }else if(media.slow){
   let pos=start;const timer=setInterval(()=>{if(pos>end){clearInterval(timer);res.end();return}const next=Math.min(end+1,pos+16384);res.write(bytes.subarray(pos,next));pos=next},500);
   res.on('close',()=>clearInterval(timer));
  }else res.end(bytes.subarray(start,end+1));
 });
 await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(0,'127.0.0.1',resolve)});
 return {origin:'http://127.0.0.1:'+server.address().port,requests,stats,close:()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.()})}
}
module.exports={createRemoteServer,wave};
