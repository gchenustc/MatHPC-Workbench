'use strict';
// Tests the existing three catalog buttons, not alternate direct generator APIs.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection})=>{
  const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
    const q=JSON.stringify,node=s=>'document.querySelector('+q(s)+')';
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const visible=s=>wait(s,'!!'+node(s)+'?.getClientRects().length');
    const key=async(key,code)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code});
    };
    const tap=async s=>{
        await visible(s);
        const pt=await exec(s=>{
            const el=document.querySelector(s);el.scrollIntoView({block:'center',behavior:'instant'});
            const r=el.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;
            if(!el.contains(document.elementFromPoint(x,y)))throw Error('Target covered: '+s);
            return {x,y};
        },s);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...pt,button:'left',clickCount:1});
    };
    const set=async(s,value)=>{
        await visible(s);
        await exec((s,value)=>{
            const n=document.querySelector(s);n.value=value;
            n.dispatchEvent(new Event('input',{bubbles:true}));
            n.dispatchEvent(new Event('change',{bubbles:true}));
        },s,String(value));
    };
    const rs=k=>'[data-rs='+k+']',cp=k=>'[data-cp2k-field='+k+']';
    const matches=(s,re)=>wait(s+' emits '+re,'new RegExp('+q(re.source)+','+q(re.flags)+').test('+node(s)+'?.value||"")');
    const ctab=async field=>{
        const id=await exec(s=>document.querySelector(s).closest('.cp2k-builder-pane').id,field);
        await tap('dialog.cp2k-builder [role=tab][aria-controls="'+id+'"]');
        await exec(s=>{
            const closed=[];
            for(let n=document.querySelector(s);n;n=n.parentElement)if(n.tagName==='DETAILS'&&!n.open)closed.unshift(n);
            for(const card of closed)card.firstElementChild.click();
        },field);
    };
    const synthetic='WB08 synthetic Si and O\n1\n5 0 0\n0 5 0\n0 0 5\nSi O\n1 1\nDirect\n0 0 0\n0.5 0.5 0.5\n';
    await fs.writeFile(path.join(demo,'WB08-SiO.vasp'),synthetic,{flag:'wx'});await localTaskSelection(['WB08-SiO.vasp']);
    await cdp.eval(`(()=>{
        const original=window.rdtNative.pickLocal;fixture.wb08Picks=[];
        window.rdtNative.pickLocal=k=>{fixture.wb08Picks.push(k);return original(k);};
    })()`);
    const remoteBefore=f.calls.length;
    for(const language of ['zh-CN','en']){
        const en=language==='en';
        await cdp.eval('window.rdtLocale.setLanguage('+q(language)+')');
        await wait(language,'document.documentElement.lang==='+q(language));
        if(en)await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1.5,mobile:false});
        try{
            for(const [engine,zh,english,dialog] of [
                ['cp2k','色散 阻尼','DFTD3','dialog.cp2k-builder[open]'],
                ['vasp','对称性 容差','SYMPREC','dialog.sc-vasp[open]'],
                ['lammps','分数坐标','fractional coordinates','dialog.sc-lammps[open]']
            ]){
                const row='[data-feature='+engine+'-input]',launch='[data-work-panel=calculation] button[data-engine='+engine+']';
                const picks=await cdp.eval('fixture.wb08Picks.length');
                await click('#sidebar [data-nav=features]');
                await set('#featureSearch',en?english:zh);
                await tap(row+' summary');
                assert.equal(await cdp.eval('fixture.wb08Picks.length'),picks);
                await tap(row+' button.primary');
                await tap('.input-start[open] [data-start-input=workbench]');
                await visible(launch);
                assert.equal(await cdp.eval('fixture.wb08Picks.length'),picks+1);
                assert.equal(await cdp.eval('!!document.querySelector('+q(dialog)+')'),false,'Catalog reveals but does not start the editor');
                await tap(launch);await visible(dialog);
                if(engine==='cp2k'){
                    const output='.cp2k-builder-preview';
                    await tap(rs('ig-slot-a'));await tap(rs('ig-pin'));
                    await ctab(cp('dispersion'));
                    await tap(cp('dispersion'));await set(cp('dispersionModel'),'DFTD3');
                    await matches(output,/TYPE DFTD3\s*$/m); // F01
                    await tap(rs('ig-slot-b'));await tap(rs('ig-pin')); // F07
                    await ctab(cp('run'));await chooseTask('cp2k','GEO_OPT');
                    await ctab(cp('optimizer'));await set(cp('optimizer'),'BFGS');await set(cp('bfgsTrustRadius'),0.32);
                    await matches(output,/TRUST_RADIUS(?:\s+\[[^\]]+\])?\s+0\.32\b/); // F02
                    await tap(rs('ig-compare'));await visible(rs('ig-diff-filter'));
                    await set(rs('ig-diff-filter'),'changed');await set(rs('ig-diff-query'),'TRUST_RADIUS');
                    await visible(rs('ig-diff')+' [data-match=true] mark'); // F08
                    assert.match(await cdp.eval(node(rs('ig-diff')+' mark')+'.textContent'),/TRUST_RADIUS/);
                    await tap(rs('ig-slot-a'));await tap(rs('ig-compare'));await visible(rs('ig-diff-query'));
                    await set(rs('ig-diff-query'),'DFTD3');await visible(rs('ig-diff')+' [data-match=true] mark');
                }else if(engine==='vasp'){
                    const output=rs('vg-preview');
                    await tap(rs('vg-electronic'));await tap(rs('vg-model'));await set(rs('vg-symmetry'),'2');await set(rs('vg-symprec'),0.000002);
                    await matches(output,/ISYM\s*=\s*2\b/);await matches(output,/SYMPREC\s*=/); // F03
                    await chooseTask('vasp','phonon');await tap(rs('vg-calculation'));
                    await set(rs('vg-phononMethod'),'5');await set(rs('vg-phononNfree'),'4');await set(rs('vg-displacement'),0.015);
                    await matches(output,/IBRION\s*=\s*5\b/);await matches(output,/NFREE\s*=\s*4\b/);await visible(rs('vg-phononEstimate')); // F04
                }else{
                    const output=rs('lg-preview');
                    if(await cdp.eval('!!'+node(rs('lg-use-masses'))+'?.getClientRects().length'))await tap(rs('lg-use-masses'));
                    await tap(rs('lg-tab-force'));await set(rs('lg-ljMode'),'byType');
                    await set(rs('lg-epsilonByType'),'1 0.25');await set(rs('lg-sigmaByType'),'1 1.2');
                    await set(rs('lg-ljCross'),'1 2 0.4 0.95');await matches(output,/pair_coeff 1 2 0\.4 0\.95/); // F05
                    await tap(rs('lg-tab-run'));await chooseTask('lammps','nve');await set(rs('lg-dump'),100);
                    await set(rs('lg-dumpCoords'),'scaled');await matches(output,/id type xs ys zs ix iy iz/); // F06
                }
                await key('Escape',27);await wait(engine+' editor closed','!'+node(dialog));
                await wait('launcher still focused',node(launch)+'===document.activeElement');
                await click('[data-action=close-workbench]');await visible('#localFiles');
                console.log(engine,language,'actual catalog click → real editor → controls and generated preview → focus restored');
            }
        }finally{
            if(en)await cdp.send('Emulation.clearDeviceMetricsOverride');
        }
    }
    assert.deepEqual(await cdp.eval('fixture.wb08Picks'),Array(6).fill('files'));
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    assert.deepEqual(f.calls.slice(remoteBefore).filter(x=>x.args?.server && !String(x.args.server).startsWith('local:')),[]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS F01–F08 actual three catalog routes, unchanged no auto-run, Chinese desktop and English 390px, no unauthorized reads or saves.');
};
