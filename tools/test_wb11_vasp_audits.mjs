import test from 'node:test';
import assert from 'node:assert/strict';
import {File} from 'node:buffer';
import {readVaspSpinTags,auditVaspSpin,readVaspProjectionLayout} from '../web/structure/vasp-spin-audit.mjs';
import {readVaspStrainWorkflow,readVaspStrainOutcar,auditVaspStrain,strainBranches} from '../web/structure/vasp-strain-audit.mjs';
import {buildVaspProject} from '../web/structure/vasp-project.mjs';
import {parseVasp} from '../web/structure/vasp.mjs';

const flags=(ispin,ncl,soc)=>'ISPIN = '+ispin+'\nLNONCOLLINEAR = '+(ncl?'T':'F')+'\nLSORBIT = '+(soc?'T':'F');
const spin=(a,b,channels,projectionComponents,associated=true)=>auditVaspSpin({
    input:readVaspSpinTags(a),output:readVaspSpinTags(b,{output:true}),channels,associated,projectionComponents});
test('Workbench hand fixture: input and printed output both establish four distinct spin cases',()=>{
    for(const [a,out,channels,mode] of [
        ['ISPIN=1',flags(1,false,false),1,'scalar'],['ISPIN=2',flags(2,false,false),2,'collinear'],
        ['LNONCOLLINEAR=.TRUE.',flags(1,true,false),1,'noncollinear'],['LSORBIT=T',flags(1,true,true),1,'soc']]){
        const v=spin(a,out,channels);
        assert.equal(v.verified,true);assert.equal(v.observed,mode);assert.equal(v.requested,mode);
    }
});
test('A single energy channel cannot establish a spinor or scalar mode; insufficient or conflicting evidence never passes',()=>{
    assert.ok(spin('LSORBIT=T','ISPIN=1',1).reasons.includes('outputMissing'));
    assert.ok(spin('LSORBIT=T',flags(1,false,false),1).reasons.includes('modeMismatch'));
    assert.ok(spin('LSORBIT=T',flags(1,true,true),2).reasons.includes('channelMismatch'));
    assert.ok(spin('ISPIN=1',flags(1,false,false),1,4).reasons.includes('projectionMismatch'));
    assert.ok(spin('ISPIN=1',flags(1,false,false),1,undefined,false).reasons.includes('association'));
    assert.ok(spin('LSORBIT=TRUEISH',flags(1,true,true),1).reasons.includes('inputTags'));
    assert.ok(spin('ISPIN=1; ISPIN=2',flags(2,false,false),2).reasons.includes('inputTags'));
    assert.ok(spin('LSORBIT=T; LNONCOLLINEAR=F',flags(1,true,true),1).reasons.includes('inputTags'));
    const inp=readVaspSpinTags('# ISPIN = 2\nSYSTEM=sample ISPIN=2\nISPIN=1; ! LSORBIT=T');
    assert.deepEqual(inp.found,{ISPIN:{value:1,line:3}});
    const out=readVaspSpinTags(flags(1,false,false)+'\n---- Iteration 1 (1)\nISPIN=2',{output:true});
    assert.equal(out.found.ISPIN.value,1);assert.deepEqual(out.issues,[]);
});
const silicon={units:'angstrom',origin:[0,0,0],pbc:[true,true,true],pbcKnown:[true,true,true],
    cell:[[5,0,0],[.4,5,0],[0,.3,5]],atoms:[{element:'Si',position:[0,0,0]},{element:'Si',position:[1.35,1.325,1.25]}]};
