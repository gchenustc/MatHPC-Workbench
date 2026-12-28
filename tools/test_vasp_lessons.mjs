import assert from 'node:assert/strict';
import test from 'node:test';
import {inputLessons,findInputLessons} from '../web/structure/input-guide.mjs';
import {vaspExtraLessons,vaspOutputGuide} from '../web/structure/vasp-lessons.mjs';
import {vaspDefaults,buildVaspProject} from '../web/structure/vasp-project.mjs';
import {vaspGeneratedInventory} from '../web/structure/vasp-project-inventory.mjs';

const all=[...inputLessons('vasp'),...vaspExtraLessons];
test('VASP case studies extend the shared course without overriding existing topics',()=>{
    assert.equal(new Set(all.map(item=>item.id)).size,all.length);
    for(const id of ['ENCUT','EDIFF','ISMEAR','KPOINTS','POTCAR','MAGMOM','ISIF','ICHARG','LSORBIT','LNONCOLLINEAR',
        'EDIFFG','PSTRESS','POTIM','NEDOS','EMIN','EMAX','LORBIT','LCHARG','LWAVE','ALGO','LASPH','ADDGRID','METAGGA','IVDW','LH5','LWANNIER90']){
        assert.equal(findInputLessons(all,id)[0].id,id);
    }
    for(const item of vaspExtraLessons){
        for(const key of ['title','meaning','example','system','check','version']){
            assert.ok(item[key].en && item[key].zh,item.id+': '+key);
            assert.doesNotMatch(item[key].en,/[\u4e00-\u9fff]/);
        }
        assert.ok(item.defaults);
        const pages={KPOINTS_SHIFT:'KPOINTS#Regular_k-point_mesh',KPOINTS_WEIGHTED:'KPOINTS#Explicit_k-point_mesh',SMALL_STRAIN:'ISIF'};
        assert.ok(item.sources.includes('https://vasp.at/wiki/'+(pages[item.id]||item.id)),item.id);
    }
});

test('VASP lessons distinguish engine defaults, examples, units and build requirements',()=>{
    const lesson=id=>all.find(item=>item.id===id);
    assert.equal(lesson('NEDOS').defaults,'301');
    assert.match(lesson('NEDOS').example.en,new RegExp(String(vaspDefaults('dos').nedos)));
    assert.match(lesson('POTIM').unit,/fs.*Å/);
    assert.match(lesson('PSTRESS').example.en,/2 GPa.*20 kbar/);
    assert.match(lesson('METAGGA').version.en,/5\.4\.4 patch 4.*6\.2\.0/);
    assert.match(lesson('IVDW').version.en,/DFT-D4.*libMBD.*simple-DFT-D3/);
    assert.match(lesson('LH5').version.en,/6\.0.*HDF5.*6\.2/);
    assert.equal(findInputLessons(all,'补丁 R2SCAN')[0].id,'METAGGA');
    assert.equal(findInputLessons(all,'hydrostatic')[0].id,'PSTRESS');
});

// Hand-checkable teaching fixture, not a VASP run or a measured DOS.
const frame={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],origin:[0,0,0],pbc:[true,true,true],
    atoms:[{element:'Si',position:[0,0,0]}]};
const english=(_,en)=>en, chinese=zh=>zh;
const plan=(options,tr=english)=>vaspOutputGuide(buildVaspProject(frame,options),tr);
const rows=p=>Object.fromEntries(p.outputs);

test('ISTART = 3 requires both prediction files, regardless of output switches or task',()=>{
    for(const job of ['static','relax','cell','nve','nvt','dos','phonon','bands']){
        for(const value of ['0','1','2','3','+03']){
            const p=buildVaspProject(frame,{job,additional:'istart = '+value,writeWave:value==='3',path:'0 0 0 ! G\n.5 0 0 ! X'});
            const inv=vaspGeneratedInventory(p),full=Number(value)===3;
            const required=inv.required.map(r=>r.name);
            assert.equal(required.includes('WAVECAR'),Number(value)>0);
            assert.equal(required.includes('TMPCAR'),full);
            assert.equal(required.includes('CHGCAR'),job==='bands');
            assert.equal(inv.expected.some(r=>r.name==='TMPCAR'),false);
            assert.ok(!p.files.some(f=>['WAVECAR','TMPCAR'].includes(f.name)));
            const checklist=p.files.find(f=>f.name==='CHECKLIST.txt').text;
            assert.equal(checklist.includes('TMPCAR'),full);
            if(full)assert.match(checklist,/ISTART = 3.*WAVECAR.*TMPCAR.*stop/i);
            for(const tr of [english,chinese]){
                const {needs}=vaspOutputGuide(p,tr);
                assert.equal(needs.some(s=>s.includes('TMPCAR')),full);
                if(full)assert.match(needs.join('\n'),tr===english?/WAVECAR.*TMPCAR.*stop/i:/WAVECAR.*TMPCAR.*中止/);
            }
        }
    }
});

