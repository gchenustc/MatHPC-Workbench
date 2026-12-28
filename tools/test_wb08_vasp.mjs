import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {buildVaspProject,vaspJobs,vaspVersions,potcarInfo} from '../web/structure/vasp-project.mjs';
import {vaspExtraLessons} from '../web/structure/vasp-lessons.mjs';

const frame={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,12]],pbc:[true,true,true],
    atoms:[{element:'Si',position:[0,0,0]},{element:'O',position:[1,1,2]}]};
const path='0 0 0 ! G\n.5 0 0 ! X';
const build=(s={},f=frame,basis='lattice',pot)=>buildVaspProject(f,{path,...s},basis,pot);
const deny=(s,issue,f,basis)=>assert.throws(()=>build(s,f,basis),{issue});
const tags=p=>Object.fromEntries(p.incar.trimEnd().split('\n').map(s=>s.split(/\s+= /)));
const checklist=p=>p.files.at(-1).text;
const files=p=>p.files.map(f=>f.name);
const synthetic=(value,e='Si',trailer='; ENMIN = 253')=>
    'TITEL = PAW_PBE '+e+' synthetic\nVRHFIN = '+e+': fake\nENMAX = '+value+trailer+'\nEnd of Dataset\n';

test('WB07 baseline: 216 original projects are byte-stable and the 24 new 6.6.1 cases change only the target label',()=>{
    // SHA-256 of these exact rows evaluated against the verified WB07 software tree
    // (WB08 isolated base 4f19d5d) before any edits. Includes raw extras and synthetic metadata.
    const p=potcarInfo(['Si','O'].map(e=>synthetic('4.2025D+2',e)).join(''));
    const original=['5.4.4','6.0.0','6.2.0','6.3.0','6.4.0','6.4.1','6.4.3','6.5.0','6.6.0'];
    assert.deepEqual(vaspVersions,[...original,'6.6.1']);
    const rows=[],updated=[];
    for(const version of vaspVersions)for(const job of vaspJobs)for(const mode of [0,1,2]){
        const additional=mode===0?'':mode===1?'ISTART = +2\nSYMPREC = 1E-6\nNBANDS = 16':'LDAU=T\nLDAUL=2 -1\nLDAUU=3 0\nLDAUJ=0 0';
        const f=mode===2&&job!=='phonon'?{...frame,atoms:frame.atoms.map((a,i)=>i?a:{...a,movable:[true,false,true]})}:frame;
        const output=build({job,version,additional},f,'lattice',mode===1?p:undefined).files;
        (version==='6.6.1'?updated:rows).push(output);
    }
    assert.equal(rows.length,216);
    assert.equal(rows.flat().length,1080);
    assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
        'c1d836656066068f1b70a81a87dea287612458285b7c3cf9ec0cbe57ef00c3f1');
    assert.equal(updated.length,24);
    const expected=rows.slice(-24).map(files=>files.map(f=>({...f,
        text:f.text.replace('MatHPC Workbench • VASP 6.6.0','MatHPC Workbench • VASP 6.6.1')})));
    assert.deepEqual(updated,expected);
});

