import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseOutcar,outcarBatch} from '../web/structure/vasp-output.mjs';
import {parseElectronicSource} from '../web/structure/vasp-electronic.mjs';
import {jointConvergenceMap,jointConvergenceDat} from '../web/structure/vasp-convergence-map.mjs';

const input=text=>{
    const data=Buffer.from(text);
    return {size:data.length,read:async(i,n)=>data.subarray(i,i+n)};
};
const poscar='Si\n1\n4 0 0\n0 4 0\n0 0 4\nSi\n2\nDirect\n0 0 0\n0.5 0.5 0.5\n';
async function grid(cuts=[400,500],meshes=[[2,2,1],[4,4,1]],header='',{edit=s=>s,structureText=poscar}={}) {
    const structure=await parseElectronicSource('structure',input(structureText));
    const items=[],metadata=new Map();
    for (const encut of cuts) for (const mesh of meshes) {
        const k=mesh.join(' '),path='/Si/'+encut+'-'+mesh.join('x')+'/OUTCAR';
        const high=encut===cuts.at(-1) && mesh===meshes.at(-1);
        const out=[
            'vasp.5.4.4',header,'TITEL = PAW_PBE Si test','LEXCH = PE','VRHFIN =Si:','ions per type = 2',
            'NIONS = 2 NSW = 0 IBRION = -1 EDIFF = 1E-06 ISPIN = 1 ISMEAR = 0 SIGMA = .05',
            'NELM = 60 NELECT = 8 ISIF = 2 ENCUT = '+encut,'generate k-points for: '+k,
            'volume of cell : 64','direct lattice vectors reciprocal lattice vectors',
            '4 0 0 .25 0 0','0 4 0 0 .25 0','0 0 4 0 0 .25',
            '---- Iteration 1(1)','aborting loop because EDIFF is reached',
            'external pressure = '+(high?'3.2':'3.0')+' kB',
            'POSITION TOTAL-FORCE (eV/Angst)','------','0 0 0 .001 0 0',
            high?'2 2 2 0 .045 0':'2 2 2 .03 .04 0','------',
            'FREE ENERGIE OF THE ION-ELECTRON SYSTEM','free energy TOTEN = '+(high?'-10.2':'-10.21')+' eV',
            'energy without entropy = -10 energy(sigma->0) = '+(high?'-10':'-9.998'),
            'General timing and accounting informations for this job:',''
        ].join('\n');
        const result=outcarBatch(await parseOutcar(input(edit(out,items.length))));
        items.push({path,run:result.runs[0],records:result.records});
        const grid=await parseElectronicSource('kpoints',input('mesh\n0\nGamma\n'+k+'\n0 0 0\n'));
        metadata.set(path,{structure:structuredClone(structure),grid,structureSource:'POSCAR'});
    }
    const referencePath=items.at(-1).path;
    const map=opts=>jointConvergenceMap(items,{metadata,referencePath,...opts});
    return {items,metadata,map,referencePath};
}

test('static POSITION evidence must agree with the corresponding POSCAR, including the reference',async()=>{
    const single=(mutate,reference=false)=>grid(undefined,undefined,'',{edit:(raw,i)=>i===(reference?3:0)?mutate(raw):raw});
    const move=raw=>raw.replace('2 2 2 ','2.5 2 2 ');
    const moved=(await single(move)).map();
    assert.equal(moved.rows[0].status,'conflict');
    assert.ok(moved.rows[0].reasons.includes('position_mismatch'));
    assert.deepEqual(moved.rows[0].delta,{});assert.equal(moved.candidates.length,0);
    const wrongRef=(await single(move,true)).map();
    assert.equal(wrongRef.reference,undefined);
    assert.ok(wrongRef.rows.every(r=>!Object.keys(r.delta).length));
    assert.match(jointConvergenceDat(wrongRef),/valid_reference=0/);
    for (const edit of [
        s=>s.replace(/POSITION[\s\S]*?FREE ENERGIE/,'FREE ENERGIE'),
        s=>s.replace('eV/Angst','eV/bohr'),
        s=>s.replace('2 2 2 ','2 2 **** ')
    ]) {
        const missing=(await single(edit)).map();
        assert.equal(missing.rows[0].raw.energy,-9.998);
        assert.equal(missing.rows[0].positions,'unverified');
        assert.equal(missing.candidates.length,0);
    }
});

