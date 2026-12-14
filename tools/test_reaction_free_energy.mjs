import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reactionExample,calculateReactionFreeEnergy as che,reactionFreeEnergyDat as dat,reactionFreeEnergySvg as svg} from '../web/structure/reaction-free-energy.mjs';
import {showReactionFreeEnergy} from '../web/structure/reaction-free-energy-view.mjs';

const sample=()=>({...reactionExample(),confirmed:true});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,String(a)+' vs '+String(b));
const species=E=>({E,ZPE:0,dH:0,S:0,extra:0});
function bound(key,row) {
    const model=sample();
    const state=model.species[key];delete state.E;state.caseIndex=0;
    return che(model,{rows:[row]});
}
const caseOf=(label,energy,counts)=>({
    label,name:'OUTCAR',segment:1,step:1,engine:'VASP',mode:'static',count:1,scf:'converged',ended:true,
    atoms:Object.values(counts).reduce((a,b)=>a+b,0),cutoff:450,
    phaseData:{species:Object.entries(counts).map(([element,count])=>({element,count})),
        energies:{sigma0:energy},method:'PE',sourceLine:11,volume:625,spin:1}
});
test('CHE: PCET signs, full reaction energy balance, no interpretation of chemical uphill as potential dependent',()=>{
    const model=sample(),before=structuredClone(model),r=che(model);
    assert.equal(typeof showReactionFreeEnergy,'function');
    assert.deepEqual(before,model);
    assert.deepEqual(r.steps.map(s=>s.electrons),[1,1,0]);
    for(const [i,expected] of [.6,-.9,.2].entries())close(r.steps[i].delta0,expected);
    for(const [i,expected] of [.2,-1.3,.2].entries())close(r.steps[i].delta,expected);
    close(r.limitingRHE,-.6);
    assert.deepEqual(r.limitingSteps,[1]);
    assert.deepEqual(r.chemicalUphill,[3]);
    const g=key=>r.state[key].G;
    close(r.levels.at(-1).g,g('co')+g('water')-g('co2')-g('h2')+2*r.parameters.U_RHE);
    const more=che({...model,potentialV:-.9});
    assert.deepEqual(more.chemicalUphill,[3]);close(more.steps[2].delta,.2);
});
test('RHE pH invariance and SHE shift: 298.15 K, pH 7; no double application',()=>{
    const model=sample(),r=che(model);
    const ph0=che({...model,pH:0});
    close(r.parameters.U_SHE,-.4-.41411544779346775);
    const she=che({...model,scale:'SHE',potentialV:r.parameters.U_SHE});
    const fixed=che({...model,scale:'SHE'});
    for(const [i,s] of r.steps.entries()) {
        close(ph0.steps[i].delta,s.delta);close(she.steps[i].delta,s.delta);
        close(fixed.steps[i].delta,s.delta+.41411544779346775*s.electrons);
    }
    close(she.limitingSHE,r.limitingSHE);
});
test('explicit *CO₂ intermediate, stop at *CO or continue to *CHO with no implied CO desorption',()=>{
    const m=sample();delete m.species.co;m.path='bound';
    assert.deepEqual(che(m).steps.map(s=>s.electrons),[1,1]);
    m.adsorbedCO2=true;m.species.co2star=species(-41.9);m.path='cho';m.species.cho=species(-37.1);
    const r=che(m);
    assert.deepEqual(r.steps.map(s=>s.electrons),[0,1,1,1]);
    close(r.steps[0].delta,.1);close(r.steps[1].delta,.1);close(r.steps[3].delta,-.2);
    close(r.limitingRHE,-.5);
    assert.deepEqual(r.limitingSteps,[2]);assert.deepEqual(r.chemicalUphill,[1]);
    assert.match(r.levels.at(-1).label,/CHO/);
    const g=key=>r.state[key].G;
    close(r.levels.at(-1).g,g('cho')+g('water')-g('slab')-g('co2')-1.5*g('h2')+3*r.parameters.U_RHE);
});
test('ZPE, enthalpy above ZPE, supplied phase correction and entropy converted exactly once',()=>{
    const m=sample(),r=che(m);
    const f=1.602176634e-19*6.02214076e23;
    for(const s of Object.values(m.species))s.S=.15/m.temperatureK;
    const a=che({...m,entropyUnit:'eV/K'});
    for(const s of Object.values(m.species))s.S*=f;
    const b=che({...m,entropyUnit:'J/mol/K'});
    for(const key of Object.keys(m.species)) {
        close(a.state[key].G,r.state[key].G);close(b.state[key].G,r.state[key].G);
    }
    const n=sample();
    n.species.cooh.ZPE+=.12;n.species.cooh.dH+=.1;n.species.cooh.extra-=.03;n.species.cooh.S+=.06;
    const c=che(n);
    close(c.steps[0].delta-r.steps[0].delta,.13);close(c.steps[1].delta-r.steps[1].delta,-.13);
    close(c.levels.at(-1).g,r.levels.at(-1).g);
});
test('missing fields never inferred, mixed combined thermochemistry and unsupported units or conventions blocked',()=>{
    for(const key of Object.keys(sample())) {
        if(key==='demo')continue;
        const m=sample();delete m[key];assert.throws(()=>che(m),'missing '+key);
    }
    for(const species of Object.keys(sample().species)) for(const key of ['E','ZPE','dH','S','extra']) {
        const m=sample();delete m.species[species][key];assert.throws(()=>che(m),'missing '+key);
    }
    for(const [key,v] of Object.entries({pH:'',scale:'NHE',temperatureK:-1,entropyUnit:'kJ',energyUnit:'Ha',
        potentialV:Infinity,waterPhase:'unknown',confirmed:false,path:'unknown',energyKey:'G_corr'}))
        assert.throws(()=>che({...sample(),[key]:v}));
    for(const [key,v] of Object.entries({ZPE:-1,S:-.01,G_corr:.3,dH:NaN,extra:null,E:'-22'})) {
        const m=sample();m.species.co2[key]=v;assert.throws(()=>che(m));
    }
});
test('summary link validates identity, composition, convergence and shared settings; preserves provenance without paths',()=>{
    const slab=caseOf('Cu-slab',-20,{Cu:4}),co=caseOf('atop',-34.3,{Cu:4,C:1,O:1});
    const r=bound('slab',slab);
    close(r.limitingRHE,-.6);assert.match(r.state.slab.source,/Cu-slab.*L11/);assert.equal(r.state.h2.source,'manual');
    for(const other of [{...slab,ended:false},{...slab,scf:'unknown'},{...slab,failed:true},
        {...slab,mode:'relaxation',optimization:'limit'},co])assert.throws(()=>bound('slab',other));
    const m=sample();m.species.slab.caseIndex=0;assert.throws(()=>che(m,{rows:[slab]}));
    delete m.species.slab.E;delete m.species.costar.E;m.species.costar.caseIndex=1;
    close(che(m,{rows:[slab,co]}).limitingRHE,-.6);
    assert.throws(()=>che(m,{rows:[slab,{...co,cutoff:550}]}));
    assert.throws(()=>che(m,{rows:[slab,caseOf('other',-34.3,{Cu:5,C:1,O:1})]}));
});
test('DAT keeps raw terms and CHE convention; self-contained SVG omits arbitrary source labels',()=>{
    const r=bound('slab',caseOf('/local/secret/<script>test',-20,{Cu:4}));
    const report=dat(r),plot=svg(r,{english:true});
    assert.match(report,/SYNTHETIC EXAMPLE/);assert.match(report,/ZPE_eV/);assert.match(report,/UL_RHE_V=-0.6/);
    assert.match(report,/manual/);assert.match(report,/case 1/);assert.doesNotMatch(report,/\/local\/secret/);
    assert.match(plot,/^<svg /);assert.match(plot,/Synthetic example/);assert.match(plot,/0 V vs RHE/);
    assert.doesNotMatch(plot,/script|href|foreignObject|\/local\/secret/);
});

