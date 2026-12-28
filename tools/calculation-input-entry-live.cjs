'use strict';
// Public GUI paths only; no direct engine/Workbench API calls or real files.
module.exports=async function calculationInputEntry({cdp,f,wait,nav,assert,click,button,listing,openSource,frame}){
    const q=JSON.stringify,exec=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+q(args)+')');
    const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const lang=async value=>{await exec(value=>window.rdtLocale.setLanguage(value),value);await settle();};
    const visible=(selector,label=selector)=>wait(label,'!!document.querySelector('+q(selector)+')?.getClientRects().length');
    const focused=selector=>wait('focus returns to '+selector,'document.activeElement===document.querySelector('+q(selector)+')');
    const key=async (key,code=key,virtualKey)=> {
        const testKey={key,code,...(virtualKey ? {windowsVirtualKeyCode:virtualKey,nativeVirtualKeyCode:virtualKey} : {})};
        await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',...(key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{}),...testKey});
        await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',...testKey});
    };
    const focus=selector=>exec(selector=>{
        const el=document.querySelector(selector);
        if(!el?.getClientRects().length||el.matches(':disabled'))throw Error('Unavailable control: '+selector);
        el.focus();
        if(document.activeElement!==el)throw Error('Control not keyboard reachable: '+selector);
    },selector);
    const enter=async selector=>{await focus(selector);await key('Enter','Enter',13);};
    const label=async (selector,pattern)=>{
        const actual=await exec(selector=>document.querySelector(selector)?.textContent.trim(),selector);
        assert.match(actual||'',pattern,selector);
    };
    const labels={
        cp2k:{dialog:'dialog.cp2k-builder[open]',zh:/CP2K.*输入/,en:/CP2K.*input/i},
        vasp:{dialog:'dialog.sc-vasp[open]',zh:/VASP.*输入/,en:/VASP.*input/i},
        lammps:{dialog:'dialog.sc-lammps[open]',zh:/LAMMPS.*输入/,en:/LAMMPS.*input/i}
    };
    const trigger=(pane,engine)=>'[data-work-panel='+pane+'] button[data-engine='+engine+']';
    const tab=name=>'[data-work-tool='+name+']';
    async function openEditor(pane,engine,language){
        const launch=trigger(pane,engine);
        await visible(launch);
        await label(launch,labels[engine][language==='en'?'en':'zh']);
        await enter(launch);
        const scope=labels[engine].dialog;
        await visible(scope,engine+' public editor');
        await label(scope+' h2',labels[engine][language==='en'?'en':'zh']);
        assert.equal(await exec(()=>document.querySelectorAll('dialog:modal').length),1);
        return scope;
    }
    async function closeEditor(engine,pane){
        await key('Escape','Escape',27);
        await wait('closed '+engine,'!document.querySelector('+q(labels[engine].dialog)+')');
        await focused(trigger(pane,engine));
    }
    async function textButton(scope,selector,text){
        const target=await exec((scope,selector,text)=>{
            const root=document.querySelector(scope);
            const node=[...root.querySelectorAll(selector)].find(b=>b.textContent.trim()===text&&b.getClientRects().length&&!b.disabled);
            if(!node)return false;
            node.focus();return document.activeElement===node;
        },scope,selector,text);
        assert.ok(target,'expected visible enabled '+text+' in '+scope);
        await key('Enter','Enter',13);
    }
    async function save(engine,scope){
        const before=await cdp.eval('fixture.entryArchives.length');
        if(engine==='cp2k'){
            await textButton(scope,'[role=tab]','其他');
            await textButton(scope,'[role=tab]','项目导出');
            await textButton(scope,'button','导出完整项目 ZIP');
        }else await enter(scope+' [data-rs='+({vasp:'vg-save',lammps:'lg-save'})[engine]+']');
        await wait(engine+' local ZIP','fixture.entryArchives.length==='+String(before+1));
        const result=await cdp.eval('fixture.entryArchives.at(-1)');
        assert.equal(result.kind,engine);
        assert.match(result.name,/\.zip$/);
        return storedEntries(result.bytes);
    }
    function assertNoInputAccess(since){
        const unexpected=f.calls.slice(since).filter(call=>
            /(?:list|read|stat|pick|download|write|export|upload|check)/i.test(call.action)||
            /potcar/i.test(JSON.stringify(call.args)));
        assert.deepEqual(unexpected,[],'generated draft must never touch project files or directories');
    }

    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await cdp.eval(`(() => {
        fixture.entryArchives=[];
        fixture.discardPrompts=[];
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            fixture.entryArchives.push({name,kind,bytes:Array.from(new Uint8Array(bytes))});
            return {path:'C:/synthetic/'+name};
        };
        window.confirm=message=>{fixture.discardPrompts.push(message);return false;};
    })()`);
    await lang('zh-CN');await nav('本地');
    await visible('#localStructureTools');
    await click('#localStructureTools');await visible('#localStructureHub[open] #localNewStructure');
    await click('#localNewStructure');
    await visible('.swb-new-structure [name=template]');
    await exec(()=>{
        const n=document.querySelector('.swb-new-structure [name=template]');
        n.value='fcc';n.dispatchEvent(new Event('change',{bubbles:true}));
    });
    const open='.swb-new-structure [data-action=open]:enabled:not([hidden])';
    await visible(open,'FCC is ready to open as a working structure');await click(open);
    await wait('4-atom FCC working draft','!!document.querySelector(".swb-canvas") && document.querySelector(".swb-frame-label")?.textContent.includes("4")');
    const start=f.calls.length;
    const rootCount=await cdp.eval('fixture.saves.length');
    await textButton('.swb-inspector-shell','[role=tab]','导出');
    await visible(tab('calculation'));
    await label(tab('calculation'),/计算输入/);
    await enter(tab('calculation'));
    for(const engine of ['cp2k','vasp','lammps']){
        const scope=await openEditor('calculation',engine,'zh-CN');
        if(engine==='vasp'){
            assert.equal(await exec(s=>document.querySelector(s+' [data-rs=vg-version]').value,scope),'5.4.4');
            await enter(scope+' [data-rs=vg-potential]');
            assert.deepEqual(await exec(s=>[...document.querySelectorAll(s+' [data-rs=vg-read],'+s+' [data-rs=vg-pick]')]
                .filter(n=>n.getClientRects().length&&!n.disabled).map(n=>n.dataset.rs),scope),[],
                'generated structure may write a manifest but cannot read a folder or choose a POTCAR');
        }
        if(engine==='lammps'&&await exec(s=>document.querySelector(s+' [data-rs=lg-save]').disabled,scope)){
            // Generated crystals may not carry masses. Explicitly choose the
            // editor's element-mass references, instead of silently guessing.
            await enter(scope+' [data-rs=lg-use-masses]');
        }
        const files=await save(engine,scope);
        if(engine==='lammps'){
            assert.match(files.get('in.workbench')||'',/^read_data\s+structure\.data\s*$/m);
            assert.doesNotMatch(files.get('in.workbench')||'',/^\s*(?:Atoms|create_atoms)\b/m);
            assert.match(files.get('structure.data')||'',/^\s*4\s+atoms\s*$/m);
        }else if(engine==='vasp'){
            for(const name of ['INCAR','KPOINTS','POSCAR','POTCAR.spec'])assert.ok(files.get(name),name);
            assert.equal(files.get('POSCAR').trim().split('\n').length,12,'four positions in separate POSCAR');
            assert.ok(!files.has('POTCAR'),'no licensed POTCAR payload');
            assert.doesNotMatch(files.get('INCAR'),/^\s*(?:Cartesian|Direct)\s*$/mi);
        }else{
            const manifest=JSON.parse(files.get('manifest.json'));
            assert.match(files.get(manifest.main)||'',/structure\.inc/);
            assert.match(files.get('structure.inc')||'',/&COORD\b/i);
        }
        await closeEditor(engine,'calculation');
    }
    assert.equal(await cdp.eval('fixture.saves.length'),rootCount,'input ZIP is not a structure save');
    assertNoInputAccess(start);
    const close='[data-action=close-workbench]';
    await click(close);
    await wait('ZIP exports did not clear the unsaved working-copy warning','fixture.discardPrompts.length===1 && !!document.querySelector("[data-action=close-workbench]:enabled")');
    assert.match(await cdp.eval('fixture.discardPrompts[0]'),/未保存|修改|放弃/);
    assert.ok(await cdp.eval('!!document.querySelector(".swb-canvas")'));
    await cdp.eval('window.confirm=()=>true');
    await click(close);await visible('#localStructureTools');

    // Open the sample trajectory through the public file list. A generator must
    // use the active frame, not frame zero or a structure embedded in input text.
    await nav('文件');await visible('#serverChoices button');
    await click('#serverChoices button');await listing();
    await openSource();await frame(1,4);await button('下一帧');await frame(2,17);
    await lang('en');
    try{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1.5,mobile:false});
        await settle();
        if(await exec(()=>Boolean(document.querySelector('.swb-find-tools')?.getClientRects().length)))
            await enter('.swb-find-tools');
        await textButton('.swb-inspector-shell','[role=tab]','Export');
        await enter(tab('frame'));
        for(const engine of ['vasp','lammps','cp2k']){
            const scope=await openEditor('frame',engine,'en');
            await settle();
            const invalid=await exec(s=>{
                const view=document.querySelector(s),{left,right,top,bottom}=view.getBoundingClientRect();
                return left< -1||right>innerWidth+1||top< -1||bottom>innerHeight+1||
                    view.scrollWidth>view.clientWidth+2 ? {left,right,top,bottom,vw:innerWidth,vh:innerHeight,w:view.clientWidth,sw:view.scrollWidth}:null;
            },scope);
            assert.equal(invalid,null,'narrow dialog fits the viewport: '+JSON.stringify(invalid));
            if(engine==='vasp'){
                await enter(scope+' [data-rs=vg-potential]');
                await visible(scope+' [data-rs=vg-read]','real project still offers explicit folder checks');
                await enter(scope+' [data-rs=vg-other]');
                await enter(scope+' [data-rs=vg-lessons]');
            }else if(engine==='lammps'){
                await enter(scope+' [data-rs=lg-tab-learn]');
            }else {
                await textButton(scope,'[role=tab]','Other');
                await textButton(scope,'[role=tab]','Parameter lessons');
            }
            const lesson=scope+' [data-rs=ig-guide]';
            await visible(lesson,'bilingual teaching panel reached through '+engine+' shortcut');
            assert.match(await exec(s=>document.querySelector(s+' [data-rs=ig-search]').placeholder,lesson),/Search/i);
            const title=lesson+' .ig-title.ig-has-tip';
            await focus(title);
            await visible(scope+' [role=tooltip]');
            await key('Escape','Escape',27);
            assert.deepEqual(await exec(s=>[!!document.querySelector(s),!!document.querySelector(s+' [role=tooltip]')],scope),[true,false]);
            if(engine==='vasp'){
                const file=await exec(s=>{
                    const n=document.querySelector(s+' [data-rs=vg-file]');
                    n.value='POSCAR';n.dispatchEvent(new Event('change',{bubbles:true}));
                    return document.querySelector(s+' [data-rs=vg-preview]').value;
                },scope);
                const rows=file.trim().split('\n');
                assert.match(rows[5],/^Si\s+O$/);
                const first=rows[8].trim().split(/\s+/).slice(0,3).map(Number);
                assert.deepEqual(first,/^D/i.test(rows[7])?[.375,.5,.25]:[3,4,2],'active frame 17 exported, not frame 4');
            }
            await closeEditor(engine,'frame');
        }
    }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');}
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS public three-engine Workbench entry, real isolated ZIP output, no generated-folder reads, unsaved guard, Current Frame, focus and bilingual narrow layout');
};

// Workbench stores uncompressed UTF-8 entries. Read local records independently
// of batchArchive() so passing this check does not depend on the serializer.
function storedEntries(raw){
    const buf=Buffer.from(raw),files=new Map();
    let at=0;
    while(at+30<=buf.length&&buf.readUInt32LE(at)===0x04034b50){
        if(buf.readUInt16LE(at+8)!==0)throw Error('Fixture expected stored (uncompressed) ZIP entries');
        const size=buf.readUInt32LE(at+18),nameSize=buf.readUInt16LE(at+26),extra=buf.readUInt16LE(at+28);
        const name=buf.toString('utf8',at+30,at+30+nameSize),data=at+30+nameSize+extra;
        if(!name||files.has(name)||data+size>buf.length)throw Error('Invalid ZIP entry: '+name);
        files.set(name,buf.toString('utf8',data,data+size));at=data+size;
    }
    if(!files.size||at+4>buf.length||buf.readUInt32LE(at)!==0x02014b50)throw Error('Incomplete local ZIP');
    return files;
}
module.exports.storedEntries=storedEntries;