test('VASP tutorial primitive Si: scaled Cartesian POSCAR, oblique periodic translations and 0.002 angstrom limit',async()=>{
    // https://vasp.at/tutorials/latest/gw/part1/ section 1.2.1. The geometry is
    // transcribed; this SHA-256 identifies our LF test input, not a VASP checksum.
    // All OUTCAR rows and energy values below are synthetic.
    const primitive='Si primitive test\n5.43\n.5 .5 0\n0 .5 .5\n.5 0 .5\nSi\n2\nCartesian\n0 0 0\n.25 .25 .25\n';
    assert.equal(createHash('sha256').update(primitive).digest('hex'),'844b72f6b925df14badf5d7add195599c2af5008622b3cca9c5c8550ce75fbbd');
    // R2=(5.43/4,5.43/4,5.43/4); adding a-b gives (4.0725,1.3575,-1.3575).
    for (const [x,count] of [['4.0725',1],['4.0744',1],['4.0746',0]]) {
        const edit=(text,i)=>text.replace(/volume of cell[\s\S]*?---- Iteration/,[
            'volume of cell : 40.025752','direct lattice vectors reciprocal lattice vectors',
            '2.715 2.715 0 .184162 .184162 -.184162','0 2.715 2.715 -.184162 .184162 .184162',
            '2.715 0 2.715 .184162 -.184162 .184162','---- Iteration'
        ].join('\n')).replace('2 2 2 ',i===0?x+' 1.3575 -1.3575 ':'1.3575 1.3575 1.3575 ');
        const model=(await grid(undefined,undefined,'',{edit,structureText:primitive})).map();
        assert.equal(model.candidates.length,count,x);
        assert.equal(model.rows[0].positions,count?'matched':'mismatch');
    }
});

test('damaged numeric tokens cannot supply a recommendation; valid D/E exponents and explicit TOTEN survive',async()=>{
    for(const [from,to,reason] of [
        ['-9.998','-9.998E-','energy_missing'],['-9.998','-9.998D+','energy_missing'],
        ['-9.998','-9.998.5','energy_missing'],['ENCUT = 400','ENCUT = 400E+','cutoff_missing'],
        ['NELECT = 8','NELECT = 8.0??','settings_missing']
    ]){
        const {map}=await grid(undefined,undefined,'',{edit:(s,i)=>i?s:s.replace(from,to)});
        const model=map(),r=model.rows[0];
        assert.ok(r.reasons.includes(reason),to);assert.deepEqual(r.delta,{});
        assert.equal(model.candidates.length,0);
        if(reason==='energy_missing'){
            assert.equal(r.raw.energy,undefined);assert.equal(map({metric:'toten'}).rows[0].raw.energy,-10.21);
        }
        if(reason==='cutoff_missing')assert.equal(r.encut,undefined);
        if(reason==='settings_missing')assert.equal(r.run.settings.NELECT,undefined);
    }
    const {map}=await grid(undefined,undefined,'',{edit:s=>s.replace('-9.998','-9.998D+00')
        .replace('ENCUT = 400','ENCUT = .4E+03').replace('NELECT = 8','NELECT = 8d0;')});
    assert.equal(map().candidates.length,1);
});

test('synthetic OUTCAR / POSCAR / KPOINTS: signed per-atom energy, Fmax and pressure; no mixing energy conventions',async()=>{
    const {map,items}=await grid();
    const model=map(),first=model.rows[0];
    assert.equal(model.reference.path,items.at(-1).path);
    assert.deepEqual(model.rows.map(r=>r.status),['within','within','within','reference']);
    assert.ok(Math.abs(first.delta.energy-1)<1e-10);
    assert.ok(Math.abs(first.delta.forceMax-.005)<1e-12);
    assert.ok(Math.abs(first.delta.pressure+.2)<1e-12);
    assert.deepEqual(model.candidates.map(r=>r.path),[items[0].path]);
    const tot=map({metric:'toten'});
    assert.ok(Math.abs(tot.rows[0].delta.energy+5)<1e-10);
    assert.equal(tot.rows[0].status,'outside');
    assert.deepEqual(tot.candidates,[]);
    assert.equal(map({thresholds:{energy:1,pressure:.1}}).rows[0].status,'outside');
    assert.equal(map({thresholds:{energy:1,forceMax:.004}}).rows[0].status,'outside');
    assert.equal(map({thresholds:{energy:-1}}).thresholdsValid,false);
});

