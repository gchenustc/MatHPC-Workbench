const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {pathToFileURL}=require('node:url'),{createHash}=require('node:crypto');
const root=process.env.MATRIX_ROOT,mode=process.env.MATRIX_MODE,base=path.join(root,'tools/wasm-matrix');
const out=path.join(root,'build-install-local/wasm-matrix');
const summary=path.join(out,mode+'.json'),logFile=path.join(out,mode+'.log');
const digest=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const log=s=>fs.appendFileSync(logFile,new Date().toISOString()+' '+s+'\n');
fs.writeFileSync(logFile,'');
let server,origin;
app.on('window-all-closed',()=>{});
const tick=ms=>new Promise(ok=>setTimeout(ok,ms));
function serve(inputs){
    const files=new Map([['/tools/wasm-matrix/solver.wasm',path.join(out,'solver.wasm')]]);
    for(const name of ['page','design','worker','wasm','accuracy'])
        files.set('/tools/wasm-matrix/'+name+'.mjs',path.join(base,name+'.mjs'));
    for(const file of Object.keys(inputs))
        files.set('/example/'+file,path.join(out,'phonopy-public/example',file));
    return http.createServer((req,res)=>{
        let file=files.get(req.url);
        if(/^\/web\/structure\/(?:[\w-]+\/)*[\w.-]+\.mjs$/.test(req.url)&&!req.url.includes('..'))
            file=path.join(root,req.url);
        if(req.method!=='GET'||'http://'+req.headers.host!==origin||
            (req.url!=='/'&&(!file||!fs.existsSync(file)))){res.writeHead(404);res.end();return;}
        res.writeHead(200,{'Content-Type':req.url==='/'?'text/html':req.url.endsWith('.mjs')?'text/javascript':
            req.url.endsWith('.wasm')?'application/wasm':'application/octet-stream',
            'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'",
            'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp',
            'Cache-Control':file?'private, max-age=1800':'no-store'});
        res.end(file?fs.readFileSync(file):'<!doctype html><meta charset="utf-8"><script type="module" src="/tools/wasm-matrix/page.mjs"></script>');
    });
}
async function use(job,fn){
    const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    const wc=win.webContents;
    wc.setWindowOpenHandler(()=>({action:'deny'}));
    wc.on('will-navigate',e=>e.preventDefault());
    wc.on('console-message',(_e,level,msg)=>{if(level>=2)log(msg);});
    try{
        await win.loadURL(origin+'/');
        const run=(method,...args)=>wc.executeJavaScript('window.bench.'+method+'(...'+JSON.stringify(args)+')');
        if(!await wc.executeJavaScript('crossOriginIsolated&&!!window.bench'))throw Error('Isolated page failed');
        await run('select',job);
        return await fn(run,wc.getOSProcessId());
    }finally{
        if(!win.isDestroyed())win.destroy();
    }
}
async function measure(job,engine){
    return use(job,async(run,pid)=>{
        const memory=()=>{
            const m=app.getAppMetrics().find(r=>r.pid===pid)?.memory;
            if(!(m?.privateBytes>0&&m.workingSetSize>0))throw Error('Missing Windows renderer metrics '+JSON.stringify(m));
            return m;
        };
        await tick(45);
        const idle=memory();
        let peak=idle.privateBytes,rss=idle.workingSetSize,samples=0,previous=performance.now(),maxInterval=0;
        const sample=()=>{
            const m=memory(),t=performance.now();maxInterval=Math.max(maxInterval,t-previous);previous=t;
            peak=Math.max(peak,m.privateBytes);rss=Math.max(rss,m.workingSetSize);samples++;
        };
        // Windows timers may round 4 ms up to an entire 15.6 ms tick. Poll only
        // in this separate memory pass. Timed trials never enable this sampler.
        let timer,failed;
        const poll=()=>{
            try{if(performance.now()-previous>=2)sample();}
            catch(e){failed=e;return;}
            timer=setImmediate(poll);
        };
        poll();
        let result;
        try{result=await run('run',engine);sample();}finally{clearImmediate(timer);}
        if(failed)throw failed;
        return {privateKiB:peak,idleKiB:idle.privateBytes,deltaKiB:peak-idle.privateBytes,rssKiB:rss,
            samples,maxInterval,linear:result.linear,ms:result.ms};
    });
}
async function main(){
    const {ref,gate,fixtures,jobs,settings,decision}=await import(pathToFileURL(path.join(base,'design.mjs')).href);
    const inputs={};
    for(const name of Object.keys(fixtures)){
        for(const f of ['phonopy_disp.yaml',name==='Si'?'vasprun.xml':'FORCE_SETS']){
            const file=name+'/'+f;
            inputs[file]=digest(path.join(out,'phonopy-public/example',file));
        }
    }
    const expected=JSON.parse(fs.readFileSync(path.join(base,'inputs.json'),'utf8'));
    if(Object.keys(inputs).length!==Object.keys(expected).length||Object.entries(inputs).some(([k,v])=>expected[k]!==v))
        throw Error('Fixture mismatch. Run node tools/wasm-matrix/prepare.mjs');
    const record={mode,started:new Date().toISOString(),ref,inputs,gate,fixtures,settings:settings('path'),
        solverSha256:digest(path.join(out,'solver.wasm')),moduleSize:fs.statSync(path.join(out,'solver.wasm')).size,
        runtime:{electron:process.versions.electron,chrome:process.versions.chrome,v8:process.versions.v8,
            arch:process.arch,windows:os.release(),cpu:os.cpus()[0].model,threads:os.cpus().length,ram:os.totalmem()},
        checks:{},cancel:{},cases:[]};
    const save=()=>fs.writeFileSync(summary,JSON.stringify(record,null,2)+'\n');
    save();
    server=serve(inputs);
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    origin='http://127.0.0.1:'+server.address().port;
    log('Ready '+mode);
    const engines=['js','wasm'];
    for(const name of mode==='smoke'?['Si','CaTiO3']:Object.keys(fixtures)){
        const info=await use({name},run=>run('run','verify'));
        record.checks[name]=info;save();
        log('checked '+name+' '+JSON.stringify(info));
    }
    for(const e of engines){
        record.cancel[e]=await use(jobs.at(-1),run=>run('cancel',e));
        log('cancel '+e+' '+JSON.stringify(record.cancel[e]));
    }
    record.correct=Object.values(record.checks).every(x=>!x.failures.length);
    record.responsive=engines.every(k=>record.cancel[k].cancelMs<=gate.cancelMs&&record.cancel[k].recovered);
    if(mode==='smoke'){
        for(const e of engines)log('memory '+e+' '+JSON.stringify(await measure(jobs[0],e)));
    }
    if(mode==='full'){
        for(const job of jobs){
            log('begin '+job.name+' '+job.task);
            const f=await use(job,run=>run('repeat',false));
            const w=await use(job,run=>run('repeat',true));
            const item={job,fresh:f.pairs,warm:w.pairs,excluded:{fresh:f.warmup,warm:w.warmup},memory:[]};
            for(let i=0;i<gate.memoryPairs;i++){
                const pair={};
                for(const engine of (i+record.cases.length)%2?['wasm','js']:engines)pair[engine]=await measure(job,engine);
                item.memory.push(pair);
            }
            item.decision=decision(item);
            record.cases.push(item);save();
            log('end '+job.name+' '+job.task+' '+JSON.stringify(item.decision));
        }
        record.verdict=record.correct&&record.responsive&&record.cases.every(c=>c.decision.pass)?'CONTINUE':'STOP';
    }
    record.finished=new Date().toISOString();save();
    log('finished '+(record.verdict||mode));
}
app.whenReady().then(main).then(()=>{server?.close();app.exit(0);}).catch(e=>{log(e.stack||String(e));app.exit(1);});
