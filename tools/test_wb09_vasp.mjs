import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVaspProject,vaspJobs,vaspVersions} from '../web/structure/vasp-project.mjs';
import {vaspExtraLessons,vaspOutputGuide} from '../web/structure/vasp-lessons.mjs';

const frame={units:'angstrom',cell:[[4,0,0],[0,4,0],[0,0,4]],pbc:[true,true,true],pbcKnown:[true,true,true],
    atoms:[{element:'Mg',position:[0,0,0]},{element:'O',position:[2,2,2]}]};
const path='0 0 0 ! G\n0.5 0 0 ! X';
const build=(s={},f=frame)=>buildVaspProject(f,{path,...s});
const tags=p=>Object.fromEntries(p.incar.trimEnd().split('\n').map(s=>s.split(/\s+= /)));
const check=(p,expected)=>{const all=tags(p);for(const [key,want] of Object.entries(expected))assert.equal(all[key],want,key);};
const partial={partialCharge:true,parchgBands:'4 5',waveMatched:true};
const dfpt={dfpt:true,bulkGap:true};
const guide=(p,en)=>vaspOutputGuide(p,(zh,e)=>en?e:zh);
const files=['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt'];
const deny=(s,issue,field,f)=>assert.throws(()=>build(s,f),{issue,field});

test('F03 uses existing WAVECAR, preserves geometry and KPOINTS, and chooses combined or split traditional PARCHG',()=>{
    for(const version of vaspVersions)for(const splitBands of [false,true]){
        const base=build({version,spin:2,mag:{Mg:'1',O:'0'},additional:'NBANDS = 8'});
        const p=build({...partial,version,splitBands,writeWave:true,spin:2,mag:{Mg:'1',O:'0'},additional:'NBANDS = 8'});
        check(p,{LPARD:'.TRUE.',IBAND:'4 5',LSEPB:splitBands?'.TRUE.':'.FALSE.',LSEPK:'.FALSE.',ISTART:'1',ICHARG:'0',
            IBRION:'-1',NSW:'0',LWAVE:'.FALSE.',LCHARG:'.FALSE.',ISPIN:'2',NBANDS:'8',NBMOD:undefined,LPARDH5:undefined,LEPSILON:undefined});
        assert.equal(p.poscar,base.poscar);
        assert.equal(p.k.text,base.k.text);
        assert.equal(tags(base).LCHARG,'.TRUE.');
        assert.deepEqual(p.files.map(f=>f.name),files);
        assert.deepEqual(p.response,{kind:'parchg',bands:[4,5],split:splitBands});
        assert.match(p.files.at(-1).text,/converged legacy WAVECAR/);
        for(const en of [false,true]){
            const out=guide(p,en);
            assert.deepEqual(out.exported,files);
            assert.equal(out.outputs.length,1);
            assert.equal(out.outputs[0][0],splitBands?'PARCHG.<band>.ALLK':'PARCHG');
            if(splitBands)assert.match(out.outputs[0][1],/PARCHG\.0004\.ALLK/);
            assert.ok(out.needs.some(s=>s.startsWith('WAVECAR')));
        }
    }
    check(build({...partial,parchgBands:' 1, 02  \t5 '}),{IBAND:'1 2 5'});
});

test('F03 refuses ambiguous indices, missing provenance, incompatible data selection or write outputs',()=>{
    for(const v of ['', '0', '-1', '4.5', '4e1', '1-3', '4,', '4,,5','4 004','10000','4; LWAVE=T',
        '4 ! 5',1,[],null,Array.from({length:257},(_,i)=>i+1).join(' ')])
        deny({...partial,parchgBands:v},'parchgBands','parchgBands');
    deny({...partial,waveMatched:false},'waveMatched','waveMatched');
    deny({...partial,additional:'NBANDS=4'},'parchgLimit','parchgBands');
    deny({...partial,restart:'wave'},'responseSeed','restart');
    for(const [additional,issue] of [
        ['ISTART=0','responseExtra'],['LPARD=F','responseExtra'],['IBAND=10','responseExtra'],
        ['NBMOD=-3','responseExtra'],['EINT=-1 0','responseExtra'],['KPUSE=1','responseExtra'],
        ['LSEPB=T','responseExtra'],['LSEPK=T','responseExtra'],['LPARDH5=T','responseExtra'],
        ['LCALCEPS=T','responseExtra'],['LH5=T','responseExtra'],['LKPOINTS_OPT=T','responseExtra'],
        ['LWAVEH5=T','responseExtra'],['LELF=T','responseExtra'],['LSORBIT=T','reserved']])
        assert.throws(()=>build({...partial,additional}),{issue});
    deny({...partial,optics:true},'responseConflict','optics');
    deny({...partial,aecharge:true},'responseConflict','aecharge');
    deny({...partial,projection:true},'responseConflict','projection');
    deny({...partial,dfpt:true,bulkGap:true},'responseConflict','dfpt');
    assert.throws(()=>build({...partial,splitBands:'false'}),{issue:'boolean',subject:'splitBands'});
});

