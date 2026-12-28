'use strict';
function lattice(i) {
    const atoms=[];
    for(const x of [-1,0,1])for(const y of [-1,0,1])for(const z of [-1,0,1]){
        const t=i?Math.sin(i*.6+x+y+z)*.14:0;
        const p=[x,y,z].map(k=>k*3+5+t);
        atoms.push('Si '+p.join(' '));
        for(let j=0;j<3;j++)if(p[j]<7)atoms.push('O '+p.map((v,k)=>v+(k===j?1.5:0)).join(' '));
    }
    return [atoms.length,'Lattice="10 0 0 0 10 0 0 0 10" Properties=species:S:1:pos:R:3 pbc="T T T" step='+i*10,...atoms,''].join('\n');
}
module.exports=async ctx=>{
    const {assert,click,open,wait,screenshot,button,clickText,demo,fs,path,exec,settle,lang,seen,cdp}=ctx;
    const fname='framework.xyz';
    await fs.writeFile(path.join(demo,fname),Array.from({length:16},(_,k)=>lattice(k)).join(''));
    await click('#localFolder');await seen('.local-name[title="framework.xyz"]');await open(fname);
    await seen('.swb-canvas');await settle();
    const tool=k=>click('.swb [data-work-tool="'+k+'"]');
    const selector=k=>'.swb [data-ink="'+k+'"]';
    const set=(k,v)=>exec((s,v)=>{
        const n=document.querySelector(s);
        if(!n||n.disabled)throw Error(s);
        if(typeof v==='boolean')n.checked=v;else n.value=String(v);
        n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));
    },selector(k),v);
    const tap=k=>click(selector(k));
    const pick=async(u,v)=>{
        await settle();
        const p=await exec(()=>document.querySelector('.swb-canvas').getBoundingClientRect().toJSON());
        const pos={x:p.left+p.width*u,y:p.top+p.height*v,button:'left',clickCount:1};
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,...pos});
        await settle();
    };
    const marks=()=>exec(()=>document.querySelectorAll('[data-ink=items] button').length);
    const description=()=>exec(()=>document.querySelector('[data-ink=cut-status]').textContent);
    const shot=async name=>{await settle();await screenshot(name,'.swb',true);};
    try{
        await tool('section');await set('enabled',true);await set('side','slab');await set('width',1.2);
        assert.match(await description(),/21 \/ 81/);
        await set('offset',.625);assert.match(await description(),/9 \/ 81/);
        await button('撤销');assert.match(await description(),/21 \/ 81/);
        await set('basis','normal');assert.match(await description(),/21 \/ 81/);
        await set('v2',0);assert.match(await description(),/不能同时/);
        await set('v2',1);await set('basis','hkl');await shot('slice-zh');
        await set('guide',false);await tool('annotations');await settle();
// The fixture's central silicon is slightly off-centre after auto-fit.
// Locate its warm beige pixels within the middle cell of the 3×3 Si grid.
const centre=await exec(()=>{
 const c=document.querySelector('.swb-canvas'),w=c.width,h=c.height;
 const pixels=c.getContext('2d').getImageData(0,0,w,h).data;
 let sx=0,sy=0,n=0;
 for(let y=Math.floor(.36*h);y<.51*h;y++)for(let x=Math.floor(.47*w);x<.57*w;x++){
  const j=(y*w+x)*4;
  if(pixels[j]>pixels[j+1]+9&&pixels[j+1]>pixels[j+2]+7&&pixels[j+2]>75){sx+=x;sy+=y;n++;}
 }
 if(n<50)throw Error('Centre Si atom not visible');
 return [sx/n/w,sy/n/h];
});
const add=async(kind,label,points,opts={})=>{
            const n=await marks();
            await set('kind',kind);await set('label',label);
            for(const [key,value] of Object.entries(opts))await set(key,value);
            await tap('start');
            for(const a of points)await pick(...a);
            assert.equal(await marks(),n+1,kind);
        };
        const atomLabel='Si #'+(lattice(0).split('\n').slice(2).indexOf('Si 5 5 5')+1);
await add('text',atomLabel,[centre],{binding:'atom',dy:-30});
        await add('arrow','',[[.22,.29],[.414,.415]],{binding:'screen',dy:0});
        await add('dash','',[[.2,.34],[.39,.47]]);
        await add('angle','',[[.38,.79],[.49,.79],[.49,.68]]);
        await add('scale','',[[.78,.87]],{length:2});
        await add('lens','2.5×',[[.5,.5],[.79,.27]],{zoom:2.5});
        await button('撤销');assert.equal(await marks(),5);
        await button('重做');assert.equal(await marks(),6);
        await tap('start');await pick(.5,.5);await tap('cancel');
        assert.equal(await marks(),6);
        await shot('annotation-zh');
        await clickText('.swb [role=tab]','导出');await tool('image');
        await exec(()=>{const n=document.querySelector('.swb [data-work-panel=image] select');n.value='svg';n.dispatchEvent(new Event('change',{bubbles:true}));});
        await button('保存图片');await wait('SVG file','window.fixture.saves.at(-1)?.name?.endsWith(".svg")');
        const svg=await exec(()=>window.fixture.saves.at(-1).text);
        assert.ok(svg.includes(atomLabel));assert.match(svg,/clipPath/);assert.match(svg,/2 Å/);assert.match(svg,/90°/);
        assert.doesNotMatch(svg,/data:image|NaN|<image/);
        await clickText('.swb [role=tab]','显示');await tool('annotations');
        await click('[data-ink=items] button');await set('label','Si');await tap('apply');
        assert.match(await exec(()=>document.querySelector('[data-ink=items] button').textContent),/Si ·/);
        await tap('remove');assert.equal(await marks(),5);
        await tool('section');await tap('reset');await set('enabled',true);await tap('camera');
        assert.equal(await exec(()=>document.querySelector('[data-ink=basis]').value),'normal');
        await lang('en');await shot('slice-en');
        await tool('annotations');await shot('annotation-en');
        await clickText('.swb [role=tab]','Export');await tool('image');await click('.swb [data-rs=board-structure]');
        await wait('current structure as panel','document.querySelector(".sc-board img")?.naturalWidth>0 && !document.querySelector("[data-rs=board-export]").disabled');
        await ctx.press('board-add');await ctx.press('board-prev');
        await ctx.field('board-title','Framework · A');await ctx.field('board-layout','2x1');
        await wait('board updated','document.querySelector(".sc-board img")?.naturalHeight>1400');
        await ctx.fit('.sc-board');await screenshot('layout-en','.sc-board',true);
        assert.doesNotMatch(await exec(()=>document.querySelector('.sc-board').innerText),/[\u4e00-\u9fff]/);
        await ctx.press('close','.sc-board');await ctx.no('.sc-board');await clickText('.swb [role=tab]','Display');await tool('annotations');
        assert.doesNotMatch(await exec(()=>document.querySelector('[data-work-panel=annotations]').innerText),/[\u4e00-\u9fff]/);
        await tool('section');await settle();
        assert.doesNotMatch(await exec(()=>document.querySelector('[data-work-panel=section]').innerText),/[\u4e00-\u9fff]/);
        if(process.env.RDT_FLOWS_ONLY==='movie')await require('./movie-live.cjs')(ctx);
    }catch(e){
        console.error(await exec(()=>document.querySelector('.swb .swb-task-panel.is-current-task:not([hidden])')?.innerText.slice(-520)),
            await exec(()=>[document.querySelector('[data-ink=instruction]')?.innerText,document.querySelector('.swb-status')?.innerText]));
        throw e;
    }
    console.log('PASS live Miller and custom cuts, undo/redo, atom and screen anchors, all six annotations, SVG and bilingual UI');
};
