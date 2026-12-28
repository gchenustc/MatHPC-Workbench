'use strict';
// Real route from the main Feature catalog in the isolated renderer fixture.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection})=>{
  const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
    const q=JSON.stringify,node=s=>'document.querySelector('+q(s)+')',rs=id=>'[data-rs="'+id+'"]';
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const visible=s=>wait('visible '+s,'!!'+node(s)+'?.getClientRects().length');
    const read=(id,prop='value')=>cdp.eval(node(rs(id))+'['+q(prop)+']');
    const settle=()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const key=async(key,code,virtual)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:virtual,nativeVirtualKeyCode:virtual});
    };
    const tap=async s=>{
        await visible(s);
        const p=await exec(s=>{
            const el=document.querySelector(s);
            el.scrollIntoView({block:'center',behavior:'instant'});
            const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!el.contains(document.elementFromPoint(x,y)))throw Error('Control obstructed: '+s);
            return {x,y};
        },s);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});
    };
    const set=async(s,value)=>{
        await visible(s);
        await exec((s,value)=>{
            const el=document.querySelector(s);el.value=String(value);
            el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
        },s,value);
    };
    const dialog='dialog.sc-vasp[open]',card='[data-feature=vasp-input]',launcher='[data-work-panel=calculation] button[data-engine=vasp]';
    const name='WB09-synthetic-MgO.vasp';
    const sample='Synthetic bulk fixture; no solver data\n1\n4 0 0\n0 4 0\n0 0 4\nMg O\n1 1\nDirect\n0 0 0\n0.5 0.5 0.5\n';
    await fs.writeFile(path.join(demo,name),sample,{flag:'wx'});
    await localTaskSelection([name]);
    await exec(()=>{
        fixture.wb09VaspPicks=[];fixture.wb09VaspArchives=[];
        const original=window.rdtNative.pickLocal;
        window.rdtNative.pickLocal=kind=>{fixture.wb09VaspPicks.push(kind);return original(kind);};
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            fixture.wb09VaspArchives.push({name,bytes:[...new Uint8Array(bytes)],kind});
            return {path:'/fixture-local/'+name};
        };
    });
    async function invalid(id,pattern){
        await visible(rs(id)+'[aria-invalid=true]');
        assert.equal(await read('vg-preview'),'');
        assert.equal(await read('vg-summary','textContent'),'');
        assert.equal(await read('vg-save','disabled'),true);
        assert.match(await read('vg-notice','textContent'),pattern);
        await tap(rs('vg-fix'));
        assert.equal(await cdp.eval('document.activeElement?.dataset.rs'),id);
    }
    async function fit(){
        await settle();
        const bad=await exec(s=>{
            const d=document.querySelector(s),bounds=d.getBoundingClientRect();
            const horizontal=[d,...d.querySelectorAll('.sc-form,.sc-code,.sc-box,.ig-output-group')]
                .filter(x=>x.offsetWidth>0&&x.scrollWidth>x.clientWidth+2).map(x=>x.className);
            return bounds.left< -1||bounds.right>innerWidth+1?['dialog outside viewport',...horizontal]:horizontal;
        },dialog);
        assert.deepEqual(bad,[],'VASP controls and reports must fit at 390 px');
    }
    async function hover(id,expected,english){
        const heading=dialog+' label:has('+rs(id)+') > span',tooltip=dialog+' [role=tooltip]:not([hidden])';
        await visible(heading);
        // The shared tooltips intentionally close on a captured scroll event.
        // Position the title and let the browser deliver the scroll before
        // beginning the hover, especially after a lesson focuses its control.
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
        await wait('tooltip initially closed','!'+node(tooltip));
        await exec(s=>document.querySelector(s).scrollIntoView({block:'center',behavior:'instant'}),heading);
        await settle();
        const p=await exec(s=>{
            const el=document.querySelector(s),r=el.getBoundingClientRect();
            const x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);
            if(!el.classList.contains('ig-has-tip')||!el.contains(hit))
                throw Error('Tooltip heading not hit-testable: '+s+' at '+x+','+y+'; hit '+hit?.outerHTML.slice(0,160));
            return {x,y};
        },heading);
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',...p});await visible(tooltip);
        const text=await cdp.eval(node(tooltip)+'.textContent');
        assert.match(text,expected);assert.equal(/[\u4e00-\u9fff]/.test(text),!english);
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
        await wait('tooltip closed','!'+node(tooltip));
    }
    async function lesson(id,dest){
        await tap(rs('vg-other'));await tap(rs('vg-lessons'));await set(rs('ig-select'),id);await tap(rs('ig-locate'));
        assert.equal(await cdp.eval('document.activeElement?.dataset.rs'),dest);
    }
    async function save(expected){
        const previews=new Map();
        for(const name of ['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']){
            await set(rs('vg-file'),name);previews.set(name,await read('vg-preview'));
        }
        assert.match(previews.get('CHECKLIST.txt'),expected);
        const count=await cdp.eval('fixture.wb09VaspArchives.length');
        await tap(rs('vg-save'));
        await wait('ZIP captured','fixture.wb09VaspArchives.length==='+String(count+1));
        const archive=await cdp.eval('fixture.wb09VaspArchives.at(-1)');
        assert.equal(archive.kind,'vasp');
        assert.match(archive.name,/-vasp-static\.zip$/);
        assert.deepEqual(storedEntries(archive.bytes,assert),previews);
        await set(rs('vg-file'),'INCAR');
    }
    const calls=f.calls.length;
    for(const locale of ['zh-CN','en']){
        const en=locale==='en';
        await exec(l=>window.rdtLocale.setLanguage(l),locale);
        await wait(locale,'document.documentElement.lang==='+q(locale));
        // Exercise the normal narrow-window route from the start, as in the
        // existing catalog smoke test. Changing DevTools device metrics after
        // showModal can rebuild the underlying workbench layout/launcher.
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,mobile:false,deviceScaleFactor:1.5});
        try{
            await settle();
            await click('#sidebar [data-nav=features]');
            await set('#featureSearch','VASP');await tap(card+' summary');await tap(card+' button.primary');
            await tap('.input-start[open] [data-start-input=workbench]');
            await visible(launcher);await tap(launcher);await visible(dialog);
            assert.equal(await read('vg-job'),'static');assert.equal(await read('vg-version'),'5.4.4');
            const baseline=await read('vg-preview');
            assert.doesNotMatch(baseline,/^(?:LPARD|LEPSILON)\b/m);
            await lesson('LPARD','vg-partialCharge');
            await hover('vg-partialCharge',/5\.4\.4.*PARCHG/,en);
            // Move focus deliberately; keyboard space must activate the actual checkbox.
            await exec(s=>document.querySelector(s).focus(),rs('vg-partialCharge'));
            await key(' ','Space',32);
            await invalid('vg-parchgBands',/IBAND/);
            await set(rs('vg-parchgBands'),'4 4');await invalid('vg-parchgBands',/IBAND/);
            await set(rs('vg-parchgBands'),'4 5');await invalid('vg-waveMatched',/WAVECAR/);
            await tap(rs('vg-waveMatched'));
            assert.match(await read('vg-preview'),/^LPARD\s+= \.TRUE\.\nIBAND\s+= 4 5\nLSEPB\s+= \.FALSE\./m);
            await tap(rs('vg-splitBands'));
            assert.match(await read('vg-preview'),/^LSEPB\s+= \.TRUE\./m);
            await tap(rs('vg-outputs'));
            const charge=await read('vg-summary','textContent');
            assert.match(charge,/PARCHG\.0004\.ALLK/);assert.match(charge,en?/Supply a converged copy/:/自备源固定几何/);
            await fit();
            await tap(rs('vg-other'));await tap(rs('vg-advanced'));await set(rs('vg-extra'),'NBMOD = -3');await invalid('vg-extra',/NBMOD/);
            await set(rs('vg-extra'),'');await save(/converged legacy WAVECAR.*\n.*Match the converged/s);
            await chooseTask('vasp','dos');assert.doesNotMatch(await read('vg-preview'),/^(?:LPARD|IBAND|LSEPB|LEPSILON)\b/m);
            await tap(rs('vg-electronic'));await tap(rs('vg-properties'));
            assert.equal(await cdp.eval('!!'+node(rs('vg-partialCharge'))+'?.getClientRects().length'),false);
            await lessonUnavailable();
            await chooseTask('vasp','static');
            assert.match(await read('vg-preview'),/^IBAND\s+= 4 5$/m);
            await tap(rs('vg-electronic'));await tap(rs('vg-properties'));await tap(rs('vg-partialCharge'));assert.equal(await read('vg-preview'),baseline);
            await lesson('LEPSILON','vg-dfpt');
            await hover('vg-dfpt',/5\.4\.4.*LOPTICS/,en);
            await tap(rs('vg-dfpt'));await invalid('vg-bulkGap',/LEPSILON/);
            await tap(rs('vg-bulkGap'));
            assert.match(await read('vg-preview'),/^LEPSILON\s+= \.TRUE\.\nLRPA\s+= \.FALSE\./m);
            await tap(rs('vg-optics'));await invalid('vg-optics',/LEPSILON.*LOPTICS/);await tap(rs('vg-optics'));
            await tap(rs('vg-other'));await tap(rs('vg-advanced'));await set(rs('vg-extra'),'METAGGA = SCAN');await invalid('vg-extra',/METAGGA/);
            await set(rs('vg-extra'),'GGA = PE');
            await tap(rs('vg-outputs'));
            const out=await read('vg-summary','textContent');
            assert.match(out,/OUTCAR · LEPSILON/);assert.match(out,en?/dimensionless.*Born.*No ionic/:/无量纲.*Born.*不含离子/);
            assert.doesNotMatch(out,/OUTCAR · LOPTICS/);
            await fit();
            if(en)assert.doesNotMatch(await cdp.eval(node(dialog)+'.innerText'),/[\u4e00-\u9fff]/);
            await save(/ion-clamped static dielectric.*Born effective charge/);
            await chooseTask('vasp','nvt');assert.doesNotMatch(await read('vg-preview'),/^(?:LPARD|LSEPB|LEPSILON|LRPA)\b/m);
            await chooseTask('vasp','static');assert.match(await read('vg-preview'),/^LEPSILON\s+= \.TRUE\./m);
            await tap(rs('vg-reset'));assert.equal(await read('vg-preview'),baseline);
            await key('Escape','Escape',27);await wait('VASP closed','!'+node(dialog));
            try{await wait('launcher refocused',node(launcher)+'===document.activeElement');}
            catch(error){
                const focus=await exec(s=>{
                    const summarize=el=>el?{tag:el.tagName,id:el.id,classes:el.className,rs:el.dataset?.rs,engine:el.dataset?.engine}:null;
                    return {active:summarize(document.activeElement),launcher:summarize(document.querySelector(s)),focused:document.hasFocus(),
                        width:innerWidth,height:innerHeight};
                },launcher);
                throw Error(error.message+' '+JSON.stringify(focus),{cause:error});
            }
        }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');}
        await click('[data-action=close-workbench]');await visible('#localFiles');
        console.log('PASS WB09 VASP '+locale+' @ 390px: real catalog route; PARCHG/DFPT preview/summary/lessons; errors, focus/hover, task reset; ZIP parsed against exact five previews');
    }
    async function lessonUnavailable(){
        await tap(rs('vg-other'));await tap(rs('vg-lessons'));await set(rs('ig-select'),'LEPSILON');await tap(rs('ig-locate'));
        assert.match(await read('vg-lesson-note','textContent'),/Static SCF|静态自洽/);
    }
    assert.deepEqual(await cdp.eval('fixture.wb09VaspPicks'),['files','files']);
    assert.equal(await cdp.eval('fixture.wb09VaspArchives.length'),4);
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    assert.deepEqual(f.calls.slice(calls).filter(c=>c.args?.server&&!String(c.args.server).startsWith('local:')),[]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
};
function storedEntries(raw,assert){
    const buf=Buffer.from(raw),files=new Map();
    let pos=0;
    while(pos+30<=buf.length&&buf.readUInt32LE(pos)===0x04034b50){
        assert.equal(buf.readUInt16LE(pos+8),0);
        const size=buf.readUInt32LE(pos+18),names=buf.readUInt16LE(pos+26),extra=buf.readUInt16LE(pos+28);
        const name=buf.toString('utf8',pos+30,pos+30+names),start=pos+30+names+extra;
        assert.ok(name&&!files.has(name)&&start+size<=buf.length,'safe unique ZIP entry');
        files.set(name,buf.toString('utf8',start,start+size));pos=start+size;
    }
    assert.equal(buf.readUInt32LE(pos),0x02014b50,'central directory follows five entries');
    return files;
}
