const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),out=path.join(root,'vendor/editor');
fs.mkdirSync(out,{recursive:true});
const build=require('esbuild').buildSync({entryPoints:[path.join(root,'editor-core.js')],outfile:path.join(out,'editor-core.min.js'),bundle:true,minify:true,format:'iife',globalName:'MidadEditorCore',target:'es2020',legalComments:'none',metafile:true});
const names=[...new Set(Object.keys(build.metafile.inputs).filter(file=>file.includes('node_modules/')).map(file=>{const parts=file.split('node_modules/').pop().split('/');return parts[0].startsWith('@')?parts.slice(0,2).join('/'):parts[0]}))].sort();
let notice='Self-hosted editor components. Rebuild with npm run build:editor.\n\n';const versions={};
for(const name of names){
 const dir=path.join(root,'node_modules',name);if(!fs.existsSync(dir))continue;
 const pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));versions[name]=pkg.version;
 const license=['LICENSE','LICENSE.txt','LICENSE.md'].find(file=>fs.existsSync(path.join(dir,file)));
 if(!license)throw Error('Missing license: '+name);
 notice+=name+' '+pkg.version+'\n'+fs.readFileSync(path.join(dir,license),'utf8')+'\n\n';
}
fs.writeFileSync(path.join(out,'NOTICE.txt'),notice.trimEnd()+'\n');
fs.writeFileSync(path.join(out,'versions.json'),JSON.stringify(versions,null,2)+'\n');
const files=['editor-core.min.js','NOTICE.txt','versions.json'];
fs.writeFileSync(path.join(out,'SHA256SUMS'),files.map(file=>crypto.createHash('sha256').update(fs.readFileSync(path.join(out,file))).digest('hex')+'  '+file).join('\n')+'\n');
console.log('Built self-hosted editor:',fs.statSync(path.join(out,'editor-core.min.js')).size,'bytes');