test('Manual LPARD survives as postprocessing only, never as an ionic run or a separate workflow',()=>{
    const additional='lpard = .True. ! postprocessing\nIBAND = 4\nLSEPB = .FALSE.';
    for(const job of ['relax','cell','nve','nvt','dos','bands','phonon']){
        const opts={job,path:'0 0 0 ! G\n.5 0 0 ! X'};
        assert.throws(()=>buildVaspProject(frame,{...opts,additional}),e=>e.field==='extra'&&e.subject==='LPARD');
        assert.match(buildVaspProject(frame,{...opts,additional:'LPARD=False'}).incar,/LPARD\s*=\s*False/);
    }
    for(const opts of [{job:'nvt',mdThermal:'rescale',mdStages:true},{job:'static',meshMode:'manual',pairMode:'strain'}])
        assert.throws(()=>buildVaspProject(frame,{...opts,additional}),e=>e.field==='extra'&&e.subject==='LPARD');
});

test('Extra LPARD catches unusable selections and still accepts one-ended and reversed energy intervals',()=>{
    const project=(selection,settings={})=>buildVaspProject(frame,{...settings,additional:'LPARD=T\n'+selection});
    for (const [key,values] of [
        ['IBAND',['0','-1','1.5','1 2 0','0*4','2*X','9007199254740993']],
        ['KPUSE',['0 5','1 -1','3a','1.0']],
        ['NBMOD',['-4','0.5','bogus','-1 2','1.0']],
        ['EINT',['1 nan','Inf','1d999','1 2 3','3*1.5','1, ,2']]
    ])for(const value of values)
        assert.throws(()=>project(key+'='+value),e=>e.field==='extra'&&e.subject===key,key+'='+value);
    assert.throws(()=>project('NBMOD=-3'),e=>e.field==='extra'&&e.subject==='EINT');
    assert.throws(()=>project('NBMOD=2'),e=>e.field==='extra'&&e.subject==='IBAND');
    assert.throws(()=>project('IBAND=1 7\nNBANDS=6'),e=>e.field==='extra'&&e.subject==='IBAND');
    for(const selection of ['EINT=0.5','EINT=+1d-1, -1.5','EINT=2*1','NBMOD=-3\nEINT=0.1',
        'NBMOD=0','IBAND=1 2\nNBMOD=-1','IBAND=3*1 +2\nNBMOD=+02','IBAND=1\nNBMOD=-3'])
        assert.equal(project(selection).manualPartial,'PARCHG',selection);
    const kp=project('KPUSE=1 4 7\nIBAND=1 2');
    assert.match(kp.files.find(f=>f.name==='CHECKLIST.txt').text,/KPUSE.*ISYM/);
    for(const t of [chinese,english])assert.match(vaspOutputGuide(kp,t).needs.join(' '),/KPUSE.*ISYM/);
    assert.equal(project('KPUSE=1').manualPartial,'CHGCAR');
    assert.equal(buildVaspProject(frame,{additional:'LPARD=F\nNBMOD=-3'}).manualPartial,undefined);
});

test('Partial postprocessing cannot silently replace a selected property calculation',()=>{
    for(const [field,value] of [['projection',true],['locpot','total'],['aecharge',true],['elf',true],['optics',true]]){
        const settings={[field]:value,optBands:12};
        assert.throws(()=>buildVaspProject(frame,{...settings,additional:'LPARD=T\nIBAND=1'}),
            e=>e.issue==='responseConflict'&&e.field==='extra'&&e.subject.includes('LPARD'),field);
        assert.doesNotThrow(()=>buildVaspProject(frame,{...settings,additional:'LPARD=F'}));
    }
});

