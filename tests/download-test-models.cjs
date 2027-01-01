/* Download only the two pinned, hash-verified models needed by the global browser test. */
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const catalog=require('../vendor/tinyasr/global-models.json');
async function main(){
 const dir=process.env.MIDAD_TEST_MODEL_DIR;if(!dir)throw Error('Set MIDAD_TEST_MODEL_DIR');
 await fs.mkdir(dir,{recursive:true});
 for(const name of ['en-ru-uk.tzf','fr-de.tzf']){
  const model=catalog.models.find(item=>item.file===name),file=path.join(dir,name+'.gz');
  const valid=bytes=>bytes.length===model.bytes&&crypto.createHash('sha256').update(bytes).digest('hex')===model.sha256;
  try{if(valid(await fs.readFile(file))){console.log('Verified cached model:',name);continue}}catch{}
  const response=await fetch(catalog.base+name+'.gz',{signal:AbortSignal.timeout(120000)});
  if(!response.ok)throw Error('Model HTTP '+response.status+': '+name);
  const bytes=Buffer.from(await response.arrayBuffer());if(!valid(bytes))throw Error('Model verification failed: '+name);
  await fs.writeFile(file,bytes);console.log('Downloaded and verified:',name);
 }
}
main().catch(error=>{console.error(error);process.exitCode=1});
