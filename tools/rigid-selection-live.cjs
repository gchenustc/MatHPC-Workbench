'use strict';

// RDT_RIGID_SELECTION_ONLY=1 node tools/test_structure_live.js <Edge>
// A real workbench in the isolated test browser. Inputs and POSCAR output
// remain in memory; neither an OS file chooser nor a server is needed.
module.exports=async function rigidSelection({cdp,wait,nav,assert,button,click,clickText,set,atomTableTab}) {
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const original=[[3,2,1],[1,3,1],[2,2,1],[3,3,2],[3,3.1,1],[2,2,3]];
    const cell=[[8,0,0],[3,7,0],[1,2,9]];
    const translated=[[6,10,1],[4,11,1],...original.slice(2,5),[5,10,3]];
    const rotated=[[2,3,1],[2,1,2],...original.slice(2,5),[4,2,1]];
    await call(async(positions,cell)=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');
        document.querySelector('#app').replaceChildren(host);
        const frame={units:'angstrom',cell,pbc:[true,true,true],pbcKnown:[true,true,true],
            atoms:positions.map((position,i)=>({position,id:101+i*7,element:'C',
                movable:i===0 ? [true,false,true] : Array(3).fill(i!==1)}))};
        const state=fixture.rigid={frame,initial:JSON.stringify(frame),exports:[]};
        state.close=mountWorkbench(host,{path:'synthetic.vasp',sessionKey:'rigid-reference',offline:true,onClose(){},
            source:{format:'poscar',count:1,getFrame:async()=>frame},
            onExport:async payload=>{state.exports.push(payload);return {path:'memory.vasp'};}});
    },original,cell);
    const panel='.swb-rigid', review='.swb-edit-review';
    const control=k=>panel+' [name=rigid'+k+']';
    const setValue=(key,value)=>call((selector,v)=>{
        const n=document.querySelector(selector);
        if(!n?.offsetWidth||n.matches(':disabled'))throw Error('unavailable '+selector);
        n.value=String(v);
        if(n.value!==String(v))throw Error('invalid '+selector+' value '+v);
        for(const type of ['input','change'])n.dispatchEvent(new Event(type,{bubbles:true}));
    },control(key),value);
    const choose=async(indices=[0,1,5])=>{
        await atomTableTab();
        if(await cdp.eval('!!document.querySelector("[data-atom-check]:checked")'))await button('全不选');
        for(const i of indices) {
            const s='[data-atom-check="'+i+'"]';
            if(!await call(s=>document.querySelector(s).checked,s))await click(s);
        }
        assert.deepEqual(await call(()=>Array.from(document.querySelectorAll('[data-atom-check]:checked'),n=>+n.dataset.atomCheck)),indices);
        await clickText('.swb [role=tab]','编辑');await click('[data-work-tool=rigid]');
        await wait('rigid panel visible','!!document.querySelector(".swb-rigid")?.offsetWidth');
    };
    const preview=async(expectedIds=[101,108,136])=>{
        await click('[data-action=rigid-preview]');
        await wait('preview available','!!document.querySelector(".swb-edit-review:not([hidden])")');
        const text=await cdp.eval('document.querySelector(".swb-rigid-report").innerText');
        for(const id of expectedIds)assert.ok(text.includes(String(id)),text);
    };
    const canApply=()=>call(()=>!!document.querySelector('.swb-edit-review:not([hidden]) .swb-primary:enabled'));
    const plane=async(afterRotation,reverse)=>{
        await clickText('.swb [role=tab]','显示');await click('[data-work-tool=measure]');
        await set('测量方式',5);await set('测量坐标','direct');
        for(const i of (reverse ? [3,2,1,6] : [3,1,2,6])) {
            await set('测量原子序号',i);await button('加入测量');
        }
        const info=await call(()=>({
            text:document.querySelector('.swb-measure-overlay:not([hidden])').textContent,
            vectors:Array.from(document.querySelectorAll('[data-local-plane=details] > div'),row=>
                row.textContent.match(/\[([^\]]+)\]/)[1].split(',').map(Number))
        }));
        assert.match(info.text,reverse ? /h = -2(?:\.0+)? Å/ : /h = \+2(?:\.0+)? Å/);
        const sign=reverse ? -1 : 1;
        const vectors=[afterRotation ? [sign,0,0] : [0,0,sign],[2,2,1]];
        assert.equal(info.vectors.length,2);
        for(const i of [0,1])for(const j of [0,1,2])
            assert.ok(Math.abs(info.vectors[i][j]-vectors[i][j])<1e-5,JSON.stringify(info));
        await button('清除点');await set('测量方式',0);
    };
    const apply=async()=>{
        assert.equal(await canApply(),true);
        await clickText(review+' button','应用修改');
        assert.equal(await cdp.eval('document.querySelector(".swb-edit-review").hidden'),true);
    };
    const checkExport=async expected=>{
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=frame]');
        await set('格式','poscar','.swb-export');
        const count=await cdp.eval('fixture.rigid.exports.length');
        await clickText('.swb-export button','导出');
        if(await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden'))await button('接受警告并导出');
        await wait('in-memory POSCAR','fixture.rigid.exports.length==='+String(count+1));
        const {destination,format,text}=await cdp.eval('fixture.rigid.exports.at(-1)');
        assert.equal(destination,'local');assert.equal(format,'poscar');
        // Independently reconstruct Cartesian coordinates from row-cell Direct values.
        const lines=text.trim().split(/\r?\n/).map(s=>s.trim());
        const numbers=s=>s.split(/\s+/).map(Number);
        assert.equal(Number(lines[1]),1);assert.deepEqual(lines.slice(2,5).map(numbers),cell);
        assert.deepEqual(lines.slice(5,9),['C','6','Selective dynamics','Direct']);
        assert.equal(lines.length,15);
        for(const [i,line] of lines.slice(9).entries()) {
            const words=line.split(/\s+/),frac=words.slice(0,3).map(Number);
            assert.equal(words.slice(3).join(''),i===0?'TFT':i===1?'FFF':'TTT');
            for(const j of [0,1,2]) {
                const x=frac.reduce((sum,n,k)=>sum+n*cell[k][j],0);
                assert.ok(Math.abs(x-expected[i][j])<1e-5,'atom '+(i+1)+' axis '+j+': got '+x+' in '+text);
            }
        }
        assert.ok(await cdp.eval('JSON.stringify(fixture.rigid.frame)===fixture.rigid.initial'));
    };
    try {
        await wait('six atoms','document.querySelector(".swb-frame-label")?.textContent.includes("6 个原子")');
        await plane(false,false);
        await choose();
        await setValue('Mode','translate');await setValue('Dx',3);await setValue('Dy',8);await setValue('Dz',0);
        await preview();assert.equal(await canApply(),false);
        const report=()=>cdp.eval('document.querySelector(".swb-rigid-report").innerText');
        const zh=await report();
        assert.match(zh,/0\.1 Å/);assert.match(zh,/未回卷/);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        const en=await report();
        assert.match(en,/0\.1 Å/);assert.match(en,/not wrapped/);assert.doesNotMatch(en,/\p{Script=Han}/u);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        assert.equal(await report(),zh);
        await click(control('Fixed'));assert.equal(await canApply(),false,'close-contact gate is independent');
        await clickText(review+' button','取消预览');
        await checkExport(original);
        await choose();
        await setValue('Mode','translate');await setValue('Dx',3);await setValue('Dy',8);await setValue('Dz',0);
        await preview();assert.equal(await canApply(),false);
        assert.ok(!await call(s=>document.querySelector(s).checked,control('Fixed')),'do not carry approval across previews');
        await click(control('Risk'));assert.equal(await canApply(),false,'fixed-atom gate is independent');
        await click(control('Fixed'));await apply();
        await checkExport(translated);
        await button('撤销');await checkExport(original);
        await button('重做');await checkExport(translated);
        await button('撤销');await checkExport(original);
        console.log('PASS oblique translation: two gates, cancel, outside-cell POSCAR, constraints, undo/redo and source integrity');
        await choose();
        await setValue('Mode','rotate');await setValue('Axis','atoms');
        await setValue('A',3);await setValue('B',3);await click('[data-action=rigid-preview]');
        assert.equal(await canApply(),false);
        assert.match(await report(),/两点须不同/);
        await setValue('A',3);await setValue('B',4);await setValue('Angle',120);
        await preview();await click(control('Fixed'));assert.equal(await canApply(),true);
        await setValue('Angle',-120);assert.equal(await canApply(),false,'changed angle invalidates approved geometry');
        await setValue('Angle',120);
        await preview();assert.equal(await canApply(),false);
        await click(control('Fixed'));await apply();
        await checkExport(rotated);
        await button('撤销');await checkExport(original);
        await button('重做');await checkExport(rotated);
        await plane(true,false);await plane(true,true);
        assert.deepEqual(cdp.errors,[]);
        console.log('PASS right-handed +120° about atoms #3→#4: exact selected coordinates, unselected atoms, cell, flags and undo');
        console.log('PASS local plane: normal +Z→+X, signed height ±2 Å, same foot and reversed vertex order');
        await choose([0]);
        await setValue('Mode','directional');await setValue('DirectionKind','xyz');await setValue('DirectionAxis','Z');
        await setValue('Distance',1);await preview([101]);
        assert.match(await report(),/单位方向：\(0, 0, 1\) · 实际位移：\(0, 0, 1\)/);
        await clickText(review+' button','取消预览');
        await setValue('DirectionKind','vector');
        await setValue('DirectionVectorx',0);await setValue('DirectionVectory',3);await setValue('DirectionVectorz',4);
        await setValue('Distance',10);await preview([101]);
        assert.match(await report(),/单位方向：\(0, 0\.6, 0\.8\) · 实际位移：\(0, 6, 8\)/);
        await clickText(review+' button','取消预览');
        await setValue('DirectionKind','atoms');await setValue('A',1);await setValue('B',2);
        await setValue('Distance',-1);await preview([101]);
        assert.match(await report(),/单位方向：\(-1\.986027e-16, -0\.8944272, 0\.4472136\) · 实际位移：\(1\.986027e-16, 0\.8944272, -0\.4472136\)/);
        await clickText(review+' button','取消预览');
        await setValue('DirectionKind','abc');await setValue('CellAxis','B');
        await setValue('Distance',-2);await preview([101]);
        const directional=await report();
        assert.match(directional,/单位方向/);assert.match(directional,/实际位移/);
        assert.match(directional,/0\.3939193/);assert.match(directional,/-0\.7878386/);
        const fixedLabel=panel+' [name=rigidFixed]';
        if(await call(s=>!document.querySelector(s).closest('label')?.hidden,fixedLabel))await click(control('Fixed'));
        if(await call(s=>!document.querySelector(s).closest('label')?.hidden,panel+' [name=rigidRisk]'))await click(control('Risk'));
        await apply();
        const shifted=structuredClone(rotated);shifted[0]=[2-6/Math.sqrt(58),3-14/Math.sqrt(58),1];
        await checkExport(shifted);
        await button('撤销');await checkExport(rotated);
        await button('重做');await checkExport(shifted);
        await button('撤销');await checkExport(rotated);
        console.log('PASS signed -2 Å along normalized skew-cell b: reported vector and actual shift, gates, POSCAR, undo/redo');
    } finally {
        await cdp.eval('fixture.rigid.close();delete fixture.rigid;true');
    }
};
