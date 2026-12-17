import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVaspProject,vaspVersions} from '../web/structure/vasp-project.mjs';
import {vaspGeneratedInventory} from '../web/structure/vasp-project-inventory.mjs';
import {parseVasp} from '../web/structure/vasp.mjs';
import {batchArchive} from '../web/structure/batch.mjs';
const s={units:'angstrom',origin:[0,0,0],pbc:[true,true,true],pbcKnown:[true,true,true],
    cell:[[5,0,0],[0,5,0],[0,0,5]],atoms:[
        {element:'Mg',position:[0,0,0]},{element:'O',position:[2.5,2.5,2.5]},{element:'Mg',position:[1.25,1.25,1.25]}]};
const gamma={meshMode:'manual',mesh:[4,4,4],style:'Gamma'};
const p=(settings={},frame=s)=>buildVaspProject(frame,settings);
const f=(project,name)=>project.files.find(x=>x.name===name)?.text;
const err=(c,issue,field,frame)=>assert.throws(()=>p(c,frame),e=>e.issue===issue&&e.field===field);
const reference='Reference\n1\n5 0 0\n0 5 0\n0 0 5\nMg O\n2 1\nDirect\n0 0 0\n0.25 0.25 0.25\n0.5 0.5 0.47\n';
const berry={...gamma,pairMode:'berry',berryGap:true,berryOrder:true,berryReference:reference,berryFrom:'Reference',berryTo:'Displaced'};
const npt={...gamma,job:'nvt',npt:true,nptBuild:true,nptBulk:true,nptGamma:'2 7',nptLattice:'1.5',nptMass:'1200',
    nptPressure:'0.45',temperature:'350',dt:'.5'};
