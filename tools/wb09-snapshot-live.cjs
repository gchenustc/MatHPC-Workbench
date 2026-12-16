'use strict';
// Local mock bridge and a Chromium profile use only synthetic input.
module.exports=async ({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection})=>{
    const q=JSON.stringify,node=s=>'document.querySelector('+q(s)+')';
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const rs=key=>'[data-rs="'+key+'"]',ig=key=>rs('ig-'+key);
    const visible=s=>wait(s,'!!'+node(s)+'?.getClientRects().length');
    const text=s=>cdp.eval(node(s)+'.textContent');
    const key=async(name,vk)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{
            type,key:name,code:name,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,
            ...(type==="keyDown"&&name==="Enter"?{text:"\r",unmodifiedText:"\r"}:{})
        });
    };
    const tap=async s=>{
        await visible(s);
        const pt=await exec(s=>{
            const el=document.querySelector(s);el.scrollIntoView({block:'center',behavior:'instant'});
            const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!el.contains(document.elementFromPoint(x,y)))throw Error('Target covered: '+s);
            return {x,y};
        },s);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...pt,button:'left',clickCount:1});
    };
    const select=async(s,value)=>{
        await visible(s);
        await exec((s,value)=>{
            const n=document.querySelector(s);n.value=value;
            n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));
        },s,String(value));
    };
    const locale=async lang=>{
        await exec(lang=>window.rdtLocale.setLanguage(lang),lang);
        await wait(lang,'document.documentElement.lang==='+q(lang));
    };
    const state=(mode,what)=>wait('snapshot '+mode+' '+what,
        '!!'+node(ig('snapshot')+'[data-state='+what+'][data-comparison='+mode+']'));
    const overflows=()=>exec(s=>{
        const columns=document.querySelector(s);
        const panel=columns.closest('.ig-snapshot');
        return [panel,columns,...columns.querySelectorAll('.ig-context-side')]
            .map(n=>n.scrollWidth-n.clientWidth);
    },ig('diff-context'));
    const fixture='WB09 snapshot synthetic Si\n1\n7 0 0\n0 7 0\n0 0 7\nSi\n2\nDirect\n0 0 0\n0.5 0.5 0.5\n';
    await fs.writeFile(path.join(demo,'WB09-snapshot.vasp'),fixture,{flag:'wx'});
    await localTaskSelection(['WB09-snapshot.vasp']);
    const before=f.calls.length;
    for(const [engine,dialog,field,output,names] of [
        ['cp2k','dialog.cp2k-builder[open]','[data-cp2k-field=cutoff]','.cp2k-builder-preview',['701','737','847']],
        ['vasp','dialog.sc-vasp[open]',rs('vg-encut'),rs('vg-preview'),['701','737','847']],
        ['lammps','dialog.sc-lammps[open]',rs('lg-epsilon'),rs('lg-preview'),['0.20119','0.23719','0.56719']]
    ]){
        await locale('zh-CN');
        const row='[data-feature='+engine+'-input]';
        const launcher='[data-work-panel=calculation] button[data-engine='+engine+']';
        await click('#sidebar [data-nav=features]');
        await select('#featureSearch',{cp2k:'cp2k',vasp:'vasp',lammps:'lammps'}[engine]);
        await tap(row+' summary');await tap(row+' button.primary');await tap(launcher);await visible(dialog);
        if(engine==='cp2k'){
            const id=await exec(s=>document.querySelector(s).closest('.cp2k-builder-pane').id,field);
            await tap(dialog+' [role=tab][aria-controls="'+id+'"]');
            await exec(s=>{
                const closed=[];
                for(let n=document.querySelector(s);n;n=n.parentElement)if(n.tagName==='DETAILS'&&!n.open)closed.unshift(n);
                for(const card of closed)card.firstElementChild.click();
            },field);
        }else if(engine==='vasp'){
            await tap(rs('vg-calculation'));
        }else{
            if(await cdp.eval('!!'+node(rs('lg-use-masses'))+'?.getClientRects().length'))await tap(rs('lg-use-masses'));
            await tap(rs('lg-tab-force'));
        }
        const newValue=async value=>{
            await select(field,value);
            await wait(engine+' preview '+value,'('+node(output)+'?.value||"").includes('+q(value)+')');
        };
        await newValue(names[0]);await state('current','ready');
        assert.equal(await cdp.eval(node(ig('compare-ab'))+'.disabled'),true);
        await tap(ig('pin'));await state('current','pinned');
        assert.equal(await cdp.eval(node(ig('compare-ab'))+'.disabled'),true);
        await newValue(names[1]);await tap(ig('slot-b'));await tap(ig('pin'));
        await newValue(names[2]);await tap(ig('compare-ab'));await state('a-b','changed');
        assert.match(await text(ig('diff-direction')),/快照 A（旧）→ 快照 B（新）/);
        await select(ig('diff-query'),names[1]);await visible(ig('diff')+' [data-match=true] mark');
        assert.equal(await text(ig('diff')+' [data-match=true] mark'),names[1]);
        const content=await text(ig('diff'));
        assert.ok(content.includes(names[0])&&content.includes(names[1])&&!content.includes(names[2]),engine+': actual pinned values not current');
        const toggle=ig('diff')+' [data-match=true] '+ig('diff-context-toggle');
        await exec(s=>document.querySelector(s).focus(),toggle);await key('Enter',13);
        await visible(ig('diff-context'));
        const selected=ig('diff-context')+' [data-side=right] [data-selected=true]';
        assert.match(await text(selected+' code'),new RegExp(names[1].replace('.','\\.')));
        const lineNumber=await exec(s=>Number(document.querySelector(s).dataset.line),selected);
        assert.ok(lineNumber>0);
        const contextRows=await exec(s=>[...document.querySelector(s).querySelectorAll('[data-side]')]
            .map(n=>n.querySelectorAll('[data-line]').length),ig('diff-context'));
        assert.ok(contextRows[0]>0&&contextRows[0]<=4&&contextRows[1]>1&&contextRows[1]<=5,JSON.stringify(contextRows));
        assert.equal(await exec(s=>document.activeElement===document.querySelector(s+' h4'),ig('diff-context')),true);
        await select(field,'-1');
        await state('a-b','changed');
        assert.ok((await text(selected+' code')).includes(names[1]));
        assert.equal(await cdp.eval(node(ig('compare'))+'.disabled'),true);
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1,mobile:false});
        try{
            await locale('en');await state('a-b','changed');
            assert.match(await text(ig('diff-direction')),/Snapshot A \(old\) → Snapshot B \(new\)/);
            assert.equal(await text(ig('diff-context')+' h4'),'Changed-line context');
            assert.equal(await exec(s=>document.querySelector(s).value,ig('diff-query')),names[1]);
            assert.equal(await exec(s=>Number(document.querySelector(s).dataset.line),selected),lineNumber);
            assert.ok((await overflows()).every(w=>w<=1));
            await key('Escape',27);await wait('context closed',node(ig('diff-context'))+'.hidden');
            assert.equal(await exec(s=>document.activeElement===document.querySelector(s),toggle),true);
            await key('Home',36);
            assert.equal(await exec(s=>document.activeElement===document.querySelector(s),ig('diff-context-toggle')),true);
        }finally{
            await cdp.send('Emulation.clearDeviceMetricsOverride');
        }
        await newValue(names[2]);await tap(ig('compare'));await state('current','changed');
        assert.equal(await cdp.eval(node(ig('diff-context'))+'.hidden'),true);
        assert.ok((await text(ig('diff'))).includes(names[2]));
        await tap(ig('compare-ab'));await tap(ig('clear'));await state('current','ready');
        assert.equal(await cdp.eval(node(ig('compare-ab'))+'.disabled'),true);
        assert.equal(await cdp.eval(node(ig('slot-a'))+'.dataset.pinned'),'true');
        await key('Escape',27);await wait(engine+' closed','!'+node(dialog));
        await wait(engine+' focus returned',node(launcher)+'===document.activeElement');
        await click('[data-action=close-workbench]');await visible('#localFiles');
        console.log(engine,'actual directory → calculation editor → frozen A → B, selected context and preservation on invalid current, bilingual 390px, keyboard');
    }
    // Explicit insert-only synthetic context exercises bounds and literal rendering
    // that the ordinary small generated inputs do not hit.
    await exec(async ()=>{
        const {mountInputSnapshot}=await import('/structure/input-guide.mjs');
        const host=document.createElement('div');
        host.style.cssText='position:fixed;inset:6px auto auto 6px;z-index:99999;width:300px;max-width:95vw;max-height:95vh;overflow:auto';
        document.body.append(host);
        const signal=new AbortController();
        window.wb09Synthetic={host,signal,...mountInputSnapshot({parent:host,engine:'lammps',signal:signal.signal})};
    });
    const synthetic=values=>exec(values=>wb09Synthetic.update(values),values);
    const base=[{name:'large-neighbor',text:'x'.repeat(767)+'😀'+'z'.repeat(700)+'\r\nlast'},
        {name:'oversize',text:'short\n'}];
    await synthetic(base);await tap(ig('pin'));
    await synthetic([{...base[0],text:'<svg onload=fake()>inserted</svg>\n'+base[0].text},
        {name:'oversize',text:'x'.repeat(65537)}]);
    await tap(ig('slot-b'));await tap(ig('pin'));await tap(ig('compare-ab'));
    await tap(ig('diff-context-toggle'));
    assert.match(await text(ig('diff-context')+' [data-side=left] .ig-context-gap'),/Gap before line 1/);
    assert.equal(await text(ig('diff-context')+' [data-side=right] [data-line="1"] code'),'<svg onload=fake()>inserted</svg>');
    assert.equal(await cdp.eval('!!'+node(ig('diff-context')+' svg')),false);
    const truncated=await text(ig('diff-context')+' [data-side=right] [data-line="2"] code');
    assert.equal(truncated,'x'.repeat(767)+' … (truncated)');
    assert.match(await text(ig('diff-context')+' [data-side=right] [data-line="2"]'),/CRLF$/);
    assert.match(await text(ig('diff-context')+' [data-side=right] [data-line="3"]'),/No newline$/);
    await select(ig('diff-file'),'oversize');
    assert.match(await text(ig('diff-summary')),/search unavailable/);
    assert.equal(await cdp.eval(node(ig('diff-context'))+'.hidden && !'+node(ig('diff-context-toggle'))),true);
    await synthetic(null);await state('a-b','changed');
    await exec(()=>{wb09Synthetic.signal.abort();wb09Synthetic.host.remove();delete window.wb09Synthetic;});
    assert.equal(await cdp.eval('!!'+node(ig('snapshot'))),false);
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    assert.deepEqual(f.calls.slice(before).filter(x=>x.args?.server && !String(x.args.server).startsWith('local:')),[]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS WB09 F07/F08 real three engine routes; no external connection, save or archive.');
};
