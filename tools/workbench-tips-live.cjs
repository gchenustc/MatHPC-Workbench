'use strict';
// RDT_PHASE3_ONLY=1 RDT_WORKBENCH_TIPS_ONLY=1: synthetic structures only.
module.exports=async function tips({assert,cdp,wait,click,open,f}){
    const start=f.calls.length;
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const tip='.swb-context-help[role=tooltip]:not([hidden])';
    const visible=s=>'!!document.querySelector('+JSON.stringify(s)+')?.offsetWidth';
    const see=s=>wait(s,visible(s));
    const mouse=(x,y)=>cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    async function hover(s,needle){
        await see(s);
        const point=await call(async sel=>{
            const n=document.querySelector(sel);
            n.scrollIntoView({block:'center',behavior:'instant'});
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const r=n.getBoundingClientRect();
            return {x:r.left+r.width/2,y:r.top+r.height/2};
        },s);
        await mouse(point.x,point.y);
        await see(tip);
        const value=await call((a,b)=>({aria:document.querySelector(a)?.getAttribute('aria-describedby'),
            id:document.querySelector(b)?.id,text:document.querySelector(b)?.textContent}),s,tip);
        assert.ok(value.aria?.split(' ').includes(value.id),'tooltip attached to visible title '+s);
        assert.match(value.text,needle);
        await mouse(1,1);await wait('tooltip closes on pointer leave','!'+visible(tip));
    }
    const tab=id=>click('.swb [role=tab]:nth-child('+id+')');
    await open('reference');
    await see('.local-name[title="SrTiO3.vasp"]');
    await open('SrTiO3.vasp');
    await see('.swb-canvas');
    await tab(1);
    await click('.swb [data-work-tool=periodic]');
    await hover('.swb-periodic-section h4',/0/);
    await tab(5);
    await click('.swb [data-work-tool=movie]');
    await hover('.swb [data-work-panel=movie] > summary',/WebM/);
    await tab(4);
    await click('.swb-analysis-navigation [data-section=structure]');
    const xrd='.swb-analysis-links [data-work-tool=powder-xrd]';
    await hover(xrd,/XRD|\u884D\u5C04/);
    await click(xrd);
    await hover('.swb .swb-analysis-bar > strong',/POSCAR|CIF|XRD|\u884D\u5C04/);
    assert.ok(await cdp.eval(visible('.swb-powder-xrd [data-action=simulate-xrd]')));
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    assert.equal(f.calls.slice(start).some(x=>x.args?.server),false);
    console.log('PASS workbench title tooltips: Display, Export, Analysis index and selected panel; original controls remain available.');
};