import {calculateCustomReaction as custom,customReactionDat,customReactionSvg} from '../web/structure/custom-reaction-energy.mjs';

test('custom path: absolute energies and consecutive steps give the same relative diagram',()=>{
    const states=[{label:'Reactants',energy:-45},{label:'Intermediate',energy:-44.7},{label:'Products',energy:-45.2}];
    const copy=structuredClone(states),g=custom({states,confirmed:true});
    const d=custom({states:states.map((s,i)=>({...s,energy:[NaN,.3,-.5][i]})),mode:'step',confirmed:true});
    g.levels.forEach((l,i)=>close(l.g,d.levels[i].g));
    close(g.steps[1].delta,-.5);assert.deepEqual(states,copy);
    assert.equal(g.che,undefined);
});
test('custom CHE: reductions and oxidations have opposite signs; chemical steps unchanged and RHE never adds pH twice',()=>{
    const states=[{label:'A',energy:0},{label:'B',energy:1,pairs:1},{label:'C',energy:2,pairs:-2},{label:'D',energy:3,pairs:0}];
    const options={states,confirmed:true,che:{T:298.15,pH:7,potential:-.5,scale:'RHE'}};
    const r=custom(options),s=custom({...options,che:{...options.che,scale:'SHE',potential:r.che.U_SHE}});
    assert.deepEqual(r.levels.map(l=>l.n),[0,1,-1,-1]);
    assert.deepEqual(r.steps.map(x=>x.delta),[.5,2,1]);
    for(const [i,x] of s.steps.entries())close(x.delta,r.steps[i].delta);
    assert.throws(()=>custom({...options,states:states.slice(0,2).map(({label,energy})=>({label,energy}))}),/pairs/);
});
test('custom inputs are reviewed and bounded; SVG treats custom labels as text and DAT quotes labels',()=>{
    const states=[{label:'A </text><script onload="alert(1)">\\t',energy:0},{label:'B',energy:-1}];
    const result=custom({states,confirmed:true});
    const plot=customReactionSvg(result,{english:true}),report=customReactionDat(result);
    assert.doesNotMatch(plot,/<script|<foreignObject/); // encoded characters are harmless text
    assert.match(plot,/&lt;script/);assert.ok(report.includes('alert(1)'));
    for(const args of [{states:[]},{states:Array(25).fill(states[0])},{states:[states[0],{label:'',energy:0}]},
        {states:[states[0],{label:'B',energy:NaN}]},{mode:'unknown',states},{confirmed:false,states}])
        assert.throws(()=>custom({confirmed:true,...args}));
});
