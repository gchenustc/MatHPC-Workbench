import inputJobDriver from './input-job-driver.cjs';
// Real public Workbench routes on the synthetic loopback renderer fixture.
// Import default from a test_structure_live.js exercise; no solver or licensed data.
export default async function vaspWB08({cdp,f,wait,nav,assert,click,clickText}){
  const chooseTask=inputJobDriver(cdp,wait);
    const q=JSON.stringify,exec=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+q(args)+')');
    const node=s=>'document.querySelector('+q(s)+')', rs=id=>'[data-rs="'+id+'"]';
    const visible=s=>wait('visible '+s,'!!'+node(s)+'?.getClientRects().length');
    const activate=async s=>{
        if([rs('vg-lessons'),rs('vg-advanced')].includes(s)&&!await cdp.eval('!!'+node(s)+'?.getClientRects().length'))
            await activate(rs('vg-other'));
        await visible(s);await click(s);
    };
    const settle=()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const lang=async l=>{await exec(l=>window.rdtLocale.setLanguage(l),l);await settle();};
    const read=(id,key='value')=>cdp.eval(node(rs(id))+'['+q(key)+']');
    const field=async(id,value)=>{
        await visible(rs(id));
        await exec((s,value)=>{
            const el=document.querySelector(s);
            if(el.disabled)throw Error('Control disabled '+s);
            el.value=value;
            el.dispatchEvent(new Event('input',{bubbles:true}));
            el.dispatchEvent(new Event('change',{bubbles:true}));
        },rs(id),String(value));
    };
    const key=async(k,windowsVirtualKeyCode)=>{
        for(const type of ['keyDown','keyUp'])
            await cdp.send('Input.dispatchKeyEvent',{type,key:k,windowsVirtualKeyCode});
    };
    const dialog='dialog.sc-vasp[open]';
    const launcher='[data-work-panel=calculation] button[data-engine=vasp]';
    async function viewFits(){
        await settle();
        const overflow=await exec(s=>{
            const main=document.querySelector(s);
            const {left,right,top,bottom}=main.getBoundingClientRect();
            if(left< -1||right>innerWidth+1||top< -1||bottom>innerHeight+1)
                return [main.className,left,right,top,bottom];
            return [main,...main.querySelectorAll('.sc-form,.sc-code,.sc-box,.ig-snapshot')].filter(x=>x.offsetWidth&&
                x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.clientWidth,x.scrollWidth]);
        },dialog);
        assert.deepEqual(overflow,[],'VASP controls and reports fit at narrow widths');
    }
    async function tip(id,pattern,english){
        const heading=dialog+' label:has('+rs(id)+') > span',tooltip=dialog+' [role=tooltip]:not([hidden])';
        await visible(heading);
        await exec(h=>document.querySelector(h).scrollIntoView({block:'center',behavior:'instant'}),heading);
        await settle();
        const {x,y}=await exec(h=>{
            const b=document.querySelector(h).getBoundingClientRect();
            return {x:b.x+b.width/2,y:b.y+b.height/2};
        },heading);
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
        await visible(tooltip);
        const label=await cdp.eval(node(tooltip)+'.textContent');
        assert.match(label,pattern);
        assert.equal(/[\u4e00-\u9fff]/.test(label),!english);
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
        await wait('hover disappears','!'+node(tooltip));
    }
    const snap=state=>visible(rs('ig-snapshot')+'[data-state='+state+']');
    async function rejects(field,noticePattern,pinned=false){
        await visible(rs(field)+'[aria-invalid=true]');
        assert.equal(await read('vg-save','disabled'),true);
        assert.equal(await read('vg-preview'),'');
        assert.equal(await read('vg-summary','textContent'),'');
        assert.match(await read('vg-notice','textContent'),noticePattern);
        await activate(rs('vg-fix'));
        assert.equal(await cdp.eval('document.activeElement?.dataset.rs'),field);
        if(pinned)await snap('stale');
    }
    await wait('ready','!!document.querySelector("#downloadsHome")');
    await exec(()=>{
        fixture.wb08InputArchives=[];fixture.wb08InputPicks=[];fixture.wb08Cancel=false;
        window.rdtNative.pickLocal=async kind=>{fixture.wb08InputPicks.push(kind);return {cancelled:true};};
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            fixture.wb08InputArchives.push({name,bytes:[...new Uint8Array(bytes)],kind});
            return fixture.wb08Cancel?{cancelled:true}:{path:'/fixture-local/'+name};
        };
    });
    await lang('zh-CN');await nav('本地');
    await activate('#localStructureTools');await activate('#localStructureHub[open] #localNewStructure');
    const template='.swb-new-structure [name=template]';
    await visible(template);
    await exec(s=>{const x=document.querySelector(s);x.value='fcc';x.dispatchEvent(new Event('change',{bubbles:true}));},template);
    await activate('.swb-new-structure [data-action=open]:enabled:not([hidden])');
    await wait('unsaved four-atom crystal','!!document.querySelector(".swb-canvas") && document.querySelector(".swb-frame-label")?.textContent.includes("4")');
    const since=f.calls.length;
    const structureSaves=await cdp.eval('fixture.saves.length');
    await clickText('.swb-inspector-shell [role=tab]','导出');
    await activate('[data-work-tool=calculation]');
    for(const locale of ['zh-CN','en']){
        const en=locale==='en';
        await lang(locale);await activate(launcher);await visible(dialog);
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1.5,mobile:false});
        try{
            assert.equal(await read('vg-version'),'5.4.4');
            assert.doesNotMatch(await read('vg-preview'),/^(?:ISYM|SYMPREC)\b/m);
            await activate(rs('vg-lessons'));await field('ig-select','ISYM');await activate(rs('ig-locate'));
            assert.equal(await cdp.eval('document.activeElement?.dataset.rs'),'vg-symmetry');
            await tip('vg-symmetry',/5\.4\.4.*k↔−k/,en);
            await viewFits();
            await field('vg-symmetry','2');await field('vg-symprec','1e-6');
            assert.match(await read('vg-preview'),/^ISYM\s+= 2\nSYMPREC\s+= 0\.000001$/m);
            await activate(rs('ig-pin'));await snap('pinned');
            await field('vg-symmetry','-1');await rejects('vg-symprec',/SYMPREC/,true);
            const archivesBefore=await cdp.eval('fixture.wb08InputArchives.length');
            await exec(s=>document.querySelector(s).click(),rs('vg-save'));
            assert.equal(await cdp.eval('fixture.wb08InputArchives.length'),archivesBefore,'invalid inputs cannot export');
            await field('vg-symprec','');await snap('pinned');
            assert.match(await read('vg-preview'),/^ISYM\s+= -1$/m);
            await activate(rs('ig-compare'));await snap('changed');
            await activate(rs('ig-clear'));await snap('ready');
            await activate(rs('vg-advanced'));await field('vg-extra','ISTART=bad');
            await rejects('vg-extra',/ISTART/);await field('vg-extra','ISTART=+2');
            assert.match(await read('vg-preview'),/^ISTART\s+= \+2$/m);
            await field('vg-extra','ISYM=3');await rejects('vg-extra',/ISYM/);await field('vg-extra','');
            await chooseTask('vasp','nvt');assert.match(await read('vg-preview'),/^ISYM\s+= 0$/m);
            await chooseTask('vasp','static');assert.match(await read('vg-preview'),/^ISYM\s+= -1$/m);
            await chooseTask('vasp','phonon');await visible(rs('vg-phononEstimate'));
            assert.match(await read('vg-phononEstimate','textContent'),en?/At most 24/:/最多 24/);
            await activate(rs('vg-lessons'));await field('ig-select','NFREE');await activate(rs('ig-locate'));
            assert.equal(await cdp.eval('document.activeElement?.dataset.rs'),'vg-phononNfree');
            await tip('vg-phononNfree',/5\.4\.4.*POTIM/,en);
            await field('vg-phononMethod','5');await field('vg-phononNfree','1');
            assert.match(await read('vg-warnings','textContent'),en?/one-sided.*discouraged/:/单边差分.*不推荐/);
            await field('vg-phononNfree','4');await field('vg-displacement','0');await rejects('vg-displacement',/POTIM/);
            await field('vg-displacement','0.02');
            assert.match(await read('vg-phononEstimate','textContent'),/48.*12.*0\.02 Å/);
            assert.match(await read('vg-preview'),/^IBRION\s+= 5\nNSW.*\nISIF.*\nNFREE\s+= 4\nPOTIM\s+= 0\.02$/m);
            await viewFits();
            if(en)assert.doesNotMatch(await cdp.eval(node(dialog)+'.innerText'),/[\u4e00-\u9fff]/);
            const expected=new Map();
            for(const name of ['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']){
                await field('vg-file',name);expected.set(name,await read('vg-preview'));
            }
            assert.match(expected.get('CHECKLIST.txt'),/48 displaced configurations.*\n.*POTIM/s);
            assert.match(expected.get('POTCAR.spec'),/^[A-Z][a-z]?\n$/);
            await activate(rs('vg-save'));
            await wait('ZIP captured','fixture.wb08InputArchives.length==='+String(archivesBefore+1));
            const archive=await cdp.eval('fixture.wb08InputArchives.at(-1)');
            assert.equal(archive.kind,'vasp');assert.match(archive.name,/-vasp-phonon\.zip$/);
            assert.deepEqual(storedEntries(archive.bytes),expected);
            assert.doesNotMatch([...expected.values()].join('\n'),/TITEL|VRHFIN|End of Dataset/);
            await activate(rs('ig-pin'));await snap('pinned');
            await key('Escape',27);
            await wait('editor and snapshot disposed','!'+node(dialog)+' && !'+node(rs('ig-snapshot')));
        }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');}
        console.log('PASS VASP',locale,'390px; symmetry, Γ phonon controls and estimates; lessons and hover; invalid ZIP prevented and recovered; unpacked archive equals five previews');
    }
    assert.deepEqual(await cdp.eval('fixture.wb08InputPicks'),[]);
    assert.equal(await cdp.eval('fixture.saves.length'),structureSaves,'ZIP does not save the draft itself');
    assert.deepEqual(f.calls.slice(since).filter(c=>/list|read|stat|pick|download|write|export|upload|check|submit/i.test(c.action)||
        /potcar/i.test(JSON.stringify(c.args))),[],'no project/remote/POTCAR reads or writes for the draft');
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
}

function storedEntries(raw){
    const buf=Buffer.from(raw),files=new Map();
    let pos=0;
    while(pos+30<=buf.length && buf.readUInt32LE(pos)===0x04034b50){
        if(buf.readUInt16LE(pos+8)!==0)throw Error('Expected uncompressed ZIP fixture');
        const size=buf.readUInt32LE(pos+18),names=buf.readUInt16LE(pos+26),extra=buf.readUInt16LE(pos+28);
        const name=buf.toString('utf8',pos+30,pos+30+names),start=pos+30+names+extra;
        if(!name||files.has(name)||start+size>buf.length)throw Error('Unexpected ZIP entry '+name);
        files.set(name,buf.toString('utf8',start,start+size));pos=start+size;
    }
    if(!files.size||pos+4>buf.length||buf.readUInt32LE(pos)!==0x02014b50)throw Error('Incomplete ZIP fixture');
    return files;
}
