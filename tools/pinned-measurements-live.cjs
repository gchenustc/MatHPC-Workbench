'use strict';

// Isolated renderer entry. Clipboard, frames and output stay in this page.
module.exports=async ({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        const frame={units:'angstrom',step:40,pbc:[true,true,true],cell:[[10,0,0],[0,10,0],[0,0,10]],
            atoms:[[1,2,3],[9,2,3],[9,4,3],[9,4,6]].map((position,i)=>({position,element:'C',id:101+i}))};
        const data=fixture.pins={labels:[],frame,initial:JSON.stringify(frame)};
        const clipboard=Object.getOwnPropertyDescriptor(navigator,'clipboard');
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
            writeText:async text=>{data.clip=text;}
        }});
        data.stop=mountWorkbench(host,{path:'synthetic.extxyz',sessionKey:'pin-scenario',
            source:{format:'extxyz',count:2,trajectory:true,getFrame:async index=>{
                const fresh=structuredClone(frame);
                if (!index && data.changed) fresh.atoms[0].id=501;
                if (index===1) [[0,0,0],[.1,.2,.3],[.3,.6,.9],[0,1,0]].forEach((p,i)=>fresh.atoms[i].position=p);
                return fresh;
            }},onClose(){},
            onExportAnalysis:async (kind,text)=>{data.dat={kind,text};return {path:'test.dat'};},
            onExportImage:async ({blob})=>{data.svg=await blob.text();return {path:'test.svg'};}});
        const ctx=host.querySelector('.swb-canvas').getContext('2d'),clear=ctx.clearRect,draw=ctx.fillText;
        ctx.clearRect=function(...args){data.labels=[];return clear.apply(this,args);};
        ctx.fillText=function(text,...args){
            if (/^M\d+ · /.test(text)) data.labels.push(text.split(' ')[0]);
            return draw.call(this,text,...args);
        };
        data.close=()=>{
            data.stop();
            if (clipboard) Object.defineProperty(navigator,'clipboard',clipboard);else delete navigator.clipboard;
        };
    });
    try {
        await wait('first frame','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
        const open=async()=>{await clickText('.swb [role=tab]','显示');await click('[data-work-tool=measure]');};
        await open();
        const action=(pin,n)=>click((n?'[data-measurement="'+n+'"] ':'')+'[data-pin="'+pin+'"]');
        const shown=async(...numbers)=>{
            const labels=await call(async()=>{
                await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
                return fixture.pins.labels;
            });
            assert.deepEqual(labels,numbers.map(n=>'M'+n));
        };
        const state=()=>cdp.eval('document.querySelector("[data-measurement]").dataset.state');
        const measure=async (method,...ids)=>{
            await set('测量方式',ids.length);
            await set('测量坐标',method);
            assert.ok(await cdp.eval('document.querySelector("[data-pin=add]").disabled'));
            for(const i of ids){await set('测量原子序号',i);await button('加入测量');}
            const before=await cdp.eval('document.querySelector(".swb-measure-overlay").textContent');
            await action('add');
            assert.equal(await cdp.eval('document.querySelector(".swb-measure-overlay").textContent'),before);
            assert.equal(await cdp.eval(field('原子序号（从 1 开始）')+'.value'),String(ids.at(-1)));
        };
        await measure('direct',1,2);await measure('mic',1,2);
        await measure('direct',1,2,3);await measure('direct',1,2,3,4);
        await button('清除点');await shown(1,2,3,4);
        await action('toggle',1);await shown(2,3,4);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        assert.equal(await cdp.eval('document.querySelector("[data-pin=add]").textContent'),'Pin measurement');
        assert.equal(await cdp.eval('document.querySelector("[data-pin=toggle]").textContent'),'Show');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await shown(2,3,4);
        await action('copy',2);
        const parse=text=>{
            const [header,...rows]=text.trim().split('\n').map(row=>row.split('\t'));
            return rows.map(row=>Object.fromEntries(header.map((k,i)=>[k,row[i]])));
        };
        const one=parse(await cdp.eval('fixture.pins.clip'));
        assert.equal(one.length,1);assert.equal(one[0].method,'MIC');assert.equal(one[0].value,'2');
        assert.deepEqual(JSON.parse(one[0].effective_shifts),[[0,0,0],[-1,0,0]]);
        await action('copy-all');await action('export');
        const data=await cdp.eval('fixture.pins.dat');
        assert.equal(data.kind,'pinned-measurements');assert.equal(data.text,await cdp.eval('fixture.pins.clip'));
        const rows=parse(data.text);
        assert.deepEqual(rows.map(r=>r.kind),['distance','distance','angle','dihedral']);
        assert.deepEqual(rows.map(r=>r.unit),['Å','Å','°','°']);
        assert.equal(rows[0].value,'8');assert.equal(rows[0].step,'40');assert.equal(rows[0].frame,'1');
        assert.deepEqual(JSON.parse(rows[3].atom_ids),[101,102,103,104]);
        await action('toggle',1);await action('remove',3);await shown(1,2,4);
        await atomTableTab();await shown(1,2,4);
        assert.ok(await cdp.eval('document.querySelector(".swb-measure-overlay").hidden'));
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=image]');
        await set('图片格式','svg');await button('保存图片');
        await wait('SVG in memory','fixture.pins.svg?.includes("<svg")');
        assert.doesNotMatch(await cdp.eval('fixture.pins.svg'),/M[124] · /);
        await open();
        const go=async (direction,expected)=>{
            await button(direction);
            await wait('pin '+expected,'document.querySelector("[data-measurement]").dataset.state==="'+expected+'"');
            assert.equal(await state(),expected);
        };
        await go('下一帧','elsewhere');await shown();
        await cdp.eval('fixture.pins.changed=true');await go('上一帧','changed');await shown();
        await go('下一帧','elsewhere');await cdp.eval('fixture.pins.changed=false');
        await go('上一帧','visible');await shown(1,2,4);
        await go('下一帧','elsewhere');
        for(const method of ['direct','mic']) {
            await set('测量方式',4);await set('测量坐标',method);
            for(const i of [1,2,3,4]) {await set('测量原子序号',i);await button('加入测量');}
            const output=await cdp.eval('document.querySelector(".swb-measure-overlay").textContent');
            assert.match(output,/未定义.*共线/);assert.doesNotMatch(output,/°/);
            assert.ok(await cdp.eval('document.querySelector("[data-pin=add]").disabled'));
        }
        await action('export');
        assert.deepEqual(parse(await cdp.eval('fixture.pins.dat.text')).map(r=>r.pin),['1','2','4']);
        assert.ok(await cdp.eval('fixture.pins.initial===JSON.stringify(fixture.pins.frame)'));
        assert.deepEqual(cdp.errors,[]);
        console.log('PASS measurement pins: direct/MIC, angles, toggles, removal, copy/DAT, live labels, SVG isolation, frame and site drift');
    } finally {await cdp.eval('fixture.pins.close();delete fixture.pins;true');}
};
