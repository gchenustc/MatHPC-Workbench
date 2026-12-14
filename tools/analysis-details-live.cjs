'use strict';
// RDT_PHASE3_ONLY=1 RDT_FLOWS_ONLY=materials RDT_ANALYSIS_DETAILS_ONLY=1
// Runs in the normal local-workspace loopback fixture, with synthetic files.
module.exports=async function details(ctx){
    const {assert,exec,open,ready,close,press,field,fit,inspect,save,seen,click,value,settle,lang}=ctx;
    const root='.sp-dialog';
    const run=async key=>{await press('sp-read');await ready(key);};
    const inspectKey=key=>inspect('[data-rs="'+key+'"]');

    await open('COHPCAR.lobster');await ready('co-plot');await press('co-ab');await ready('co-group-plot');
    if(!await exec(()=>document.querySelector('[data-rs=co-settings]').open))await click('[data-rs=co-settings]>summary');
    await press('co-a-clear');await press('co-b-clear');
    await field('co-a-ids','11,20');await field('co-b-ids','17,20');await press('co-run');await ready('co-group-plot');
    await press('co-bins');await field('co-bin-by','element');await field('co-bin-view','paired');
    await press('co-bin-expand-B-1');await ready('co-bin-members-table');
    assert.match(await inspectKey('co-bin-members-table'),/#17[\s\S]*#20/);
    await press('co-bin-member-20');await ready('co-bin-spectrum');
    assert.match(await inspectKey('co-selection'),/#20/);
    assert.match(await inspectKey('co-bin-selected'),/已在结构中定位/);
    await fit(root);
    const dat=await save('cohp-bin-members',/source_IDs/);
    assert.equal(dat.split('\n').filter(l=>/^[AB]\t/.test(l)).length,4);
    await field('co-bin-view','mean');await ready('co-bin-chart');
    await exec(()=>document.querySelector('[data-rs=co-bin-chart]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'})));
    await ready('co-bin-members-table');assert.match(await inspectKey('co-bin-members-table'),/#11[\s\S]*#20/);
    await press('co-bin-member-11');await ready('co-bin-spectrum');
    await field('co-bin-by','length');
    assert.ok(await exec(()=>document.querySelector('[data-rs=co-bin-members]').hidden));
    await close();

    await open('ELASTIC_TENSOR.in');await seen('[data-rs=calc-elasticMatrix]');
    await field('calc-elasticCell','POSCAR.skew');await run('el-plot');
    await field('el-basis','uvw');assert.match(await inspectKey('el-cell-info'),/POSCAR.skew/);
    assert.match(await inspectKey('el-point'),/不垂直/);
    await field('el-axis','[0 1 0]');await field('el-cross','5 -2 0');
    assert.match(await inspectKey('el-converted'),/1, 2, 0[\s\S]*8, -4, 0/);
    assert.match(await inspectKey('el-point'),/核对/);
    await field('el-cell-check',true);
    const tensor=await inspectKey('el-point');assert.match(tensor,/GPa/);
    const directions=await save('elastic-point',/n_uvw = 0 1 0.*m_uvw = 5 -2 0/);
    assert.match(directions,/n_cartesian_A = 1 2 0.*m_cartesian_A = 8 -4 0/);
    await field('el-axis','[010]');await field('el-cross','[5-20]');
    assert.equal(await inspectKey('el-point'),tensor);
    await fit(root);
    await field('el-axis','0 0 0');assert.match(await inspectKey('el-point'),/零向量/);
    assert.ok(!await exec(()=>document.querySelector('[data-rs=sp-format] option[value=elastic-point]')));
    await field('el-basis','xyz');assert.equal(await value('el-axis'),'1 0 0');
    await field('el-axis','1 2 0');await field('el-cross','2 -1 0');
    assert.equal(await inspectKey('el-point'),tensor);
    await click('[data-rs=sp-source]:not([open])>summary');
    await field('calc-task','bands');await field('calc-poscar','POSCAR.elec');
    await field('calc-eigenval','EIGENVAL.partial');await field('calc-bandProjection',false);
    await run('vk-plot');
    assert.match(await inspectKey('calc-electron-info'),/未判定带隙/);
    await field('vk-spin','up');await field('vk-to',1);
    await press('partial-locate-4');assert.equal(await value('vk-spin'),'down');
    assert.equal(await value('vk-to'),'2');assert.match(await inspectKey('vk-picked'),/k1 .*#2 ↓.*0.25/);
    await fit(root);await close();

    // Also exercise the full-size VASP chart with two pages of spin states.
    const result=await exec(async()=>{
        const {mountElectronic}=await import('/structure/vasp-electronic-view.mjs');
        const host=document.createElement('div');document.body.append(host);
        const points=Array.from({length:7},(_,k)=>[k/7,0,0,1]);
        const bands={spin:2,nk:7,nb:1,points,occupations:[Array(7).fill(.7),Array(7).fill(.3)],
            energies:[Array(7).fill(0),Array(7).fill(1.5)]};
        const dispose=mountElectronic(host,{folder:'/partial',initial:{band:'/partial/EIGENVAL'},resolve:x=>x,close:()=>{},
            load:async type=>type==='band'?bands:undefined,saveData:async()=>{},saveChart:async()=>{}});
        const get=s=>host.querySelector(s);
        try{
            for(let i=0;i<200&&!get('[data-rs=partial-next]');i++)await new Promise(resolve=>setTimeout(resolve,10));
            if(!get('[data-rs=partial-next]'))throw Error(get('.vout-status').textContent);
            get('[data-rs=partial-next]').click();get('[data-rs=partial-locate-14]').click();
            return {picked:get('.electronic-sample').textContent,visible:get('.electronic-pick').getAttribute('visibility'),
                active:get('[data-rs=partial-locate-14]').getAttribute('aria-pressed')};
        }finally{dispose();host.remove();}
    });
    assert.match(result.picked,/第 7 个 k 点.*第 1 条带.*自旋下.*占据数 0.3/);
    assert.equal(result.visible,'visible');assert.equal(result.active,'true');
    await lang('en');await open('ELASTIC_TENSOR.in');await seen('[data-rs=calc-elasticMatrix]');
    await field('calc-elasticCell','POSCAR.skew');await run('el-plot');await field('el-basis','uvw');
    await settle();assert.doesNotMatch(await inspect(),/[\u4e00-\u9fff]/);await close();
    console.log('Pass: COHP A/B bucket spectrum and structure; skew-cell [uvw] and Cartesian parity; partial-state picks on both electronic views.');
};
