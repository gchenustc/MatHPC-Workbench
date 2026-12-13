// Opt-in integration check. Runs only synthetic H2 jobs using an already
// installed local CP2K. Set RDT_CP2K_BINARY and RDT_CP2K_DATA_DIR to Linux
// paths. Windows uses the default WSL distribution, with one CPU thread.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {parseCp2k,readCp2kAtoms,readCp2kGeometry} from '../web/structure/cp2k-output.mjs';
import {cp2kView} from '../web/structure/cp2k-series.mjs';
import {summarizeCalculation} from '../web/structure/calculation-summary.mjs';
import {plannedIssues} from '../web/structure/campaign.mjs';

const execute=promisify(execFile);
const {RDT_CP2K_BINARY:binary,RDT_CP2K_DATA_DIR:data}=process.env;
if (!binary?.startsWith('/') || !data?.startsWith('/')) throw Error('Set RDT_CP2K_BINARY and RDT_CP2K_DATA_DIR to absolute Linux paths.');
const frame={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],origin:[0,0,0],pbc:[true,true,true],atoms:[
    {id:1,element:'H',position:[2.5,2.5,2.5]},{id:2,element:'H',position:[2.5,2.5,3.27]}]};
const parent=await realpath(tmpdir());
const root=await mkdtemp(path.join(parent,'mathpc-cp2k-'));
async function calculate(run,print='MEDIUM'){
    const project='Check_'+run+'_'+print;
    const mode=run==='ENERGY_FORCE'?'static':'motion';
    const input={...defaultCp2kOptions(frame),run,project,print,steps:3,ensemble:'NVE',
        printTraj:true,printEnergy:true,printCell:true,printForce:true,printStress:true,
        timestep:.15,iterations:3,stride:1,cutoff:241.1234,relativeCutoff:42.5};
    const {text}=buildCp2kInput(frame,input);
    await writeFile(path.join(root,project+'.inp'),text,{flag:'wx'});
    const command=['env','OMP_NUM_THREADS=1','OPENBLAS_NUM_THREADS=1','CP2K_DATA_DIR='+data,
        binary,'-i',project+'.inp','-o',project+'.out'];
    if (process.platform==='win32')command.unshift('wsl.exe','--cd',root,'--exec');
    await execute(command.shift(),command,{cwd:root,windowsHide:true,timeout:120000});
    const open=async (key,format='auto')=>{
        const buffer=await readFile(path.join(root,key));
        const source={size:buffer.length,read:async (at,n)=>buffer.subarray(at,at+n),format,forceUnit:'Ha/bohr'};
        return {key,name:key,run:0,...source,data:await parseCp2k(source)};
    };
    const log=await open(project+'.out');
    const [summary]=await summarizeCalculation('CP2K',log);
    assert.equal(log.data.runs.length,1);
    assert.equal(summary.ended,true);
    assert.equal(summary.scf,'converged');
    assert.ok(Number.isFinite(summary.metrics.energy?.value));
    if(mode==='static'){
        const issues=plannedIssues({atoms:2,value:input.cutoff},summary,{axis:'CUTOFF',expected:{...input,mode:run}});
        if(print==='LOW')assert.ok(issues.every(key=>['cutoff','relativeCutoff','atoms'].includes(key)));
        else assert.deepEqual(issues,[]);
        console.log(summary.version,run,print,'grid checks',issues.join(', ') || 'verified');
        return;
    }
    const files=[await open(project+'-pos-1.xyz','trajectory'),await open(project+'-frc-1.xyz','force-xyz'),
        await open(project+'-1.cell'),await open(project+'-1.stress')];
    if(run==='MD')files.push(await open(project+'-1.ener'));
    const {rows,matches}=cp2kView(log,files,0);
    assert.ok(rows.length>=2);
    const cache=new Map();
    for(const row of rows.filter(r=>r.step>0)){
        if(run==='MD')assert.ok(Math.abs(row.time-row.step*input.timestep)<.00001);
        else assert.equal(row.time,undefined);
        assert.equal(row.atomCount,2);
        assert.equal((await readCp2kGeometry(files[0].read,row.trajectoryRef)).atoms.length,2);
        const [atom]=await readCp2kAtoms(log.read,row.refs.force,1,{orderCache:cache});
        assert.equal(atom.element,'H');
        assert.ok(Math.abs(row.potential-row.trajectoryEnergy)<1e-7);
        assert.ok(Math.abs(row.maxForce-row.maxFileForce)<1e-7);
        const cell=files[2].data.runs[0].rows.find(r=>r.step===row.step);
        assert.deepEqual(row.cellVectors,cell.cellVectors);
        const tensor=files[3].data.runs[0].rows.find(r=>r.step===row.step);
        assert.ok(Math.abs(row.fileSxx-tensor.sxx)<1e-7);
        if(run==='MD'){
            const pressure=(row.fileSxx+row.fileSyy+row.fileSzz)*1e4/3;
            assert.ok(Math.abs(pressure-row.pressure)<1e-3);
        }else assert.ok(Math.abs(row.sxx-tensor.sxx)<1e-7);
    }
    console.log(summary.version,run,'steps',rows.map(r=>r.step).join(','),'matches',[...matches.values()].map(m=>m.matched).join(','));
}
try {
    for(const print of ['LOW','MEDIUM','HIGH'])await calculate('ENERGY_FORCE',print);
    for(const run of ['MD','GEO_OPT','CELL_OPT'])await calculate(run);
} finally {
    const target=await realpath(root);
    if(path.dirname(target)!==parent || target!==root || !/^mathpc-cp2k-[A-Za-z0-9]{6}$/.test(path.basename(target)))throw Error('Unexpected scratch directory');
    await rm(target,{recursive:true,maxRetries:2});
}
