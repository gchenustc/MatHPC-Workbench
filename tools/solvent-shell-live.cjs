'use strict';
// Parse an eight-frame dump with a repeated clock and repeated step numbers.
// Exercise the real workbench and native-independent local DAT callback only.
module.exports=async ({cdp,wait,nav,assert,click,clickText})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const {parseStructure}=await import('/structure/index.mjs');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        const coords=[[9,5],[9,5],[6,3],[6,3],[5,7],[5,7],[9,7],[9,7]];
        const text=coords.map(([a,b],i)=>{
            const step=i%4;
            const atoms=['1 Na 1 0 0','17 O '+a+' 0 0','42 O '+b+' 0 0'];
            if (i%2)atoms.reverse();
            return (step?'':'ITEM: UNITS\nmetal\n')+'ITEM: TIME\n'+step/1000+'\nITEM: TIMESTEP\n'+step+
                '\nITEM: NUMBER OF ATOMS\n3\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\nITEM: ATOMS id element x y z\n'+atoms.join('\n')+'\n';
        }).join('');
        const parser=parseStructure(text,'lammps-dump'),data=fixture.solvent={exports:[],segments:0};
        data.close=mountWorkbench(host,{path:'shell.dump',offline:true,onClose(){},
            source:{format:'lammps-dump',count:parser.count,trajectory:true,getFrame:async i=>parser.getFrame(i),
                getLammpsSegments:async()=>{data.segments++;return parser.getLammpsSegments();}},
            onExportAnalysis:async (kind,dat)=>{data.exports.push({kind,dat});return {path:'synthetic.dat'};}});
    });
    const selector=key=>'[data-shell="'+key+'"]';
    const put=(key,v)=>call((s,value)=>{
        const el=document.querySelector(s);el.value=value;
        el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
    },selector(key),v);
    const read=key=>call(s=>document.querySelector(s).textContent,selector(key));
    const press=key=>click(selector(key));
    const done=async()=>{
        await wait('shell analysis ready','!document.querySelector("[data-shell=run]").disabled');
        assert.match(await read('status'),/已完成 · 2 段|Complete · 2/);
    };
    try {
        await wait('fixture frame','document.querySelector(".swb-frame-label")?.textContent.includes("3 个原子")');
        await clickText('.swb [role=tab]','分析');
        await click('.swb-section-choice[data-section=motion]');
        await click('[data-work-tool=solvent-shell]');
        await wait('visible shell form','document.querySelector("[data-shell=center]")?.getClientRects().length');
        await put('center','1');await press('run');await done();
        assert.ok((await cdp.eval('fixture.solvent.segments'))>=1);
        assert.match(await read('summary'),/dump:metal.*交换 1.*完整驻留 0/);
        assert.match(await read('detail'),/离开 17.*进入 42.*#3.*#4/);
        for (const [key,index] of [['onset',3],['before',2],['last',4]]) {
            await press(key);
            await wait('original frame '+index,'document.querySelector("[data-shell=position]").textContent.includes("当前帧 '+index+' · 壳内 1")');
        }
        await press('save');
        const first=await cdp.eval('fixture.solvent.exports[0]');
        assert.equal(first.kind,'solvent-shell-1');
        assert.match(first.dat,/17\t42\t3\t4\t2\t3/);assert.match(first.dat,/metric=MIC axes=111/);
        await put('segment','1');await put('kind','intervals');
        assert.match(await read('detail'),/17.*终点截断.*#7.*#8/);
        await press('onset');
        await wait('second run original frame','document.querySelector("[data-shell=position]").textContent.includes("当前帧 7")');
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English shell result','document.querySelector("[data-shell=detail]").textContent.includes("Right-censored")');
        assert.match(await read('run'),/Analyze solvent shell/);
        assert.match(await read('summary'),/New run.*Exchanges 0/);
        await press('save');
        const second=await cdp.eval('fixture.solvent.exports[1]');
        assert.match(second.dat,/segment=2 start_reason=segment/);
        assert.doesNotMatch(second.dat,/17\t42\t3\t4/);
        await put('outer',2.8);
        assert.ok(await cdp.eval('document.querySelector("[data-shell=save]").disabled'));
        await press('run');
        await wait('invalid radii blocked','document.querySelector("[data-shell=status]").textContent.includes("inner radius")');
        await put('outer',3.2);await put('clock','frame');await put('metric','direct');
        await press('run');await done();await put('segment','0');
        assert.match(await read('summary'),/Exchanges 0/);
        await press('save');
        assert.match(await cdp.eval('fixture.solvent.exports[2].dat'),/frame_intervals metric=direct/);
        console.log('PASS solvent shell: parsed metal dump, PBC exchange, segment seek, residence, DAT, invalidation and English.');
    } finally {
        await cdp.eval('fixture.solvent.close();window.rdtLocale.setLanguage("zh-CN")');
    }
};
