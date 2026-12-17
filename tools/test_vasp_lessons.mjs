import assert from 'node:assert/strict';
import test from 'node:test';
import {inputLessons,findInputLessons} from '../web/structure/input-guide.mjs';
import {vaspExtraLessons,vaspOutputGuide} from '../web/structure/vasp-lessons.mjs';
import {vaspDefaults,buildVaspProject} from '../web/structure/vasp-project.mjs';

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
