'use strict';
// Run in the existing temporary Edge fixture. The blocked synthetic reader
// stays pending until AFTER a second scan has completed and exported its DAT.
module.exports=async({cdp,wait,assert,click,set})=>{
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        const state=fixture.cancelScan={reads:0,exports:[],errors:[]};
        state.handler=e=>state.errors.push(e.reason?.message??'unknown');
        window.addEventListener('unhandledrejection',state.handler);
        const pause=()=>new Promise((resolve,reject)=>{
            state.resolve=resolve;state.reject=reject;
        });
        state.close=mountWorkbench(host,{path:'wait.xyz',initialFocus:{kind:'catalog',featureId:'events'},onClose(){},offline:true,
            source:{format:'xyz',trajectory:true,count:50001,
                async getLammpsSegments(){
                    if(state.block==='segments')await pause();
                    return [{start:0}];
                },
                async getFrame(index){
                    state.reads++;
                    if(state.block==='frame'&&index===40)await pause();
                    return {step:index,time:index,units:'angstrom',explicitIds:true,atoms:[
                        {id:1,element:'Na',position:[0,0,0]},
                        {id:2,element:'O',position:[index<2?4:1,0,0]}
                    ]};
                }},
            onExportAnalysis:async(name,data)=>{state.exports.push(data);return {path:'synthetic.dat'};}});
    });
    try{
        await wait('cancel test mounted','document.querySelector(".swb-frame-label")?.textContent.includes("50")');
        await set('原子 ID（按顺序）','1 2');
        for(const scope of ['events','shell']){
            if(scope==='shell'){
                await click('[data-work-tool=solvent-shell]');
                await wait('shell visible','document.querySelector("[data-shell=run]")?.offsetWidth');
            }
            for(const block of ['segments','frame'])for(const reject of [false,true]){
                const result=await call(async(scope,block,reject)=>{
                    const state=fixture.cancelScan;
                    const event=scope==='events';
                    const card=document.querySelector(event?'[data-rs=event-segment]':'[data-shell=run]').closest('details');
                    const shell=key=>card.querySelector('[data-shell='+key+']');
                    const button=label=>[...card.querySelectorAll('button')].find(n=>n.textContent.trim()===label);
                    const run=event?button('分析轨迹'):shell('run');
                    const cancel=event?button('取消分析'):shell('cancel');
                    const save=event?button('导出事件和曲线 DAT'):shell('save');
                    const end=event?[...card.querySelectorAll('label')].find(l=>l.textContent.trim()==='事件结束帧').control:shell('end');
                    const note=()=>card.querySelector('[role=status]').textContent;
                    const put=(el,value)=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
                    const waitFor=async(test,what)=>{
                        for(let i=0;i<60;i++){
                            if(test())return;
                            await new Promise(resolve=>requestAnimationFrame(resolve));
                        }
                        throw Error(scope+' '+block+' timeout: '+what);
                    };
                    if(!event){put(shell('center'),'1');put(shell('metric'),'direct');}
                    put(end,'');
                    state.block=block;state.resolve=state.reject=null;
                    run.click();
                    await waitFor(()=>state.resolve,'waiting for the synthetic reader');
                    const start=performance.now();
                    cancel.click();
                    await waitFor(()=>!run.disabled,'cancel must not wait for the reader');
                    const latency=Math.round(performance.now()-start);
                    if(!note().includes('取消')||!save.disabled)throw Error('missing cancellation or stale export');
                    state.block=null;put(end,'5');
                    const before=state.reads,priorExports=state.exports.length;
                    run.click();await waitFor(()=>!run.disabled&&!save.disabled,'retry');
                    save.click();await waitFor(()=>state.exports.length===priorExports+1&&!run.disabled,'retry DAT');
                    const snapshot=()=>[note(),state.reads,run.disabled,save.disabled,card.querySelector('progress').hidden];
                    const fresh=snapshot();
                    if(reject)state.reject(Error('late synthetic result'));
                    else state.resolve();
                    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                    const late=snapshot();
                    save.click();await waitFor(()=>state.exports.length===priorExports+2&&!run.disabled,'DAT after late result');
                    const [a,b]=state.exports.slice(-2);
                    const short=event?a.trim().split('\n').length===7:a.includes('selected_frames=1..5');
                    return {latency,fresh,late,reads:state.reads-before,same:a===b,short,errors:state.errors};
                },scope,block,reject);
                assert.deepEqual(result.fresh,result.late);
                assert.equal(result.reads,5);
                assert.ok(result.same&&result.short);
                assert.deepEqual(result.errors,[]);
                console.log('PASS '+scope+'/'+block+' late '+(reject?'failure':'success')+'; cancel observed in '+result.latency+' ms; 5-frame retry and DAT unchanged');
            }
        }
    }finally{
        await call(()=>{
            const state=fixture.cancelScan;
            state.close();state.resolve?.();window.removeEventListener('unhandledrejection',state.handler);
        });
    }
};
