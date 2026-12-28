'use strict';
// Synthetic output + a simulated receipt in the isolated loopback harness.
// Exercise the actual summary worker and Check progress, never submission.
const crypto=require('node:crypto');
function log(first,last) {
    const lines=[' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type    MD',' - Atoms: 2'];
    for(const [i,ok] of [first,last].entries()){
        lines.push(' SCF WAVEFUNCTION OPTIMIZATION');
        if(ok)lines.push(' *** SCF run converged in 7 steps ***');
        lines.push(' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -'+(11+i),
            ' MD| Step number      '+(i+1),' MD| Time [fs]       '+(i+1),
            ' MD| Potential energy [hartree]     -'+(11+i),' MD| *******************');
    }
    return [...lines,' PROGRAM ENDED AT 12:00:00',''].join('\n');
}
function mock(sid,root,script,hash,output,key,plan){
    localStorage.setItem(key,JSON.stringify(plan));
    const s=fixture.scf={output,seen:0,violations:[],handles:new Set()};
    const original=rpc,encoder=new TextEncoder(),mtime=1700000000;
    function deny(action){s.violations.push(action);throw Error('Not a read-only fixture action: '+action);}
    rpc=async(action,data={},...rest)=>{
        if(/submit|watchJob|upload|save|write|export|fileOperation|cancelJob|ptyInput/i.test(action))deny(action);
        if(action==='structureClose'&&s.handles.delete(data.source))return {closed:true};
        if(data.server!==sid)return original(action,data,...rest); // Harness-only startup.
        const bytes=encoder.encode(s.output),size=bytes.length;
        if(action==='fileSystemCapacity')return {used:1,total:10};
        if(action==='jobObservation'&&data.id==='780'){
            s.seen++;
            return {state:'COMPLETED',outcome:'completed'};
        }
        if(action==='list'&&data.path===root)return {path:root,entries:[
            {name:'run.sh',size:encoder.encode(script).length,dir:false,modified:mtime*1000},
            {name:'cp2k.out',size,dir:false,modified:mtime*1000}]};
        if(action==='editorRead'&&data.path===root+'/run.sh')return {text:script,hash};
        if(data.path!==root+'/cp2k.out')deny(action+' '+data.path);
        if(action==='structureStat'){
            const source=String(s.next=(s.next||0)+1).padStart(64,'0');
            s.handles.add(source);
            return {size,mtime,source};
        }
        if(action==='structureChunk'&&s.handles.has(data.source)&&data.size===size&&data.mtime===mtime&&
            data.offset>=0&&data.length>0&&data.offset+data.length<=size)return {bytes:bytes.slice(data.offset,data.offset+data.length)};
        deny(action);
    };
}

module.exports=async({cdp,f,wait,nav,assert,click,sid,root})=>{
    const {nodeSpec,savedFlowKey,orderedPlan}=await import('../web/structure/flow-plan.mjs');
    const script='#!/bin/sh\n# mock receipt only\n',hash=crypto.createHash('sha256').update(script).digest('hex');
    const spec={engine:'CP2K',output:'cp2k.out',gate:'scf'};
    const plan={v:1,version:1,root,scheduler:'slurm',nodes:[
        nodeSpec('first',{...spec,dir:'.'}),nodeSpec('next',{...spec,needs:['first']})],
        receipts:{first:{job:'780',at:1700000000000,before:{hash,inputs:[],latest:1700000000000,products:[],log:null}}}};
    orderedPlan(plan);
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const tap=(panel,key)=>click(panel+' [data-rs="'+key+'"]');
    await wait('overview','!!document.querySelector("#downloadsHome")');
    await exec(mock,sid,root,script,hash,log(true,false),savedFlowKey(sid,root),plan);
    await nav('文件');await click('#serverChoices button:nth-child(1)');
    await wait('open mock server','document.querySelector("#fileList")?.fileScope?.server==='+JSON.stringify(sid));
    try{
        await click('.case-summary-open');
        await wait('case summary','!!document.querySelector(".rs-cases [data-rs=folder]")');
        await tap('.rs-cases','no-folders');await tap('.rs-cases','folder');await tap('.rs-cases','scan');
        await wait('parsed CP2K','!!document.querySelector(".rs-cases .rs-file")&&!document.querySelector(".rs-cases [data-rs=scan]").disabled',5500);
        const row=await exec(()=>document.querySelector('.rs-cases .rs-file').closest('tr').innerText);
        assert.match(row,/-12 Ha/);assert.match(row,/未核实.*FORCE_EVAL.*SCF.*1/);
        await tap('.rs-cases','close');
        assert.equal(await cdp.eval('!!document.querySelector(".rs-open-flow")'),false);
        await cdp.eval('openWorkflow(serverId,path).then(()=>true)');
        await wait('stored receipt','!!document.querySelector("[data-rs=flow-step-first]")');
        for(const [index,output] of [log(true,false),log(true,true),log(false,true)].entries()){
            await exec(value=>{fixture.scf.output=value;},output);
            await tap('.sc-flow','flow-refresh');
            await wait('check '+index,'fixture.scf.seen==='+String(index+1)+'&&!document.querySelector("[data-rs=flow-refresh]").disabled',5500);
            const step=await exec(()=>({states:Array.from(document.querySelectorAll('.fw-item'),x=>x.dataset.state),
                blocked:document.querySelector('[data-rs=flow-tick-next]').disabled,
                receipt:document.querySelector('[data-rs=flow-receipt]').innerText}));
            const good=index===1;
            assert.deepEqual(step.states,good?['passed','ready']:['electronic','blocked']);
            assert.equal(step.blocked,!good);
            if(!good)assert.match(step.receipt,/未核实.*FORCE_EVAL.*SCF.*1/);
        }
        assert.deepEqual(await exec(()=>fixture.scf.violations),[]);
        assert.equal(await exec(()=>fixture.scf.handles.size),0);
        assert.deepEqual(f.calls.filter(c=>/submitJob|upload|editorSave|structureExport|fileOperation/i.test(c.action)),[]);
        console.log('PASS CP2K summary and read-only SCF gate (missing last → complete → missing first); no submission');
    }catch(error){
        console.error(await exec(()=>({violations:fixture.scf.violations,seen:fixture.scf.seen,
            summary:document.querySelector('.rs-cases')?.innerText.slice(-900),flow:document.querySelector('.sc-flow')?.innerText.slice(-900)})));
        throw error;
    }
};