test('F04 prepares clamped-ion DFPT with LRPA off and no ionic, optical or assumed empty-state calculation',()=>{
    for(const version of vaspVersions){
        const options={version,meshMode:'manual',mesh:[6,6,6],ediff:1e-8,additional:'GGA=PE\nKPAR=1\nNCORE=1'};
        const p=build({...options,...dfpt});
        check(p,{LEPSILON:'.TRUE.',LRPA:'.FALSE.',LOPTICS:undefined,LPARD:undefined,IBRION:'-1',NSW:'0',
            ISTART:'0',ICHARG:'2',ISPIN:'1',ISMEAR:'0',LREAL:'.FALSE.',NBANDS:undefined,CSHIFT:undefined,LVACPOTAV:undefined});
        assert.equal(p.poscar,build(options).poscar);
        assert.match(p.k.text,/Gamma\n6 6 6/);
        assert.deepEqual(p.files.map(f=>f.name),files);
        assert.match(p.files.at(-1).text,/ion-clamped static dielectric.*Born effective charge/);
        assert.deepEqual(p.response,{kind:'dfpt'});
        for(const en of [false,true]){
            const outputs=guide(p,en).outputs;
            assert.ok(outputs.some(([name,use])=>name==='OUTCAR · LEPSILON'&&(en?/dimensionless.*no ionic/is:/无量纲.*不含离子/).test(use)));
            assert.ok(!outputs.some(([name])=>name.includes('LOPTICS')));
        }
    }
});

test('F04 rejects unsupported jobs, materials, functionals, ionic/optical/restart and parallel modes',()=>{
    for(const job of vaspJobs.filter(j=>j!=='static')){
        deny({...dfpt,job},'responseTask','job');
        deny({...partial,job},'responseTask','job');
    }
    deny({...dfpt,bulkGap:false},'bulkGap','bulkGap');
    deny({...dfpt,threeD:true},'bulkGap','dfpt',{...frame,pbc:[true,true,false]});
    deny({...dfpt,spin:2,mag:{Mg:'1',O:'1'}},'dfptSpin','spin');
    deny({...dfpt,smear:-1},'dfptSmear','smear');
    deny({...dfpt,ivdw:'12'},'dfptFunctional','ivdw');
    deny({...dfpt,optics:true},'responseConflict','optics');
    deny({...dfpt,plusU:true},'responseConflict','plusU');
    deny({...dfpt,dipoleAxis:'3'},'responseConflict','dipoleAxis');
    deny({...dfpt,restart:'wave'},'responseSeed','restart');
    for(const additional of ['LHFCALC=T','METAGGA=SCAN','XC=LIBXC','LUSE_VDW=T','LDAU=T','NELECT=8','FERWE=4*1.0','EBREAK=1.0','NPAR=1','NBANDS=20','IALGO=38'])
        deny({...dfpt,additional},'dfptExtra','extra');
    for(const additional of ['LCALCEPS=T','LOPTICS=T','LRPA=T','LPARD=T','LPEAD=T','ISTART=1'])
        deny({...dfpt,additional},'responseExtra','extra');
    for(const additional of ['NCORE=2','KPAR=2'])deny({...dfpt,additional},'dfptParallel','extra');
    deny({...dfpt,additional:'GGA=BF'},'dfptFunctional','extra');
    deny({...dfpt,additional:'ALGO=Fast'},'dfptAlgorithm','extra');
    deny({...dfpt,symmetry:'-1'},'dfptSymmetry','symmetry');
    assert.doesNotThrow(()=>build({...dfpt,symmetry:'2',additional:'GGA=PS\nLASPH=T\nALGO=Normal'}));
});

test('disabled presets preserve existing custom tag behavior; lessons include two languages and official sources',()=>{
    const extras='LPARD = .TRUE.\nIBAND = 4\nLSEPB = .FALSE.';
    assert.deepEqual(build({additional:extras,parchgBands:'invalid',waveMatched:true,splitBands:true,bulkGap:true}).files,
        build({additional:extras}).files);
    for(const id of ['LPARD','LEPSILON']){
        const lesson=vaspExtraLessons.find(x=>x.id===id);
        for(const key of ['title','meaning','example','check','version']){
            assert.match(lesson[key].zh,/[\u4e00-\u9fff]/,id+' '+key+' zh');
            assert.match(lesson[key].en,/[A-Za-z]/,id+' '+key+' en');
        }
        assert.ok(lesson.sources.every(x=>/^https:\/\/vasp\.at\//.test(x)));
    }
});