test('F03 defaults are omitted; all five ISYM modes survive eligible profiles, versions and unchanged geometry',()=>{
    for(const version of vaspVersions)for(const job of ['static','relax','cell']){
        const orig=build({version,job});
        assert.equal(tags(orig).ISYM,undefined);
        assert.equal(tags(orig).SYMPREC,undefined);
        for(const mode of [-1,0,1,2,3]){
            const p=build({version,job,symmetry:mode});
            assert.equal(tags(p).ISYM,String(mode));
            assert.equal(p.poscar,orig.poscar);
            assert.equal(p.k.text,orig.k.text);
        }
        const p=build({version,job,symmetry:'3',symprec:'1D-6'});
        assert.equal(tags(p).SYMPREC,'0.000001');
        assert.match(checklist(p),/Reference: https:\/\/vasp.at\/wiki\/ISYM/);
        assert.match(checklist(p),/Check|check.*OUTCAR/);
    }
    for(const job of vaspJobs.filter(x=>!['static','relax','cell'].includes(x))){
        deny({job,symmetry:1},'invalidOption');
        deny({job,symprec:1e-7},'invalidOption');
        assert.equal(tags(build({job})).ISYM,['nvt','nve','bands'].includes(job)?'0':undefined);
    }
});
test('F03 shares no settings with extra tags, catches inactive tolerance and restores original valid preview',()=>{
    assert.equal(tags(build({symprec:1e-6})).ISYM,undefined);
    assert.equal(tags(build({additional:'ISYM=3',symprec:1e-6})).ISYM,'3');
    for(const symmetry of [4,[2],null,false])deny({symmetry},'symmetryMode');
    for(const symprec of [0,-1,NaN,Infinity,[],null,'1e-999','bad'])deny({symprec},'number');
    for(const symmetry of [-1,0]){
        deny({symmetry,symprec:.001},'symmetryTolerance');
        deny({symmetry,additional:'SYMPREC=1e-5'},'symmetryTolerance');
        deny({symprec:1e-6,additional:'ISYM='+symmetry},'symmetryTolerance');
    }
    deny({symmetry:2,additional:'ISYM=3'},'duplicate');
    deny({symprec:1e-5,additional:'SYMPREC=1e-4'},'duplicate');
    assert.equal(tags(build({additional:'ISYM=0\nSYMPREC=1E-5'})).SYMPREC,'1E-5');
    assert.equal(tags(build({symmetry:2,symprec:1e-5})).ISYM,'2');
});
test('F04 reports exact 5 displacement count or unreduced 6 bound with actual written POTIM',()=>{
    for(const version of vaspVersions)for(const method of [5,6])for(const nfree of [1,2,4]){
        const p=build({job:'phonon',version,phononMethod:method,phononNfree:nfree,displacement:'1.25D-2'});
        const t=tags(p);
        assert.deepEqual([t.IBRION,t.NFREE,t.POTIM,t.ISIF,t.NSW,t.NWRITE],[String(method),String(nfree),'0.0125','2','1','3']);
        assert.deepEqual(p.vibration,{method,nfree,potim:.0125,directions:6,displacements:6*nfree,upperBound:method===6,extended:true});
        assert.match(checklist(p),new RegExp((method===6?'up to ':'; ')+6*nfree+' displaced configurations'));
        assert.match(checklist(p),/POTIM = 0\.0125 Å/);
        assert.equal(p.warnings.includes('phononOneSided'),nfree===1);
        assert.match(checklist(p),/VASP can replace an excessively large POTIM/);
    }
    const p=build({job:'phonon'});
    assert.equal(p.vibration.extended,false);
    assert.doesNotMatch(checklist(p),/\d+ displaced configurations/);
});
test('F04 constraints: exact Cartesian free subspace, permutations, tilted subspace and no motion',()=>{
    const rotate={...frame,cell:[[0,4,0],[0,0,5],[10,0,0]],
        atoms:[{...frame.atoms[0],movable:[true,false,false]}, {...frame.atoms[1],movable:[false,false,false]}]};
    const s={job:'phonon',phononMethod:5,phononNfree:4};
    const p=build(s,rotate);
    assert.equal(p.vibration.directions,1);
    assert.equal(p.vibration.displacements,4);
    assert.match(p.poscar,/\nDirect\n[^\n]+ F T F\n[^\n]+ F F F\n$/);
    assert.match(checklist(p),/Cartesian Hessian components/);
    assert.ok(p.warnings.includes('phononMapped'));
    assert.match(build(s,rotate,'cartesian').poscar,/\nDirect\n[^\n]+ T F F\n[^\n]+ F F F\n$/);
    deny({...s,phononMethod:6},'phononFixed',rotate);
    const skew={...rotate,cell:[[4,1,0],[0,4,0],[0,0,12]]};
    deny(s,'phononAxes',skew);
    assert.doesNotThrow(()=>build(s,skew,'cartesian'));
    const skewXY={...skew,atoms:[{...skew.atoms[0],movable:[true,true,false]},skew.atoms[1]]};
    assert.equal(build(s,skewXY).vibration.displacements,8);
    deny(s,'phononNoDirections',{...rotate,atoms:rotate.atoms.map(a=>({...a,movable:[false,false,false]}))});
    assert.deepEqual(rotate.atoms[0].movable,[true,false,false]);
});
test('F04 refuses invalid stencil, mode, step, symmetry conflict and duplicate raw options',()=>{
    for(const phononMethod of [1,7,[5],null])deny({job:'phonon',phononMethod},'invalidOption');
    for(const phononNfree of [0,3,[2],null])deny({job:'phonon',phononNfree},'phononStencil');
    for(const displacement of ['',0,-1,[.1],'1e-999'])deny({job:'phonon',phononMethod:5,displacement},'number');
    deny({job:'relax',phononMethod:5},'invalidOption');
    for(const value of [0,-1,6,'bad'])deny({job:'phonon',phononMethod:6,additional:'ISYM='+value},'phononSymmetry');
    deny({job:'phonon',phononMethod:5,additional:'NFREE=4'},'duplicate');
    deny({job:'phonon',phononMethod:5,additional:'POTIM=.01'},'reserved');
    deny({job:'phonon',phononMethod:5,additional:'IBRION=6'},'reserved');
    assert.equal(tags(build({job:'phonon',additional:'ISYM=0'})).ISYM,'0');
    assert.equal(tags(build({job:'phonon',phononMethod:5,additional:'ISYM=0'})).ISYM,'0');
});
test('BV1 refuses unsupported ISTART enum and malformed values, preserving valid raw syntax',()=>{
    for(const value of ['4','bad','-1','1.0','1D0'])deny({additional:'ISTART = '+value},'restartTag');
    for(const value of ['0','1','+2','03','3']){
        const p=build({additional:'ISTART = '+value});
        assert.equal(tags(p).ISTART,value);
        assert.equal(p.compatibility.unchecked[0],'ISTART');
    }
    deny({restart:'wave',additional:'ISTART=2'},'duplicate');
    assert.equal(tags(build({restart:'wave'})).ISTART,'1');
});
test('BV2 checks entire ENMAX field; retain numeric forms and manifest only',()=>{
    for(const value of ['400bad','400.0.1','400 500','400D+','Infinity','0','-4'])
        assert.throws(()=>potcarInfo(synthetic(value)),{issue:'potcar'});
    for(const [value,tail] of [['400.25'],['4.0025D+2'],['4.0025e+2'],['400.25',''],['400.25 ','; ENMIN = 253']]){
        const p=build({},frame,'lattice',potcarInfo(synthetic(value,'Si_pv',tail).replace('VRHFIN = Si_pv','VRHFIN = Si')+
            synthetic(value,'O',tail)));
        assert.equal(p.pot.maximum,400.25);
        assert.equal(p.pot.suggested,401);
        assert.deepEqual(files(p),['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
        assert.equal(p.files.find(x=>x.name==='POTCAR.spec').text,'Si_pv\nO\n');
        assert.doesNotMatch(JSON.stringify(p.files),/TITEL|VRHFIN|End of Dataset/);
    }
});
test('F03/F04 lessons are bilingual and identify authoritative version and stencil boundaries',()=>{
    for(const id of ['ISYM','SYMPREC','IBRION','NFREE']){
        const [card,...duplicates]=vaspExtraLessons.filter(c=>c.id===id);
        assert.ok(card);
        assert.equal(duplicates.length,0);
        for(const key of ['title','meaning','system','example','check','version'])
            for(const lang of ['en','zh'])assert.ok(card[key][lang].length>1,id+'/'+key+'/'+lang);
        assert.ok(card.sources.includes('https://vasp.at/wiki/'+id));
    }
});