const member=(p,name)=>p.files.find(f=>f.name===name)?.text;
function syntheticOutcar(cell,positions,stresses,{encut=450,converged=true,finish=true}={}){
    const force=positions.map(p=>p.map(x=>x.toFixed(8)).join(' ')+' 0 0 0').join('\n');
    return ['vasp.5.4.4 (synthetic fixture)','TITEL = Synthetic Si reference','LEXCH = PE',
        'VRHFIN =Si:','ions per type = 2','generate k-points for: 4 4 4',
        'NIONS = 2; NSW = 0; IBRION = -1; ISIF = 2; ENCUT = '+encut+'; ISPIN=1',
        'ISMEAR = 0; SIGMA = 0.05; EDIFF = 1E-6; NELECT = 8; PSTRESS = 0',
        'direct lattice vectors                 reciprocal lattice vectors',
        ...cell.map(v=>v.map(x=>x.toFixed(9)).join(' ')+' 0 0 0'),
        '-------------------------------- Iteration 1( 1)',
        ...(converged?['aborting loop because EDIFF is reached']:[]),
        'in kB '+stresses.join(' '),'POSITION TOTAL-FORCE (eV/Angst)','---------',force,'---------',
        'FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)','free energy TOTEN = -12.000 eV',
        'energy without entropy = -12.000 energy(sigma->0) = -12.000',
        'LOOP+: cpu time 0.01: real time 0.01',
        ...(finish?['General timing and accounting informations for this job']:[]),''].join('\n');
}
export async function wb11StrainFixture(axis='xy',component='xz',tweaks={}){
    const project=buildVaspProject(silicon,{pairMode:'strain',strainAxis:axis,strainPercent:'.5',
        meshMode:'manual',style:'Gamma',mesh:[4,4,4]});
    const workflow=member(project,'WORKFLOW.txt');
    const files={};
    for(const [i,branch] of strainBranches.entries()){
        const parsed=parseVasp(member(project,branch+'/POSCAR')).getFrame(0);
        const stress=Array(6).fill(0);stress[['xx','yy','zz','xy','yz','xz'].indexOf(component)]=[10,20,0][i];
        const options=tweaks[branch]??{};
        const cell=options.cell??parsed.cell,coords=parsed.atoms.map(a=>[...a.position]);
        if(options.displace)coords[1][0]+=options.displace;
        files[branch]=new File([syntheticOutcar(cell,coords,options.stress??stress,options)],branch+'.OUTCAR');
    }
    return {workflow,files,project};
}
async function extract(files){return Object.fromEntries(await Promise.all(Object.entries(files).map(async([k,f])=>[k,await readVaspStrainOutcar(f)])));}
test('Workbench generated contract and independent skew-cell calculation: engineering shear and kbar sign are preserved',async()=>{
    const {workflow,files,project}=await wb11StrainFixture();
    const plan=readVaspStrainWorkflow(workflow);
    assert.deepEqual(plan,{axis:'xy',amplitude:.005});
    // The legacy 2.8.0 strain package is the input: no added exported files.
    assert.equal(project.files.length,16);
    const answer=auditVaspStrain(plan,await extract(files),'xz');
    assert.deepEqual(answer.rows.map(r=>r.strain),[0,-.005,.005]);
    assert.deepEqual(answer.rows.map(r=>r.raw),[10,20,0]);
    assert.deepEqual(answer.rows.map(r=>r.stress),[-1,-2,-0]);
    assert.ok(answer.rows.every(r=>r.line>0));
    assert.equal(answer.fit.slope,200);
    assert.equal(answer.fit.left,200);assert.equal(answer.fit.right,200);
    assert.equal(answer.fit.maxResidual,0);
    assert.equal(answer.fit.midpointShift,0);
});
test('Normal strain obeys distinct axis; residual reports an off-line zero case',async()=>{
    const {workflow,files}=await wb11StrainFixture('xx','xx',{'01-zero':{stress:[15,0,0,0,0,0]}});
    const answer=auditVaspStrain(readVaspStrainWorkflow(workflow),await extract(files));
    assert.equal(answer.fit.slope,200);
    assert.equal(answer.fit.left,100);
    assert.equal(answer.fit.right,300);
    assert.equal(answer.fit.midpointShift,-.5);
    assert.ok(Math.abs(answer.fit.residuals[0]+1/3)<1e-12);
});
test('Missing, mismatched or untrustworthy branches stay outside fit',async()=>{
    const {workflow,files}=await wb11StrainFixture();
    const plan=readVaspStrainWorkflow(workflow),rows=await extract(files);
    for(const [replaced,code] of [[{'03-plus':undefined},'missing'],[{'02-minus':rows['03-plus']},'latticeMismatch']]){
        const out=auditVaspStrain(plan,{...rows,...replaced});
        assert.equal(out.fit,null);assert.ok(out.rows.some(r=>r.issues.includes(code)));
    }
    for(const [opt,code] of [[{encut:550},'settingsMismatch'],[{displace:.001},'siteMismatch'],
        [{converged:false},'incomplete'],[{finish:false},'incomplete']]){
        const variant=await wb11StrainFixture('xy','xz',{'03-plus':opt});
        const out=auditVaspStrain(plan,await extract(variant.files));
        assert.equal(out.fit,null);assert.ok(out.rows[2].issues.includes(code),JSON.stringify(out.rows[2].issues));
    }
    assert.equal(readVaspStrainWorkflow(workflow.replace('engineering shear','tensor shear')),null);
    assert.equal(readVaspStrainWorkflow(workflow+'\n'+workflow),null);
});

