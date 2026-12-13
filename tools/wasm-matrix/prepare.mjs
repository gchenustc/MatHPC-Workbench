// Optional benchmark only. Fetch 22 public fixture files by immutable commit.
// An existing bare clone is supported for offline reruns. Never read a case folder.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {ref,fixtures} from './design.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const out=path.resolve(here,'../../build-install-local/wasm-matrix');
const expected=JSON.parse(fs.readFileSync(path.join(here,'inputs.json'),'utf8'));
const root=path.join(out,'phonopy-public','example');
const bare=path.join(out,'phonopy-meta.git');
const digest=data=>createHash('sha256').update(data).digest('hex');
const git=(...args)=>execFileSync('git',['-C',bare,...args],{windowsHide:true,timeout:180000});
const remote='https://raw.githubusercontent.com/phonopy/phonopy/'+ref+'/example/';
const fetchMissing=process.argv.includes('--fetch');
const compare=process.argv.includes('--compare');
// Use a fixed CRLF encoding to match the measured Windows text files.
function windowsBytes(data){return Buffer.from(data.toString('utf8').replace(/\r?\n/g,'\r\n'));}
async function download(key){
    const response=await fetch(remote+key,{signal:AbortSignal.timeout(90000)});
    if(!response.ok)throw Error(key+' '+response.status);
    return Buffer.from(await response.arrayBuffer());
}
for(const name of Object.keys(fixtures)){
    for(const f of ['phonopy_disp.yaml',name==='Si'?'vasprun.xml':'FORCE_SETS']){
        const key=name+'/'+f,file=path.join(root,key),want=expected[key];
        if(fetchMissing&&!fs.existsSync(file)||compare){
            const data=windowsBytes(compare?git('show',ref+':example/'+key):await download(key));
            if(digest(data)!==want)throw Error('Reference digest mismatch '+key);
            if(!fs.existsSync(file)&&fetchMissing){
                fs.mkdirSync(path.dirname(file),{recursive:true});
                fs.writeFileSync(file,data,{flag:'wx'});
            }
        }
        if(!fs.existsSync(file)||digest(fs.readFileSync(file))!==want)throw Error('Missing or modified input '+key);
    }
}
console.log('Verified '+Object.keys(expected).length+' fixtures at '+ref);
