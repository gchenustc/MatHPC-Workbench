'use strict';
// Enter through the same in-memory frame hook used by the structure and input editors.
module.exports=async function potentialHandoff(ctx,poscar){
    const {exec,assert,cdp,no,wait,settle,lang}=ctx;
    const {size,push,prop,set,selector,show,exists,fit}=require('./potential-live-driver.cjs')(ctx);
    const visible=k=>cdp.eval(exists(selector(k)));
    await push('close');await no('dialog.pw-workbench[open]');
    await lang('zh-CN');await size(1250,850);
    await exec(async text=>{
        const {parseStructure}=await import('/structure/index.mjs');
        const {showQuickPotential}=await import('/structure/potential-quick.mjs');
        const f=parseStructure(text,'poscar',{readVelocities:true}).getFrame(0);
        window.handoffQA={f,saved:JSON.stringify(f),applied:false};
        showQuickPotential({doc:document,frame:f,sourceLabel:'POSCAR',lockBasis:'lattice',selectedIndices:[1,0],
            onApply:()=>{window.handoffQA.applied=true;}});
    },poscar);
    await show(selector('task'));
    assert.equal(await visible('sourceDirect'),false);
    assert.equal(await visible('structureStatus'),false);
    assert.deepEqual(await exec(()=>[...document.querySelector('[data-rs=task]').options].map(o=>o.value)),['single','relax']);
    assert.ok(await visible('moreCalculations'),'quick calculations should open the full method set');
    await fit('32-quick-start');
    await push('pickConstraints');await show(selector('ruleKind'));await set('ruleKind','distance');
    assert.equal(await prop('ruleRows'),'2, 1');await set('steps',7);
    await push('moreCalculations');await settle();
    assert.equal(await visible('moreCalculations'),false);
    assert.equal(await visible('legacyCalculator'),false);
    assert.equal(await visible('browseMethods'),true);
    assert.equal(await exec(()=>document.activeElement?.dataset.rs),'task');
    assert.equal(await prop('task'),'relax');assert.equal(await prop('steps'),'7');
    assert.equal(await prop('ruleRows'),'2, 1');
    assert.equal(await exec(()=>document.querySelector('[data-rs=ruleMode] option[value=scan]').disabled),false);
    await push('ruleSave');await show(selector('ruleEnabled'));
    await push('sourceDirectToggle');await show(selector('sourcePotim'));
    await set('sourcePotim',0);await push('applyDirect');
    assert.ok(await prop('calculate','disabled'));assert.equal(await visible('useVelocities'),false);
    assert.match(await prop('sourceDirectStatus','textContent'),/POTIM/);
    await set('sourcePotim',1.5);await push('applyDirect');await show(selector('useVelocities'));
    assert.ok(await prop('ruleEnabled','checked'));
    await fit('32-quick-to-full');
    await set('sourcePotim',2);await settle();
    assert.ok(await prop('calculate','disabled'));assert.equal(await visible('useVelocities'),false);
    await push('positionsOnly');await settle();
    assert.equal(await prop('sourcePotim'),'');assert.equal(await visible('useVelocities'),false);
    assert.ok(await prop('ruleEnabled','checked'));
    await push('ruleEnabled');
    await set('sourcePotim',1.5);await push('applyDirect');await push('useVelocities');
    assert.equal(await prop('task'),'md');assert.equal(await prop('velocityStart'),'velocities');
    assert.equal(await prop('ruleEnabled','checked'),false);
    await set('ensemble','nve');await set('steps',3);await settle();
    assert.equal(await prop('calculate','disabled'),false,await prop('taskCheck','textContent'));
    await size(390,710);await fit('32-direct-potim');
    await push('calculate');
    await wait('Direct handoff worker',exists(selector('saveResult'))+'||!!document.querySelector(".pw-jobs:not([hidden]) .rs-problem")',60000);
    assert.ok(await visible('saveResult'),await exec(()=>document.querySelector('.pw-jobs')?.innerText.slice(0,350)));
    const speeds=await exec(async()=>{
        const {potentialQueue}=await import('/structure/potential-queue.mjs');
        // The input snapshot is geometry. Check the actual integrator's step 0.
        const first=potentialQueue.jobs[0]?.packet?.rows[0];
        return first?.timeFs===0?first.frame.atoms.map(a=>a.velocity):first?.timeFs;
    });
    assert.deepEqual(speeds,[[.002,0,0],[-.002,0,0]]);
    await push('pw-home');await push('clearStructure');
    // A different file can have identical elements, IDs and atom count.
    // That is not permission to apply its result to the caller.
    await exec((selector,text)=>{
        const dt=new DataTransfer(),input=document.querySelector(selector);
        dt.items.add(new File([text],'POSCAR'));input.files=dt.files;input.dispatchEvent(new Event('change'));
    },selector('potentialInput'),poscar.split('Direct')[0].replace('1 2 3','1.2 2 3'));
    await show(selector('replaceStructure'));
    assert.equal(await visible('sourceDirect'),false);assert.equal(await visible('useVelocities'),false);
    await set('task','relax');await set('steps',2);await settle();
    assert.equal(await prop('calculate','disabled'),false,await prop('taskCheck','textContent'));
    await push('calculate');await show(selector('saveResult'),60000);
    assert.equal(await visible('applyResult'),false);
    assert.equal(await exec(()=>window.handoffQA.saved===JSON.stringify(window.handoffQA.f)&&!window.handoffQA.applied),true);
    await size(1360,875);await push('close');await no('dialog.pw-workbench[open]');
    console.log('Quick to full workbench: ordered draft, Direct basis, MD, source isolation and layout passed');
};