test('Three shear components locate distinct signed VASP XY / YZ / ZX columns; no single-column extrapolation',async()=>{
    const {workflow,files}=await wb11StrainFixture('xy','xz',{
        '01-zero':{stress:[1,2,3,5,7,9]},
        '02-minus':{stress:[1,2,3,1,11,6]},
        '03-plus':{stress:[1,2,3,9,3,12]}});
    const extracted=await extract(files),plan=readVaspStrainWorkflow(workflow);
    for(const [k,raw,slope] of [['xy',[5,1,9],-80],['yz',[7,11,3],80],['xz',[9,6,12],-60]]){
        const fit=auditVaspStrain(plan,extracted,k);
        assert.deepEqual(fit.rows.map(x=>x.raw),raw);
        assert.ok(Math.abs(fit.fit.slope-slope)<1e-9);
    }
    // A mistaken YY/XY selection must not pass the independent XY calculation.
    assert.equal(auditVaspStrain(plan,extracted,'yy').fit.slope,0);
});
test('PROCAR tabulation is separate from energy channels; only full ion/total blocks are evidence',()=>{
    const block='ion s tot\n1 0.4 0.4\n2 0.6 0.6\ntot 1 1\n';
    const band=(i,n)=>'band '+i+' # energy 1 # occ. 0\n'+block.repeat(n);
    assert.equal(readVaspProjectionLayout(band(1,4)+band(2,4),2).tables,4);
    assert.equal(readVaspProjectionLayout(band(1,1)+band(2,1),2).tables,1);
    assert.equal(readVaspProjectionLayout(band(1,4)+band(2,1),2).tables,undefined);
    assert.equal(readVaspProjectionLayout('band 1 # energy 0 # occ. 1\nion s tot\n1 .3 .3\n',2).tables,undefined);
    assert.ok(spin('LSORBIT=T',flags(1,true,true),1,1).reasons.includes('projectionMismatch'));
    const v=spin('LSORBIT=T',flags(1,true,true),1);
    assert.equal(v.observed,'soc');assert.equal(v.projectionComponents,undefined);
    assert.equal(v.energyVerified,true);assert.equal(v.projectionStatus,'missing');
    const incoherent=spin('LSORBIT=T',flags(1,true,true),1,1);
    assert.equal(incoherent.energyVerified,true);assert.equal(incoherent.projectionStatus,'mismatch');
    assert.equal(spin('LNONCOLLINEAR=T',flags(1,true,false),1,4).projectionStatus,'matched');
    assert.equal(readVaspProjectionLayout(band(1,1)+'ion s tot\n1 .3 .3\n',2).tables,undefined);
    assert.equal(readVaspProjectionLayout(band(1,1)+'ion s tot\n1 .3 .3\ngarbage\n',2).tables,undefined);
});
test('Strain audit accepts the listed 6.6.1 profile and continues rejecting unlisted versions',async()=>{
    const {workflow,files}=await wb11StrainFixture();
    const versioned=async version=>Object.fromEntries(await Promise.all(Object.entries(files).map(async([branch,file])=>{
        const text=await file.text();
        return [branch,new File([text.replace('vasp.5.4.4 (synthetic fixture)','vasp.'+version+' (synthetic fixture)')],file.name)];
    })));
    const current=auditVaspStrain(readVaspStrainWorkflow(workflow),await extract(await versioned('6.6.1')));
    assert.ok(current.rows.every(row=>row.issues.length===0));
    assert.ok(current.fit);
    const future=auditVaspStrain(readVaspStrainWorkflow(workflow),await extract(await versioned('6.6.2')));
    assert.equal(future.fit,null);
    assert.ok(future.rows.every(row=>row.issues.includes('settings')));
});
