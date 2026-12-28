'use strict';
// Use the ordinary structure route and a synthetic trajectory. Count messages,
// leaving the original worker, CSP, file reads and WebAssembly calls intact.
module.exports=async({cdp,f,wait,nav,assert,click,clickText,listing,saves,sid,eventTrajectory})=>{
    const {scanSolventShell,shellDat}=await import('../web/structure/solvent-shell.mjs');
    const {parseStructure}=await import('../web/structure/index.mjs');
    const text=[4,4,8,8,4,4].map((x,i)=>{
        const rows=['Na 0 0 0 1','O '+x+' 0 0 2','O 2.8 0 0 3',
            ...Array.from({length:96},(_,j)=>'O '+(j%7+1)+' '+(4+Math.floor(j/7)%2)+' '+Math.floor(j/14)+' '+(4+j))];
        if(i%2)rows.reverse();
        return rows.length+'\nLattice="10 0 0 0 10 0 0 0 10" Properties=species:S:1:pos:R:3:id:I:1 pbc="T T T" step='+i+'\n'+rows.join('\n')+'\n';
    }).join('');
    f.files.set(eventTrajectory,text);
    const source=parseStructure(text,'extxyz');
    const expected=await scanSolventShell(i=>source.getFrame(i),{start:0,end:5,center:'1',element:'O',inner:2.8,
        outer:3.2,dwell:1,clock:'frame',periodic:true},{loadKernel:null});
    assert.equal(expected.runs[0].complete,1);
    await wait('home','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();
    await cdp.eval('openStructure('+JSON.stringify(sid)+','+JSON.stringify(eventTrajectory)+',"extxyz")');
    await wait('all snapshots','document.querySelector(".swb-frame-label")?.textContent.includes("/ 6 帧")');
    await clickText('.swb [role=tab]','分析');
    await click('.swb-section-choice[data-section=motion]');
    await click('[data-work-tool=solvent-shell]');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const put=(key,v)=>call((key,v)=>{
        const el=document.querySelector('[data-shell='+key+']');
        el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));
    },key,v);
    const info=()=>call(()=>{
        const node=document.querySelector('[data-shell=kernel]');
        return [node.textContent,node.title,!!node.getClientRects().length];
    });
    const scan=async()=>{
        await click('[data-shell=run]');
        await wait('shell scan finished','!document.querySelector("[data-shell=run]").disabled');
        return cdp.eval('document.querySelector("[data-shell=status]").textContent');
    };
    await call(()=>{
        const send=Worker.prototype.postMessage;
        fixture.analysisCalls=[];
        fixture.restoreSender=()=>{Worker.prototype.postMessage=send;};
        Worker.prototype.postMessage=function(...args){
            if(args[0]?.action)fixture.analysisCalls.push(args[0].action);
            return send.apply(this,args);
        };
    });
    try {
        await put('center','1');await put('clock','frame');
        assert.match(await scan(),/已完成/);
        const [badge,hint,shown]=await info();
        assert.ok(shown);assert.match(badge,/Rust\/Wasm/);
        assert.match(hint,/582 \/ 588/);
        const calls=await cdp.eval('fixture.analysisCalls');
        assert.equal(calls.filter(a=>a==='solventShell').length,1);
        assert.equal(calls.filter(a=>a==='frame').length,0,'the UI must not clone one frame per observation');
        const job=await call(async()=>{
            const {listStructureJobs}=await import('/structure/task-ledger.mjs');
            return listStructureJobs(window).find(j=>j.kind==='溶剂壳层交换与驻留');
        });
        assert.deepEqual([job.status,job.done,job.total],['complete',6,6]);
        const n=(await saves()).length;
        await click('[data-shell=save]');
        await wait('shell DAT saved','window.fixture.saves.length==='+String(n+1));
        assert.equal((await saves()).at(-1).text,shellDat(expected,expected.runs[0]));
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English filter count','document.querySelector("[data-shell=kernel]").title.includes("across all runs")');
        await put('center','404');
        assert.deepEqual(await info(),['','',false]);
        assert.match(await scan(),/Frame 1: Center or neighbors not found/);
        await put('center','1');await put('filter','ids');await put('ids','2 3');
        assert.match(await scan(),/Complete/);
        assert.match((await info())[0],/Distance checks · JS/);
        console.log('PASS Rust/Wasm 582/588, 6 boundary checks, 0 cloned frames, exact DAT, job, translated error and JS retry');
        const {trajectoryEvents,trajectoryEventDat}=await import('../web/structure/trajectory-events.mjs');
        const reference=await trajectoryEvents(i=>source.getFrame(i),{
            kind:'coordination',ids:['1'],start:0,end:5,periodic:true,clock:'frame',element:'O',cutoff:2.8,dwell:1
        },{loadKernel:null});
        assert.deepEqual(reference.rows.map(row=>row.value),[1,1,2,2,1,1]);
        await call(()=>{window.rdtLocale.setLanguage('zh-CN');fixture.analysisCalls.length=0;});
        await click('[data-work-tool=events]');
        const input=(key,value)=>call((key,value)=>{
            const node=document.querySelector('[data-rs=event-'+key+']');
            if(node.type==='checkbox')node.checked=value;
            else node.value=value;
            for(const type of ['input','change'])node.dispatchEvent(new Event(type,{bubbles:true}));
        },key,value);
        const events=async()=>{
            await click('[data-rs=event-run]');
            await wait('coordination scan finished','!document.querySelector("[data-rs=event-run]").disabled');
            return call(()=>{
                const node=document.querySelector('[data-rs=event-kernel]');
                return [node.textContent,node.title,!!node.getClientRects().length,
                    document.querySelector('[data-rs=event-pick]').options.length,fixture.analysisCalls];
            });
        };
        for(const [key,value] of Object.entries({kind:'coordination',ids:'1',clock:'frame',periodic:true,
            dwell:1,cutoff:2.8,element:'O'}))await input(key,value);
        const [textBadge,title,visible,picks,posted]=await events();
        assert.match(textBadge,/Rust\/Wasm/);assert.match(title,/582 \/ 588/);
        assert.ok(visible);assert.equal(picks,2);
        assert.equal(posted.filter(a=>a==='trajectoryEvents').length,1);
        assert.equal(posted.filter(a=>a==='frame').length,0);
        const eventJob=await call(async()=>{
            const {listStructureJobs}=await import('/structure/task-ledger.mjs');
            return listStructureJobs(window).find(j=>j.kind==='轨迹事件与局部几何');
        });
        assert.deepEqual([eventJob.status,eventJob.done,eventJob.total],['complete',6,6]);
        const count=(await saves()).length;
        await click('[data-rs=event-dat]');
        await wait('coordination DAT saved','window.fixture.saves.length==='+String(count+1));
        assert.equal((await saves()).at(-1).text,trajectoryEventDat(reference));
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English coordination count','document.querySelector("[data-rs=event-kernel]").title.includes("across all runs")');
        await input('cutoff',0);
        assert.deepEqual((await events()).slice(0,3),['','',false]);
        assert.ok(await cdp.eval('document.querySelector("[data-rs=event-dat]").disabled'));
        await input('cutoff',2.8);
        assert.match((await events())[0],/Coordination · Rust\/Wasm/);
        console.log('PASS coordination Rust/Wasm 582/588, two events, 0 cloned frames, exact DAT, invalidation and retry');
        const {computeRdf,rdfData}=await import('../web/structure/rdf.mjs');
        const baseline=await computeRdf(source,{start:0,end:5,stride:1,bins:40,range:4,cutoff:2.8,
            mode:'bulk',pairs:[['Na','O']]},{loadKernel:null});
        assert.deepEqual(baseline.series[0].distribution,[[1,4],[2,2]]);
        await call(()=>{window.rdtLocale.setLanguage('zh-CN');fixture.analysisCalls.length=0;});
        await click('.swb-section-choice[data-section=interaction]');
        await click('[data-work-tool=rdf]');
        await wait('RDF form','!!document.querySelector(".swb-rdf[open] [type=submit]")?.getClientRects().length');
        await call(()=>{
            const form=document.querySelector('.swb-rdf form');
            const set=(field,value)=>{field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
            set(form.querySelector('input[placeholder="Li-O, Li-Li"]'),'Na-O');
            const numbers=form.querySelectorAll('input[type=number]');
            [1,6,1,4,40,2.8].forEach((v,i)=>set(numbers[i],v));
            form.querySelector('select').value='bulk';
        });
        await clickText('.swb-rdf button','计算 RDF');
        await wait('RDF results','!!document.querySelector(".swb-rdf dialog[open] [data-rdf-kernel=wasm]")');
        const rdfStatus=await call(async()=>{
            const {listStructureJobs}=await import('/structure/task-ledger.mjs');
            const job=listStructureJobs(window).find(j=>j.kind==='RDF');
            const plot=document.querySelector('.swb-rdf dialog[open]');
            const badge=plot.querySelector('[data-rdf-kernel]');
            return [badge.textContent,badge.title,!!badge.getClientRects().length,
                plot.querySelector('.swb-fit-result').textContent,fixture.analysisCalls,[job.status,job.done,job.total]];
        });
        assert.match(rdfStatus[0],/分箱 · Rust\/Wasm/);
        assert.match(rdfStatus[1],/576 \/ 588/);
        assert.ok(rdfStatus[2]);
        assert.match(rdfStatus[3],/平均配位数 1\.333/);
        assert.equal(rdfStatus[4].filter(a=>a==='rdf').length,1);
        assert.equal(rdfStatus[4].filter(a=>a==='frame').length,0);
        assert.deepEqual(rdfStatus[5],['complete',6,6]);
        for(const coordination of [false,true]){
            const before=(await saves()).length;
            await clickText('.swb-rdf dialog button',coordination?'导出配位统计 DAT':'导出 RDF DAT');
            await wait('RDF DAT saved','window.fixture.saves.length==='+String(before+1));
            const text=(await saves()).at(-1).text;
            const expected=rdfData(baseline,coordination);
            assert.ok(text.startsWith(expected.split('\n')[0]+'; '),'analysis source is recorded');
            assert.equal(text.slice(text.indexOf('\n')),expected.slice(expected.indexOf('\n')));
        }
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English RDF filter count','document.querySelector("[data-rdf-kernel]").title.includes("576 / 588") && document.querySelector("[data-rdf-kernel]").textContent.includes("Binning")');
        await call(()=>{document.querySelector('.swb-rdf dialog').close();window.rdtLocale.setLanguage('zh-CN');});
        console.log('PASS RDF Rust/Wasm 576/588, exact cutoff and bin edges, no cloned frames, both DAT bodies');
        // Real tilted lattice, changing orientation and shuffled explicit IDs.
        // The first O differs from Li by b + (-.8,-.2,0), another wrapped
        // site is exactly at the cutoff and another at the inclusive endpoint.
        const tiltedText=[[.2,3.8],[1,5],[1,5.6],[8.2,35.8]].map(([x,y],i)=>{
            const rows=['Li 0 0 0 1','O '+x+' '+y+' 0 2',
                ...Array.from({length:62},(_,j)=>'O '+(1+j/100)+' 2 2 '+(j+3))];
            if(i%2)rows.reverse();
            return '64\nLattice="4 0 0 1 4 0 0 0 '+(i%2?-5:5)+'" Properties=species:S:1:pos:R:3:id:I:1 pbc="T T T" step='+i+'\n'+rows.join('\n')+'\n';
        }).join('');
        const tiltedSettings={start:0,end:3,stride:1,bins:8,range:1.6,cutoff:1,mode:'counts',pairs:[['Li','O']]};
        const tilted=await call(async(text,settings)=>{
            const parser=structureWorker({});
            try{
                await parser.request('open',{format:'extxyz',text});
                const result=await parser.request('rdf',{ticket:1,settings});
                const {rdfData}=await import('/structure/rdf.mjs');
                return [result.distances,result.series[0].distribution,rdfData(result),rdfData(result,true)];
            }finally{parser.stop();}
        },tiltedText,tiltedSettings);
        const skewBaseline=await computeRdf(parseStructure(tiltedText,'extxyz'),tiltedSettings,{loadKernel:null});
        assert.deepEqual(tilted,[{total:252,classified:249},[[0,1],[1,3]],rdfData(skewBaseline),rdfData(skewBaseline,true)]);
        console.log('PASS tilted RDF worker 249/252, changing handedness, cutoff, last bin, far image and both DAT files');
        const bandText=[[3.4,0],[7.7,2.4],[3.5,0],[3.33,0],[3.4,0],[4,0]].map(([x,y],i)=>{
            const rows=['Na 0 0 0 1','O '+x+' '+y+' 0 2',
                ...Array.from({length:119},(_,j)=>'O .11 .37 '+(5.6+j/400)+' '+(3+j))];
            if(i%2)rows.reverse();
            return rows.length+'\nLattice="10 0 0 8 6 0 0 0 12" Properties=species:S:1:pos:R:3:id:I:1 pbc="T T T" step='+i+'\n'+rows.join('\n')+'\n';
        }).join('');
        const shared={start:0,end:5,element:'O',dwell:0,clock:'frame',periodic:true};
        const shellSettings={...shared,center:'1',inner:3.33,outer:3.5};
        const eventSettings={...shared,kind:'coordination',ids:['1'],cutoff:3.33};
        const measured=await call(async(text,shellSettings,eventSettings)=>{
            const parser=structureWorker({});
            try{
                await parser.request('open',{format:'extxyz',text});
                const sh=await parser.request('solventShell',{ticket:1,settings:shellSettings});
                const ev=await parser.request('trajectoryEvents',{ticket:2,settings:eventSettings});
                const {shellDat}=await import('/structure/solvent-shell.mjs');
                const {trajectoryEventDat}=await import('/structure/trajectory-events.mjs');
                return [sh.distances,ev.distances,sh.runs[0].rows.map(x=>x.count),ev.rows.map(x=>x.value),
                    shellDat(sh,sh.runs[0]),trajectoryEventDat(ev)];
            }finally{parser.stop();}
        },bandText,shellSettings,eventSettings);
        const bandSource=parseStructure(bandText,'extxyz'),readBand=i=>bandSource.getFrame(i);
        const checkShell=await scanSolventShell(readBand,shellSettings,{loadKernel:null});
        const checkEvents=await trajectoryEvents(readBand,eventSettings,{loadKernel:null});
        assert.deepEqual(measured[0],{total:720,classified:717});
        assert.deepEqual(measured[1],{total:720,classified:718});
        assert.deepEqual(measured.slice(2),[[0,1,0,1,1,0],[0,1,0,1,0,0],
            shellDat(checkShell,checkShell.runs[0]),trajectoryEventDat(checkEvents)]);
        console.log('PASS tilted bands worker, shell 717/720, coordination '+measured[1].classified+
            '/720, nearest image, reordered IDs, hysteresis and both exact DAT bodies');
        const {computeMsd,msdData}=await import('../web/structure/msd.mjs');
        const msdSettings={start:0,end:5,dt:1,stepsPerFrame:1,timeBasis:'frames',coordinates:'mic',
            elements:[],ids:[],groups:['all','element'],directions:['total','x','y','z']};
        const motion=await call(async(text,settings)=>{
            const parser=structureWorker({});
            try{
                await parser.request('open',{format:'extxyz',text});
                const result=await parser.request('msd',{ticket:3,settings});
                const {msdData}=await import('/structure/msd.mjs');
                return [result.images,msdData(result,new Set(result.channels.map(c=>c.key)))];
            }finally{parser.stop();}
        },bandText,msdSettings);
        const exactMsd=await computeMsd(bandSource,msdSettings,{loadKernel:null});
        assert.deepEqual(motion,[{classified:603,total:605},msdData(exactMsd,new Set(exactMsd.channels.map(c=>c.key)))]);
        console.log('PASS tilted MSD worker, 603/605 short steps, two exact long steps, reordered IDs and full DAT');
        const dump=await call(async()=>{
            const parser=structureWorker({});
            try{
                const text=[.4,.8,.4,.8].map((x,i)=>{
                    const rows=['1 1 0 0 0','2 2 '+x+' 0 0',
                        ...Array.from({length:63},(_,j)=>(j+3)+' 2 .5 .5 '+j/100)];
                    const step=i%2;
                    return (step?'':'ITEM: UNITS\nnano\n')+'ITEM: TIMESTEP\n'+step+'\nITEM: NUMBER OF ATOMS\n'+
                        rows.length+'\nITEM: BOX BOUNDS pp pp ff\n0 1\n0 1\n0 1\nITEM: ATOMS id type x y z\n'+rows.join('\n')+'\n';
                }).join('');
                await parser.request('open',{format:'lammps-dump',text});
                const settings={start:0,end:3,center:'1',element:'O',inner:2.8,outer:3.2,dwell:0,clock:'frame',periodic:true};
                const lammpsSettings={typeMap:{1:'Na',2:'O'}};
                const result=await parser.request('solventShell',{ticket:1,settings,lammpsSettings});
                const coordination=await parser.request('trajectoryEvents',{ticket:2,lammpsSettings,
                    settings:{...settings,kind:'coordination',ids:['1'],cutoff:2.8}});
                return [result.distances.classified,result.axes,result.runs.map(r=>r.rows.map(row=>row.count)),
                    coordination.distances.classified,coordination.rows.map(r=>[r.value,r.segment])];
            }finally{parser.stop();}
        });
        assert.deepEqual(dump,[256,[true,true,false],[[0,1],[0,1]],256,[[0,1],[1,1],[0,2],[1,2]]],'nano lengths, mapped types and reset segments');
    } finally {
        await call(()=>{fixture.restoreSender();window.rdtLocale.setLanguage('zh-CN');});
    }
};