test('same mesh product is not the same mesh; blank combinations stay blank and repeats conflict',async()=>{
    const {map,items}=await grid([400,500],[[2,4,1],[4,2,1],[4,4,1]]);
    assert.deepEqual(map().candidates,[],'anisotropic meshes cannot be ranked by point count');
    items.splice(1,1);items.push({...items[0],path:'/duplicate/OUTCAR'});
    const model=map();
    assert.equal(model.cells.length,6);
    const match=k=>model.cells.find(c=>c.encut===400 && String(c.mesh)===k);
    assert.equal(match('2,4,1').status,'conflict');
    assert.equal(match('2,4,1').rows.length,2);
    assert.equal(match('4,2,1').status,'missing');
    const lines=jointConvergenceDat(model).trimEnd().split('\n');
    assert.equal(lines.filter(l=>l.includes('\tmissing\t')).length,1);
    assert.match(lines.at(-1),/^\t\t\t400\t4x2x1\t+missing\t\t0$/);
    assert.deepEqual(model.candidates,[]);
});

test('no silent fallback for unchecked, duplicate, partial, unsuccessful or insufficient reference',async()=>{
    const {map,items,referencePath}=await grid();
    const ref=items.at(-1);
    assert.equal(map({referencePath:'/absent'}).reference,undefined);
    items.push({...ref,path:'/clone/OUTCAR'});assert.equal(map().reference,undefined);items.pop();
    for(const property of ['partial','failed','conflictingHeader']){
        ref.run[property]=true;
        const model=map();
        assert.equal(model.reference,undefined,property);
        assert.deepEqual(model.candidates,[]);
        assert.ok(model.rows.every(r=>Object.keys(r.delta).length===0));
        ref.run[property]=false;
    }
    const selected=map({referencePath:items[0].path});
    assert.equal(selected.reference.path,items[0].path);
    assert.deepEqual(selected.candidates,[],'a lower reference cannot certify the grid');
    assert.equal(jointConvergenceMap(items.filter(r=>r.path!==referencePath),{referencePath}).reference,undefined);
});

test('missing secondary values are not zero; only requested thresholds block an otherwise complete energy test',async()=>{
    const {map,items}=await grid(),data=items[0].records[0].data;
    delete data.forceMax;delete data.pressure;
    const row=map().rows[0];
    assert.equal(row.status,'within');assert.equal(row.delta.pressure,undefined);
    assert.equal(row.delta.forceMax,undefined);
    for(const key of ['pressure','forceMax']){
        const model=map({thresholds:{energy:1,[key]:1}});
        assert.equal(model.rows[0].status,'unknown');assert.deepEqual(model.candidates,[]);
    }
    delete data.sigma0;
    assert.equal(map().rows[0].status,'unknown');
    assert.equal(map({metric:'toten'}).rows[0].status,'outside');
});

