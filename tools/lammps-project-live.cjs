'use strict';
// Called by tools/workflows-live.cjs; no external binaries, server data or local project saves.
module.exports=async function lammpsEditor({assert,cdp,exec,lang,field,press,seen,settle,fit,wait,no}){
    const scope='dialog.sc-lammps';
    const change=(key,value)=>field('lg-'+key,value,scope);
    const click=key=>press('lg-'+key,scope);
    const value=key=>exec(k=>document.querySelector('[data-rs=lg-'+k+']').value,key);
    const preview=()=>value('preview');
    const plan=(key='plan')=>exec(k=>document.querySelector('[data-rs=lg-output-'+k+']').textContent,key);
    const visible=key=>exec(k=>!!document.querySelector('[data-rs=lg-'+k+']')?.offsetWidth,key);
    const keypress=async(key,code,windowsVirtualKeyCode)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode});
    };
    // Synthetic single atom: x=1 with ix=1 in a box of length 12 gives xu=13.
    // Read the displayed header through the same parser used for real dumps.
    const readSample=row=>exec(async row=>{
        const {parseLammps}=await import('/structure/md.mjs');
        const header=[...document.querySelectorAll('[data-rs=lg-output-runtime] code')]
            .find(n=>n.textContent.startsWith('ITEM: ATOMS ')).textContent;
        const text=['ITEM: TIMESTEP','20','ITEM: NUMBER OF ATOMS','1','ITEM: BOX BOUNDS pp pp pp',
            '0 12','0 12','0 12',header,row,''].join('\n');
        const {atoms:[atom],coordinateKind}=parseLammps(text).getFrame(0);
        return [coordinateKind,atom.unwrappedPosition||atom.position,atom.velocity||null,atom.force||null];
    },row);
    const blocked=()=>exec(()=>document.querySelector('[data-rs=lg-save]').disabled);
    const notice=()=>exec(()=>document.querySelector('[data-rs=lg-notice]').textContent);
    const start=options=>exec(async options=>{
        const {showLammpsProject}=await import('/structure/lammps-project-view.mjs');
        const frame={cell:[[12,0,0],[0,12,0],[0,0,12]],origin:[0,0,0],units:'angstrom',pbc:[true,true,true],
            atoms:[[1,1,1],[4,5,6]].map(position=>({element:'Si',position,mass:28.085}))};
        if(options.images)frame.atoms.forEach((a,i)=>{a.imageFlags=[0,0,i?options.images:0];});
        if(options.rotated)frame.cell[0][1]=1;
        if(options.missingMass)for(const atom of frame.atoms)delete atom.mass;
        if(options.large)frame.atoms=Array.from({length:2500},(_,i)=>({
            element:'Si',mass:28.085,position:[i%10,Math.floor(i/10)%10,Math.floor(i/100)/3]
        }));
        const calls=[];
        const api=options.previewOnly?{}:{archive:(name,files,kind)=>{
            calls.push({name,files,kind});return new Promise(resolve=>window.lgQA.finish=resolve);
        }};
        window.lgQA={calls,frame,initial:JSON.stringify(frame)};
        showLammpsProject({doc:document,api,frame,source:'sample.xyz'});
    },options);
    const originalTheme=await exec(()=>document.documentElement.dataset.theme||'');
    const theme=t=>exec(t=>{
        if(t)document.documentElement.dataset.theme=t;
        else delete document.documentElement.dataset.theme;
    },t);
    const sizes=[[1360,900,1],[960,700,1.25],[390,640,1.5]];
    await theme('light');await lang('zh-CN');await start({});await seen(scope);
    assert.equal(await blocked(),false,await notice());
    assert.match(await preview(),/read_data\s+structure\.data/);
    assert.doesNotMatch(await preview(),/^\s*Atoms\b|^\s*create_atoms\b/m);
    assert.equal(await value('file'),'in.workbench');
    await change('file','structure.data');assert.match(await preview(),/^Atoms\b/m);
    await change('file','in.workbench');
    await fit(scope);
    const selected=await exec(()=>{
        const tab=document.querySelector('[data-rs=lg-tab-structure]');
        tab.focus();tab.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
        return [document.activeElement.dataset.rs,document.activeElement.getAttribute('aria-selected')];
    });
    assert.deepEqual(selected,['lg-tab-force','true']);
    await change('pair','eam/alloy');await change('potential','Si.eam.alloy');await change('elements','Si');
    await click('tab-structure');await change('version','22Jul2025');await change('packages','none');
    assert.equal(await blocked(),true);assert.equal(await preview(),'');assert.match(await notice(),/MANYBODY/);
    const hints=await exec(()=>{
        const h=document.querySelector('dialog.sc-lammps h2');
        const message=()=>document.querySelector('dialog.sc-lammps [role=tooltip]')?.textContent||'';
        h.dispatchEvent(new PointerEvent('pointerenter'));
        const hover=message();
        const style=getComputedStyle(document.querySelector('dialog.sc-lammps [role=tooltip]')).position;
        h.dispatchEvent(new PointerEvent('pointerleave'));
        const left=message();h.focus();
        const focused=message();h.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
        return [hover,left,focused,message(),h.closest('dialog').open,style];
    });
    assert.match(hints[0],/22Jul2025.*MANYBODY/);
    assert.deepEqual(hints.slice(1),['',hints[0],'',true,'fixed']);
    await change('packages','MANYBODY');assert.equal(await blocked(),false,await notice());
    assert.match(await preview(),/Si\.eam\.alloy/);
    assert.match(await plan('external'),/Si\.eam\.alloy/);
    assert.doesNotMatch(await plan('zip'),/Si\.eam\.alloy/);
    await click('tab-force');await change('pair','lj/cut');await change('epsilon','0.413');
    await change('units','real');await change('epsilon','0.21');await change('units','metal');
    assert.equal(await value('epsilon'),'0.413');
    await change('job','npt');await click('tab-structure');await change('z','f');
    assert.equal(await blocked(),true);assert.equal(await preview(),'');assert.ok(await notice());
    await click('tab-run');await click('locate');
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'lg-z');
    await change('z','p');await click('tab-run');await change('dt','0.002');await click('retime');
    assert.equal(+await value('tdamp'),.2);assert.equal(+await value('pdamp'),2);
    await change('dt','-1');assert.equal(await blocked(),true);assert.equal(await preview(),'');
    await change('dt','0.002');await change('restart',100);
    assert.equal(await blocked(),false,await notice());
    const resume=()=>exec(()=>document.querySelector('[data-rs=lg-resume-checks]')?.textContent);
    assert.match(await resume(),/步号、原子数、时间和步长.*Δt 0\.002 ps.*单位制（metal）.*restart\.continued/);
    await exec(()=>document.querySelector('[data-rs=lg-resume-checks]').open=true);
    await change('version','');
    assert.match(await resume(),/手动核对累计时间和步长.*不查同名输出/);
    await change('version','29Sep2021');
    assert.match(await resume(),/手动核对累计时间和步长.*发现以下可读文件时停止/);
    await change('version','22Jul2025');
    assert.equal(await exec(()=>document.querySelector('[data-rs=lg-resume-checks]').open),true);
    assert.equal(await visible('dump-options'),false);
    assert.doesNotMatch(await plan('runtime'),/ITEM: ATOMS|trajectory\./);
    await change('dump',20);
    const legacy='id type x y z ix iy iz vx vy vz';
    assert.ok((await plan('runtime')).includes('ITEM: ATOMS '+legacy));
    assert.ok((await preview()).includes('dump traj all custom 20 trajectory.lammpstrj '+legacy+'\n'));
    await change('version','30Sep2026');
    assert.match(await preview(),/^info system out log$/m);
    assert.match(await resume(),/trajectory\.continue\.lammpstrj/);
    assert.match(await preview(),/^dump_modify traj sort id pbc yes units yes format float %\.16g$/m);
    assert.match(await plan('runtime'),/ITEM: UNITS/);
    assert.doesNotMatch(await plan('runtime'),/xs\/ys\/zs/);
    await change('version','22Jul2025');
    assert.doesNotMatch(await preview(),/info system out log/);
    assert.deepEqual(await readSample('1 1 1 2 3 1 0 0 0.5 -1 2'),['image',[13,2,3],[.5,-1,2],null]);
    await exec(()=>{
        const panel=document.querySelector('.sc-lammps [data-task-fold=columns]');
        if(!panel.open)panel.querySelector('summary').click();
    });
    assert.ok(await visible('dumpForce'),'opening the output fold reveals the force checkbox');
    await change('dumpCoords','unwrapped');await change('dumpVelocity',false);
    await exec(()=>document.querySelector('[data-rs=lg-dumpForce]').focus());
    await keypress(' ','Space',32);
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'lg-dumpForce');
    await change('thermoCell',true);await change('thermoPressureTensor',true);await change('thermo',25);
    const custom='id type xu yu zu fx fy fz',thermo='thermo_style custom step temp pe ke etotal press vol lx ly lz xy xz yz pxx pyy pzz pxy pxz pyz';
    const runtime=await plan('runtime');
    for(const label of ['ITEM: ATOMS '+custom,thermo,'每 20 步','每 25 步','每 100 步','trajectory.continue.lammpstrj','RDF','MSD'])
        assert.ok(runtime.includes(label),label+' missing: '+runtime);
    assert.deepEqual(await readSample('1 1 13 2 3 4 -1 2'),['unwrapped',[13,2,3],null,[4,-1,2]]);
    // Synthetic two-row log: cube volume 12^3, pressure tensor = identity, E = -2 + 1.
    const log=await exec(async()=>{
        const {parseLammpsThermo}=await import('/structure/lammps-thermo.mjs');
        const lines=[...document.querySelectorAll('[data-rs=lg-output-runtime] code')].map(n=>n.textContent);
        const header=lines.find(line=>line.startsWith('Step '));
        const text=['units metal',lines.find(line=>line.startsWith('thermo_style ')),'run 25',header,
            '0 300 -2 1 -1 1 1728 12 12 12 0 0 0 1 1 1 0 0 0',
            '25 300 -2 1 -1 1 1728 12 12 12 0 0 0 1 1 1 0 0 0','Loop time of 1',''].join('\n');
        const [segment]=parseLammpsThermo(text).segments;
        return [segment.columns.map(c=>c.key).join(' '),segment.rows.length];
    });
    assert.deepEqual(log,[thermo.slice('thermo_style custom '.length),2]);
    assert.doesNotMatch(await plan('zip'),/log\.lammps|trajectory\.|restart\./);
    assert.doesNotMatch(await plan('external'),/Si\.eam/);
    for(const t of ['light','dark']){await theme(t);await fit(scope,sizes);}
    for(const [name,dump] of [['in.workbench','trajectory.lammpstrj'],['in.continue','trajectory.continue.lammpstrj']]){
        await change('file',name);
        const text=await preview();
        assert.ok(text.includes('thermo 25\n'+thermo+'\n'));
        assert.ok(text.includes('dump traj all custom 20 '+dump+' '+custom+'\n'));
        if(name==='in.continue'){
            assert.doesNotMatch(text,/^velocity /m);
            assert.match(text,/checkpoint clock mismatch[\s\S]*is_file\(trajectory\.continue\.lammpstrj\)[\s\S]*^timestep /m);
        }
    }
    await change('dump','1.5');
    assert.equal(await preview(),'');assert.equal(await plan(),'');assert.equal(await visible('output-plan'),false);
    assert.equal(await blocked(),true);await click('locate');
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'lg-dump');
    await change('dump',0);assert.equal(await blocked(),false,await notice());
    assert.equal(await visible('dump-options'),false);assert.doesNotMatch(await preview(),/^dump/m);
    assert.doesNotMatch(await plan(),/trajectory\.|ITEM: ATOMS/);
    await change('dump',20);await change('restart',0);
    assert.equal(await resume(),undefined);
    assert.doesNotMatch(await plan(),/in\.continue|restart\.|trajectory\.continue/);
    assert.match(await plan(),/trajectory\.lammpstrj/);
    await change('restart',100);
    for(const task of ['run0','minimize']){
        await change('job',task);
        assert.equal(await exec(()=>document.querySelector('[data-task-fold="analysis"]').hidden),true);
        assert.equal(await visible('dump-options'),false);
        assert.doesNotMatch(await plan(),/trajectory\.|ITEM: ATOMS|in\.continue|restart\./);
        assert.doesNotMatch(await preview(),/^(dump|restart|write_restart)/m);
        assert.ok((await preview()).includes(thermo));
    }
    await change('job','npt');assert.equal(await plan('runtime'),runtime);
    await change('file','in.continue');assert.match(await preview(),/read_restart\s+restart\.final/);
    await change('file','in.workbench');const script=await preview();
    await click('tab-learn');await settle();await fit(scope);
    assert.match(await exec(()=>document.querySelector('.sc-lammps .sc-form').innerText),/units|timestep|pair_style/i);
    await lang('en');assert.equal(await preview(),script);assert.equal(await value('epsilon'),'0.413');
    assert.match(await resume(),/Resume checks.*time and timestep.*unit style \(metal\).*restart\.continued/);
    await field('ig-search','bondR0',scope);assert.equal(await exec(()=>document.querySelector('.sc-lammps .ig-lesson').dataset.lesson),'bond_style harmonic');
    assert.match(await exec(()=>document.querySelector('.sc-lammps .ig-version').textContent),/Not supported/);
    await field('ig-search','',scope);
    await field('ig-select','pair_style',scope);await press('ig-locate',scope);
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'lg-pair');assert.equal(await preview(),script);
    await field('ig-select','compute rdf',scope);await press('ig-locate',scope);
    assert.equal(await exec(()=>document.querySelector('[data-task-fold="analysis"]').open),true,
        'locating an analysis setting opens the task-specific group');
    await click('tab-run');
    for(const t of ['dark','light']){await theme(t);await fit(scope,sizes);}
    assert.match(await plan('runtime'),/every 20 steps/);
    assert.doesNotMatch(await exec(()=>document.querySelector('dialog.sc-lammps').innerText),/[\u4e00-\u9fff]/);
    await click('save');assert.equal(await blocked(),true);
    const saved=await exec(()=>window.lgQA.calls[0]);
    assert.equal(saved.kind,'lammps');assert.match(saved.name,/lammps-npt\.zip$/);
    assert.deepEqual(saved.files.map(f=>f.name).sort(),['CHECKLIST.txt','in.continue','in.workbench','structure.data']);
    for(const f of saved.files){await change('file',f.name);assert.equal(await preview(),f.text);}
    await exec(()=>window.lgQA.finish({cancelled:true}));await settle();
    assert.equal(await blocked(),false);
    assert.equal(await exec(()=>JSON.stringify(window.lgQA.frame)===window.lgQA.initial),true);
    assert.match(await exec(()=>document.querySelector('[data-rs=lg-delivery]').textContent),/cancel/i);
    await change('file','in.workbench');await change('job','minimize');await change('boxRelax',true);
    assert.match(await preview(),/^fix wbCellRelax all box\/relax /m);
    await change('job','npt');assert.doesNotMatch(await preview(),/box\/relax/);
    await change('dt','.002');await change('restart',100);await change('temperature',420);
    assert.match(await preview(),/^restart 100 restart\.step\.\*$/m);
    await click('reset');
    assert.equal(await value('job'),'npt');assert.equal(await value('units'),'metal');
    assert.equal(Number(await value('dt')),.001);assert.equal(Number(await value('restart')),0);
    assert.equal(Number(await value('temperature')),300);
    assert.match(await preview(),/^timestep 0\.001$/m);
    assert.doesNotMatch(await preview(),/box\/relax|restart\.step|read_restart/);
    await change('dump',20);
    assert.ok((await plan('runtime')).includes('ITEM: ATOMS '+legacy));
    assert.doesNotMatch(await plan('runtime'),/pxx|restart\.|fx fy fz/);
    await exec(()=>document.querySelector('[data-rs=lg-dumpForce]').focus());
    await keypress('Escape','Escape',27);await no(scope);
    await start({previewOnly:true});await seen(scope);
    assert.equal(await blocked(),true);assert.match(await notice(),/Preview only/i);assert.match(await preview(),/read_data/);
    await press('close',scope);await no(scope);
    await start({rotated:true});await seen(scope);
    await change('version','15Sep2022');
    assert.equal(await blocked(),true);assert.match(await notice(),/17Apr2024/);
    await change('version','17Apr2024');assert.equal(await blocked(),false,await notice());
    assert.match(await exec(()=>{
        document.querySelector('dialog.sc-lammps h2').focus();
        return document.querySelector('dialog.sc-lammps [role=tooltip]').textContent;
    }),/Data layout.*17Apr2024/);
    await change('job','run0');assert.match(await preview(),/^run 0$/m);
    await change('job','nve');assert.match(await preview(),/fix integrate all nve/);
    await change('job','nvt');assert.match(await preview(),/fix integrate all nvt temp/);
    await press('close',scope);await no(scope);
    await start({missingMass:true});await seen(scope);
    assert.equal(await blocked(),true);assert.match(await notice(),/mass/i);
    await click('use-masses');assert.equal(await blocked(),false);assert.match(await value('masses'),/^28/);
    await press('close',scope);await no(scope);
    await start({images:512});await seen(scope);
    const warnings=()=>exec(()=>document.querySelector('[data-rs=lg-warnings]').innerText);
    assert.equal(await blocked(),false);assert.match(await warnings(),/Image flags.*SMALLBIG.*BIGBIG/);
    await lang('zh-CN');assert.match(await warnings(),/镜像标记.*SMALLBIG.*BIGBIG/);
    await press('close',scope);await no(scope);
    await start({images:-1048577});await seen(scope);
    assert.equal(await blocked(),true);assert.equal(await preview(),'');assert.match(await notice(),/镜像标记.*BIGBIG/);
    await lang('en');assert.match(await notice(),/Image flags.*BIGBIG/);
    assert.equal(await blocked(),true);assert.equal(await exec(()=>window.lgQA.calls.length),0);
    await press('close',scope);await no(scope);
    await start({large:true});await seen(scope);
    await wait('first large preview','!document.querySelector("[data-rs=lg-save]").disabled');
    await change('masses','-1');assert.equal(await plan(),'');
    assert.equal(await blocked(),true);assert.equal(await preview(),'');
    await wait('large preview rejected','document.querySelector("[data-rs=lg-masses]").getAttribute("aria-invalid")==="true"');
    await change('masses','28.085');await press('close',scope);await no(scope);
    await exec(()=>{delete window.lgQA;});await lang('zh-CN');await theme(originalTheme);
    console.log('LAMMPS editor: ZH/EN, light/dark, keyboard, narrow layouts, output plan, synthetic dump/log round-trip, validation and local archive passed');
};
