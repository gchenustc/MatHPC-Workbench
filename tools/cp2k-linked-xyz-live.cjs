'use strict';
// RDT_CP2K_LINKED_XYZ_ONLY=1. All projects live on the in-memory fixture server.
module.exports=async({cdp,f,wait,nav,assert,click,clickText,set,field,button,sid,root,cp2kFiles})=>{
    const input=(file,kinds)=>[
        '&GLOBAL','RUN_TYPE MD','&END GLOBAL','&FORCE_EVAL','&SUBSYS','&CELL','ABC 8 9 10','&END CELL',
        '&TOPOLOGY','COORD_FILE '+file,'COORDINATE XYZ','&END TOPOLOGY',
        '&KIND CA','ELEMENT C','&END KIND','&KIND OW','ELEMENT O','&END KIND','&END SUBSYS','&END FORCE_EVAL',
        '&MOTION','&CONSTRAINT','&FIXED_ATOMS','LIST 2','&END','&END','&PRINT','&TRAJECTORY',
        kinds?'PRINT_ATOM_KIND T':'','&END','&END','&END',''
    ].join('\n');
    const xyz=(kinds,x)=>'2\ni = '+x+', time = '+x+', E = -1\n'+(kinds?'CA':'C')+' '+x+' 2 3\n'+(kinds?'OW':'O')+' 2 3 4\n';
    const add=(name,text)=>{
        const path=root+'/'+name;
        cp2kFiles[path]=text;f.files.set(path,text);
        return path;
    };
    const initial=add('甲.inp',input('坐标.data',false)),atoms=add('坐标.data',xyz(true,1));
    const named=add('乙/乙.inp',input('坐标.data',true));
    const swapped='2\ni = 4, time = 4, E = -1\nOW 2 3 4\nCA 4 2 3\n';
    const other=add('乙/坐标.data',xyz(true,2)+xyz(true,3)+swapped);
    const plain=add('普通.xyz',xyz(true,1));
    const riskyLine='  COORD_FILE_NAME 坐标.data ! 初始结构';
    const included=add('路径.inc',['! 项目坐标','',riskyLine,''].join('\r\n'));
    const risky=add('尾注.inp',input('坐标.data',false).replace('COORD_FILE 坐标.data','@INCLUDE 路径.inc'));
    const read=(action,path,start=0)=>assert.ok(f.calls.slice(start).some(c=>c.action===action&&c.args.server===sid&&c.args.path===path),action+' '+path);
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const current=()=>cdp.eval('structureSession.unmount.currentFrame()');
    const check=(frame,kinds,x)=>{
        assert.equal(frame.step,x);
        assert.deepEqual(frame.atoms.map(a=>a.element),['C','O']);
        assert.deepEqual(frame.atoms.map(a=>a.label??a.element),kinds?['CA','OW']:['C','O']);
        assert.deepEqual(frame.atoms.map(a=>a.movable),[[true,true,true],[false,false,false]]);
        assert.deepEqual(frame.cell,[[8,0,0],[0,9,0],[0,0,10]]);
        assert.deepEqual(frame.atoms.map(a=>a.position),[[x,2,3],[2,3,4]]);
    };
    await wait('overview','!!document.querySelector("#downloadsHome")');
    await nav('文件');await click('#serverChoices button:nth-child(1)');
    await wait('input in file list','[...document.querySelectorAll("#fileList .fileName")].some(n=>n.textContent==="甲.inp")');
    const menu=name=>call(name=>[...document.querySelectorAll('#fileList .file')].find(row=>row.querySelector('.fileName').textContent===name)
        .dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})),name);
    const editor='.cp2k-project-editor[open]';
    const edit=async name=>{
        await menu(name);await clickText('#modal button','编辑 CP2K 输入');
        await wait('project editor','!!document.querySelector(".cp2k-project-editor[open] .cp2k-draft-status[data-state=clean]")');
    };
    const close=async()=>{
        await clickText(editor+' button','关闭');
        await wait('project editor dismissed','!document.querySelector(".cp2k-project-editor")');
    };
    const review=editor+' .cp2k-file-review',jump=editor+' .cp2k-file-checks button';
    const reviewHidden=()=>call((review,jump)=>document.querySelector(review).hidden &&
        !document.querySelector(review).offsetWidth && !document.querySelector(jump),review,jump);
    await edit('甲.inp');
    assert.equal(await reviewHidden(),true,'unquoted paths without trailing comments need no review');
    await close();

    // The diagnostic must select the actual included source line, not its expanded position.
    await edit('尾注.inp');
    read('structureRead',risky);read('structureRead',included);
    const locate=async()=>{
        await wait('review button visible','document.querySelector(".cp2k-project-editor[open] .cp2k-file-review")?.offsetWidth>0');
        await clickText(review,'核对文件名');
        await wait('source link visible','document.querySelector(".cp2k-file-checks button")?.offsetWidth>0');
        assert.match(await cdp.eval('document.querySelector(".cp2k-file-checks").innerText'),/文件名后的注释请另起一行/);
        await clickText(jump,'路径.inc:3 · COORD_FILE_NAME');
        const selected=await call(()=>{
            const area=document.querySelector('.cp2k-project-source');
            return [area.offsetWidth>0,area.value.slice(0,area.selectionStart).split('\n').length,
                area.value.slice(area.selectionStart,area.selectionEnd)];
        });
        assert.deepEqual(selected,[true,3,riskyLine]);
    };
    await locate();
    await call(()=>{
        const area=document.querySelector('.cp2k-project-source');
        area.setRangeText('  ! 初始结构\n  COORD_FILE_NAME 坐标.data');
        area.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await clickText(editor+' button','暂存原文改动');
    await wait('corrected path staged','!!document.querySelector(".cp2k-draft-status[data-state=staged]")');
    assert.equal(await reviewHidden(),true,'separate comment clears the review and its link');
    assert.deepEqual(await call(()=>[...document.querySelectorAll('.cp2k-project-diff-add')].map(n=>n.textContent)),
        ['+   ! 初始结构','+   COORD_FILE_NAME 坐标.data']);
    await clickText(editor+' button','撤销上一次暂存');
    await wait('original draft restored','!!document.querySelector(".cp2k-draft-status[data-state=clean]")');
    assert.equal(await cdp.eval('document.querySelector(".cp2k-project-diff")'),null);
    await locate();
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English file review','document.querySelector(".cp2k-file-review")?.textContent==="Check file names"');
    await clickText(review,'Check file names');
    assert.match(await cdp.eval('document.querySelector(".cp2k-file-checks").innerText'),/Put comments on separate lines/);
    assert.equal(await call(jump=>document.querySelector(jump).textContent,jump),'路径.inc:3 · COORD_FILE_NAME');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('Chinese file review','document.querySelector(".cp2k-file-review")?.textContent==="核对文件名"');
    await close();
    assert.equal(f.files.get(included),cp2kFiles[included]);
    console.log('PASS: CP2K project file name review, included line, stage and undo, bilingual prompt and clean control.');

    await menu('甲.inp');
    await click('#cp2kGeometry');
    await wait('linked initial XYZ','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
    assert.equal(await cdp.eval('structureSession.path'),atoms);
    read('structureRead',initial);read('structureStat',atoms);read('structureRead',atoms);
    check(await current(),true,1);

    // Small XYZ files open as text in A. The comparison worker streams B independently.
    await clickText('.swb summary','结构与轨迹对比');await button('打开结构对比');
    await set('B 来源','remote');await set('对比路径','乙/乙.inp');await set('B 帧序号',1);
    await set('对齐方式','coordinates');
    await cdp.eval(field('按顺序配对')+'.click()');
    for(const ordinal of [1,2]){
        if(ordinal===2)await set('B 帧序号',2);
        await button('载入对比');
        await wait('both atoms matched','document.querySelector(".swb-compare .swb-measure").textContent.includes("已匹配 2")');
        read('structureRead',named);read('structureStat',other);read('structureChunk',other);
        await button('导出位移表 DAT');
        await wait('displacement table','fixture.saves.length==='+ordinal);
        const table=await cdp.eval('fixture.saves.at(-1).text');
        assert.deepEqual(table.split(/\r?\n/).filter(line=>/^\d+\t/.test(line)).map(line=>line.split('\t').slice(4)).sort(),
            [['C',String(ordinal),'0','0',String(ordinal)],['O','0','0','0','0']]);
    }
    await button('关闭结构对比');
    check(await current(),true,1);
    for(const kinds of [false,true]){
        const trajectory=add((kinds?'乙/乙':'甲')+'-pos-1.xyz',xyz(kinds,3)+xyz(kinds,4));
        const start=f.calls.length;
        await call((server,path,trajectory)=>openCp2kStructureFromFiles(server,path,{trajectory}),sid,kinds?named:initial,trajectory);
        await wait('both XYZ frames','document.querySelector(".swb-frame-label")?.textContent.includes("1 / 2 帧")');
        assert.equal(await cdp.eval('structureSession.path'),trajectory);
        read('structureRead',kinds?other:atoms,start);read('structureRead',trajectory,start);
        check(await current(),kinds,3);
        await button('下一帧');
        await wait('next XYZ frame','document.querySelector(".swb-frame-label")?.textContent.includes("2 / 2 帧")');
        check(await current(),kinds,4);
    }
    // Start on the reordered frame. Deriving the expected order from the requested
    // frame instead of frame 1 would silently fix the wrong atom.
    const start=f.calls.length;
    await call((server,path,trajectory)=>openCp2kStructureFromFiles(server,path,
        {trajectory,focus:{format:'xyz',ordinal:2,step:4}}),sid,named,other);
    await wait('direct frame 3','document.querySelector(".swb-frame-label")?.textContent.includes("3 / 3 帧")');
    assert.equal(await cdp.eval('structureSession.path'),other);
    assert.equal(f.calls.slice(start).filter(c=>c.action==='structureRead'&&c.args.path===other&&c.args.server===sid).length,1);
    const reordered=await current();
    assert.equal(reordered.step,4);
    assert.deepEqual(reordered.atoms.map(a=>a.element),['O','C']);
    assert.ok(reordered.atoms.every(a=>a.movable===undefined));
    assert.ok(reordered.warnings.some(w=>w.includes('当前帧未应用固定标记')));

    await button('上一帧');
    await wait('matching order again','document.querySelector(".swb-frame-label")?.textContent.includes("2 / 3 帧")');
    check(await current(),true,3);

    // The explicit frame clock must also govern the cell and fixed sites in
    // the worker. The copied title matches the wrong row for the second frame.
    const variable=add('变胞.inp',input('坐标.data',false).replace('&MOTION','&MOTION\n&MD\nENSEMBLE NPT_I\n&END MD'));
    const trajectory=add('采样.xyz',[5,6].map(step=>'2\nProperties=species:S:1:pos:R:3 step='+step+
        ' time_fs='+(step-3)+' title="i = '+step+', time = 9, E = -1"\nC 1 2 3\nO 2 3 4\n').join(''));
    const cell=add('采样.cell','# Step Time [fs] Ax [Angstrom] Ay Az Bx By Bz Cx Cy Cz [Angstrom] Volume [Angstrom^3]\n'+
        '5 2 4 0 0 1 5 0 0 0 6 120\n6 9 8 0 0 0 9 0 0 0 10 720\n');
    await call((server,path,trajectory,cell)=>openCp2kStructureFromFiles(server,path,{trajectory,cell}),sid,variable,trajectory,cell);
    await wait('linked variable cell','document.querySelector(".swb-frame-label")?.textContent.includes("1 / 2 帧")');
    read('structureRead',cell);
    const matched=await current();
    assert.equal(matched.step,5);
    assert.equal(matched.timeFs,2);
    assert.deepEqual(matched.cell,[[4,0,0],[1,5,0],[0,0,6]]);
    assert.deepEqual(matched.atoms[1].movable,[false,false,false]);
    await button('下一帧');
    await wait('ignore mismatched title time','document.querySelector(".swb-frame-label")?.textContent.includes("2 / 2 帧")');
    const mismatch=await current();
    assert.equal(mismatch.timeFs,3);
    assert.ok(!mismatch.cell);
    assert.ok(mismatch.warnings.some(w=>w.includes('变晶胞')));
    assert.ok(mismatch.atoms.every(a=>a.movable===undefined));

    await call((server,path)=>openStructureFromFiles(server,path,structureFormat(path)),sid,plain);
    await wait('ordinary XYZ','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
    read('structureRead',plain);
    const ordinary=await current();
    assert.deepEqual(ordinary.atoms.map(a=>a.element),['Ca','X']);
    assert.equal(ordinary.atoms[1].label,'OW');
    assert.ok(!ordinary.cell);
    assert.ok(ordinary.atoms.every(a=>a.movable===undefined));
    assert.ok(f.assets.has('structure/worker.mjs'));
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS: CP2K linked XYZ, comparison frames, KIND and element trajectories, explicit ExtXYZ cell times, ordinary XYZ.');
};
