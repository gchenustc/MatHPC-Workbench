'use strict';

module.exports=async function boardRangeChecks({assert,exec,lang,wait,no,press,field,cdp}){
    const board='.sc-board',review='.rs-clip-review';
    const click=key=>press('board-'+key,board);
    const set=(key,value)=>field('board-'+key,value,board);
    const ready=()=>wait('board preview','document.querySelector("[data-rs=board-image]")?.naturalWidth && !document.querySelector("[data-rs=board-export]").disabled');
    const close=async()=>{await press('close',board);await no(board);};
    const button=idx=>'board-review-'+idx;
    const labels=()=>exec(()=>[...document.querySelectorAll('[data-rs=board-preflight] li>strong')].map(n=>n.textContent));
    const svg=()=>exec(async()=>{
        const image=document.querySelector('[data-rs=board-image]');
        await image.decode();return window.boardPreviews.get(image.src).text();
    });
    const show=async idx=>{
        await press(button(idx),board);
        await wait('panel clipping review','document.querySelector(".rs-clip-review[open]")');
    };
    const fit=async axis=>{await press('fit-'+axis,review);await no(review);await ready();};
    const open=async (name,units=null)=>{
        await exec(async (name,units)=>{
            const {openBoard}=await import('/structure/board-view.mjs');
            const x=[0,1,2,3];
            const data={title:name,xLabel:'Time (fs)',yLabel:'E (eV)',rLabel:'T (K)',curves:[
                {label:'Energy',legendLabel:'E',x,y:[-2,0,1,2],color:'#117766'},
                {label:'Temperature',x,y:[100,140,180,200],yAxis:'right',color:'#d17813',
                    errors:{y:{minus:[0,0,0,0],plus:[0,0,0,75]}}}
            ]};
            if(units)for(const [i,c] of data.curves.entries()){
                delete c.errors;
                [c.xUnit,c.unit]=units[i];
            }
            const config=units?{}:name==='A'?{xmax:1,ymin:0,rmax:220}:{xmax:2};
            openBoard(document,document.body,{data,config},async payload=>{
                window.layoutFixture.saved=payload.text;return {path:'synthetic.svg'};
            });
        },name,units);await ready();
    };
    const save=async en=>{
        await click('save');
        await wait('draft saved','document.querySelector("[data-rs=board-status]").textContent.includes("'+(en?'Draft saved':'草稿已存')+'")');
    };
    for(const language of ['zh-CN','en']){
        const en=language==='en';
        await lang(language);
        await exec(en=>{
            window.layoutFixture={saved:'',confirm:window.confirm,prompts:0,theme:document.documentElement.dataset.theme};
            document.documentElement.dataset.theme=en?'dark':'light';
            window.confirm=()=>{window.layoutFixture.prompts++;return false;};
        },en);
        try{
            await open('A');await save(en);await close();await open('B');
            await set('shareX',true);await ready();
            const before=await svg();
            assert.deepEqual(await labels(),['A','B'].map((n,i)=>(en?'Panel ':'子图 ')+(i?'(b)':'(a)')+' · '+n));
            await show(0);
            const details=await exec(()=>{
                const dialog=document.querySelector('.rs-clip-review');
                return [dialog.getAttribute('aria-label'),dialog.querySelector('[data-rs=fit-x]').textContent,
                    dialog.querySelector('[data-rs=fit-y]').textContent,dialog.querySelector('.rs-clip-shared').textContent,
                    [...dialog.querySelectorAll('tbody tr')].map(r=>r.children[1].textContent)];
            });
            assert.match(details[0],/\(a\)/);assert.equal(details[1],en?'Shared X':'共用 X');
            assert.equal(details[2],en?'Left Y':'左 Y');
            assert.match(details[3],en?/all plot panels/:/所有曲线子图/);
            assert.deepEqual(details[4],['2 / 4','1 / 4']);
            for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
            await no(review);assert.equal(await svg(),before);
            assert.equal(await exec(()=>document.activeElement.dataset.rs),button(0));
            await show(0);await fit('x');
            assert.deepEqual(await labels(),[en?'Panel (a) · A':'子图 (a) · A']);
            assert.equal(await exec(()=>document.querySelector('[data-rs=board-preflight] li>span').textContent),
                en?'1 sample outside the displayed limits, 1 clipped error set':'1 个样本超出坐标范围，1 组误差棒超出坐标范围');
            assert.equal(await exec(()=>document.activeElement.dataset.rs),'board-fit-undo');
            const afterX=await svg();
            assert.notEqual(afterX,before);
            await show(0);
            assert.equal(await exec(()=>!!document.querySelector('.rs-clip-review [data-rs=fit-x]')),false);
            assert.equal(await exec(()=>document.querySelector('.rs-clip-review tbody tr:last-child td:nth-child(3)').textContent),'1');
            await fit('clipped');
            assert.deepEqual(await labels(),[]);
            await click('export');await ready();
            const output=await svg();
            assert.equal(await exec(()=>window.layoutFixture.saved),output);
            assert.equal(await exec(()=>window.layoutFixture.prompts),0);
            await click('fit-undo');await ready();assert.equal(await svg(),afterX);
            await click('fit-undo');await ready();assert.equal(await svg(),before);
            assert.equal(await exec(()=>document.querySelector('[data-rs=board-fit-undo]').hidden),true);
            await set('labels','123');await ready();assert.match((await labels())[0],/\(1\)/);
            await set('labels','none');await ready();assert.match((await labels())[1],/ 2 · B$/);
            await set('labels','abc');await ready();
            await show(0);await fit('clipped');assert.equal(await svg(),output);
            await save(en);await close();
            await open('C');
            await click('remove');await set('layout','1x2');await ready();
            assert.equal(await svg(),output);
            assert.deepEqual(await labels(),[]);
            assert.equal(await exec(()=>document.querySelector('[data-rs=board-fit-undo]').hidden),true);
            await set('shareX',false);await ready();assert.deepEqual(await labels(),[]);
            // An old detached trigger must never review a new panel or stale preflight.
            await click('add');await ready();
            assert.equal(await exec(()=>{
                const trigger=document.querySelector('[data-rs=board-review-2]');
                document.querySelector('[data-rs=board-prev]').click();trigger.click();
                return !!document.querySelector('.rs-clip-review[open]');
            }),false);
            await click('erase');await click('erase');
            await wait('clean up test draft','document.querySelector("[data-rs=board-status]").textContent.includes("'+(en?'erased':'已清除')+'")');
            await close();
            const declared=[['fs','eV'],['fs','K']];
            await open('Reference',declared);await save(en);await close();
            await open('Other',[['','eV'],['fs','']]);
            assert.deepEqual(await labels(),[]);
            await set('shareX',true);await set('shareY',true);await ready();
            const message=()=>exec(()=>document.querySelector('[data-rs=board-preflight]').innerText);
            assert.match(await message(),en?/Shared X.*fs.*right Y.*K/:/共用 X.*fs.*右 Y.*K/);
            assert.deepEqual(await labels(),[en?'Panel (b) · Other':'子图 (b) · Other']);
            const withUnits=await svg();
            await click('units-1');
            await wait('unit review','!!document.querySelector(".rs-unit-review[open]")');
            const undeclared=en?'Not declared':'未声明';
            assert.deepEqual(await exec(()=>[...document.querySelectorAll('.rs-unit-review tbody tr')].map(n=>
                [...n.querySelectorAll('td')].map(c=>c.textContent))),[[undeclared,en?'Left Y':'左 Y','eV'],['fs',en?'Right Y':'右 Y',undeclared]]);
            for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
            await no('.rs-unit-review');
            assert.equal(await exec(()=>document.activeElement.dataset.rs),'board-units-1');
            assert.equal(await svg(),withUnits);
            await click('export');await ready();
            assert.equal(await exec(()=>window.layoutFixture.saved),withUnits);
            assert.equal(await exec(()=>window.layoutFixture.prompts),0);
            await click('prev');await ready();
            assert.deepEqual(await labels(),[en?'Panel (a) · Other':'子图 (a) · Other']);
            await set('shareY',false);await ready();assert.doesNotMatch(await message(),/right Y|右 Y/);
            await set('shareX',false);await ready();assert.deepEqual(await labels(),[]);
            await close();
            await open('Mismatch',[['ps','eV'],['ps','K']]);await set('shareX',true);
            await wait('incompatible declared units','document.querySelector("[data-rs=board-error]").textContent.includes("fs / ps")');
            assert.equal(await exec(()=>document.querySelector('[data-rs=board-export]').disabled),true);
            await set('shareX',false);await ready();
            await click('erase');await click('erase');
            await wait('erase unit draft','document.querySelector("[data-rs=board-status]").textContent.includes("'+(en?'erased':'已清除')+'")');
            await close();
        }finally{
            await exec(()=>{
                const {confirm,theme}=window.layoutFixture;
                window.confirm=confirm;
                if(theme===undefined)delete document.documentElement.dataset.theme;
                else document.documentElement.dataset.theme=theme;
                delete window.layoutFixture;
            });
        }
    }
    console.log('PASS partial shared units, unit review, panel move, declared conflicts, recovery and unchanged export in both languages');
    console.log('PASS layout range checks, real Escape, shared X, independent left/right Y, undo, draft restore and exact SVG in both languages');
};
