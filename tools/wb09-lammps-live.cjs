'use strict';
// Open the existing LAMMPS calculation-input route from the real catalog.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection})=>{
  const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
    const q=JSON.stringify;
    const rs=k=>'[data-rs="'+k+'"]',node=s=>'document.querySelector('+q(s)+')';
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const visible=s=>wait(s+' visible','!!'+node(s)+'?.getClientRects().length');
    const hidden=s=>wait(s+' hidden','!'+node(s)+'?.getClientRects().length');
    const focused=s=>wait(s+' focused',node(s)+'===document.activeElement');
    const key=async(key,windowsVirtualKeyCode)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{
            type,key,code:key===' '?'Space':key,windowsVirtualKeyCode,nativeVirtualKeyCode:windowsVirtualKeyCode});
    };
    const point=async s=>{
        await visible(s);
        return exec(s=>{
            const n=document.querySelector(s);
            n.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
            const r=n.getBoundingClientRect();
            const x=r.left+r.width/2,y=r.top+r.height/2;
            if(!n.contains(document.elementFromPoint(x,y)))throw Error('Target covered: '+s+' ('+x+', '+y+')');
            return {x,y};
        },s);
    };
    const tap=async s=>{
        const pt=await point(s);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',
            {type,...pt,button:'left',clickCount:1});
    };
    const set=async(s,value)=>{
        await visible(s);
        await exec((s,value)=>{
            const n=document.querySelector(s);n.value=value;
            n.dispatchEvent(new Event('input',{bubbles:true}));
            n.dispatchEvent(new Event('change',{bubbles:true}));
        },s,String(value));
    };
    const preview=rs('lg-preview'),outputGroup=rs('lg-output-runtime');
    const previewText=()=>cdp.eval(node(preview)+'?.value||""');
    const text=selector=>cdp.eval(node(selector)+'?.textContent||""');
    const useMasses=rs('lg-use-masses');
    const msd='[data-lmp-field="msdEnabled"]',vacf='[data-lmp-field="vacfEnabled"]';
    const dialog='dialog.sc-lammps[open]',feature='[data-feature=lammps-input]';
    const launch='[data-work-panel=calculation] button[data-engine=lammps]';
    const synthetic='WB09 synthetic Si and O\n1\n12 0 0\n0 12 0\n0 0 12\nSi O\n1 1\nDirect\n0 0 0\n0.5 0.5 0.5\n';
    await fs.writeFile(path.join(demo,'WB09-motion.vasp'),synthetic,{flag:'wx'});
    await localTaskSelection(['WB09-motion.vasp']);
    const before=f.calls.length;
    for(const lng of ['zh-CN','en']){
        const en=lng==='en';
        await cdp.eval('window.rdtLocale.setLanguage('+q(lng)+')');
        await wait('Language '+lng,'document.documentElement.lang==='+q(lng));
        if(en)await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1,mobile:false});
        try{
            await click('#sidebar [data-nav=features]');
            await set('#featureSearch','LAMMPS');
            await tap(feature+' summary');await tap(feature+' button.primary');
            await tap('.input-start[open] [data-start-input=workbench]');
            await visible(launch);
            assert.equal(await cdp.eval('!!'+node(dialog)),false);
            await tap(launch);await visible(dialog);
            if(await cdp.eval('!!'+node(useMasses)+'?.getClientRects().length && !'+node(useMasses)+'?.disabled'))await tap(useMasses);
            await tap(rs('lg-tab-run'));
            await hidden(msd);await hidden(vacf);
            await chooseTask('lammps','nve');
            await visible(msd);await visible(vacf);
            assert.equal(await cdp.eval(node(msd)+'.checked || '+node(vacf)+'.checked'),false);
            assert.doesNotMatch(await previewText(),/compute wb(?:MSD|VACF)/);
            await tap(rs('lg-tab-learn'));
            await set(rs('ig-search'),'MSD');
            assert.match(await text('[data-lesson="compute msd"] .ig-title'),en?/Displacement/:/位移/);
            await tap(rs('ig-locate'));await focused(msd);
            await key(' ',32);
            assert.equal(await cdp.eval(node(msd)+'.checked'),true);
            await set(rs('lg-msdEvery'),2);
            await tap(rs('lg-msdCom'));
            assert.match(await previewText(),/^compute wbMSD all msd com yes average no$/m);
            assert.doesNotMatch(await previewText(),/wbVACF/);
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
            await point(rs('lg-vacf-heading'));
            // Wait for scroll handlers that intentionally dismiss tooltips.
            await exec(async()=>{for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);});
            const hover=await exec(s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};},rs('lg-vacf-heading'));
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',...hover});
            await visible(dialog+' .ig-tooltip');
            assert.match(await text(dialog+' .ig-tooltip'),/22Jul2025 Update 4/);
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
            await hidden(dialog+' .ig-tooltip');
            await tap(rs('lg-tab-learn'));
            await set(rs('ig-search'),'VACF');
            assert.match(await text('[data-lesson="compute vacf"] .ig-title'),en?/Time origin/:/时间原点/);
            await tap(rs('ig-locate'));await focused(vacf);
            await key(' ',32);
            await set(rs('lg-vacfEvery'),5);
            await set(rs('lg-steps'),9);
            await set(rs('lg-restart'),3);
            assert.match(await previewText(),/wbMSDReport all ave\/time 2 1 2/);
            assert.match(await previewText(),/wbVACFReport all ave\/time 5 1 5/);
            assert.match(await text(outputGroup),/msd\.continue\.dat/);
            assert.match(await text(outputGroup),/vacf\.continue\.dat/);
            assert.match(await text(outputGroup),/Å²\/ps/);
            assert.match(await text(outputGroup),en?/no zero-lag row/:/缺少零滞后行/);
            assert.doesNotMatch(await cdp.eval(node(rs('lg-file'))+'.innerText'),/(?:msd|vacf)\..*dat/);
            await set(rs('lg-file'),'in.continue');
            assert.match(await previewText(),/^compute wbMSDNext all msd com yes average no$/m);
            assert.match(await previewText(),/^compute wbVACFNext all vacf$/m);
            await set(rs('lg-vacfEvery'),0);
            await visible(rs('lg-locate'));
            assert.equal(await cdp.eval(node(rs('lg-vacfEvery'))+'.getAttribute("aria-invalid")'),'true');
            assert.equal(await previewText(),'');
            await tap(rs('lg-locate'));await focused(rs('lg-vacfEvery'));
            await set(rs('lg-vacfEvery'),3);
            assert.match(await previewText(),/wbVACFNextReport all ave\/time 3 1 3/);
            const beforeLocale=await previewText();
            for(const lang of [en?'zh-CN':'en',lng]){
                await cdp.eval('window.rdtLocale.setLanguage('+q(lang)+')');
                await wait('Language switched in open dialog','document.documentElement.lang==='+q(lang));
                assert.equal(await previewText(),beforeLocale);
                assert.match(await text(outputGroup),lang==='en'?/reference step/:/参考步/);
            }
            await tap(msd);
            assert.doesNotMatch(await previewText(),/wbMSD/);
            assert.match(await previewText(),/wbVACFNext/);
            await chooseTask('lammps','run0');await hidden(msd);await hidden(vacf);
            assert.doesNotMatch(await previewText(),/wb(?:MSD|VACF)|in\.continue/);
            await chooseTask('lammps','nvt');await visible(vacf);
            assert.match(await previewText(),/wbVACF/);
            await point(rs('lg-vacfEvery'));
            assert.ok(await exec(s=>{
                const n=document.querySelector(s),r=n.getBoundingClientRect(),d=n.closest('dialog').getBoundingClientRect();
                return r.left>=d.left && r.right<=d.right && d.width<=innerWidth;
            },rs('lg-vacfEvery')),'The sample interval is within the dialog at the narrow viewport');
            await key('Escape',27);await wait('Editor closed','!'+node(dialog));
            await focused(launch);
            await click('[data-action=close-workbench]');await visible('#localFiles');
            console.log('PASS real LAMMPS catalog → input editor → MSD and VACF, '+lng+', flows, output, keyboard, error recovery and inactivity');
        }finally{if(en)await cdp.send('Emulation.clearDeviceMetricsOverride');}
    }
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    assert.deepEqual(f.calls.slice(before).filter(x=>x.args?.server && !String(x.args.server).startsWith('local:')),[]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
};
