// Synthetic regression fixtures. RDT_LMP_EXE or RDT_LMP_WSL=1 (Windows) enables real local solver runs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,readdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hasLammpsRunner,runLammps} from './lammps-test-runner.mjs';
import {beforeRestartChecks} from './lammps-restart-baseline.mjs';
import {buildLammpsProject as build} from '../web/structure/lammps-project.mjs';
import {parseLammps} from '../web/structure/md.mjs';

const refs=['1 2','1 3','2 3'],units={units:'lj',version:'22Jul2025 - Update 4'};
const mix={ljMode:'byType',epsilonByType:'1 0.25 0.49',sigmaByType:'1 1.2 .9',mix:'arithmetic'};
const continuation={job:'nve',steps:4,restart:2,thermo:1,dt:0.0001,velocity:'keep'};
const pairFrame=(style='lj')=>({lammps:true,sourceUnits:style,units:style==='lj'?'native':'angstrom',
    cell:[[8,0,0],[0,8,0],[0,0,8]],pbc:[true,true,true],
    atoms:[{id:3,type:3,label:'C_mix',element:'Kr',position:[2,3.5,2]},
        {id:1,type:1,label:'A_mix',element:'Ar',position:[2,2,2]},
        {id:2,type:2,label:'B_mix',element:'Ne',position:[3.35,2,2]}].map(a=>({...a,mass:1,velocity:[0,0,0]}))});
const mdOpts={...units,job:'nve',steps:14,restart:7,thermo:1};
const optsRdf={rdfEnabled:true,rdfEvery:1,rdfRepeat:10,rdfFrequency:10,rdfBins:10};
const runText=p=>p.files.find(f=>f.name==='in.continue')?.text;
const checklist=p=>p.files.find(f=>f.name==='CHECKLIST.txt').text;
function blockers(overrides,code,frame=pairFrame()){
    assert.throws(()=>build(frame,{...units,...mix,job:'run0',ljCross:overrides}),
        e=>e.code===code&&e.field==='ljCross'&&e.en.includes('Line ')&&e.zh.includes('行'));
}
function close(a,b,tol=1e-10){assert.ok(Math.abs(a-b)<=tol, a+' vs '+b);}
function closeVec(a,b,tol){assert.equal(a.length,b.length);a.forEach((v,i)=>close(v,b[i],tol));}

test('explicit unlike pairs canonicalize numeric order and labels, leaving unlisted pairs mixed on both segments',()=>{
    const frame=pairFrame(),prev=structuredClone(frame);
    const p=build(frame,{...units,...mix,...continuation,ljCross:' C_mix 2 .7 1.3\r\nB_mix A_mix 0.4 9.5e-1 '});
    const t=p.script;
    assert.match(t,/\npair_modify mix arithmetic\npair_coeff 1 1 1 1\npair_coeff 2 2 0\.25 1\.2\npair_coeff 3 3 0\.49 0\.9\npair_coeff 1 2 0\.4 0\.95\npair_coeff 2 3 0\.7 1\.3\n/);
    assert.doesNotMatch(t,/pair_coeff 1 3 |pair_coeff \*|_mix/);
    assert.match(runText(p),/^read_restart restart.final$/m);
    assert.doesNotMatch(runText(p),/^pair_(?:coeff|modify|style)\b/m);
    assert.match(checklist(p),/binary restart stores LJ cross coefficients/);
    assert.deepEqual(frame,prev);
    assert.deepEqual(t,build(frame,{...units,...mix,...continuation,ljCross:'2 1 .4 .95\n2 3 .7 1.3'}).script);
});

