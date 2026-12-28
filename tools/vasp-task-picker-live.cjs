'use strict';
// RDT_VASP_TASK_PICKER_ONLY=1 node tools/test_structure_live.js <Chromium>
// Import a synthetic cell through quick input. No external files or VASP run.
module.exports=async({cdp,wait,assert,click,screenshot})=>{
    const run=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const start='.input-start[open] ',editor='dialog.sc-vasp[open]',picker='dialog.pw-task-picker[open]';
    const field=key=>editor+' [data-rs=vg-'+key+']',trigger=editor+' [data-rs=vasp-chooseTask]';
    const card=id=>picker+' [data-rs=vasp-task-'+id+']';
    const show=s=>wait('visible '+s,'!!document.querySelector('+JSON.stringify(s)+')?.getClientRects().length');
    const focus=selector=>wait('focused '+selector,'document.activeElement?.matches('+JSON.stringify(selector)+')');
    const settle=()=>cdp.eval('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))');
    const size=async(width,height)=>{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        await settle();
    };
    const read=(key,property='value')=>run((s,k)=>document.querySelector(s)[k],field(key),property);
    const value=(selector,v)=>run((s,v)=>{
        const n=document.querySelector(s);
        if(!n?.getClientRects().length||n.disabled||n.readOnly)throw Error('Unavailable '+s);
        n.value=String(v);
        if(n.value!==String(v))throw Error('Rejected '+s+' = '+v);
        for(const type of ['input','change'])n.dispatchEvent(new Event(type,{bubbles:true}));
    },selector,v);
    async function tap(selector){
        await show(selector);
        const point=await run(s=>{
            const el=document.querySelector(s);
            el.scrollIntoView({block:'center',behavior:'instant'});
            const rect=el.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
            if(el.disabled||!el.contains(document.elementFromPoint(x,y)))throw Error('Obstructed '+s);
            return {x,y};
        },selector);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    }
    const key=async(name,code)=>{
        for(const type of ['keyDown','keyUp'])
            await cdp.send('Input.dispatchKeyEvent',{type,key:name,code:name,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code,
                ...(type==='keyDown'&&name==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});
    };
    async function fit(selector){
        await settle();
        const bad=await run(s=>{
            const dlg=document.querySelector(s),r=dlg.getBoundingClientRect();
            if(r.left< -1||r.right>innerWidth+1||r.top< -1||r.bottom>innerHeight+1)return ['bounds',r];
            return [dlg,...dlg.querySelectorAll('.rs-main,.rs-head,.rs-card,.pw-md-label,.pw-md-choices,button,.ig-task-fold')]
                .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2)
                .map(el=>[el.dataset.rs||el.className,el.scrollWidth,el.clientWidth]);
        },selector);
        assert.deepEqual(bad,[],selector+' layout '+JSON.stringify(bad));
    }
    async function choose(id,expected=id){
        const group=id=>require('./input-job-driver.cjs').taskGroup('vasp',id);
        await tap(trigger);
        await focus(card(group(await read('job'))));
        const caption=await run(s=>document.querySelector(s+' strong').textContent,card(group(id)));
        await tap(card(group(id)));
        await focus(trigger);
        if(expected===id&&await read('job')!==id)await value(editor+' [data-rs=vasp-variant]',id);
        assert.equal(await read('job'),expected);
        assert.equal(await run(s=>document.querySelector(s+' strong').textContent,trigger),caption);
    }
    async function blockedAt(key){
        assert.equal(await read('preview'),'');
        assert.equal(await read('save','disabled'),true);
        assert.equal(await read(key,'ariaInvalid'),'true',key+' should be identified');
        await tap(field('fix'));await focus(field(key));
    }
    const poscar=['Si','1','5.43 0 0','0 5.43 0','0 0 5.43','Si','2','Direct','0 0 0','.25 .25 .25',''].join('\n');
    async function importCell(content){
        await run((s,text)=>{
            const input=document.querySelector(s+'[data-rs=input-structure]'),dt=new DataTransfer();
            dt.items.add(new File([text],'POSCAR'));
            input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
        },start,content);
        await wait('imported POSCAR','document.querySelector(".input-start .is-source-box")?.getAttribute("aria-busy")==="false"');
    }
    await show('#homeCalculationInputs');
    for(const lang of ['zh-CN','en']){
        const zh=lang==='zh-CN',suffix=zh?'zh':'en';
        await size(1440,990);
        await run(lang=>window.rdtLocale.setLanguage(lang),lang);
        await click('#homeCalculationInputs');
        await show(start+'[data-start-input=vasp]');
        await click(start+'[data-start-input=vasp]');
        await importCell(poscar);
        await value(start+'[data-rs=encut]',536);
        await click(start+'[data-start-input=advanced]');
        await show(trigger);
        assert.equal(await read('job'),'static');
        assert.equal(await read('job','offsetWidth'),0);
        assert.equal(await read('encut'),'536');
        const initial=await read('preview');
        assert.match(initial,/^ENCUT\s+= 536$/m);
        assert.equal(await run(s=>document.querySelectorAll(s+' [data-rs=vg-read],'+s+' [data-rs=vg-pick]').length,editor),0);
        await tap(field('mesh'));assert.equal(await read('meshMode'),'manual');
        for(const axis of [0,1,2])assert.equal(await read('k'+axis),'3');
        await tap(field('calculation'));
        const ids=['static','relax','nvt','phonon'];
        for(const theme of ['light','dark']){
            await run(t=>document.documentElement.dataset.theme=t,theme);
            await tap(trigger);await focus(card('static'));
            assert.deepEqual(await run(s=>[...document.querySelectorAll(s+' .pw-md-choices button')].map(b=>b.dataset.rs.slice('vasp-task-'.length)),picker),ids);
            assert.equal(await run(s=>document.querySelectorAll(s+' .pw-md-section h3').length,picker),0,'VASP cards have no child headings');
            assert.deepEqual(await run(s=>[...document.querySelector(s).options].map(o=>o.value),editor+' [data-rs=vasp-variant]'),
                ['static','dos','bands'],'Static secondary choices are visible');
            assert.equal(await run(s=>document.querySelectorAll(s+' [aria-current=true]').length,picker),1);
            if(!zh)assert.doesNotMatch(await run(s=>document.querySelector(s).innerText,picker),/[\u4e00-\u9fff]/);
            for(const [w,h] of [[1440,990],[960,700],[720,540],[390,640]]){
                await size(w,h);await fit(picker);
                if(w===1440||w===390)await screenshot('57-vasp-picker-'+suffix+'-'+theme+'-'+w);
            }
            await key('End',35);await focus(card('phonon'));
            await key('Escape',27);await focus(trigger);
            assert.equal(await read('preview'),initial);
            await fit(editor);
            await size(1440,990);
        }
        await run(t=>document.documentElement.dataset.theme=t,zh?'light':'dark');
        // Secondary choices remember their value when the parent card changes.
        await value(editor+' [data-rs=vasp-variant]','dos');assert.equal(await read('job'),'dos');
        await choose('relax');await choose('static','dos');
        await value(editor+' [data-rs=vasp-variant]','static');assert.equal(await read('job'),'static');
        await choose('relax');
        assert.deepEqual(await run(s=>[...document.querySelector(s).options].map(o=>o.value),editor+' [data-rs=vasp-variant]'),
            ['relax','cell'],'Relax secondary choices are visible');
        await value(editor+' [data-rs=vasp-variant]','cell');await choose('phonon');await choose('relax','cell');
        assert.equal(await read('job'),'cell','Relax choice is remembered after switching cards');
        await value(editor+' [data-rs=vasp-variant]','relax');
        await choose('nvt');
        assert.deepEqual(await run(s=>[...document.querySelector(s).options].map(o=>o.value),editor+' [data-rs=vasp-variant]'),
            ['nvt','nve'],'MD secondary choices are visible');
        await choose('static');
        await tap(field('go-pairMode'));await focus(field('pairMode'));
        await value(field('pairMode'),'strain');
        assert.equal(await read('file'),'WORKFLOW.txt');
        await value(field('file'),'03-plus/INCAR');
        assert.match(await read('preview'),/^ENCUT\s+= 536$/m);
        await value(field('pairMode'),'off');assert.equal(await read('preview'),initial);
        await tap(field('other'));await tap(field('lessons'));
        await value(editor+' [data-rs=ig-select]','POTCAR');await tap(editor+' [data-rs=ig-locate]');
        await focus(field('potential'));assert.equal(await read('preview'),initial);
        await tap(field('calculation'));
        await tap(trigger);await key('ArrowRight',39);await focus(card('relax'));await key('Enter',13);await focus(trigger);
        assert.equal(await read('job'),'relax');
        await choose('dos');
        assert.equal(await read('job'),'dos');
        await value(field('nedos'),1235);await value(field('dosWindow'),'manual');
        assert.equal(await read('preview'),'');assert.equal(await read('save','disabled'),true);
        await value(field('emin'),-4);await value(field('emax'),7);
        assert.match(await read('preview'),/NEDOS\s+= 1235\s+EMIN\s+= -4\s+EMAX\s+= 7/);
        await fit(editor);await screenshot('57-vasp-dos-'+suffix);
        await tap(field('go-locpot'));await focus(field('locpot'));
        assert.equal(await read('dfpt','offsetWidth'),0);
        await tap(field('calculation'));
        await tap(field('go-projection'));await focus(field('projection'));
        await choose('bands');assert.equal(await read('save','disabled'),true);
        await tap(field('go-path'));await focus(field('path'));
        await value(field('path'),'0 0 0 ! G\n.5 0 0 ! X');
        assert.match(await read('preview'),/^ICHARG\s+= 11$/m);
        await choose('relax');assert.match(await read('preview'),/^ISIF\s+= 2$/m);
        await value(field('nsw'),0);await blockedAt('nsw');
        await value(field('nsw'),100);await value(field('force'),0);await blockedAt('force');
        await value(field('force'),0.032);assert.match(await read('preview'),/^EDIFFG\s+= -0\.032$/m);
        await value(field('nsw'),75);await choose('cell');
        await value(field('pressure'),'');await blockedAt('pressure');
        await value(field('pressure'),2);assert.match(await read('preview'),/^PSTRESS\s+= 20$/m);
        await value(field('isif'),'8');assert.equal(await read('preview'),'');
        await blockedAt('isif');
        await value(field('version'),'6.4.1');assert.match(await read('preview'),/^ISIF\s+= 8$/m);
        await choose('phonon');assert.match(await read('preview'),/^IBRION\s+= 6$/m);
        assert.match(await read('phononEstimate','textContent'),/6/);
        await choose('nvt');await value(field('temperature'),563);
        await tap(field('go-npt'));await focus(field('npt'));
        await tap(field('npt'));assert.equal(await read('preview'),'');
        await tap(field('fix'));await focus(field('nptBuild'));
        await tap(field('npt'));assert.match(await read('preview'),/^SMASS\s+= 0$/m);
        await choose('nve');assert.match(await read('preview'),/^SMASS\s+= -3$/m);
        assert.equal(await read('mdThermal','offsetWidth'),0);
        assert.equal(await read('go-npt','offsetWidth'),0);
        await tap(field('mesh'));
        assert.deepEqual(await run(s=>[...document.querySelector(s).options].filter(o=>!o.hidden).map(o=>o.value),field('meshMode')),
            ['spacing','manual']);
        await choose('nvt');assert.equal(await read('temperature'),'563');
        await fit(editor);await screenshot('57-vasp-md-'+suffix);
        await size(390,640);await fit(editor);await screenshot('57-vasp-md-'+suffix+'-390');
        assert.equal(await run(s=>{
            const label=document.querySelector(s+' strong');
            const range=document.createRange();range.selectNodeContents(label);
            return range.getClientRects().length;
        },trigger),1,'Narrow-screen task label stays on one line');
        await choose('relax');assert.equal(await read('nsw'),'75');
        await choose('dos');assert.equal(await read('nedos'),'1235');
        assert.match(await read('preview'),/NEDOS\s+= 1235\s+EMIN\s+= -4\s+EMAX\s+= 7/);
        await choose('bands');assert.match(await read('preview'),/^ICHARG\s+= 11$/m);
        await value(field('file'),'KPOINTS');assert.match(await read('preview'),/Line-mode\nReciprocal/);
        await value(field('file'),'INCAR');
        await choose('static');assert.equal(await read('encut'),'536');
        assert.equal(await read('version'),'6.4.1');
        assert.doesNotMatch(await read('preview'),/NEDOS|EMIN|EMAX|PSTRESS|TEBEG/);
        await size(1440,990);
        const wizard=editor+' [data-input-task-wizard=vasp] ';
        await tap(wizard+'[data-task-wizard-action=open]');
        await value(wizard+'[data-task-wizard-field=task]','relax');
        await tap(wizard+'[data-task-wizard-action=apply]');
        assert.equal(await read('job'),'relax');
        assert.match(await run(s=>document.querySelector(s).textContent,trigger),zh?/结构优化/:/Relaxation/);
        assert.equal(await run(s=>document.querySelector(s).value,editor+' [data-rs=vasp-variant]'),'relax');
        await choose('static');await tap(field('reset'));assert.equal(await read('encut'),'520');
        assert.equal(await read('version'),'6.4.1');
        // A completely frozen frame needs a different task. The remediation
        // link must focus the visible card button, never the hidden select.
        await run(s=>document.querySelector(s).close(),editor);await settle();
        await importCell(poscar.replace('Direct\n0 0 0\n.25 .25 .25','Selective dynamics\nDirect\n0 0 0 F F F\n.25 .25 .25 F F F'));
        await click(start+'[data-start-input=advanced]');await show(trigger);
        await choose('nve');
        assert.equal(await read('preview'),'');assert.equal(await read('save','disabled'),true);
        assert.match(await read('notice','textContent'),zh?/所有原子均固定/:/All atoms are fixed/);
        await tap(field('fix'));await focus(trigger);
        await choose('static');assert.match(await read('preview'),/^ENCUT\s+= 536$/m);
        assert.equal(await read('save','disabled'),false);
        await run((editor,start)=>{document.querySelector(editor).close();document.querySelector(start).close();},editor,start);
        await settle();
    }
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS VASP eight tasks, quick input, keyboard, per-task settings, preflight, workflow links, wizard, reset and ZIP-only permissions (zh/en, light/dark, 4 widths)');
};
