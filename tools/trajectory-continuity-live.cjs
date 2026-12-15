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

    // A fixed O/H/O arrangement straddles x. Changing only the effective
    // periodic axis must not invent a broken bond or silently pool occupancy.
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        const q=fixture.axisProbe={exports:[]};
        const text='ITEM: UNITS\nmetal\n'+['pp','pp','ff','ff'].map((x,i)=>
            'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n3\nITEM: BOX BOUNDS '+x+
            ' pp pp\n0 10\n0 10\n0 10\nITEM: ATOMS id element x y z\n1 O 0.1 0 0\n2 H 9.1 0 0\n3 O 7.3 0 0\n').join('');
        q.worker=structureWorker();const {request}=q.worker;
        const format='lammps-dump',info=await request('open',{format,text});
        q.close=mountWorkbench(host,{path:'change-box.dump',initialFocus:'events',onClose(){},offline:true,
            source:{format,count:info.count,trajectory:true,getLammpsSegments:()=>request('lammpsSegments'),
                getFrame:index=>request('frame',{index})},
            onExportAnalysis:async(k,d)=>{q.exports.push(d);return {path:'only.dat'};}});
        q.field=(card,label)=>[...card.querySelectorAll('label')].find(l=>l.textContent.trim()===label).control;
        q.set=(card,label,value)=>{
            const input=q.field(card,label);
            input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}));
        };
    });
    try{
        await wait('four fixed frames','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 4")');
        await call(()=>{
            const q=fixture.axisProbe,card=q.event=document.querySelector('[data-rs=event-segment]').closest('details');
            q.set(card,'原子 ID（按顺序）','1 2');
            const check=q.field(card,'使用已知周期边界');
            if(!check.checked)check.click();
        });
        await button('分析轨迹');
        await wait('event warning','fixture.axisProbe.event.querySelector("[role=status]").textContent.includes("第 3 帧的周期轴")');
        const english=await call(async()=>{
            const q=fixture.axisProbe;
            if([...q.event.querySelectorAll('button')].some(b=>b.textContent.includes('导出事件')&&!b.disabled))
                throw Error('event export enabled after rejection');
            const lookup=await window.rdtLocale.englishLookup();
            return lookup(q.event.querySelector('[role=status]').textContent);
        });
        assert.match(english,/Periodic axes changed at frame 3.*direct distances/);
        await call(()=>{const q=fixture.axisProbe;q.field(q.event,'使用已知周期边界').click();});
        await button('分析轨迹');
        await wait('direct retry','fixture.axisProbe.event.querySelector("[role=status]").textContent.includes("0 个候选事件")');
        await button('导出事件和曲线 DAT');
        await wait('direct DAT','fixture.axisProbe.exports.length===1');
        const dat=await cdp.eval('fixture.axisProbe.exports[0]');
        assert.deepEqual(dat.trim().split('\n').slice(2).map(s=>+s.split('\t')[3]),[9,9,9,9]);
        await click('.swb-section-choice[data-section=interaction]');
        await click('[data-work-tool=hbond]');
        await call(()=>{
            const q=fixture.axisProbe;
            const title=[...document.querySelectorAll('summary')].find(x=>x.textContent.includes('轨迹占据率与氢键数'));
            q.h=title.parentElement;q.h.open=true;
            q.set(q.h,'氢键统计结束帧',2);
        });
        await button('统计轨迹氢键');
        await wait('one compatible range','fixture.axisProbe.h.querySelector("tbody tr")?.textContent.includes("100%")');
        await call(()=>{const q=fixture.axisProbe;q.set(q.h,'氢键统计结束帧',4);});
        await button('统计轨迹氢键');
        await wait('occupancy warning','fixture.axisProbe.h.innerText.includes("第 3 帧的周期轴")');
        assert.ok(await call(()=>{
            const {h}=fixture.axisProbe;
            return !h.querySelector('tbody tr') && [...h.querySelectorAll('button')].find(b=>b.textContent.includes('导出轨迹氢键')).disabled;
        }));
        console.log('PASS: change of x periodicity blocked in event and H-bond scans; direct and same-axis retries work');
    }finally{
        await call(()=>{const q=fixture.axisProbe;q.close();q.worker.stop();delete fixture.axisProbe;});
    }
};
