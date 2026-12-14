'use strict';

// Called by the RDT_RECIPE_REGIONS_ONLY fixture after the reference folder
// has opened. Two projected atom centers coincide with different a-edges of
// a skew cell. Rotating Y by 180 degrees reverses which crossing is in front.
const slab=['Cell occlusion','1','8 0 0','0 6 0','0 3 6','Cu','2','Cartesian','4 3 3','4 6 3',''].join('\n');
module.exports={slab,async verify({assert,open,button,wait,call,click,clickText}) {
    const file='wire-depth.vasp';
    await wait('cell depth sample','!!document.querySelector(\'.local-name[title="wire-depth.vasp"]\')');
    await open(file);
    await wait('wire depth workbench','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
    await clickText('.swb [role=tab]','显示');
    await click('.swb-task-option[data-work-tool=wire]');
    for(const projection of ['orthographic','perspective']) for(const reverse of [false,true]) {
        const info=await call(async (projection,reverse)=>{
            const $=s=>document.querySelector('.swb '+s);
            const set=(node,value)=>{
                if(!node) throw Error('missing view control: '+value);
                node.value=String(value);
                if(node.value!==String(value)) throw Error('invalid view control: '+value);
                for(const type of ['input','change']) node.dispatchEvent(new Event(type,{bubbles:true}));
            };
            const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            const byText=value=>[...document.querySelectorAll('.swb select')].find(s=>s.textContent.includes(value));
            set($('.swb-cell-style input[type=color]'),'#00ff00');
            set($('.swb-cell-style input[type=number]'),4);
            set(byText('透视'),projection);
            set(byText('(001) 晶面法向'),5);
            if(reverse) {
                set(byText('Y（竖直）'),1);
                set($('.swb-custom-angle input'),180);
                [...document.querySelectorAll('.swb button')].find(b=>b.textContent.trim()==='旋转视图').click();
            }
            await settle();
            const canvas=$('canvas.swb-canvas'), ctx=canvas.getContext('2d');
            const {width:w,height:h}=canvas;
            const data=ctx.getImageData(0,0,w,h).data;
            const green=i=>data[i]<30 && data[i+1]>220 && data[i+2]<30;
            const rows=[];
            for(let y=0;y<h;y++) {
                let n=0;
                for(let x=0;x<w;x++) if(green(4*(y*w+x))) n++;
                if(n<Math.min(w,h)*.12) continue;
                if(!rows.length || rows.at(-1).last+1!==y) rows.push({y,last:y});
                rows.at(-1).last=y;
            }
            const sample=rows.slice(1,-1).map(({y,last})=>4*(Math.floor((y+last)/2)*w+Math.floor(w/2)));
            const opacity=$('.swb-cell-style input[max="100"]');
            set(opacity,0);
            await settle();
            const bare=ctx.getImageData(0,0,w,h).data;
            const read=(array,i)=>Array.from(array.slice(i,i+3));
            const colors=sample.map(i=>({wire:green(i),rgb:read(data,i),atom:read(bare,i)}));
            set(opacity,100);
            await settle();
            return {projection,reverse,w,h,rows,colors};
        },projection,reverse);
        const msg=JSON.stringify(info);
        assert.equal(info.rows.length,4,msg);
        assert.deepEqual(info.colors.map(p=>p.wire),reverse?[true,false]:[false,true],msg);
        for(const point of info.colors) {
            assert.ok(point.atom[0]>point.atom[2]+12,'crossing must cover copper: '+msg);
            if(!point.wire) assert.deepEqual(point.rgb,point.atom,'rear edge changed copper color: '+msg);
        }
    }
    await button('关闭工作台');
    await wait('wire workers released','fixture.activeWorkers===0');
    console.log('PASS: cell wire vs Cu contour, both projections, 180 degree rotation, opacity and rear-pixel invariance.');
}};
