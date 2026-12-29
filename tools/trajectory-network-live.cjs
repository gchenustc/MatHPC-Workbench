'use strict';
// One fixed viewport. Two runs, one discontinuity between samples, then a
// full bond interval. Use the actual parser, graph worker, chart and DAT paths.
module.exports=async({cdp,wait,assert,click})=>{
    const call=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    const key=id=>'[data-net="'+id+'"]';
    const set=(id,value)=>call((id,value)=>{
        const n=fixture.netRun.node(id);
        const fold=n.closest('details');if(fold)fold.open=true;
        if(n.type==='checkbox'){
            if(n.checked!==value)n.click();
            if(n.checked!==value)throw Error('Cannot toggle network control '+id);
            return;
        }
        n.value=value;
        if(n.value!==String(value))throw Error('Unknown network setting '+id+'='+value);
        n.dispatchEvent(new Event(n.type==='number'?'input':'change',{bubbles:true}));
    },id,value);
    const run=()=>click(key('run'));
    const done=()=>wait('network series rendered',
        'fixture.netRun.node("result").offsetWidth && !fixture.netRun.node("result").inert && document.querySelector(".ne-inspect")?.offsetWidth',10000);
    for(const format of ['lammps-dump','extxyz']){
        await call(async format=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const dump=format==='lammps-dump';
            const q=fixture.netRun={dat:[],errors:[],reads:[],node:id=>document.querySelector('[data-net="'+id+'"]')};
            q.onError=e=>q.errors.push(e.reason?.message??'unknown');
            window.addEventListener('unhandledrejection',q.onError);
            const distances=[4,4,1,1,1,4,4,4,1,1,1,1,4,4,4];
            const text=distances.map((x,i)=>{
                const step=1000000000000+i;
                if(dump)return (i===0||i===5?'ITEM: UNITS\nreal\n':'')+
                    'ITEM: TIME\n'+(i/20)+'\nITEM: TIMESTEP\n'+step+
                    '\nITEM: NUMBER OF ATOMS\n2\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\n'+
                    'ITEM: ATOMS id element x y z\n1 N 0 0 0\n2 N '+x+' 0 0\n';
                const t=1e12+(i<5?i:(i-6)*.05);
                return '2\nProperties=species:S:1:pos:R:3:id:I:1 step='+step+(i===5?'':' time_fs='+t)+
                    '\nN 0 0 0 1\nN '+x+' 0 0 2\n';
            }).join('');
            q.worker=structureWorker();const {request}=q.worker;
            const info=await request('open',{text,format});
            const hold=()=>new Promise((resolve,reject)=>{q.reject=reject;});
            q.close=mountWorkbench(host,{path:dump?'network.dump':'network.extxyz',initialFocus:{kind:'catalog',featureId:'network'},
                offline:true,onClose(){},source:{format,count:info.count,trajectory:true,
                    getLammpsSegments:dump?()=>q.hold?hold():request('lammpsSegments'):undefined,
                    getNetworkSegments:dump?undefined:()=>request('networkSegments'),
                    getFrame(index){
                        q.reads.push(index);
                        if(!dump && q.hold && index===8)return hold();
                        return request('frame',{index});
                    }},
                onExportAnalysis:async(k,d)=>{
                    if(fixture.tableProbe)return fixture.tableProbe.write(k,d);
                    q.dat.push([k,d]);return {path:'memory.dat'};
                }});
        },format);
        try{
            const at=format==='lammps-dump'?6:7;
            await wait('network catalog target','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 15") && fixture.netRun.node("run")?.offsetWidth');
            await set('mode','scan');await set('cutoff','uniform');await set('distance',1.2);
            await set('stride',2);await set('persistence',2);
            await run();
            await wait('positioned discontinuity','fixture.netRun.node("status").innerText.includes("帧 '+at+' ·") && fixture.netRun.node("start-after")?.offsetWidth');
            assert.equal(await cdp.eval('fixture.netRun.node("result").hidden'),true);
            assert.equal(await cdp.eval('fixture.netRun.node("end-before").innerText'),'截至第 5 帧');
            assert.deepEqual(await cdp.eval('["first","last","stride"].map(k=>fixture.netRun.node(k).value)'),['1','15','2']);
            await click(key('end-before'));
            assert.equal(await cdp.eval('fixture.netRun.node("last").value'),'5');
            assert.equal(await cdp.eval('fixture.netRun.node("range-actions").hidden'),true);
            await run();await done();
            assert.match(await cdp.eval('fixture.netRun.node("samples").textContent'),/3 帧 · 1 次变化/);
            await set('last',15);
            assert.equal(await cdp.eval('fixture.netRun.node("result").hidden'),true);
            await run();
            await wait('retry split','fixture.netRun.node("start-after")?.offsetWidth');
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await wait('translated recovery','fixture.netRun.node("status").innerText.includes("Frame '+at+' · A new run") && fixture.netRun.node("start-after")?.innerText==="Start at frame 7"');
            await click(key('start-after'));
            assert.deepEqual(await cdp.eval('["first","last","stride"].map(k=>fixture.netRun.node(k).value)'),['7','15','2']);
            await cdp.eval('fixture.netRun.hold=true');
            await run();
            await wait('paused read','!!fixture.netRun.reject');
            await click(key('cancel'));
            await wait('prompt cancellation','fixture.netRun.node("status").innerText.includes("cancelled") && !fixture.netRun.node("run").disabled');
            await cdp.eval('fixture.netRun.hold=false');
            await run();await done();
            await cdp.eval('fixture.netRun.reject(Error("late I/O failure"))');
            await wait('new series remains live','fixture.netRun.node("samples").innerText.includes("5 frames · 2 changes")');
            await click(key('show-events'));
            await click(key('lifetimes'));await click(key('events-dat'));
            await wait('event and lifetime exports','fixture.netRun.dat.length===2');
            const out=await cdp.eval('Object.fromEntries(fixture.netRun.dat)');
            const lines=s=>s.trim().split(/\r?\n/).filter(s=>s[0]!=='#').map(s=>s.split('\t'));
            assert.match(out['network-lifetimes'],/lifetime\[fs\]/);
            const duration=Number(lines(out['network-lifetimes'])[0].at(-1));
            assert.ok(Math.abs(duration-.2)<=Number.EPSILON,'lifetime in fs: '+duration);
            assert.deepEqual(lines(out['network-events']).map(r=>+r[6]),
                format==='lammps-dump'?[.4,.6]:[1e12+.1,1e12+.3]);
            assert.deepEqual(lines(out['network-events']).map(r=>[r[0],r[4],r[5],r[7]]),[
                ['formed','9','1000000000008','11'],['broken','13','1000000000012','15']]);
            if(format==='extxyz'){
                await require('./analysis-table-receipts.cjs')({cdp,assert,wait},'[data-net=result]',
                    ()=>click(key('events-dat')),{en:true});
                assert.deepEqual(await cdp.eval('fixture.netRun.reads.filter(i=>i%2===1)'),[],
                    'a header-indexed scan must not fetch skipped coordinates');
                const axis=await cdp.eval('[...document.querySelectorAll(".ne-axis span")].map(s=>s.textContent)');
                assert.equal(axis[0],'1000000000000');assert.equal(axis.at(-1),'1000000000000.4');
                assert.match(axis[1],/1000000000000/);
            }
            assert.deepEqual(await cdp.eval('fixture.netRun.errors'),[]);
            assert.equal(await cdp.eval('fixture.netRun.node("result").hidden'),false);
            console.log('PASS: network '+format+' located frame '+at+', both range actions, cancelled pending read, DAT lifetime 0.2 fs');
        }finally{
            await call(()=>{
                const q=fixture.netRun;
                window.removeEventListener('unhandledrejection',q.onError);q.close();q.worker.stop();delete fixture.netRun;
                window.rdtLocale.setLanguage('zh-CN');
            });
        }
    }
    for(const indexed of [true,false]){
        await call(async indexed=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const q=fixture.netRun={node:id=>document.querySelector('[data-net="'+id+'"]')};
            const text=Array.from({length:8},(_,i)=>'2\nProperties=species:S:1:pos:R:3'+
                (i<4?':id:I:1':'')+' step='+i+'\nN 0 0 0'+(i<4?' 1':'')+'\nN 2 0 0'+(i<4?' 2':'')+'\n').join('');
            q.worker=structureWorker();const {request}=q.worker,format='extxyz';
            const info=await request('open',{text,format});
            q.close=mountWorkbench(host,{path:'mixed.extxyz',initialFocus:{kind:'catalog',featureId:'network'},
                offline:true,onClose(){},source:{format,count:info.count,trajectory:true,
                    getNetworkSegments:indexed?()=>request('networkSegments'):undefined,
                    getFrame:index=>request('frame',{index})}});
        },indexed);
        try{
            await wait('mixed IDs','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 8") && fixture.netRun.node("run")?.offsetWidth');
            await set('mode','scan');await set('stride',2);await run();
            await wait('locate ID change','fixture.netRun.node("status").innerText.includes("帧 5 ·") && fixture.netRun.node("start-after")?.offsetWidth');
            await click(key('start-after'));await run();
            await wait('confirm row order in the selected range','fixture.netRun.node("order").offsetWidth && !fixture.netRun.node("run").disabled');
            assert.match(await cdp.eval('document.querySelector(".swb-frame-label").textContent'),/第 1 \/ 8/);
            assert.equal(await cdp.eval('fixture.netRun.node("order").checked'),false);
            assert.equal(await cdp.eval('fixture.netRun.node("result").hidden'),true);
            await click(key('order'));await run();await done();
            assert.match(await cdp.eval('document.querySelector(".swb-frame-label").textContent'),/第 5 \/ 8/);
            await set('first',1);await set('last',4);
            assert.equal(await cdp.eval('fixture.netRun.node("order").checked'),false);
            await run();await done();
            assert.match(await cdp.eval('document.querySelector(".swb-frame-label").textContent'),/第 1 \/ 8/);
            console.log('PASS: mixed IDs, select and confirm row-only range, return to explicit IDs, indexed='+indexed);
        }finally{
            await cdp.eval('fixture.netRun.close();fixture.netRun.worker.stop();delete fixture.netRun');
        }
    }
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const q=fixture.netRun={node:id=>document.querySelector('[data-net="'+id+'"]')};
        const origin=1e12;
        const text=Array.from({length:3},(_,i)=>'2\nProperties=species:S:1:pos:R:3:id:I:1 step='+i+' time_fs='+(origin+i)+'\n'+
            'N 0 0 0 1\nN '+(i===1?1:4)+' 0 0 2\n').join('');
        const ener=['# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]',
            ...[0,1,2].map(i=>[i,origin+i,.1,300,-1,-.9,1].join(' ')),
            '# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]',
            ...[0,1,2].map(i=>[i,origin+10000+i,.1,310,-1.1,-1,1].join(' ')),''].join('\n');
        const bytes=new TextEncoder().encode(ener),sourceToken='network-ener-fixture';
        const rpc=async(action,args)=>{
            if(action==='list')return {path:args.path,entries:[{name:'run.ener',size:bytes.length,dir:false,modified:1700000000000}]};
            if(action==='structureStat')return {source:sourceToken,size:bytes.length,mtime:1700000000000};
            if(action==='structureChunk')return {base64:btoa(String.fromCharCode(...bytes.subarray(args.offset,args.offset+args.length)))};
            if(action==='structureClose')return {closed:true};
            throw Error('Unexpected synthetic research RPC '+action);
        };
        q.worker=structureWorker();const {request}=q.worker,format='extxyz';
        const info=await request('open',{text,format});
        q.close=mountWorkbench(host,{path:'timed.extxyz',initialFocus:{kind:'catalog',featureId:'network'},
            offline:true,onClose(){},source:{format,count:info.count,trajectory:true,
                researchApi:{server:'synthetic',folder:'/synthetic',rpc,structureWorker,join:(folder,name)=>folder+'/'+name},
                getNetworkSegments:()=>request('networkSegments'),
                getFrame:index=>request('frame',{index})}});
    });
    try{
        await wait('timed trajectory network','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 3") && fixture.netRun.node("run")?.offsetWidth');
        await set('mode','scan');await set('cutoff','uniform');await set('distance',1.2);await set('last',3);
        await run();await done();
        await cdp.eval('fixture.netRun.node("log-load").closest("details").open=true');
        await click('[data-net="log-list"]');
        await wait('synthetic same-directory CP2K log listed','fixture.netRun.node("log-files").options.length===2');
        await set('log-files','run.ener');await click('[data-net="log-load"]');
        await wait('both explicit CP2K runs parsed','fixture.netRun.node("log-run").options.length===3');
        await set('log-run','0');await set('log-confirm',true);await click('[data-net="log-apply"]');
        await wait('first synchronized run linked','fixture.netRun.node("log-summary").textContent.includes("3 / 3")');
        assert.match(await cdp.eval('fixture.netRun.node("log-summary").textContent'),/段 1/);
        await set('log-run','1');
        assert.equal(await cdp.eval('fixture.netRun.node("log-summary").hidden'),true,'changing runs detaches the previous link');
        assert.equal(await cdp.eval('fixture.netRun.node("log-summary").textContent'),'','stale linked summary is cleared');
        await set('log-confirm',true);await click('[data-net="log-apply"]');
        await wait('offset-time run rejected','fixture.netRun.node("log-info").classList.contains("ne-error")');
        assert.match(await cdp.eval('fixture.netRun.node("log-info").textContent'),/时间不一致/);
        assert.equal(await cdp.eval('fixture.netRun.node("log-summary").hidden'),true,'a wrong run must not restore the stale link');
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await set('log-run','0');await set('log-confirm',true);await click('[data-net="log-apply"]');
        await wait('correct run restores the link','fixture.netRun.node("log-summary").textContent.includes("3 / 3")');
        assert.match(await cdp.eval('fixture.netRun.node("log-summary").textContent'),/run 1/);
        assert.equal(await cdp.eval('fixture.netRun.node("log-info").classList.contains("ne-error")'),false);
        console.log('PASS: network log association rejects the same-step CP2K run offset by 10000 fs, clears stale link, and restores the synchronized run');
    }finally{
        await call(()=>{fixture.netRun.close();fixture.netRun.worker.stop();delete fixture.netRun;});
    }
    // The y seams of a 4³ lattice cross a tilted b vector, then an
    // orthogonal cell and a reversed tilt. Each site keeps six neighbors.
    // Its 3³ bins all touch, so the worker receives every distinct pair.
    await call(async()=>{
        window.rdtLocale.setLanguage('zh-CN');
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const q=fixture.netRun={dat:[],node:id=>document.querySelector('[data-net="'+id+'"]')};
        const sites=Array.from({length:64},(_,i)=>['C',2*(i%4),2*((i>>2)%4),2*(i>>4),i+1].join(' ')).join('\n');
        const text=[.375,0,-.375].map((tilt,i)=>'64\nLattice="8 0 0 '+tilt+' 8 0 0 0 8" Properties=species:S:1:pos:R:3:id:I:1 '+
            'pbc="T T T" step='+i+' time_fs='+i+'\n'+sites+'\n').join('');
        q.worker=structureWorker();const {request}=q.worker;
        const info=await request('open',{text,format:'extxyz'});
        q.close=mountWorkbench(host,{path:'screening.extxyz',initialFocus:{kind:'catalog',featureId:'network'},
            offline:true,onClose(){},source:{format:'extxyz',count:info.count,trajectory:true,
                getNetworkSegments:()=>request('networkSegments'),getFrame:index=>request('frame',{index})},
            onExportAnalysis:async(k,d)=>{q.dat.push([k,d]);return {path:'memory.dat'};}});
    });
    try{
        const tip=()=>call(()=>{
            const anchor=fixture.netRun.node('samples');
            if(!anchor.hasAttribute('aria-describedby'))anchor.click();
            const panel=document.getElementById(anchor.getAttribute('aria-describedby'));
            return panel&&!panel.hidden?panel.textContent:'';
        });
        const ready='fixture.netRun.node("samples").dataset.netKernel==="wasm" && !fixture.netRun.node("result").inert';
        await wait('periodic network','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 3") && fixture.netRun.node("run")?.offsetWidth');
        await set('mode','single');await set('max',0);await set('cutoff','uniform');await set('distance',2.15);
        await run();await wait('screened snapshot',ready,10000);
        assert.match(await tip(),/Rust 筛选 2016 \/ 2016 .*1824 .*192 /);
        await call(()=>{const b=fixture.netRun.node('bonds');b.closest('details').open=true;b.click();});
        await wait('bond DAT','fixture.netRun.dat.length===1');
        const [name,data]=await cdp.eval('fixture.netRun.dat[0]');
        assert.equal(name,'network-bonds');
        const bonds=data.trim().split(/\r?\n/).filter(line=>line[0]!=='#').map(line=>line.split('\t'));
        assert.equal(bonds.length,192);
        assert.equal(bonds.filter(r=>r.slice(3,6).some(Number)).length,48);
        assert.equal(bonds.filter(r=>+r[4]!==0).length,16);
        assert.ok(bonds.every(r=>r.length===7 && +r[6]===(+r[4]?Math.hypot(2,.375):2)));
        await tip();await set('mode','scan');
        const cleared='!fixture.netRun.node("samples").hasAttribute("aria-describedby") && !fixture.netRun.node("samples").dataset.netKernel';
        assert.ok(await cdp.eval(cleared));
        await set('stride',1);await set('persistence',1);await run();await done();
        assert.ok(await cdp.eval(ready));
        assert.match(await tip(),/6048 \/ 6048 .*5472 .*576 /);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        assert.match(await tip(),/Rust screened 6048 \/ 6048 .*5472 .*576/);
        await cdp.eval('fixture.netRun.node("clear").click()');
        assert.ok(await cdp.eval(cleared));
        console.log('PASS: network worker screens 6048 pairs, verifies 16 tilted seams in DAT and retires stale bilingual help');
    }finally{
        await call(()=>{fixture.netRun.close();fixture.netRun.worker.stop();delete fixture.netRun;});
    }
};