const strain={...gamma,pairMode:'strain',strainAxis:'xy',strainPercent:'.5'};
const withoutSystem=incar=>incar.replace(/^SYSTEM[^\n]*\n/,'');
test('F20 folders contain matched reference/target, fixed k mesh and branch guidance, never results',async()=>{
    for(const version of vaspVersions){
        const out=p({...berry,version});
        assert.deepEqual(out.workflow.folders,['01-reference','02-target']);
        assert.equal(out.files.length,11);
        const first=f(out,'01-reference/INCAR'),last=f(out,'02-target/INCAR');
        assert.match(first,/^SYSTEM\s+= Reference$/m);assert.match(last,/^SYSTEM\s+= Displaced$/m);
        assert.equal(withoutSystem(first),withoutSystem(last));
        assert.match(first,/^LCALCPOL\s+= \.TRUE\.$/m);
        assert.equal(f(out,'01-reference/KPOINTS'),f(out,'02-target/KPOINTS'));
        assert.notEqual(f(out,'01-reference/POSCAR'),f(out,'02-target/POSCAR'));
        assert.match(f(out,'WORKFLOW.txt'),/endpoints alone do not determine the branch/);
        assert.ok(out.files.every(x=>!/(?:^|\/)(?:WAVECAR|CHGCAR|POTCAR|OUTCAR)$/.test(x.name)));
    }
    const exact=p(berry);
    const bytes=Buffer.from(await batchArchive(exact.files).arrayBuffer());
    assert.ok(bytes.includes(Buffer.from('02-target/INCAR')));
    assert.ok(vaspGeneratedInventory(exact).expected.some(x=>x.name==='01-reference/OUTCAR'));
    assert.ok(!vaspGeneratedInventory(exact).generated.some(x=>x.name.endsWith('OUTCAR')));
    for(const smear of [1,2,-1,-5])err({...berry,smear},'berrySmear','smear');
    for(const tag of ['FERWE','FERDO','NUPDOWN','EFERMI'])
        err({...berry,additional:tag+' = 1'},'berryOccupation','extra');
    assert.match(f(exact,'WORKFLOW.txt'),/Gaussian ISMEAR = 0/);
    err({...berry,berryGap:false},'berryGap','berryGap');
    err({...berry,berryOrder:false},'berryOrder','berryOrder');
    err({...berry,berryReference:reference.replace('5 0 0','6 0 0')},'berryReference','berryReference');
    err({...berry,berryReference:'invalid'},'berryReference','berryReference');
    err({...berry,berryReference:reference.replace('Mg O','O Mg')},'berryReference','berryReference');
    err({...berry,berryTo:'Reference'},'berryOrder','berryTo');
    err({...berry,meshMode:'native',nativeBulk:true},'workflowMesh','meshMode');
    err({...berry,meshShift:true},'workflowMesh','meshMode');
    err({...berry,hse06:true},'workflowConflict','pairMode');
    err({...berry,partialCharge:true},'workflowConflict','pairMode');
    err({...berry,additional:'LCALCPOL=T'},'workflowConflict','extra');
    err({...berry,job:'cell'},'workflowBulk','pairMode');
});
test('F21 requires -Dtbdyn and physical bulk, emits species damping and the pressure unit contract',()=>{
    for(const version of vaspVersions){
        const out=p({...npt,version});
        assert.equal(out.workflow.kind,'npt');
        assert.match(out.incar,/^IBRION\s+= 0\nISIF\s+= 3\nISYM\s+= 0/m);
        assert.match(out.incar,/^TEBEG\s+= 350\nTEEND\s+= 350\nMDALGO\s+= 3\nLANGEVIN_GAMMA\s+= 2 7\nLANGEVIN_GAMMA_L\s+= 1\.5\nPMASS\s+= 1200\nPSTRESS\s+= 4\.5$/m);
        assert.doesNotMatch(out.incar,/^SMASS/m);
        assert.match(out.poscar,/\nMg O\n2 1\n/);
        assert.match(f(out,'CHECKLIST.txt'),/Mg=2, O=7/);
        assert.ok(vaspGeneratedInventory(out).expected.some(r=>r.name==='XDATCAR'));
    }
    assert.match(p({...npt,npt:false}).incar,/^SMASS\s+= 0$/m);
    assert.doesNotMatch(p({...npt,npt:false}).incar,/^MDALGO|^LANGEVIN_GAMMA/m);
    err({...npt,nptBuild:false},'nptBuild','nptBuild');
    err({...npt,nptBulk:false},'workflowBulk','nptBulk');
    for(const nptGamma of ['2','2 -7','0 0'])err({...npt,nptGamma},nptGamma==='2 -7'?'workflowValue':'nptGamma','nptGamma');
    err({...npt,nptMass:'0'},'workflowValue','nptMass');
    err({...npt,nptLattice:'0'},'workflowValue','nptLattice');
    err({...npt,additional:'SMASS=-3'},'workflowConflict','extra');
    err({...npt,job:'nve'},'nptTask','job');
    err({...npt,threeD:true},'workflowBulk','npt');
    err(npt,'workflowBulk','npt',{...s,pbcKnown:[true,true,false]});
    err(npt,'workflowBulk','npt',{...s,atoms:s.atoms.map((a,i)=>i? a:{...a,movable:[false,true,true]})});
});
test('F22 opposite deformation is applied to both lattice and atoms; exact k mesh, no inferred result',()=>{
    assert.match(f(p({...strain,smear:1}),'01-zero/INCAR'),/^ISMEAR\s+= 1$/m);
    const out=p(strain),names=['01-zero','02-minus','03-plus'];
    assert.deepEqual(out.workflow.folders,names);assert.equal(out.files.length,16);
    assert.match(f(out,'WORKFLOW.txt'),/engineering shear/);assert.match(f(out,'WORKFLOW.txt'),/positive compression/);
    for(const dir of names){
        assert.match(f(out,dir+'/INCAR'),/^IBRION\s+= -1\nNSW\s+= 0\nISIF\s+= 2$/m);
        assert.equal(f(out,dir+'/KPOINTS'),f(out,'01-zero/KPOINTS'));
        assert.equal(f(out,dir+'/INCAR'),f(out,'01-zero/INCAR'));
    }
    const get=dir=>parseVasp(f(out,dir+'/POSCAR')).getFrame(0);
    assert.equal(get('01-zero').cell[0][1],0);
    assert.equal(get('02-minus').cell[0][1],-.0125);assert.equal(get('03-plus').cell[0][1],.0125);
    const xyz=get('03-plus').atoms[2].position;
    assert.ok(Math.abs(xyz[0]-2.50625)<1e-10&&Math.abs(xyz[1]-2.50625)<1e-10);
    assert.ok(Math.abs(get('02-minus').atoms[2].position[0]-2.49375)<1e-10);
    const norm=p({...strain,strainAxis:'xx'});
    assert.equal(parseVasp(f(norm,'03-plus/POSCAR')).getFrame(0).cell[0][0],5.025);
    err({...strain,strainPercent:0},'workflowValue','strainPercent');
    err({...strain,strainPercent:3},'workflowValue','strainPercent');
    err({...strain,strainAxis:'invalid'},'workflowValue','strainAxis');
    err({...strain,additional:'NELECT=4'},'workflowConflict','extra');
    assert.equal(p({...strain,pairMode:'off'}).files[1].name,'KPOINTS');
    assert.deepEqual(s.cell,[[5,0,0],[0,5,0],[0,0,5]]);
});
