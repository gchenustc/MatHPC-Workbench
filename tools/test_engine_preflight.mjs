import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {engineRunner} from '../web/structure/engine-preflight-runner.mjs';
import {preflightRequest,cp2kPreflightResult} from '../web/structure/engine-preflight.mjs';
import {checkCp2kInWsl,enginePreflightInWsl} from '../electron/cp2k-check.js';
import {inputSource,inputFrame,generateInput,startSettings} from '../web/structure/input-start.mjs';
const f=inputFrame(inputSource('POSCAR','Si\n1\n10 0 0\n0 10 0\n0 0 10\nSi\n2\nDirect\n0 0 0\n.25 .25 .25\n'),1);
const gen=(e,v={})=>generateInput(e,{...startSettings(e),...v},f).files;

const lmp=job=>preflightRequest('lammps',gen('lammps',{masses:'28.085',job,dump:10}));
const vasp=preflightRequest('vasp',gen('vasp'));
const cp=preflightRequest('cp2k',gen('cp2k'));
test('quick checks transfer only selected inputs, no checklist or POTCAR',()=>{
    assert.deepEqual(Object.keys(vasp.files),['INCAR','POSCAR','KPOINTS']);
    const files=[...gen('vasp'),{name:'POTCAR',text:'NEVER TRANSFER'}];
    assert.ok(!JSON.stringify(preflightRequest('vasp',files)).includes('NEVER TRANSFER'));
    assert.throws(()=>preflightRequest('vasp',files.slice(1)),/files/);
    assert.throws(()=>preflightRequest('vasp',[...files,files[0]]),/files/);
    assert.throws(()=>preflightRequest('constructor',files),/files/);
    assert.equal(cp.labTask,'preflight');
    assert.equal(cp.libraryChecks.length,2);
});
test('CP2K exit 0, positive parser and unique library matches are separate evidence',()=>{
    const reply={check:{code:0,text:''},target:'wsl',libraries:[],dependencies:[]};
    assert.equal(cp2kPreflightResult(cp,reply).state,'failed');
    reply.check.text=' SUCCESS, the input could be parsed correctly.';
    assert.equal(cp2kPreflightResult(cp,reply).state,'library');
    reply.dependencies=cp.dependencies.map(({value})=>({name:value,state:'ok'}));
    reply.libraries=cp.libraryChecks.map(()=>[{state:'ok',entries:[{state:'ok'}]}]);
    assert.equal(cp2kPreflightResult(cp,reply).state,'ok');
    reply.libraries[1][0].entries.push({state:'ok'});
    assert.equal(cp2kPreflightResult(cp,reply).state,'library');
    reply.check.timeout=true;assert.equal(cp2kPreflightResult(cp,reply).state,'timeout');
});
test('WSL helper rejects unsupported commands before trying to launch the engine',()=>{
    // Exercise the real validation with a Python interpreter. No solver needed.
    for(const command of ['shell echo denied','read_data ../foo','run 10 every 1 quit','fix integrate all python','include config','print $x','dump traj all custom 5 /tmp/dump id']){
        const p=lmp('nvt');p.files['in.workbench']=command+'\n'+p.files['in.workbench'];
        const output=spawnSync(process.env.PYTHON||'python',['-I','-c',engineRunner],{input:JSON.stringify(p),encoding:'utf8'});
        assert.equal(output.status,0,output.stderr||output.error?.message);
        assert.equal(JSON.parse(output.stdout).state,'scope',command);
    }
});
test('real local WSL preflight with synthetic Si only',{skip:!process.env.RDT_INPUT_PREFLIGHT_WSL},async()=>{
    const result=await checkCp2kInWsl(cp);
    assert.equal(cp2kPreflightResult(cp,result).state,'ok',result.error);
    for(const job of ['minimize','nvt','nve','npt']){
        const res=await enginePreflightInWsl(lmp(job));
        assert.ok(['ok','warning'].includes(res.state),job+' '+JSON.stringify(res));
    }
    const legacy=await enginePreflightInWsl(vasp);
    assert.ok(['unsupported','potential','missing'].includes(legacy.state));
    console.log('No POTCAR supplied',legacy.state);
});
