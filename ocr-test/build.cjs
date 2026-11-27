const fs=require('node:fs');const path=require('node:path');
const root=__dirname, out=path.join(root,'dist');
fs.mkdirSync(path.join(out,'ocr','core'),{recursive:true});fs.mkdirSync(path.join(out,'ocr','lang'),{recursive:true});
fs.copyFileSync(path.join(root,'index.html'),path.join(out,'index.html'));
const nm=path.join(root,'node_modules');const copy=(from,to)=>fs.copyFileSync(path.join(nm,from),path.join(out,to));
for(const file of ['tesseract.min.js','worker.min.js'])copy('tesseract.js/dist/'+file,'ocr/'+file);
for(const file of fs.readdirSync(path.join(nm,'tesseract.js-core')))if(/\.wasm(?:\.js)?$/.test(file))copy('tesseract.js-core/'+file,'ocr/core/'+file);
for(const lang of ['rus','eng'])copy('@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz','ocr/lang/'+lang+'.traineddata.gz');
console.log('Local OCR bundle ready:',out);