test('Handwritten LPARD lists WAVECAR and the relevant density output without promising a new SCF',()=>{
    for(const restart of ['fresh','wave','charge','both']){
        const p=buildVaspProject(frame,{restart,additional:'LPARD=T\nIBAND=4'});
        assert.doesNotMatch(p.files.find(f=>f.name==='CHECKLIST.txt').text,/No WAVECAR|fresh start|SCF seed/);
        assert.equal(vaspGeneratedInventory(p).required.filter(r=>r.name==='WAVECAR').length,1);
    }
    const h5={additional:'LPARD=T\nIBAND=4\nLPARDH5=T'};
    assert.throws(()=>buildVaspProject(frame,{...h5,version:'6.4.3'}),e=>e.issue==='version'&&e.subject.includes('LPARDH5'));
    assert.throws(()=>buildVaspProject(frame,{...h5,version:'6.5.0',hdf5:'no'}),e=>e.issue==='dependency');
    const valence=buildVaspProject(frame,{version:'6.5.0',additional:'LPARD=T\nNBMOD=-1\nLPARDH5=T'});
    assert.deepEqual(vaspGeneratedInventory(valence).expected.map(r=>r.name),['OUTCAR','CHGCAR']);
    for(const [extra,name] of [['','CHGCAR'],['\nIBAND=4','PARCHG'],['\nIBAND=4\nLSEPK=T','PARCHG.*.*'],['\nEINT=-2 1\nLPARDH5=T','vaspout.h5']]){
        const p=buildVaspProject(frame,{version:'6.5.0',additional:'LPARD=T'+extra,writeWave:true});
        const inv=vaspGeneratedInventory(p);
        assert.deepEqual(inv.required.map(r=>r.name),['POTCAR','WAVECAR']);
        assert.deepEqual(inv.expected.map(r=>r.name),['OUTCAR',name]);
        assert.match(p.incar,/LPARD\s+= T/);
        assert.match(p.files.find(f=>f.name==='CHECKLIST.txt').text,/LPARD.*postprocessing.*WAVECAR/);
        for(const tr of [english,chinese]){
            const g=vaspOutputGuide(p,tr);
            assert.match(g.needs.join(' '),/WAVECAR/);
            assert.deepEqual(g.outputs.map(([n])=>n),[name]);
            assert.match(g.outputs[0][1],tr===english?/postprocessing/i:/后处理/);
        }
    }
});

