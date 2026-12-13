// Launch a private copy of the same Electron runtime with no production entry point or profile.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const repo=path.resolve(__dirname,'../..'),out=path.join(repo,'build-install-local','wasm-matrix');
const src=fs.realpathSync(path.resolve(process.argv[2]||'build-desktop'));
const mode=process.argv[3]||'full';
if(!['full','smoke','verify'].includes(mode))throw Error('Expected full, smoke or verify');
const name=['MatHPC-Workbench.exe','electron.exe'].find(x=>fs.existsSync(path.join(src,x)));
if(!name||!fs.existsSync(path.join(out,'solver.wasm')))throw Error('Supply a clean Windows Electron build and compile solver.wasm first');
const temp=fs.mkdtempSync(path.join(out,'isolated-'));
try{
    const runtime=path.join(temp,'runtime'),target=path.join(runtime,'resources','app');
    fs.mkdirSync(target,{recursive:true});
    for(const file of fs.readdirSync(src)){
        if(file===name||file==='locales'||/^(?:chrome_\d+_percent\.pak|.+\.(?:dll|bin)|icudtl\.dat|resources\.pak|vk_swiftshader_icd\.json)$/i.test(file))
            fs.cpSync(path.join(src,file),path.join(runtime,file),{recursive:true});
    }
    fs.writeFileSync(path.join(target,'package.json'),JSON.stringify({name:'matrix-benchmark',main:'main.cjs',version:'1.0.0'}));
    fs.copyFileSync(path.join(__dirname,'main.cjs'),path.join(target,'main.cjs'));
    const env={...process.env,MATRIX_ROOT:repo,MATRIX_MODE:mode};
    for(const k of ['ELECTRON_RUN_AS_NODE','RDT_DATA','NODE_OPTIONS','ELECTRON_ENABLE_LOGGING'])delete env[k];
    const result=spawnSync(path.join(runtime,name),['--user-data-dir='+path.join(temp,'profile')],{
        env,windowsHide:true,cwd:runtime,timeout:30*60*1000,encoding:'utf8'});
    if(result.status!==0)throw result.error||Error('Runner failed: '+result.status+' '+String(result.stderr).slice(-550)+' (see '+mode+'.log)');
    const r=JSON.parse(fs.readFileSync(path.join(out,mode+'.json'),'utf8'));
    if(!r.finished)throw Error('No benchmark completion marker');
    console.log(mode,r.verdict||'smoke',r.cases.map(c=>[c.job.name,c.job.task,c.decision?.speed,c.decision?.space]));
}finally{
    // Remove only this invocation's disposable, resolved runtime under the ignored directory.
    if(path.dirname(temp)===out&&path.basename(temp).startsWith('isolated-')&&fs.realpathSync(temp)===temp)
        fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:250});
}
