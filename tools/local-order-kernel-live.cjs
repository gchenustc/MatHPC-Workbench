'use strict';
// Fixed window, real ExtXYZ parser, worker and local order exports.
// A held frame below lets us test the waiting reader separately from the worker.
module.exports=async({cdp,wait,assert,click})=>{
    const call=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    const key=id=>'[data-local="'+id+'"]';
    const set=(id,value)=>call((id,value)=>{
        const node=fixture.locOrder.node(id);
        node.value=value;
        if(node.value!==String(value))throw Error('Unknown local order control '+id);
        node.dispatchEvent(new Event(node.type==='number'?'input':'change',{bubbles:true}));
    },id,value);
    const tip=(id='heading')=>call(id=>{
        const anchor=fixture.locOrder.node(id);
        if(!anchor.hasAttribute('aria-describedby'))anchor.click();
        const panel=document.getElementById(anchor.getAttribute('aria-describedby'));
        return panel&&!panel.hidden?panel.textContent:'';
    },id);
    const dat=async id=>{
        const n=await cdp.eval('fixture.locOrder.dat.length');
        await click(key(id));
        await wait('local DAT','fixture.locOrder.dat.length==='+String(n+1));
        const [name,data]=await cdp.eval('fixture.locOrder.dat.at(-1)');
        const lines=data.trimEnd().split(/\r?\n/),header=lines.filter(l=>l[0]==='#').at(-1).slice(2).split('\t');
        const rows=lines.filter(l=>l && l[0]!=='#').map(l=>{
            const values=l.split('\t');
            assert.equal(values.length,header.length);
            return Object.fromEntries(header.map((k,i)=>[k,values[i]]));
        });
        return {name,rows,data};
    };
    await call(async()=>{
        window.rdtLocale.setLanguage('zh-CN');
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const q=fixture.locOrder={dat:[],node:id=>document.querySelector('.swb [data-local="'+id+'"]')};
        const sites=[];
        for(let x=0;x<3;x++)for(let y=0;y<3;y++)for(let z=0;z<3;z++)
            for(const [a,b,c] of [[0,0,0],[.5,.5,0],[.5,0,.5],[0,.5,.5]])
                sites.push([x+a,y+b,z+c,sites.length+1]);
        const text=[0,1,2,0,1].map((step,i)=>{
            const scale=i===2?1.01:i===3?1.3:1,a=3*scale;
            const rows=(i===1?sites.slice().reverse():sites).map(([x,y,z,id])=>['Pt',x*scale,y*scale,z*scale,id].join(' '));
            // Cyclic permutation of a cubic lattice preserves every FCC
            // direction but cannot use the axis-aligned period shortcut.
            return '108\nLattice="0 '+a+' 0 0 0 '+a+' '+a+' 0 0" Properties=species:S:1:pos:R:3:id:I:1 '+
                'pbc="T T T" step='+step+' time_fs='+step+'\n'+rows.join('\n')+'\n';
        }).join('');
        q.worker=structureWorker();const {request}=q.worker;
        const info=await request('open',{text,format:'extxyz'});
        q.close=mountWorkbench(host,{path:'local-order.extxyz',initialFocus:{kind:'catalog',featureId:'strain'},
            offline:true,onClose(){},source:{format:'extxyz',count:info.count,trajectory:true,
                getNetworkSegments:()=>request('networkSegments',{}),
                getFrame:index=>{
                    q.reads?.push(index);
                    if(q.hold && index===1){
                        q.hold=false;
                        return new Promise((resolve,reject)=>{q.late=()=>reject(Error('late local frame'));});
                    }
                    return request('frame',{index});
                }},
            onExportAnalysis:async(k,d)=>{
                if(fixture.tableProbe)return fixture.tableProbe.write(k,d);
                q.dat.push([k,d]);return {path:'memory.dat'};
            }});
    });
    try{
        const ready='fixture.locOrder.node("heading").dataset.localKernel==="wasm" && !fixture.locOrder.node("result").inert';
        const cleared='!fixture.locOrder.node("heading").hasAttribute("aria-describedby") && !fixture.locOrder.node("heading").dataset.localKernel';
        await wait('local order','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 5") && fixture.locOrder.node("run")?.offsetWidth');
        await set('cutoff',.85);await click(key('run'));await wait('single frame coverage',ready,10000);
        assert.match(await tip(),/Rust 初筛 5778 \/ 5778 .*108 \/ 108/);
        assert.doesNotMatch(await tip(),/应变拟合/);
        const sites=await dat('sites');
        assert.equal(sites.name,'local-sites-1');assert.equal(sites.rows.length,108);
        assert.ok(sites.rows.every((r,i)=>+r.id===i+1 && +r.type===1 && +r.cn===12 &&
            Math.abs(+r.q4-Math.sqrt(7/192))<1e-7 && Math.abs(+r.q6-.5745242597140697)<1e-7));
        await tip();
        await require('./analysis-table-receipts.cjs')({cdp,assert,wait},'[data-local=result]',
            ()=>click(key('sites')),{reset:()=>set('mode','scan')});
        assert.ok(await cdp.eval(cleared));
        await set('radius',1.1);await set('last',3);
        await cdp.eval('fixture.locOrder.hold=true');
        await click(key('run'));await wait('held second frame','!!fixture.locOrder.late');
        await click(key('cancel'));
        await wait('immediate cancel','!fixture.locOrder.node("run").disabled && fixture.locOrder.node("status").textContent.includes("取消")',2500);
        await click(key('run'));await wait('retry with held I/O',ready,10000);
        await cdp.eval('fixture.locOrder.late()');
        const series=await dat('series-dat');
        assert.equal(series.name,'local-series');assert.equal(series.rows.length,3);
        assert.ok(series.rows.every((r,i)=>+r.frame===i+1 && +r.FCC===108 && +r.cn===12 && +r.valid===108));
        for(const row of series.rows.slice(0,2))assert.deepEqual([+row.shear,+row.volume,+row.d2],[0,0,0]);
        const last=series.rows[2];
        assert.ok(Math.abs(+last.shear)<1e-12 && Math.abs(+last.d2)<1e-18);
        assert.ok(Math.abs(+last.volume-(1.01**3-1))<1e-9);
        assert.match(await tip(),/Rust 应变拟合 108 \/ 108/);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        assert.match(await tip(),/Rust screened 5778 \/ 5778 .*108 \/ 108/);
        assert.match(await tip(),/Rust strain fits 108 \/ 108/);
        assert.doesNotMatch(series.data,/\tsegment|\n\n/);
        await set('last',5);await click(key('run'));await wait('new run',ready,10000);
        const reset=await dat('series-dat');
        assert.match(reset.data,/\n\n4\t0\t/);
        assert.deepEqual(reset.rows.map(r=>+r.segment),[1,1,1,2,2]);
        assert.deepEqual(reset.rows.map(r=>+r.changePct),[0,0,0,100,0]);
        assert.deepEqual(reset.rows.map(r=>+r.transitionPct),[NaN,0,0,NaN,100]);
        const summary=()=>call(()=>{
            const {node}=fixture.locOrder,s=node('sample');
            return [node('jumps').textContent,s.value,s.options[3]?.textContent];
        });
        let [note,choice,first]=await summary();
        assert.match(note,/Candidate changes 1 \/ 3 .*2 runs/);
        assert.equal(choice,'4');assert.match(first,/Run 2 .*Frame 4 .*Start/);
        assert.match(await tip('jumps'),/within one run/);
        await set('sample','3');await click(key('seek'));
        await wait('revisit restart frame','fixture.locOrder.node("heading").textContent.includes("Frame 4") && '+ready,10000);
        assert.ok(await cdp.eval('!fixture.locOrder.node("jumps").hasAttribute("aria-describedby")'));
        assert.equal((await summary())[1],'3');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        [note,choice,first]=await summary();
        assert.equal(choice,'3');assert.match(note,/候选变化帧 1 \/ 3 .*2 段/);
        assert.match(first,/段 2 .*帧 4 .*段首/);
        assert.match(await tip('jumps'),/同一运行段/);
        await set('stride',4);await cdp.eval('fixture.locOrder.reads=[]');
        await click(key('run'));await wait('indexed sparse sampling',ready,10000);
        const sparse=await dat('series-dat');
        assert.deepEqual(sparse.rows.map(r=>[+r.frame,+r.segment,+r.transitionPct]),[[1,1,NaN],[5,2,NaN]]);
        assert.match((await summary())[0],/段内没有相邻采样/);
        assert.ok((await cdp.eval('fixture.locOrder.reads')).every(i=>i===0 || i===4));
        await click(key('clear'));assert.ok(await cdp.eval(cleared));
        console.log('PASS: real FCC, local Q, reordered IDs, cancel/retry, restart, indexed stride, DAT and bilingual navigation');
    }finally{
        await call(()=>{fixture.locOrder.close();fixture.locOrder.worker.stop();delete fixture.locOrder;});
    }
};