test('unchanged geometry and control settings are mandatory; final structures and incomplete SCF are not proof',async()=>{
    const {map,items,metadata}=await grid(),item=items[0],meta=metadata.get(item.path);
    const initial=structuredClone({item,meta});
    function check(status,change){
        const pair=structuredClone(initial);
        change(pair.item,pair.meta);
        items[0]=pair.item;metadata.set(item.path,pair.meta);
        const model=map();
        assert.equal(model.rows[0].status,status,String(change));
        assert.deepEqual(model.rows[0].delta,{});assert.deepEqual(model.candidates,[]);
    }
    check('unknown',(r,m)=>m.structureSource='CONTCAR');
    check('unknown',(r,m)=>delete m.structure);
    check('unknown',(r,m)=>delete m.grid);
    check('unknown',r=>delete r.run.potentials);
    check('unknown',r=>delete r.run.settings.EDIFF);
    check('unknown',r=>r.records[0].scfConverged=false);
    check('unconverged',r=>{r.records[0].scfConverged=false;r.run.settings.NELM=1;});
    check('conflict',(r,m)=>m.structure.positions[0][1]+=.1);
    check('conflict',(r,m)=>m.structure.elements.reverse().splice(0,1,'Ge'));
    check('conflict',(r,m)=>m.grid.shift[2]=.5);
    check('conflict',(r,m)=>m.grid.center='Monkhorst-Pack');
    check('conflict',r=>r.run.kmesh=[3,2,1]);
    check('conflict',r=>r.run.kind='relaxation');
    check('conflict',r=>r.run.count=2);
    check('conflict',r=>r.run.headerLattice[0][0]=8);
    check('conflict',r=>r.run.potentials=['different']);
    check('conflict',r=>r.run.settings.ISMEAR=-5);
    check('conflict',r=>r.run.settings.NELECT=7);
});

test('mixed versions conflict; absent or placeholder versions never certify a candidate',async()=>{
    const {map,items}=await grid();
    items[0].run.version='6.4.2';
    assert.equal(map().rows[0].status,'conflict');
    assert.ok(map().rows[0].reasons.includes('version_mismatch'));
    assert.deepEqual(map().candidates,[]);
    for(const version of [undefined,'','unknown','5.4']){
        items[0].run.version=version;
        assert.equal(map().rows[0].status,'unknown');
        assert.deepEqual(map().candidates,[]);
        for(const row of items)row.run.version=version;
        assert.equal(map().reference,undefined);
        assert.deepEqual(map().candidates,[]);
        for(const row of items)row.run.version='5.4.4';
    }
});

test('explicit SOC, DFT+U and noncollinear headers cannot certify a basic sweep',async()=>{
    for(const header of ['LSORBIT = T',' LDAU   = .TRUE.','LNONCOLLINEAR = T','LNONCOLLINEAR=.TRUE.']){
        const {map}=await grid(undefined,undefined,header);
        assert.ok(map().rows.every(r=>r.reasons.includes('unsupported_model')),header);
        assert.equal(map().reference,undefined);
        assert.deepEqual(map().candidates,[]);
    }
    const {map}=await grid(undefined,undefined,'LSORBIT = F LDAU = .FALSE. LNONCOLLINEAR = F');
    assert.equal(map().candidates.length,1);
});

test('OUTCAR logical spellings are parsed for all three flags without substring matches',async()=>{
    for (const token of ['T','.TRUE.','true','F','.FALSE.','false']) {
        const {map,items}=await grid(undefined,undefined,'LSORBIT='+token+'; LDAU='+token+' LNONCOLLINEAR='+token);
        const enabled=token.toUpperCase().includes('T');
        for (const {run} of items) for (const key of ['soc','ldau','noncollinear'])
            assert.equal(run.settings[key],enabled,key+' '+token);
        assert.equal(map().candidates.length,enabled?0:1);
    }
    const {items}=await grid(undefined,undefined,'LDAUTYPE=T LDAU=TRUEISH LSORBIT=.TRUE.xyz XLNONCOLLINEAR=T LNONCOLLINEAR=FALSELY');
    for (const key of ['soc','ldau','noncollinear']) assert.equal(items[0].run.settings[key],undefined);
});

