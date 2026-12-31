'use strict';

// RDT_ATOM_SUBSTITUTION_ONLY=1, synthetic models and captured local exports only.
module.exports=async ({cdp,wait,nav,assert,button,clickText,set})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const snapshot=()=>call(()=>fixture.sub.close.currentFrame().atoms);
    const preview=()=>button('预览原子修改');
    const accept=()=>button('应用修改');
    const exportAs=async mode=>{
        await clickText('.swb [role=tab]','导出');
        await set('格式',mode);await button('导出');
        if(await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden'))await button('接受警告并导出');
        await wait('captured '+mode,'fixture.sub.saves.at(-1)?.format==='+JSON.stringify(mode));
        return call(()=>{
            const {saves,parseStructure}=fixture.sub,{format,text}=saves.at(-1);
            return {text,atoms:parseStructure(text,format).getFrame(0).atoms};
        });
    };
    for (const mode of ['substitution','simultaneous','mapping','same','charge','cp2k']) {
        await call(async mode=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const {parseStructure}=await import('/structure/index.mjs');
            const host=document.createElement('div');
            document.querySelector('#app').replaceChildren(host);
            // Synthetic sites; the caller, not the editor, may supply a known gold mass.
            // https://physics.nist.gov/cgi-bin/Compositions/stand_alone.pl?ele=Au
            // https://physics.nist.gov/cgi-bin/Compositions/stand_alone.pl?ele=C
            const first=mode==='mapping'?'X':mode==='same'?'Au':'C';
            const text='3\nLattice="10 0 0 0 10 0 0 0 10" pbc="T T T" Properties=species:S:1:pos:R:3:id:I:1:mass:R:1:forces:R:3:magmom:R:1:type:I:1:label:S:1:move_mask:L:3 force_units=eV/Angstrom\n'+
                first+' 1 2 1 1 '+(first==='C'?'12.011':'196.966569')+' 1.2 0 0 1 1 original F T F\n'+
                'O 4 3 4 2 15.999 -1.2 0 0 -1 2 second T T T\nN 6 5 6 3 14.007 0 0 0 0 3 last T T T\n';
            const data='atoms # units: metal\n\n3 atoms\n3 atom types\n\n0 10 xlo xhi\n0 10 ylo yhi\n0 10 zlo zhi\n\n'+
                'Masses\n\n1 12.011 # C\n2 15.999 # O\n3 14.007 # N\n\nAtoms # charge\n\n1 1 0.2 1 2 1\n2 2 -0.2 4 3 4\n3 3 0 6 5 6\n\n'+
                'Velocities\n\n1 0.1 0 0\n2 0 0 0\n3 0 0 0\n';
            const charge=mode==='charge';
            const cp2k='&FORCE_EVAL\n&SUBSYS\n&CELL\nABC 10 10 10\n&END CELL\n&COORD\nC 1 2 1\nO 4 3 4\nN 6 5 6\n&END COORD\n&VELOCITY\n0.001 0 0\n-0.001 0 0\n0 0 0\n&END VELOCITY\n&END SUBSYS\n&END FORCE_EVAL\n';
            const source=mode==='cp2k'?parseStructure(cp2k,'cp2k-input'):charge?parseStructure(data,'lammps-data'):parseStructure(text,'extxyz');
            const state=fixture.sub={saves:[],source,parseStructure};
            state.close=mountWorkbench(host,{path:mode==='cp2k'?'input.inp':charge?'fixture.data':'fixture.extxyz',sessionKey:'sub-'+mode,source,
                onClose(){},onExport:x=>{state.saves.push(x);return true;}});
        },mode);
        try {
            await wait('opened','document.querySelector(".swb-frame-label")?.textContent.includes("3 个原子")');
            await set('原子序号（从 1 开始）',1);await button('选择');
            const before=await snapshot();
            await set('元素','au');
            if (mode==='simultaneous'||mode==='same') {
                await set('坐标表示','cartesian');await set('X',2.75);
                if(mode==='simultaneous'){await set('类型（可选）','4');await set('标签（可选）','gold_site');}
            }
            await preview();
            const review=await call(()=>document.querySelector('.swb-edit-review').textContent);
            if (mode==='mapping'||mode==='same') {
                assert.doesNotMatch(review,/替位会清除/);
                await accept();
                const a=(await snapshot())[0];
                assert.deepEqual(a,{...before[0],element:'Au',position:mode==='same'?[2.75,2,1]:[1,2,1]});
                const gold=await exportAs('extxyz');
                assert.equal(gold.atoms[0].mass,196.966569);
                assert.deepEqual(gold.atoms[0].force,[1.2,0,0]);
                console.log('PASS: '+mode);
                continue;
            }
            assert.match(review,/替位会清除.*质量/);
            if (mode==='substitution') {
                await button('取消预览');assert.deepEqual(await snapshot(),before);
                await set('元素','Au');await preview();
            }
            await accept();
            const after=await snapshot(),a=after[0];
            assert.equal(a.element,'Au');assert.equal(a.id,1);assert.equal(a.mass,undefined);
            assert.equal(a.type,mode==='simultaneous'?4:undefined);
            assert.equal(a.label,mode==='simultaneous'?'gold_site':undefined);
            assert.deepEqual(a.position,mode==='simultaneous'?[2.75,2,1]:[1,2,1]);
            assert.deepEqual(a.movable,before[0].movable);
            assert.ok(after.every(x=>x.force===undefined&&x.moment===undefined));
            if(mode!=='cp2k')assert.equal(after[1].mass,15.999);
            await button('撤销');assert.deepEqual(await snapshot(),before);
            await button('重做');assert.deepEqual(await snapshot(),after);
            if(mode==='cp2k'){
                assert.deepEqual(before[0].cp2kVelocity,[.001,0,0]);
                assert.equal(a.cp2kVelocity,undefined);
                assert.deepEqual(after[1].cp2kVelocity,[-.001,0,0]);
                assert.deepEqual(await call(()=>fixture.sub.source.getFrame(0).atoms),before);
                console.log('PASS: CP2K velocity removal, undo and redo');
                continue;
            }
            assert.equal(await call(()=>fixture.sub.source.getFrame(0).atoms[0].mass),12.011);
            if(mode==='charge') {
                assert.equal(before[0].charge,.2);assert.deepEqual(before[0].velocity,[.1,0,0]);
                assert.equal(a.charge,undefined);assert.equal(a.velocity,undefined);assert.equal(after[1].charge,-.2);
                await clickText('.swb [role=tab]','导出');await set('格式','lammps-data');await button('导出');
                assert.equal(await call(()=>fixture.sub.saves.length),0);
                assert.match(await call(()=>document.querySelector('.swb').innerText),/补齐每个原子的电荷/);
            } else {
                const ext=await exportAs('extxyz');
                assert.equal(ext.atoms[0].element,'Au');
                assert.equal(ext.atoms[0].mass,undefined);
                assert.ok(ext.atoms.every(x=>x.force===undefined&&x.moment===undefined));
                const data=await exportAs('lammps-data');
                assert.doesNotMatch(data.text,/^Masses|12\.011.*# Au/m);
                assert.equal(data.atoms[0].element,'Au');assert.equal(data.atoms[0].mass,undefined);
            }
        } finally {await cdp.eval('fixture.sub.close();delete fixture.sub;true');}
        console.log('PASS: '+mode);
    }
    console.log('PASS: old properties removed on substitution; unresolved mappings and same-element edits preserve supplied Au mass.');
};