test('bad rows, duplicate aliases, numbers, and inactive overrides cannot leak into generated scripts',()=>{
    for(const [text,err] of [['1 2 .2', 'ljCrossShape'],['1 2 .2 1\nrun 0','ljCrossShape'],
        ['1 2 .2 1\nB_mix A_mix .2 1','ljCrossDuplicate'],['2 B_mix 1 1','ljCrossSelf'],
        ['A_mix 4 1 1','ljCrossType'],['a_mix 2 1 1','ljCrossType'],['Ar 2 1 1','ljCrossType'],
        ['1 2 NaN 1','ljCrossNumber'],['1 2 .5 Infinity','ljCrossNumber'],['1 2 -1 1','ljCrossNumber'],
        ['1 2 .5 0','ljCrossNumber'],['1 2 1e31 1','ljCrossNumber'],['1 2 .5 1e21','ljCrossNumber'],
        ['1 2 .5 1;','ljCrossNumber']])blockers(text,err);
    const f=pairFrame();
    f.atoms[0].label=f.atoms[1].label;
    blockers('A_mix B_mix .2 1','ljCrossAlias',f);
    assert.match(build(f,{...units,...mix,ljCross:'1 2 0 1'}).script,/^pair_coeff 1 2 0 1$/m);
    const p=build(f,{...units,job:'run0'});
    assert.deepEqual(build(f,{...units,job:'run0',ljCross:'not active'}).files,p.files);
    assert.deepEqual(build(f,{...units,...mix,ljCross:' \t \n'}).files,build(f,{...units,...mix}).files);
    assert.throws(()=>build(f,{...units,...mix,ljCross:' '.repeat(16385)}),e=>e.code==='ljCrossSize');
});

const tilted=[[8,0,0],[1.2,7,0],[-.6,.9,6]],origin=[3,-2,4];
const map=frac=>origin.map((v,k)=>v+frac.reduce((s,x,i)=>s+x*tilted[i][k],0));
function tiltedFrame(style='lj'){
    return {sourceUnits:style,units:style==='lj'?'native':'angstrom',pbc:[true,true,true],cell:tilted,origin,
        atoms:[{id:1,type:1,mass:1,element:'Ar',imageFlags:[2,-1,1],position:map([.3,.9,.2]),
            velocity:tilted[1].map(x=>x*1.5)},
        {id:2,type:1,mass:1,element:'Ar',imageFlags:[-1,1,0],position:map([.8,.2,.7]),velocity:[0,0,0]}]};
}
const scaled={...continuation,dump:1,dumpCoords:'scaled',dumpForce:true,cutoff:.7,dt:.1};
const dumpMatch=(p,columns,extras)=>{
    for(const [i,t] of [p.script,runText(p)].entries()){
        const name=p.outputSchedule.dumpFiles[i];
        assert.ok(t.includes('dump traj all custom 1 '+name+' '+columns+'\ndump_modify traj sort id'+extras+'\n'));
    }
};

test('fractional output changes only the requested dump, both segments carry images and units',()=>{
    const f=tiltedFrame();
    const wrap=build(f,{...units,...scaled,dumpCoords:'wrapped'}),plain=build(f,{...units,...scaled,dumpCoords:'unwrapped'});
    const p=build(f,{...units,...scaled});
    const columns='id type xs ys zs ix iy iz vx vy vz fx fy fz';
    assert.equal(p.outputSchedule.dumpColumns.join(' '),columns);
    dumpMatch(p,columns,' pbc yes units yes format float %.16g');
    dumpMatch(wrap,'id type x y z ix iy iz vx vy vz fx fy fz','');
    dumpMatch(plain,'id type xu yu zu vx vy vz fx fy fz','');
    assert.equal(p.data,wrap.data);
    assert.equal(p.outputSchedule.dumpFrameUnits,'lj');
    assert.equal(build(f,{...units,...scaled,dump:0}).outputSchedule.dumpFrameUnits,undefined);
    assert.equal(build(f,{...units,...scaled,job:'run0'}).outputSchedule.dumpFrameUnits,undefined);
    assert.throws(()=>build(f,{...units,...scaled,dumpCoords:'xs\nclear'}),e=>e.field==='dumpCoords');
    assert.match(checklist(p),/dimensionless fractions/);
});