test('known HF / hybrid and meta-GGA tags never validate a basic sweep, including a uniform unsupported grid',async()=>{
    // Tag examples only: https://vasp.at/wiki/List_of_hybrid_functionals (HSE06)
    // and https://vasp.at/wiki/METAGGA. All OUTCAR values here are synthetic.
    for (const header of [
        'LHFCALC = .TRUE.\nGGA = PE\nHFSCREEN = 0.2','LHFCALC=T',
        'METAGGA = SCAN LMAXTAU = 6\nMETAGGA= F non-selfconsistent MetaGGA calc.',
        'METAGGA=R2SCAN; LASPH=.TRUE.'
    ]) {
        const mixed=(await grid(undefined,undefined,'',{edit:(s,i)=>i?s:s.replace('LEXCH = PE','LEXCH = PE\n'+header)})).map();
        assert.equal(mixed.rows[0].status,'unknown',header);
        assert.ok(mixed.rows[0].reasons.includes('unsupported_model'));
        assert.deepEqual(mixed.rows[0].delta,{});
        assert.equal(mixed.candidates.length,0);
        const all=(await grid(undefined,undefined,header)).map();
        assert.equal(all.reference,undefined);assert.equal(all.candidates.length,0);
    }
    for (const header of ['LHFCALC = .FALSE.  METAGGA = F','LHFCALC=F; METAGGA=--',
        'XMETAGGA=SCAN XLHFCALC=T LHFCALC=TRUEISH ! LHFCALC=T METAGGA=SCAN']) {
        assert.equal((await grid(undefined,undefined,header)).map().candidates.length,1,header);
    }
});

test('explicit incompatible header values and ion counts cannot be hidden by later matching values',async()=>{
    for (const [from,to] of [
        ['ions per type = 2','ions per type = 1'],
        ['ions per type = 2','ions per type = 1 1\nions per type = 2'],
        ['ISPIN = 1','ISPIN = 2\nISPIN = 1'],['NELECT = 8','NELECT = 7; NELECT = 8'],
        ['EDIFF = 1E-06','EDIFF = 1E-04 EDIFF = 1E-06'],
        ['LEXCH = PE','GGA = PS\nGGA = PE'],['LEXCH = PE','LEXCH = PE\nLDAU=T LDAU=.FALSE.'],
        ['LEXCH = PE','LEXCH = PE\nLHFCALC=.TRUE.\nLHFCALC=F'],
        ['generate k-points for:', 'generate k-points for: 3 3 3\ngenerate k-points for:']
    ]){
        for (const index of [0,3]) {
            const model=(await grid(undefined,undefined,'',{edit:(s,i)=>i===index?s.replace(from,to):s})).map();
            const r=model.rows[index];
            assert.equal(r.status,'conflict',to);assert.ok(r.reasons.includes('header_conflict'),to);
            assert.deepEqual(r.delta,{});assert.equal(model.candidates.length,0);
            if(index===3)assert.equal(model.reference,undefined);
        }
    }
    const repeated='ISPIN=1; NELECT=8.00000; EDIFF=0.1D-05\nions per type=2\nLDAU=F LDAU=.FALSE.';
    assert.equal((await grid(undefined,undefined,repeated)).map().candidates.length,1);
});

test('a new electronic iteration invalidates an earlier EDIFF marker until fresh convergence evidence',async()=>{
    const marker='aborting loop because EDIFF is reached';
    for (const [n,again,status,reason] of [
        [60,false,'unconverged','nelm_reached'],[2,false,'unknown','scf_unverified'],[60,true,'within',null]
    ]){
        const continuation=marker+'\n----- Iteration    1( '+n+') -----'+(again?'\ntotal energy-change (2. order) : -1e-7 ( 2e-7 )\n'+marker:'');
        const model=(await grid(undefined,undefined,'',{edit:(s,i)=>i?s:s.replace(marker,continuation)})).map();
        const row=model.rows[0];
        assert.equal(row.last.scfConverged,again);assert.equal(row.last.data.scfCount,n);
        assert.equal(row.status,status);assert.equal(model.candidates.length,again?1:0);
        if(reason){assert.ok(row.reasons.includes(reason));assert.deepEqual(row.delta,{});}
    }
});

test('a passing corner is not a candidate when a higher setting fails',async()=>{
    const {map,items}=await grid([400,500,600],[[2,2,1],[3,3,1],[4,4,1]]);
    items[4].records[0].data.sigma0=-9.95;
    assert.equal(map().rows[0].status,'within');assert.deepEqual(map().candidates,[]);
    items[4].records[0].data.sigma0=-10;
    items[0].records[0].data.sigma0=-9.98;
    assert.deepEqual(map().candidates.map(r=>r.path),[items[1].path,items[3].path]);
});
