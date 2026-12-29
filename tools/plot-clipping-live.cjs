'use strict';

module.exports=async function clipReviewLive({exec,assert,lang,wait,no,field,press,cdp}){
    const root='.rs-studio',review='.rs-clip-review';
    const set=(k,v)=>field(k,v,root),tap=k=>press(k,root),fit=k=>press(k,review);
    const read=(k,p='value')=>exec((k,p)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')?.[p],k,p);
    const updated=()=>wait('clipping control','!!document.querySelector(".rs-studio [data-rs=clip-review]:enabled")');
    for(const language of ['zh-CN','en']){
        const en=language==='en';await lang(language);
        await exec(async()=>{
            const {showFigureStudio}=await import('/structure/figure-studio.mjs');
            showFigureStudio(document,{title:'Scope',curves:[
                {label:'Energy (eV)',legendLabel:'E',x:[0,1,2,3,4],y:[0,2,3,4,5],
                    errors:{stride:2,y:{kind:'asymmetric',minus:[0,0,0,0,0],plus:[0,200,1,0,0]}}},
                {label:'T (K)',yAxis:'right',x:[1,2,3],y:[25,110,300]}]},
                async()=>{},document.body,{xmin:1,xmax:3,xstep:1,ymin:1,ymax:3.5,ystep:.5,rmin:30,rmax:250,rReverse:true});
        });
        await updated();
        assert.match(await read('clip-review','textContent'),en?/5 points outside.*1 clipped/:/图外 5 点.*1 组/);
        await tap('clip-review');
        const rows=await exec(()=>[...document.querySelectorAll('.rs-clip-review tbody tr')].map(r=>[...r.cells].map(c=>c.textContent)));
        assert.equal(rows.length,2);assert.match(rows[0][0],/Energy \(eV\).*E/);
        assert.deepEqual(rows[0].slice(1),['3 / 5','1',en?'X / Left Y':'X / 左 Y']);
        assert.deepEqual(rows[1].slice(1),['2 / 3','0',en?'Right Y':'右 Y']);
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await no(review);assert.equal(await read('rmax'),'250');
        await tap('clip-review');await fit('fit-r');await no(review);
        assert.equal(await read('rmax'),'');assert.equal(await read('rmin'),'');assert.equal(await read('rReverse','checked'),true);
        assert.equal(await read('xstep'),'1');assert.equal(await read('ystep'),'0.5');assert.equal(await read('ymax'),'3.5');
        assert.match(await read('clip-review','textContent'),en?/3 points outside/:/图外 3 点/);
        await tap('plot-undo');assert.equal(await read('rmin'),'30');
        await tap('plot-redo');assert.equal(await read('rmin'),'');
        await tap('clip-review');await fit('fit-clipped');await no(review);
        assert.equal(await read('xstep'),'');assert.equal(await read('ystep'),'');
        assert.equal(await read('clip-review','textContent'),undefined);
        await set('xmin',7);
        await wait('outside X','!!document.querySelector(".rs-studio [data-rs=fit-outside]")');
        assert.match(await read('fit-outside','textContent'),/X/);
        assert.equal(await read('save-figure','disabled'),true);
        await tap('fit-outside');assert.equal(await read('xmin'),'');
        assert.equal(await read('save-figure','disabled'),false);
        await set('xmax','2');await updated();await tap('clip-review');
        assert.equal(await exec(()=>document.querySelectorAll('.rs-clip-review thead th').length),3);
        await fit('fit-x');await no(review);
        await tap('close');await no(root);
    }
    await lang('zh-CN');
    console.log('PASS clipping review, right-axis fitting, undo, full-range recovery, hidden stride, bilingual and nested Escape');
};