test('WB07 by-type RDF projects retain both trajectory modes apart from checked continuation additions',()=>{
    for(const [dumpCoords,golden] of [
        ['wrapped','74444f023973c8591dcee317b4946c82b8cf7c06d7c8336ef16913e66b25a531'],
        ['unwrapped','1ab65045ae05fa5a10c826af0da339ac04692b83ca0a1be93ecc3c13b481a4a5']
    ]){
        const p=build(pairFrame(),{...units,...mix,...continuation,dump:1,dumpCoords,rdfEnabled:true,
            rdfEvery:1,rdfRepeat:2,rdfFrequency:2});
        const h=createHash('sha256');
        // Step 4, three atoms, final checkpoint, trajectory and RDF.
        const files=beforeRestartChecks(p.files,'1e49a745c1355089887c13201aa54423d536439cfca8248a3b60079460bc465d');
        for(const {name,text} of files)h.update(name+'\0'+(name==='CHECKLIST.txt'?
            text.replace('lmp -log log.continue.lammps -in in.continue.','lmp -in in.continue.'):text)+'\0');
        assert.equal(h.digest('hex'),golden);
    }
});

test('continuation command reserves a distinct output log without changing solver scripts',()=>{
    const p=build(pairFrame(),{...units,...continuation});
    assert.deepEqual(p.logFiles,['log.lammps','log.continue.lammps']);
    assert.match(checklist(p),/lmp -in in\.workbench/);
    assert.match(checklist(p),/lmp -log log\.continue\.lammps -in in\.continue/);
    assert.doesNotMatch(p.script+runText(p),/^log /m);
    const f=pairFrame('metal');
    const c={...continuation,units:'metal',pair:'eam/alloy',packages:'MANYBODY',version:units.version,
        potential:'LOG.Continue.LAMMPS',elements:'Ar Ne Kr'};
    assert.throws(()=>build(f,c),e=>e.field==='potential'&&e.code==='logConflict');
    assert.doesNotThrow(()=>build(f,{...c,restart:0}));
});

test('RDF continuation uses absolute steps and warns when only a header fits',()=>{
    const p=build(pairFrame(),{...mdOpts,...optsRdf});
    assert.deepEqual(p.outputSchedule.rdf.firstCompleteSteps,[10,30]);
    assert.ok(!p.warnings.some(w=>w.code==='rdfShort'));
    assert.ok(p.warnings.some(w=>w.code==='rdfContinueShort'&&/step 28.*step 30/.test(w.en)));
    const aligned=build(pairFrame(),{...mdOpts,steps:10,...optsRdf});
    assert.deepEqual(aligned.outputSchedule.rdf.firstCompleteSteps,[10,20]);
    assert.ok(!aligned.warnings.some(w=>w.code==='rdfContinueShort'));
    const hold=build(pairFrame(),{...mdOpts,steps:3,...optsRdf,rdfRepeat:1});
    assert.deepEqual(hold.outputSchedule.rdf.firstCompleteSteps,[0,10]);
    assert.ok(!hold.warnings.some(w=>w.code==='rdfShort'));
});

