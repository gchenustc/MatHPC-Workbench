import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeAdsorptionEnergies as analyze,adsorptionEnergyDat as dat,adsorptionFormula} from '../web/structure/adsorption-energy.mjs';
import {showAdsorptionEnergy} from '../web/structure/adsorption-energy-view.mjs';
import {summarizeCalculation} from '../web/structure/calculation-summary.mjs';
async function source(label,counts,energy,{mesh='4 4 1',volume=650,relax=false,scf=true,done=true,spin=1,encut=450}={}) {
    const species=Object.keys(counts);
    const atoms=Object.values(counts).reduce((a,b)=>a+b,0);
    const electrons=species.reduce((n,key)=>n+counts[key]*({Cu:11,C:4,O:6,H:1})[key],0);
    const lines=['vasp.6.4.3 18Apr23',
        ...species.flatMap(e=>['VRHFIN ='+e+': test','TITEL = PAW_PBE '+e+' test']),
        'NIONS = '+atoms+'   NELECT = '+electrons,
        'ions per type = '+Object.values(counts).join(' '),
        'IBRION = '+(relax?2:-1)+' NSW = '+(relax?40:0),
        'ENCUT = '+encut+' eV   EDIFF = 1E-06   ISMEAR = 0   SIGMA = .05',
        'ISPIN = '+spin+' LNONCOLLINEAR = F',
        'GGA = PE',
        'generate k-points for: '+mesh,
        'volume of cell : '+volume,
        '-------- Iteration 1( 1) --------',
        ...(scf?['aborting loop because EDIFF is reached']:[]),
        'FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
        'free  energy   TOTEN  = '+(energy-.05)+' eV',
        'energy without entropy = '+(energy+.05)+' energy(sigma->0) = '+energy,
        ...(relax && done?['reached required accuracy - stopping structural energy minimisation']:[]),
        'General timing and accounting informations for this job:',''];
    const bytes=new TextEncoder().encode(lines.join('\n'));
    const read=async(offset,length)=>bytes.slice(offset,offset+length);
    const [row]=await summarizeCalculation('VASP',{read,size:bytes.length});
    return {...row,label,name:'OUTCAR',path:'/examples/'+label+'/OUTCAR'};
}

