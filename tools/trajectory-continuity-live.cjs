'use strict';
// Four synthetic frames, two independent runs. Exercise the actual parser
// worker, the hydrogen occupancy table and its unsaved in-memory DAT.
module.exports=async({cdp,wait,assert,click,button})=>{
    const call=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    for (const format of ['lammps-dump','xyz']) {
        const evidence=await call(async format=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const host=document.createElement('div');
            document.querySelector('#app').replaceChildren(host);
            const distances=[9,9.5,.5,1];
            const text=format==='lammps-dump'?distances.map((x,i)=>
                (i%2?'':'ITEM: UNITS\nmetal\n')+'ITEM: TIME\n'+i*.001+'\nITEM: TIMESTEP\n'+i+
                '\nITEM: NUMBER OF ATOMS\n4\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\n'+
                'ITEM: ATOMS id element x y z\n1 O 0 0 0\n2 H 1 0 0\n3 O 2.8 0 0\n4 Li '+x+' 2 0\n').join(''):
                distances.map((x,i)=>'4\ni = '+i+', time = '+i%2+', E = -1\nO 0 0 0\nH 1 0 0\nO 2.8 0 0\nLi '+x+' 2 0\n').join('');
            const worker=structureWorker(),{request}=worker;
            const q=fixture.continuity={worker,dat:[]};
            const info=await request('open',{text,format});
            const settings={start:0,end:3,stride:1,items:[{id:'4',index:3,element:'Li'}],
                explicit:format==='lammps-dump',assumeOrder:true,coordinates:'auto',timeBasis:'auto',
                dt:1,stepsPerFrame:1,groups:['all'],directions:['total'],elements:['Li'],ids:[]};
            const error=action=>request(action,{settings}).then(()=>'',e=>e.message);
            const paths=await error('paths'),msd=await error('msd');
            const local=await request('msd',{settings:{...settings,start:2}});
            q.close=mountWorkbench(host,{path:format==='xyz'?'motion.xyz':'motion.dump',initialFocus:'events',offline:true,onClose(){},
                source:{format,count:info.count,trajectory:true,getFrame:index=>request('frame',{index}),
                    getLammpsSegments:format==='lammps-dump'?()=>request('lammpsSegments'):undefined},
                onExportAnalysis:async(k,d)=>{q.dat.push(d);return {path:'example.dat'};}});
            return {paths,msd,local:Array.from(local.channels[0].values)};
        },format);
        try {
            assert.match(evidence.paths,/同一运行段/);
            assert.match(evidence.msd,/同一/);
            assert.deepEqual(evidence.local,[0,.25]);
            await wait('loaded source','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 4")');
            await click('.swb-section-choice[data-section=interaction]');
            await click('[data-work-tool=hbond]');
            await call(()=>{
                const group=[...document.querySelectorAll('summary')].find(x=>x.textContent.includes('轨迹占据率与氢键数'));
                group.parentElement.open=true;fixture.continuity.group=group.parentElement;
                group.parentElement.querySelector('input[type=checkbox]').click();
            });
            await button('统计轨迹氢键');
            await wait('hydrogen occupancy','fixture.continuity.group.querySelector("table tbody tr")');
            await button('导出轨迹氢键 DAT');
            await wait('hydrogen DAT','fixture.continuity.dat.length');
            const {status,longest,dat}=await call(()=>{
                const q=fixture.continuity;
                return {status:q.group.innerText,longest:q.group.querySelector('table tbody tr td:last-child').textContent,dat:q.dat[0]};
            });
            assert.match(status,/合并统计/);
            assert.equal(longest,'2');
            assert.match(dat,/\t100\t1\.8\t180\t2\n$/);
            console.log('PASS '+format+': no joined path or MSD, independent last run, pooled hydrogen occupancy and split longest run');
        } finally {
            await cdp.eval('fixture.continuity.close();fixture.continuity.worker.stop()');
        }
    }
};