test('Hand example: referenced window + matching Fermi energy → manual bounds, nominal samples and no ZIP results',()=>{
    const lesson=id=>all.find(item=>item.id===id);
    const [lo,hi]=[-2,3].map(energy=>energy+5);
    assert.match(lesson('EMIN').example.en,/E_F = 5 eV.*EMIN = 3.*EMAX = 8/);
    assert.match(lesson('EMAX').example.en,/501.*0\.01 eV/);
    assert.match(lesson('LORBIT').example.en,/DOSCAR.*PROCAR/);
    assert.match(lesson('LWAVE').check.en,/does not read/);
    assert.equal(lesson('LCHARG').sources.includes('https://vasp.at/wiki/CHGCAR'),true);
    const project=buildVaspProject(frame,{job:'dos'});
    const before=structuredClone(project.files);
    const fixture={...project,dosGrid:{source:'manual',emin:lo,emax:hi,nedos:501,step:(hi-lo)/500}};
    for(const tr of [english,chinese]){
        const p=vaspOutputGuide(fixture,tr);
        assert.deepEqual(p.exported,['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
        assert.match(p.needs[0],/^POTCAR/);
        assert.match(p.grid,/3 … 8 eV.*501.*0\.01 eV/);
        assert.deepEqual(Object.keys(rows(p)),['DOSCAR','PROCAR','CHGCAR','WAVECAR']);
        assert.match(rows(p).PROCAR,/LORBIT = 11/);
        if(tr===english)assert.doesNotMatch(JSON.stringify(p),/[\u4e00-\u9fff]/);
    }
    assert.deepEqual(project.files,before);
    const raw=dosGrid=>vaspOutputGuide({...project,dosGrid},english).grid;
    assert.match(raw({source:'additional',nedos:101,emin:-5,emax:0,step:.05}),/Extra tags.*-5 … 0.*0\.05 eV/);
    assert.match(raw({source:'additional',nedos:101,emin:5,emax:0,reversed:true}),/Reversed.*verify/);
    assert.doesNotMatch(raw({source:'auto',nedos:2001}),/ΔE|NaN|undefined/);
});

test('Output guidance distinguishes path input from output switches and checks actual extra projection tags',()=>{
    const path=plan({job:'bands',path:'0 0 0 ! G\n.5 0 0 ! X'});
    assert.match(path.needs[1],/CHGCAR.*ICHARG = 11.*SCF/);
    assert.match(rows(path).CHGCAR,/FALSE.*not requested/);
    assert.match(rows(path).DOSCAR,/unsuitable/);
    assert.match(rows(plan({job:'nve'})).DOSCAR,/static dense/);
    const p=plan({job:'static',writeWave:true,additional:'ISTART = 1'});
    assert.match(p.needs[1],/WAVECAR/);
    assert.match(rows(p).PROCAR,/No projections/);
    assert.match(rows(p).CHGCAR,/first total-density/);
    assert.match(rows(p).WAVECAR,/compatible restarts/);
    assert.match(rows(plan({additional:'lorbit = 11'})).PROCAR,/LORBIT = 11/);
    assert.match(rows(plan({additional:'LORBIT = 1'})).PROCAR,/RWIGS/);
    assert.match(plan({version:'6.4.1',additional:'LKPOINTS_OPT = .T.'}).needs[1],/KPOINTS_OPT/);
});

test('Legacy charge and wave files are not promised when HDF5 output is requested',()=>{
    const opts={version:'6.4.1',writeWave:true};
    const redirected=rows(plan({...opts,additional:'LH5 = TRUE'}));
    for(const k of ['CHGCAR','WAVECAR'])assert.match(redirected[k],/vaspwave\.h5.*legacy/);
    const mixed=rows(plan({...opts,additional:'LCHARGH5 = T'}));
    assert.match(mixed.CHGCAR,/LCHARGH5.*version and build/);
    assert.doesNotMatch(mixed.WAVECAR,/vaspwave/);
});

const modern={version:'6.6.1',hdf5:'yes'};
const names=items=>items.map(r=>r.name).sort();
// https://vasp.at/wiki/Restart_and_output_files_cheat_sheet#Overview_table
// LWAVE LCHARG LH5 LCHARGH5  →  WAVECAR CHGCAR /wave /charge (in wiki order).
const outputMatrix=[
    ['1100','1100'],['1101','1101'],['1000','1000'],['1001','1001'],
    ['0100','0100'],['0101','0101'],['0000','0000'],['0001','0001'],
    ['1110','0010'],['1111','0011'],['1010','0010'],['1011','0011'],
    ['0110','0000'],['0111','0001'],['0010','0000'],['0011','0001']
];
const flags=bits=>Array.from(bits,b=>b==='1');
const tag=(name,on)=>name+'='+(on?'.TRUE.':'.FALSE.');
const noTau=/no legacy|not requested|not written|未请求|未写|不生成/i;
test('VASP 6.5 and 6.6 output tables include implicit HDF5 defaults and SCAN kinetic density',()=>{
    for(const version of ['6.5.0','6.6.1'])for(const [input,result] of outputMatrix){
        const [writeWave,writeCharge,h5,chargeH5]=flags(input);
        const [wave,charge,waveGroup,chargeGroup]=flags(result);
        const tau=version==='6.6.1';
        const files=['OUTCAR',wave&&'WAVECAR',charge&&'CHGCAR',tau&&charge&&'TAUCAR',
            (waveGroup||chargeGroup)&&'vaspwave.h5'].filter(Boolean).sort();
        const groups=[waveGroup&&'/wave',chargeGroup&&'/charge',tau&&chargeGroup&&'/kinetic_energy_density'].filter(Boolean).sort();
        const format=[tag('LH5',h5)],density=[tag('LCHARGH5',chargeH5)];
        if(!h5)format.push('');
        if(chargeH5===(h5&&writeCharge))density.push('');
        for(const f of format)for(const d of density){
            const additional=['METAGGA=SCAN',f,d].filter(Boolean).join('\n');
            const p=buildVaspProject(frame,{version,hdf5:'yes',writeWave,writeCharge,additional});
            const label=[version,input,f,d].join(' ');
            assert.deepEqual(names(vaspGeneratedInventory(p).expected),files,label);
            for(const tr of [english,chinese]){
                const out=rows(vaspOutputGuide(p,tr));
                assert.deepEqual((out['vaspwave.h5']?.match(/\/\w+/g)??[]).sort(),groups,label);
                assert.equal('vaspwave.h5' in out,groups.length>0,label);
                assert.match(out.CHGCAR,charge?/LCHARG\s*=\s*\.TRUE\./:writeCharge?/LH5/:/\.FALSE\./,label);
                assert.match(out.WAVECAR,wave?/LWAVE\s*=\s*\.TRUE\./:writeWave?/LH5|vaspwave\.h5/:/\.FALSE\./,label);
                if(!tau)assert.equal(out.TAUCAR,undefined,label);
                else if(charge)assert.match(out.TAUCAR,/kinetic.energy density|动能密度/i,label);
                else if(out.TAUCAR)assert.match(out.TAUCAR,noTau,label);
            }
        }
    }
});

test('Explicit LTAU = F suppresses both forms of SCAN kinetic density without suppressing charge',()=>{
    const p=buildVaspProject(frame,{...modern,additional:'METAGGA=SCAN\nLTAU=F\nLCHARGH5=T'});
    assert.deepEqual(names(vaspGeneratedInventory(p).expected),['CHGCAR','OUTCAR','vaspwave.h5']);
    for(const tr of [english,chinese]){
        const out=rows(vaspOutputGuide(p,tr));
        assert.deepEqual(out['vaspwave.h5'].match(/\/\w+/g),['/charge']);
        if(out.TAUCAR)assert.match(out.TAUCAR,noTau);
    }
});

test('Bader can retain CHGCAR alongside HDF5 charge, but cannot redirect it',()=>{
    for(const version of ['6.5.0','6.6.1']){
        const opts={version,hdf5:'yes',aecharge:true,additional:'LCHARGH5=T'};
        const p=buildVaspProject(frame,opts);
        assert.match(p.incar,/LAECHG\s+= \.TRUE\./);
        const files=names(vaspGeneratedInventory(p).expected);
        assert.ok(files.includes('CHGCAR')&&files.includes('vaspwave.h5'));
        assert.match(rows(vaspOutputGuide(p,english))['vaspwave.h5'],/\/charge/);
        assert.throws(()=>buildVaspProject(frame,{...opts,additional:'LH5=T'}),e=>e.issue==='baderH5');
    }
});

test('LWAVEH5 has no effect on legacy or HDF5 wavefunction output from 6.4.3',()=>{
    for(const version of ['6.4.3','6.5.0','6.6.1']){
        const opts={version,hdf5:'yes',writeWave:true,writeCharge:false,additional:'LWAVEH5=F'};
        const p=buildVaspProject(frame,opts);
        assert.ok(names(vaspGeneratedInventory(p).expected).includes('WAVECAR'));
        const h5=buildVaspProject(frame,{...opts,additional:'LH5=T\nLWAVEH5=F'});
        assert.deepEqual(names(vaspGeneratedInventory(h5).expected),['OUTCAR','vaspwave.h5']);
        assert.match(rows(vaspOutputGuide(h5,english))['vaspwave.h5'],/\/wave/);
    }
});

test('HDF5 wave restart and SCAN charge seed distinguish required files from optional TAUCAR',()=>{
    const p=buildVaspProject(frame,{...modern,restart:'both',additional:'METAGGA=SCAN\nLH5=T'});
    assert.match(p.incar,/ISTART\s+= 1\b/);
    assert.match(p.incar,/ICHARG\s+= 1\b/);
    assert.deepEqual(names(vaspGeneratedInventory(p).required),['CHGCAR','POTCAR','vaspwave.h5']);
    for(const tr of [english,chinese]){
        const {needs}=vaspOutputGuide(p,tr);
        assert.match(needs.join('\n'),/vaspwave\.h5/);
        assert.match(needs.join('\n'),/CHGCAR/);
        assert.match(needs.find(s=>s.includes('TAUCAR')),/optional|可选/i);
    }
});

test('Hybrid MD warns about extrapolated charge and rules out fixed-density bands',()=>{
    const p=buildVaspProject(frame,{...modern,job:'nvt',writeCharge:true,additional:'LHFCALC=T'});
    const checklist=p.files.find(f=>f.name==='CHECKLIST.txt').text;
    for(const text of [checklist,...[english,chinese].map(tr=>rows(vaspOutputGuide(p,tr)).CHGCAR)]){
        assert.match(text,/extrapolat|外推/i);
        assert.match(text,/ICHARG\s*=\s*11|zero.weight|零权重|KPOINTS_OPT/i);
        assert.doesNotMatch(text,/For fixed.density bands,\s*(first|run|converge)/i);
    }
});