const solverEnabled=hasLammpsRunner();
function simulate(p,verify,argsBySegment=()=>['-log','none']){
    const cwd=mkdtempSync(join(tmpdir(),'wb08-lmp-'));
    try{
        for(const {name,text} of p.files)writeFileSync(join(cwd,name),text);
        const jobs=p.files.filter(f=>f.name.startsWith('in.')).map(({name},i)=>{
            const r=runLammps([...argsBySegment(i),'-in',name],{cwd,encoding:'utf8',timeout:30000});
            assert.equal(r.status,0,[name,r.error,r.stdout,r.stderr].join('\n'));
            assert.match(r.stdout,/Loop time/);
            return r.stdout;
        });
        return verify(jobs,name=>readFileSync(join(cwd,name),'utf8'),readdirSync(cwd));
    }finally{rmSync(cwd,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
}
function thermo(log){
    const rows=log.match(/Step\s+Temp\s+PotEng[^\n]*\n((?:[ \t]+\d+[ \t]+[^\n]+\n)+)/)?.[1];
    return rows.trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
}
test('actual solver: mixed versus explicit pair energies and coefficient retention in binary restart',{skip:!solverEnabled},()=>{
    const f=pairFrame(),pairs=refs.map(s=>s.split(' ').map(Number));
    const e=[1,.25,.49],s=[1,1.2,.9],dist=(i,j)=>Math.hypot(...f.atoms.find(a=>a.type===i).position.map((x,k)=>x-f.atoms.find(a=>a.type===j).position[k]));
    const formula=override=>pairs.reduce((v,[i,j])=>{
        const [eps,sigma]=i===1&&j===2&&override?override:[Math.sqrt(e[i-1]*e[j-1]),(s[i-1]+s[j-1])/2];
        const q=(sigma/dist(i,j))**6;
        return v+4*eps*(q*q-q)/3;
    },0);
    for(const override of [null,[.4,.95],[0,1]])
        simulate(build(f,{...units,...mix,job:'run0',ljCross:override?'1 2 '+override.join(' '):''}),([log])=>{
            close(thermo(log)[0][2],formula(override),1e-7);
        });
    simulate(build(f,{...units,...mix,...continuation,ljCross:'B_mix A_mix .4 .95'}),([first,next])=>{
        const m=thermo(first),n=thermo(next);
        close(m[0][2],formula([.4,.95]),1e-7);
        assert.equal(m.at(-1)[0],n[0][0]);close(m.at(-1)[2],n[0][2],1e-9);
    });
});

test('actual solver and existing reader: tilted fractional trajectories preserve Cartesian images and units',{skip:!solverEnabled},()=>{
    for(const target of ['lj','metal']){
        const p=build(tiltedFrame(target),{...units,...scaled,units:target,
            neighborEnabled:true,neighborEvery:2,neighborCheck:false});
        simulate(p,(_logs,read)=>{
            for(const [phase,f] of p.outputSchedule.dumpFiles.entries()){
                const raw=read(f);
                assert.match(raw,new RegExp('^ITEM: UNITS\\r?\\n'+target+'\\r?\\n'));
                assert.match(raw,/ITEM: BOX BOUNDS xy xz yz pp pp pp/);
                const result=parseLammps(raw,'lammps-dump');
                for(const index of [0,1,3]){
                    const row=result.getFrame(index);
                    const step=phase*4+index;
                    assert.equal(row.step,step);assert.equal(row.units,target==='lj'?'native':'angstrom');
                    assert.equal(row.sourceUnits,target);
                    row.cell.forEach((v,i)=>closeVec(v,tilted[i],1e-10));closeVec(row.origin,origin,1e-10);
                    const a=row.atoms[0],fy=.9+.15*step;
                    assert.deepEqual(a.imageFlags,[2,-1+Math.floor(fy),1]);
                    closeVec(a.position,map([.3,fy%1,.2]),1e-10);
                    closeVec(a.unwrappedPosition,map([2.3,fy-1,1.2]),1e-10);
                }
            }
        });
    }
});

test('actual solver: documented log names preserve first run and RDF detects independently incomplete continuation',{skip:!solverEnabled},()=>{
    for(const [steps,rdfRepeat] of [[14,10],[10,10],[3,1]]){
        const p=build(pairFrame(),{...mdOpts,...optsRdf,steps,rdfRepeat});
        simulate(p,([first,next],read,files)=>{
            assert.equal(thermo(first)[0][0],0);assert.equal(thermo(next)[0][0],steps);
            assert.ok(files.includes('log.lammps')&&files.includes('log.continue.lammps'));
            assert.equal(thermo(read('log.lammps'))[0][0],0);
            assert.equal(thermo(read('log.continue.lammps'))[0][0],steps);
            for(const [i,output] of p.outputSchedule.rdf.files.entries()){
                const rows=read(output).trimEnd().split(/\r?\n/).filter(l=>!l.startsWith('#'));
                const first=p.outputSchedule.rdf.firstCompleteSteps[i];
                if(first<=(i+1)*steps)assert.match(rows[0],new RegExp('^'+first+' '+p.outputSchedule.rdf.bins+'$'));
                else assert.equal(rows.length,0);
            }
        },i=>i?['-log','log.continue.lammps']:[]);
    }
});