const setup={slabIndex:0,gasIndex:1,confirmed:true};
const sample=()=>Promise.all([
    source('clean',{Cu:4},-20),
    source('gas',{C:1,O:1},-12,{mesh:'1 1 1',volume:3375}),
    source('bridge',{Cu:4,C:1,O:1},-33.0),
    source('atop',{C:1,Cu:4,O:1},-33.5),
    source('two',{C:2,O:2,Cu:4},-46.2)
]);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' vs '+b);
test('actual VASP summary parser → CO groups: relative energy, order and per-molecule normalization',async()=>{
    const rows=await sample(),before=structuredClone(rows),result=analyze(rows,setup);
    assert.equal(typeof showAdsorptionEnergy,'function');
    assert.equal(adsorptionFormula(rows[0]),'Cu4');
    assert.equal(result.groups,2);
    assert.deepEqual(result.ranked.map(i=>[i.row.label,i.rank,i.n]),[['atop',1,1],['bridge',2,1],['two',1,2]]);
    close(result.ranked[0].value,-1.5);
    close(result.ranked[1].delta,.5);
    close(result.ranked[2].value,-1.1);
    close(result.ranked[2].delta,0);
    assert.deepEqual(rows,before);
    assert.equal(result.excluded.length,0);
    const toten=analyze(rows,{...setup,energyKey:'toten'});
    close(toten.ranked[0].value,-1.45);
    const noEntropy=analyze(rows,{...setup,energyKey:'noEntropy'});
    close(noEntropy.ranked[0].value,-1.55);
});
test('no mixed energy fallback or row inference; unconfirmed results cannot be exported',async()=>{
    const rows=await sample();
    assert.throws(()=>analyze(rows,{...setup,energyKey:'E0'}));
    assert.throws(()=>analyze(rows,{...setup,slabIndex:1}));
    assert.throws(()=>analyze(rows,{...setup,gasIndex:'1'}));
    assert.throws(()=>analyze(rows.slice(0,2),setup));
    assert.throws(()=>analyze(rows,{...setup,adsorbate:'other'}));
    const unconfirmed=analyze(rows,{...setup,confirmed:false});
    assert.equal(unconfirmed.ranked.length,0);
    assert.throws(()=>dat(unconfirmed));
    delete rows[1].phaseData.energies.sigma0;
    assert.equal(analyze(rows,setup).ranked.length,0);
    assert.equal(analyze(rows,{...setup,energyKey:'toten'}).ranked.length,3);
});
test('CO and CHO must balance complete species; only one isolated gas molecule allowed',async()=>{
    const rows=await sample();
    const cho=await source('gasCHO',{C:1,H:1,O:1},-15,{mesh:'1 1 1',volume:3375,spin:2});
    const surface=await source('atopCHO',{C:1,O:1,Cu:4,H:1},-36.5);
    const result=analyze([rows[0],cho,surface,rows[2]],{...setup,adsorbate:'CHO'});
    assert.equal(result.ranked.length,1);
    close(result.ranked[0].value,-1.5);
    assert.ok(result.gas.notes.includes('ISPIN'));
    assert.ok(result.excluded[0].issues.includes('balance'));
    assert.equal(analyze(rows,{...setup,adsorbate:'CHO'}).ranked.length,0);
    const two=await source('dimer',{C:2,O:2},-24);
    assert.equal(analyze([rows[0],two,surface],setup).ranked.length,0);
    const other=await source('not-same-slab',{Cu:3,C:1,O:1},-30);
    assert.ok(analyze([rows[0],rows[1],other],setup).excluded[0].issues.includes('balance'));
});
test('reject failed runs, uncertain convergence, malformed counts and known setup conflicts even after manual review',async()=>{
    const base=await sample();
    const cases=[
        [r=>{r.failed=true;},'record'],[r=>{r.ended=false;},'record'],[r=>{r.partial=true;},'record'],
        [r=>{r.pending={};},'record'],[r=>{r.scf='unknown';},'scf'],[r=>{r.mode='md';},'mode'],
        [r=>{r.atoms++;},'species'],[r=>{r.phaseData.species[0].element='X';},'species'],
        [r=>{r.cutoff=500;},'ENCUT'],[r=>{r.phaseData.method='PS';},'XC'],
        [r=>{r.phaseData.potentials=r.phaseData.potentials.replace('Cu','Cu_pv');},'TITEL'],
        [r=>{r.phaseData.spin=2;},'ISPIN'],[r=>{r.phaseData.sigma=.2;},'SIGMA'],
        [r=>{r.phaseData.mesh='2×2×1';},'KPOINTS'],[r=>{r.phaseData.volume=700;},'volume'],
        [r=>{r.electrons--;},'NELECT'],[r=>{r.phaseData.target=2;r.phaseData.targetSource='PSTRESS';},'pressure']
    ];
    for(const [change,key] of cases) {
        const rows=structuredClone(base.slice(0,3));
        change(rows[2]);
        const result=analyze(rows,{...setup,checkedMissing:true});
        assert.equal(result.ranked.length,0,key);
        assert.ok(result.excluded[0].issues.includes(key),key);
    }
    const without=await source('scf',{Cu:4,C:1,O:1},-33,{scf:false});
    const incomplete=await source('relax',{Cu:4,C:1,O:1},-33,{relax:true,done:false});
    const done=await source('relaxed',{Cu:4,C:1,O:1},-33,{relax:true,done:true});
    const result=analyze([base[0],base[1],without,incomplete,done],{...setup,checkedMissing:true});
    assert.equal(result.ranked.length,1);assert.equal(result.ranked[0].row.label,'relaxed');
    assert.ok(result.excluded[0].issues.includes('scf'));assert.ok(result.excluded[1].issues.includes('ions'));
});
test('missing settings need explicit review; only admissible peers enter ranks',async()=>{
    const rows=await sample();
    delete rows[2].phaseData.mesh;
    const unverified=analyze(rows,setup);
    assert.equal(unverified.ranked.length,2);assert.deepEqual(unverified.excluded[0].missing,['KPOINTS']);
    assert.equal(analyze(rows,{...setup,checkedMissing:true}).ranked.length,3);
    rows[1].cutoff=100;
    assert.equal(analyze(rows,{...setup,checkedMissing:true}).ranked.length,0);
});
test('DAT includes reference evidence, labels, exclusions, no absolute paths or spreadsheet formulas',async()=>{
    const rows=await sample();
    rows[2].label='=123\tTest\n';rows[2].failed=true;
    const data=dat(analyze(rows,setup),{siteLabels:new Map([[3,'@atop\t11']])});
    assert.match(data,/energy=sigma0/);
    assert.match(data,/'=123 Test/);
    assert.match(data,/'@atop 11/);
    assert.doesNotMatch(data,/\/examples\//);
    const lines=data.trimEnd().split('\n').filter(l=>!l.startsWith('#'));
    assert.equal(lines.length,5);
    assert.equal(lines[0].split('\t')[1],'slab');assert.equal(lines[1].split('\t')[1],'gas');
    assert.equal(lines.at(-1).split('\t')[9],'');
    assert.match(lines.at(-1),/record/);
});

test('manual confirmation cannot repair contradictory peer evidence, invalid numbers or pseudo-elements',async()=>{
    const rows=await sample();
    delete rows[0].phaseData.mesh;
    rows[2].phaseData.mesh='2×2×1';
    rows[4].phaseData.species[2].element='Qq';
    const result=analyze(rows,{...setup,checkedMissing:true});
    assert.equal(result.ranked.length,0);
    assert.ok(result.excluded[0].issues.includes('KPOINTS') && result.excluded[1].issues.includes('KPOINTS'));
    assert.ok(result.excluded[2].issues.includes('species'));
    rows[2].electrons=-1;
    const next=analyze(rows,{...setup,checkedMissing:true});
    assert.ok(next.excluded[0].issues.includes('NELECT'));
});
