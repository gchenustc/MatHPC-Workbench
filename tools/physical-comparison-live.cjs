'use strict';
// RDT_PHYSICAL_COMPARISON_ONLY=1. Use the normal structure UI, both parsing
// workers, fixture RPC and DAT export. Count real requests without mocking replies.
module.exports=async({cdp,f,wait,nav,assert,click,button,clickText,set,field,listing,saves,sid,eventTrajectory,noCellPath})=>{
    const a=Array.from({length:513},(_,i)=>
        '1\nProperties=species:S:1:pos:R:3 step='+i+' time_fs='+i/4+'\nHe '+i+' 0 0\n').join('');
    const b=offset=>Array.from({length:257},(_,i)=>
        '1\ni = '+(100+i)+', time = '+(i/2+offset)+', E = -1\nHe '+(2*i+1)+' 0 0\n').join('');
    f.files.set(eventTrajectory,a);
    f.files.set(noCellPath,b(0));
    await wait('home','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();
    await cdp.eval('openStructure('+JSON.stringify(sid)+','+JSON.stringify(eventTrajectory)+',"extxyz")');
    await wait('A indexed','document.querySelector(".swb-frame-label")?.textContent.includes("/ 513 帧")');
    if(!await cdp.eval('document.querySelector("details.swb-compare").open'))await clickText('.swb summary','结构与轨迹对比');
    await button('打开结构对比');
    await set('B 来源','remote');await set('对比路径',noCellPath);
    await set('帧联动','physical');await set('A 帧序号',512);
    await cdp.eval(field('按顺序配对')+'.click()');
    const status='document.querySelector(".swb-compare-dialog .swb-measure").textContent';
    const match='document.querySelector(".swb-compare-match").textContent';
    const pick='document.querySelector("[data-rs=clock-pick]")';
    const result='!document.querySelector(".swb-compare-stage").hidden';
    const counters=()=>cdp.eval('[traceClock.pages,traceClock.frames]');
    const reset=()=>cdp.eval('traceClock.pages=[];traceClock.frames=[]');
    const pagesA=[[0,256],[256,256],[512,1]],pagesB=[[0,256],[256,1]];
    await cdp.eval('(()=>{const original=Worker.prototype.postMessage; window.traceClock={original,pages:[],frames:[]};'+
        'Worker.prototype.postMessage=function(msg,...args){if(msg.action==="clockRange")traceClock.pages.push([msg.start,msg.length]);'+
        'if(msg.action==="frame")traceClock.frames.push(msg.index);return original.call(this,msg,...args);};})()');
    try {
        await button('载入对比');
        await wait('a missing sample is not approximated',status+'.includes("无同一采样时刻")');
        assert.deepEqual(await counters(),[[...pagesA,...pagesB],[]]);
        assert.equal(await cdp.eval(pick+'.options.length'),258);
        await reset();
        await set('共同采样时刻',256);
        await wait('last matched pair',match+'.includes("B 帧 257 · 步号 356 · 128 fs") && '+result);
        assert.deepEqual(await counters(),[[],[512,256]]);
        const before=(await saves()).length;
        await click('[data-rs=clock-dat]');
        await wait('time DAT saved','window.fixture.saves.length==='+String(before+1));
        const {name,text}=(await saves()).at(-1);
        assert.match(name,/-trajectory-alignment\.dat$/);
        const [heading,,...rows]=text.trim().split('\n');
        assert.match(heading,/A: ExtXYZ; B: CP2K/);
        assert.equal(rows.length,513);
        assert.equal(rows.filter(r=>r.endsWith('\tmatched')).length,257);
        assert.equal(rows.at(-1),'A\t513\t512\t128\t128\t257\t356\t128\t128\tmatched');
        // Keep the same path and frame count but replace the whole time grid.
        f.files.set(noCellPath,b(.25));
        await reset();await button('重读 B');
        await wait('replacement clock, no cached hit',status+'.includes("无同一采样时刻")');
        assert.deepEqual(await counters(),[[...pagesA,...pagesB],[]]);
        assert.equal(await cdp.eval(pick+'.options.length'),257);
        await set('A 帧序号',512);
        await wait('new time grid picks B256',match+'.includes("B 帧 256 · 步号 355 · 127.75 fs") && '+result);
        await set('B 来源','current');await reset();
        await button('载入对比');
        await wait('identical sources share a single timeline and coordinate',match+'.includes("B 帧 512 · 步号 511 · 127.75 fs") && '+result);
        assert.deepEqual(await counters(),[pagesA,[511]]);
        assert.equal(await cdp.eval(pick+'.options.length'),514);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English clocks','document.querySelector("[data-rs=clock-dat]").textContent==="Export time pairs DAT"');
    } finally {
        await cdp.eval('Worker.prototype.postMessage=traceClock.original;delete window.traceClock');
    }
    console.log('Physical time · 513 × 257 samples, five bounded clock pages, exact DAT, reload and same-source reuse passed');
};
