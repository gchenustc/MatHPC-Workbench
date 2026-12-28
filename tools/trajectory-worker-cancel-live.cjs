'use strict';
// Synthetic streaming reader used by the actual renderer → parser worker
// bridge. Hold just one response per generation; never stall the UI thread.
module.exports=async({cdp,assert})=>{
    const invoke=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    for(const [action,cancel] of [['msd','cancelMsd'],['paths','cancelPaths'],['rdf','cancelRdf'],['solventShell','cancelSolventShell'],
        ['trajectoryEvents','cancelTrajectoryEvents'],
        ['particleProperties','cancelParticleProperties'],['lammpsProperties','cancelLammpsProperties']]){
        for(const lateError of [false,true]){
            const reply=await invoke(async(action,cancel,lateError)=>{
                const dump=!['msd','paths'].includes(action);
                const bytes=new TextEncoder().encode((dump?'ITEM: UNITS\nmetal\n':'')+Array.from({length:128},(_,i)=>dump?
                    'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n2\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\n'+
                    'ITEM: ATOMS id type element x y z q\n1 1 Li '+i%10+' 1 0 1\n2 2 O 0 0 0 -2\n':
                    '2\ni = '+i+', time = '+i+', E = -1\nLi '+i+' 1 0\nO 0 0 0\n').join(''));
                const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
                function gate(){
                    let release,started;
                    const seen=new Promise(resolve=>{started=resolve;});
                    const held=new Promise(resolve=>{release=resolve;});
                    return {seen,release,held,started};
                }
                const a=gate(),b=gate(),pending=[];
                let indexing;
                const source=structureWorker({
                    read:async(offset,length)=>{
                        const block=pending.shift();
                        if(block){
                            block.started();
                            if(await block.held)throw Error('old synthetic read failed');
                        }
                        return bytes.buffer.slice(offset,offset+length);
                    },
                    indexing:info=>{indexing=info;}
                });
                const settings={start:0,end:127,stride:1,items:[{id:'1',index:0,element:'Li'}],
                    explicit:false,assumeOrder:true,coordinates:'raw',timeBasis:'auto',
                    dt:1,stepsPerFrame:1,groups:['all'],directions:['total'],elements:['Li'],ids:[]};
                const progress=[];
                const deadline=async(promise,where)=>{
                    let timer;
                    try{return await Promise.race([promise,new Promise((_,reject)=>{
                        timer=setTimeout(()=>reject(Error('timed out waiting for '+where)),2500);
                    })]);}finally{clearTimeout(timer);}
                };
                try{
                    const initial=await source.request('openStream',{format:dump?'lammps-dump':'xyz',size:bytes.length});
                    if(initial.indexing)await deadline((async()=>{
                        while(indexing?.indexing!==false)await sleep(10);
                    })(),'index');
                    const oldSettings=dump ? {start:20,end:120,stride:1,range:4,bins:40,cutoff:2.8,
                        mode:action==='rdf'?'bulk':'atom',pairs:[['Li','O']],keys:['1'],
                        property:action==='lammpsProperties'?'column:q':'displacement',reference:20,coordinates:'raw'} : settings;
                    if(action==='solventShell')Object.assign(oldSettings,{center:'1',element:'O',inner:2.8,
                        outer:3.2,dwell:1,periodic:true,clock:'frame'});
                    if(action==='trajectoryEvents')Object.assign(oldSettings,{ids:['1'],kind:'coordination',
                        element:'O',periodic:true,clock:'frame'});
                    const frame=action==='particleProperties'?await source.request('frame',{index:3}):undefined;
                    pending.push(a);
                    const first=source.request(action,{settings:oldSettings,frame,ticket:23},p=>progress.push(p.done))
                        .then(()=>'unexpected result',e=>e.message);
                    await deadline(a.seen,'old frame request');
                    if(['solventShell','trajectoryEvents'].includes(action) && await source.request(cancel,{ticket:22}))
                        throw Error('a stale cancellation stopped a different scan');
                    const start=performance.now(),token=source.request(cancel,{ticket:23});
                    pending.push(b);
                    const next=source.request('msd',{settings:{...settings,end:2}})
                        .then(v=>Array.from(v.channels[0].values),e=>e.message);
                    const acknowledged=await token;
                    const result=await deadline(first,'canceled task');
                    await deadline(b.seen,'next analysis before old I/O');
                    const latency=Math.round(performance.now()-start);
                    const viewer=await source.request('frame',{index:6});
                    const n=progress.length;
                    a.release(lateError);
                    // The late completion must not release the NEW task lock.
                    const independent=await source.request('frame',{index:7});
                    const busy=await source.request('msd',{settings:{...settings,end:1}})
                        .then(()=>'unexpected parallel analysis',e=>e.message);
                    b.release(false);
                    const curve=await deadline(next,'new result');
                    return {acknowledged,result,latency,steps:[viewer.step,independent.step],
                        busy,curve,unexpectedProgress:progress.length-n};
                }finally{
                    a.release(false);b.release(false);source.stop();
                }
            },action,cancel,lateError);
            assert.ok(reply.acknowledged);
            assert.match(reply.result,/取消/);
            assert.deepEqual(reply.steps,[6,7]);
            assert.match(reply.busy,/已有轨迹分析/);
            assert.deepEqual(reply.curve,[0,1,4]);
            assert.equal(reply.unexpectedProgress,0);
            console.log('PASS '+action+' cancel → retry in '+reply.latency+' ms; old '+(lateError?'error':'success')+
                ' did not unlock new work; viewer live, fresh MSD [0,1,4]');
        }
    }
};
