'use strict';
// Synthetic, hand-checkable fixture: three inert points, one varying contact.
// The real workbench is mounted; no remote server or simulation is involved.
module.exports=async function({cdp,wait,assert,click,set,button}) {
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await cdp.eval(`(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const at=(step,time,d)=>({units:'angstrom',step,time,explicitIds:true,pbc:[false,false,false],
            atoms:[0,d,6].map((x,i)=>({id:i+1,element:'He',position:[x,0,0]}))});
        const frames=[3,3,1,1,3,3].map((d,i)=>at(2*i,i*0.5,d));
        const other=[0,1,2,4].map((i,k)=>at(i,[100.1,100.2,100.3,100.5][k],7+i));
        const fixture=window.evt={exports:[],frames:[0,0],clocks:[0,0]};
        const page=(side,rows)=>(start,size)=>{
            fixture.clocks[side]++;
            if (fixture.hold===side) return new Promise(resolve=>{
                fixture.release=()=>resolve(rows.slice(start,start+size).map(({step,time})=>({step,time})));
            });
            return rows.slice(start,start+size).map(({step,time})=>({step,time}));
        };
        fixture.close=mountWorkbench(host,{path:'inert.xyz',offline:true,sessionKey:'inert',
            source:{format:'xyz',trajectory:true,count:frames.length,getFrame:i=>{fixture.frames[0]++;return frames[i];},
                readClocks:page(0,frames),watchIndex(fn){fixture.index=props=>fn({count:frames.length,warnings:[],...props});},
                async openComparison(path,signal,notify) {
                    let info={format:'xyz',count:other.length,indexing:false};
                    fixture.indexB=changes=>notify(info={...info,...changes});
                    notify(info);return {info:()=>info,frame:i=>{fixture.frames[1]++;return other[i];},readClocks:page(1,other)};
                }},
            onExportAnalysis:(name,data)=>{fixture.exports.push([name,data]);},onClose:()=>{}});
    })()`);
    await wait('first frame available','document.querySelector(".swb-frame-label")?.textContent.includes("1 / 6")');
    const open=async id=>cdp.eval(`(()=>{
        const node=document.querySelector('[data-rs=${id}]');
        for(let parent=node;parent;parent=parent.parentElement) {
            if(parent.matches('details')) parent.open=true;
            if(parent.getAttribute('role')==='tabpanel') document.getElementById(parent.getAttribute('aria-labelledby'))?.click();
        }
    })()`);
    const change=(id,value)=>cdp.eval(`(()=>{
        const e=document.querySelector('[data-rs=${id}]');e.value=${JSON.stringify(String(value))};
        for (const type of ['input','change']) e.dispatchEvent(new Event(type,{bubbles:true}));
    })()`);
    await open('event-kind');
    await change('event-kind','clusters');await change('event-ids','1 2 3');await change('event-cutoff',1.5);
    await button('分析轨迹');
    await wait('cluster enters and exits','document.querySelector("[data-rs=event-pick]").options.length===2');
    await change('event-pick',1);
    await wait('click a timeline entry to seek to frame 5','document.querySelector(".swb-frame-label").textContent.includes("5 / 6")');
    await click('[data-rs=event-frame-4]');
    await wait('inspect frame preceding the event','document.querySelector(".swb-frame-label").textContent.includes("4 / 6")');
    await change('event-kind','jump');await change('event-ids','1 2');await change('event-jump',1.5);
    await button('分析轨迹');
    await wait('positive and negative jumps','document.querySelector("[data-rs=event-pick]").textContent.includes("距离增大")');
    await button('导出事件和曲线 DAT');
    assert.match(await cdp.eval('evt.exports.at(-1)[1]'),/Distance decreased/);
    await change('event-kind','coordination');await change('event-ids','1');
    await button('分析轨迹');
    await wait('zero to one neighbor','document.querySelector("[data-rs=event-pick]").textContent.includes("0 → 1")');
    await open('comparison-link');await button('打开结构对比');
    await set('B 来源','remote');await set('对比路径','other.xyz');
    await change('comparison-link','physical');await change('clock-b','step');await change('clock-dtB',0.5);
    await set('A 帧序号',4);
    await cdp.eval('evt.frames.fill(0)');
    await button('载入对比');
    await wait('unmatched A cannot borrow a nearest frame','document.querySelector(".swb-compare .swb-measure").textContent.includes("无同一采样时刻")');
    assert.equal(await cdp.eval('document.querySelector(".swb-compare-stage").hidden'),true);
    assert.equal(await cdp.eval('document.querySelector("[data-rs=clock-pick]").options.length'),5);
    assert.deepEqual(await cdp.eval('[evt.clocks,evt.frames]'),[[1,1],[0,0]]);
    await change('clock-pick',3);
    await wait('pair 2 fs despite different steps','document.querySelector(".swb-compare-match").textContent.includes("A 帧 5 · 步号 8 · 2 fs") && !document.querySelector(".swb-compare-stage").hidden');
    assert.match(await cdp.eval('document.querySelector(".swb-compare-match").textContent'),/B 帧 4 · 步号 4 · 2 fs/);
    await click('[data-rs=clock-dat]');
    assert.match(await cdp.eval('evt.exports.at(-1)[1]'),/unmatched/);
    assert.deepEqual(await cdp.eval('[evt.clocks,evt.frames]'),[[1,1],[1,1]]);
    await change('clock-dtB','');
    assert.equal(await cdp.eval('document.querySelector(".swb-compare-stage").hidden'),true);
    // Decimal elapsed clocks: A uses 2 raw steps per frame and B has
    // a shifted timestamp origin. Frame 5 must pick B4, not a raw-step
    // neighbor. Confirm the selected coordinate via the displacement export.
    await change('clock-a','step');await change('clock-dtA',.05);
    await change('clock-b','source');await change('clock-zero','elapsed');
    // Once a comparison has been loaded, changing frame A starts a new
    // alignment. Await the real result before checking manual resubmission.
    await set('A 帧序号',1);
    await wait('clock change and frame A trigger alignment',
        'document.querySelector("[data-rs=clock-pick]").options.length===5 && !document.querySelector(".swb-compare-stage").hidden && !document.querySelector(".swb-compare button[type=submit]").disabled');
    await button('载入对比');
    await wait('round-trip decimal timestamps align after a shifted origin',
        'document.querySelector("[data-rs=clock-pick]").options.length===5 && !document.querySelector(".swb-compare-stage").hidden');
    await change('clock-pick',3);
    await wait('fourth shared instant maps A5 to B4',
        'document.querySelector(".swb-compare-match").textContent.includes("B 帧 4 · 步号 4") && !document.querySelector(".swb-compare-stage").hidden');
    await click('[data-rs=clock-dat]');
    const rows=(await cdp.eval('evt.exports.at(-1)[1]')).trim().split('\n').slice(2).map(line=>line.split('\t'));
    assert.deepEqual(rows.map(row=>[row[1],row[5]]),[['1','1'],['2','2'],['3','3'],['4',''],['5','4'],['6','']]);
    await button('导出位移表 DAT');
    const atom=(await cdp.eval('evt.exports.at(-1)[1]')).trim().split('\n').find(line=>line.startsWith('2\t2\t'));
    assert.equal(Number(atom.split('\t')[5]),8); // B4: x=11; A5: x=3
    // A complete external B must never hide an incomplete primary trajectory.
    await cdp.eval('evt.index({indexError:"synthetic interrupted A"})');
    assert.equal(await cdp.eval('document.querySelector(".swb-compare-stage").hidden'),true);
    assert.equal(await cdp.eval('document.querySelector("[data-rs=clock-pick]").options.length'),0);
    await button('载入对比');
    await wait('physical alignment finished','!document.querySelector(".swb-compare button[type=submit]").disabled');
    const blocked=await cdp.eval('document.querySelector(".swb-compare .swb-measure").textContent');
    assert.match(blocked,/A 索引不完整/);
    assert.equal(await cdp.eval('document.querySelector(".swb-compare-stage").hidden'),true);
    assert.equal(await cdp.eval('document.querySelector("[data-rs=clock-pick]").options.length'),0);
    await cdp.eval('evt.index({})');
    await button('载入对比');
    await wait('A recovery with the same count','!document.querySelector(".swb-compare-stage").hidden');
    await cdp.eval('evt.indexB({indexError:"synthetic interrupted B"})');
    assert.equal(await cdp.eval('document.querySelector("[data-rs=clock-pick]").options.length'),0);
    await button('载入对比');
    await wait('B index rejected','document.querySelector(".swb-compare .swb-measure").textContent.includes("B 索引不完整")');
    await cdp.eval('evt.hold=1;evt.indexB({indexError:undefined})');
    await button('载入对比');
    await wait('pending B page','!!evt.release');
    await click('[data-rs=clock-stop]');
    await wait('cancelled without waiting for a clock page','document.querySelector(".swb-compare .swb-measure").textContent.includes("已取消对齐")');
    await cdp.eval('evt.hold=null;evt.clocks.fill(0)');
    await button('载入对比');
    await wait('fresh alignment after cancellation','!document.querySelector(".swb-compare-stage").hidden');
    await cdp.eval('evt.release()');
    assert.deepEqual(await cdp.eval('evt.clocks'),[1,1]);
    assert.equal(await cdp.eval('document.querySelector("[data-rs=clock-pick]").options.length'),5);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('physical mode relocalized','document.querySelector("[data-rs=comparison-link]").textContent.includes("Exact physical time")');
    await wait('geometry warning relocalized','document.querySelector("[data-rs=event-limit]").textContent.includes("Sampled geometry only")');
    await cdp.eval('evt.close()');
    console.log('PASS: hand fixture, trajectory events and strict physical time in the live workbench');
};
