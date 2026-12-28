import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildVaspProject} from '../web/structure/vasp-project.mjs';
import {parseVasp,readVaspRestart} from '../web/structure/vasp.mjs';
import {buildVaspMdHandoff} from '../web/structure/vasp-md-handoff.mjs';

const frame={units:'angstrom',cell:[[4,0,0],[1,5,0],[0,0,6]],pbc:[true,true,true],origin:[0,0,0],atoms:[
    {element:'Si',position:[0,0,0],movable:[false,true,true]},
    {element:'O',position:[1,2,3],movable:[false,false,false]},
    {element:'Si',position:[2,3,4]}]};
const plan={job:'nvt',mdThermal:'rescale',mdStages:true,temperature:300,mdEnd:500,dt:.5,nsw:6,
    mdEquilibrate:5,mdSample:4,mdSampleMode:'nve'};
const project=buildVaspProject(frame,plan);
const geometry=['do-not-copy-this-title','1','4 0 0','1 5 0','0 0 6','Si O','2 1','Selective dynamics','Direct',
    '1 .03 .1 F T T','.7 .2 .4 T T T','0.15 0.4 0.5 F F F'].join('\n')+'\n';
const velocities=['','.001 .005 0','-.002 0 0','0 0 0',''].join('\n');
const predictor=['','1','0.5','1 0 0 0',...Array(9).fill('1 0.012345678 0'),''].join('\n');
const input=geometry+velocities;
const file=(p,key)=>p.files.find(f=>f.name===key)?.text;
const make=(text=input,n=2,p=project)=>buildVaspMdHandoff(p,text,n);
const invalid=(text,issue)=>assert.throws(()=>make(text),e=>e.issue===issue&&!e.message.includes('do-not-copy'));

test('A fresh stage uses the matching INCAR, actual terminal geometry and prior velocities in emitted species order',()=>{
    const before=structuredClone(project);
    for(const n of [2,3]){
        const result=make('\ufeff'+(input+predictor).replaceAll('\n','\r\n'),n);
        assert.deepEqual(result.files.map(f=>f.name),['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
        assert.equal(file(result,'INCAR'),file(project,project.md.stages[n-1].name));
        for(const [key,value] of Object.entries({NSW:n===2?5:4,SMASS:n===2?0:-3,ISTART:0,ICHARG:2,NBLOCK:1}))
            assert.match(file(result,'INCAR'),new RegExp('^'+key+'\\s*=\\s*'+value+'$','m'));
        for(const key of ['KPOINTS','POTCAR.spec'])assert.equal(file(result,key),file(project,key));
        assert.equal(result.count,3);assert.equal(result.fixed,4);assert.equal(result.predictorDt,.5);
        assert.equal(result.maxSpeed,Math.hypot(.001,.005,0));
        assert.match(file(result,'CHECKLIST.txt'),/1\t1\tSi\n2\t3\tSi\n3\t2\tO/);
        assert.doesNotMatch(JSON.stringify(result),/do-not-copy|0\.012345678/);
        const out=readVaspRestart(file(result,'POSCAR'));
        assert.equal(out.predictorDt,undefined);
        assert.equal(out.frame.velocityUnit,'angstrom/fs');
        assert.deepEqual(out.frame.atoms.map(a=>a.velocity),[[.001,.005,0],[-.002,0,0],[0,0,0]]);
        assert.deepEqual(out.frame.atoms[0].movable,[false,true,true]);
        assert.ok(Math.abs(out.frame.atoms[0].position[0]-4.03)<1e-12);
        assert.deepEqual(out.frame.atoms.map(a=>a.element),['Si','Si','O']);
    }
    assert.deepEqual(project,before);
});
test('Direct velocities use the source frame and shared POTIM. Predictor state is never transferred',()=>{
    const text=geometry+'Direct\n0 .001 0\n-.00025 0 0\n0 0 0\n';
    const r=make(text);
    assert.match(r.source,/Direct.*0\.5/);
    assert.equal(r.predictorDt,undefined);
    const out=readVaspRestart(file(r,'POSCAR')).frame;
    assert.deepEqual(out.atoms.map(a=>a.velocity),[[.002,.01,0],[-.002,0,0],[0,0,0]]);
    assert.equal(parseVasp(text,'contcar').getFrame(0).atoms[0].velocity,undefined);
});
test('No missing or ambiguous velocities, bad source steps or foreign cell dynamics',()=>{
    invalid(geometry,'mdVelocityMissing');
    invalid(input.slice(0,input.lastIndexOf('0 0 0')),'format');
    invalid(input.replace('.005','NaN'),'format');
    invalid(input+predictor.slice(0,-16),'format');
    invalid(input+predictor.replace('0.5','1.0'),'step');
    invalid(input+predictor.replace('0.5','0'),'step');
    invalid(geometry+'\n0 0 0\n0 0 0\n0 0 0\n','zero');
    invalid(geometry+'Lattice velocities and vectors\n1\n'+'0 0 0\n'.repeat(6)+velocities,'lattice');
    invalid('do-not-copy-this-title\n1\n','format');
});
test('Reject mismatched cell vectors, ambiguous groups, order, constraints and changed fixed sites',()=>{
    invalid(input.replace('1 5 0','-1 5 0'),'cell');
    invalid(input.replace('Si O','O Si'),'species');
    invalid(input.replace('Si O\n',''),'species');
    invalid(input.replace('Si O\n2 1','Si Si O\n1 1 1'),'species');
    invalid(input.replace('Si O\n2 1','Si H O\n2 0 1'),'species');
    invalid(input.replace('F T T','T T T'),'flags');
    invalid(input.replace('1 .03','1.0001 .03'),'fixed');
    invalid(input.replace('.001 .005','.001 .006'),'mdVelocityFixed');
    invalid(geometry.replace('Si O\n2 1','Si\n2').split('0.15')[0]+'\n0 0 0\n0 0 0\n','count');
    assert.ok(make(input.replace('1 5 0','1.000000001 5 0')).files.length);
});
test('Only a generated staged plan and a later control file can be used',()=>{
    for(const stage of [1,'2',4])assert.throws(()=>make(input,stage),{issue:'plan'});
    assert.throws(()=>make(input,2,buildVaspProject(frame,{job:'nvt'})),{issue:'plan'});
    for(const name of ['INCAR.02-equilibrate','POSCAR','KPOINTS','POTCAR.spec'])
        assert.throws(()=>make(input,2,{...project,files:project.files.filter(f=>f.name!==name)}),{issue:'plan'});
});
