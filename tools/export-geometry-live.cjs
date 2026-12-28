'use strict';
// Synthetic stream through the real workbench. Capture only in-memory exports.
module.exports=async ({cdp,wait,nav,assert,button,clickText,set})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const open=async(text,events=false)=>{
        await call(async(text,events)=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const {parseStructure}=await import('/structure/index.mjs');
            const host=document.createElement('div');
            document.querySelector('#app').replaceChildren(host);
            const source=parseStructure(text,'extxyz');
            const state=fixture.checkGeometry={saves:[],frame:source.getFrame(0),parseStructure};
            state.close=mountWorkbench(host,{path:'fixture.extxyz',sessionKey:'export-geometry',source,
                initialFocus:events?{kind:'catalog',featureId:'events'}:undefined,onClose(){},onExportAnalysis:()=>true,
                onExport:x=>{state.saves.push(x);return true;}});
        },text,events);
        await wait('parsed structure','document.querySelector(".swb-frame-label")?.textContent.includes("'+(events?2:4)+' 个原子")');
    };
    const close=()=>cdp.eval('fixture.checkGeometry.close();delete fixture.checkGeometry;true');
    const save=async format=>{
        await set('格式',format);
        await button('导出');
        if(await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden'))await button('接受警告并导出');
        await wait('save '+format,'fixture.checkGeometry.saves.at(-1)?.format==="'+format+'"');
        return call(()=>{
            const st=fixture.checkGeometry,{text,format}=st.saves.at(-1);
            const parsed=st.parseStructure(text,format),back=parsed.getFrame(0);
            const [origin,...points]=back.atoms.map(a=>a.position);
            const [[a,b,c],[d,e,f],[g,h,i]]=points.map(p=>p.map((v,k)=>v-origin[k]));
            return {format:parsed.format,signed:a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g),
                cell:back.cell,pbc:back.pbc,points:back.atoms.map(a=>a.position),
                intact:JSON.stringify(st.frame.atoms)===JSON.stringify(st.close.currentFrame().atoms)};
        });
    };
    for(const z of [-8,8]){
        await open('4\nLattice="10 0 0 0 9 0 0 0 '+z+'" pbc="T T T" Properties=species:S:1:pos:R:3:id:I:1\n'+
            'C 2 3 0 1\nH 3 3 0 2\nF 2 4 0 3\nCl 2 3 1 4\n');
        try{
            await clickText('.swb [role=tab]','导出');
            for(const format of ['pdb','xyz','extxyz']){
                const back=await save(format);
                assert.equal(back.signed,1);
                assert.equal(back.format,format);
                assert.equal(back.intact,true);
                if(format!=='pdb')assert.deepEqual(back.points,[[2,3,0],[3,3,0],[2,4,0],[2,3,1]]);
                if(format==='xyz'){
                    assert.equal(back.cell,null);
                    assert.deepEqual(back.pbc,[false,false,false]);
                }else assert.equal(back.cell[2][2],format==='pdb'?8:z);
            }
        }finally{await close();}
    }
    await open([0.8,2,2.5].map((x,i)=>'2\nStep='+i+' Properties=species:S:1:pos:R:3:id:I:1\nLi 0 0 0 1\nO '+x+' 0 0 2\n').join(''),true);
    try{
        await set('原子 ID（按顺序）','1 2');await set('最短持续量',0);await button('分析轨迹');
        await wait('single segment','document.querySelector("[data-rs=event-segment]")?.options.length===1');
        await button('导出事件前后结构');
        await wait('event frames','fixture.checkGeometry.saves.at(-1)?.extension===".xyz"');
        const events=await call(()=>{
            const st=fixture.checkGeometry,{text}=st.saves.at(-1),source=st.parseStructure(text,'xyz');
            return {format:source.format,headers:text.split('\n').filter(l=>l.startsWith('Frame=')),
                distances:Array.from({length:source.count},(_,i)=>source.getFrame(i).atoms[1].position[0])};
        });
        assert.equal(events.format,'xyz');assert.deepEqual(events.distances,[0.8,2,2.5]);
        assert.equal(events.headers.length,3);
        events.headers.forEach((line,i)=>{
            assert.ok(line.startsWith('Frame='+(i+1)+' Step='+i+' Segment=1'));
            assert.doesNotMatch(line,/Properties=|Lattice=|pbc=/i);
        });
    }finally{await close();}
    console.log('PASS: handed PDB and plain/extended XYZ round trips, clean event frame headers');
    await require('./pdb-supercell-live.cjs')({cdp,wait,assert,button,clickText,set});
};
