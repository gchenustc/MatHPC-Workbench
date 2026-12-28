import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {drawDefaults} from '../web/structure/lammps-velocity.mjs';
import {makeStage,newWorkflow,encodeWorkflow,decodeWorkflow,repairedWorkflow} from '../web/structure/lammps-workflow.mjs';

const frame=(sparse=false)=>({
  cell:[[16,0,0],[0,16,0],[0,0,16]],pbc:[true,true,true],sourceUnits:'metal',units:'angstrom',
  atoms:Array.from({length:8},(_,i)=>({id:sparse?i*3+1:i+1,element:'Si',mass:28.085,position:[1,2,4].map(x=>2+(x&i?3:0))}))
});
const setup={job:'nve',units:'metal',temperature:300,steps:3,thermo:1,dump:1,version:'30Sep2026',dt:.0001};
const flow=(patch={})=>({...newWorkflow(),initialTemp:300,stages:['nve','nvt'].map((k,i)=>({
  ...makeStage(k),steps:3,thermo:1,checkpoint:!i,dump:1,dumpVelocity:true,dt:.0001
})),...patch});
const build=(options={},f=frame())=>buildLammpsProject(f,{...setup,...options});
const content=(p,file)=>p.files.find(r=>r.name===file)?.text;
const draw=p=>p.script.split('\n').filter(s=>/^velocity \S+ create /.test(s));
const custom={velocityDist:'uniform',velocityLoop:'local',velocityZeroLinear:false,velocityZeroAngular:true};

test('legacy default draws, recipe compatibility and explicit choices agree in both paths',()=>{
  const expected='velocity all create 300 4928459 mom yes rot no dist gaussian';
  const w=flow();
  assert.deepEqual(draw(build()),[expected]);
  assert.deepEqual(draw(build({workflow:w})),[expected]);
  assert.deepEqual(draw(build({},frame(true))),[expected+' loop geom']);
  const old=encodeWorkflow(w,'metal');
  for(const key of Object.keys(drawDefaults))assert.ok(!old.includes('"'+key+'"'));
  assert.deepEqual(decodeWorkflow(old,'metal'),w);
  const active=flow(custom),serialized=encodeWorkflow(active,'metal');
  assert.deepEqual(decodeWorkflow(serialized,'metal'),active);
  for(const p of [build({...custom,restart:1}),build({workflow:active})]){
    assert.deepEqual(draw(p),['velocity all create 300 4928459 mom no rot yes dist uniform loop local']);
    for(const issue of ['layoutDraw','initialDrift','initialRotation'])
      assert.ok(p.warnings.some(w=>w.code===issue),issue);
    const resume=p.files.find(r=>/^in\.(?:continue|after-)/.test(r.name));
    assert.ok(resume);
    assert.doesNotMatch(resume.text,/^velocity .* create /m);
  }
});
test('sparse all loop can be repaired without changing the ID map, invalid or injected choices never emit',()=>{
  const f=frame(true),before=structuredClone(f),w=flow({velocityLoop:'all'});
  assert.throws(()=>build({velocityLoop:'all'},f),e=>e.field==='velocityLoop'&&e.code==='velocitySparse');
  let issue;
  assert.throws(()=>build({workflow:w},f),e=>(issue=e.issues[0],issue.code==='velocitySparse'));
  const fixed=repairedWorkflow(w,issue);
  assert.equal(w.velocityLoop,'all');
  assert.equal(fixed.velocityLoop,'auto');
  assert.match(draw(build({workflow:fixed},f))[0],/ loop geom$/);
  assert.deepEqual(f,before);
  for(const invalid of [{velocityLoop:'ID'},{velocityDist:'gaussian\nrun 7'},{velocityZeroLinear:'true'},{velocityZeroAngular:0}]){
    assert.throws(()=>build(invalid));
    assert.throws(()=>encodeWorkflow(flow(invalid),'metal'));
  }
});
test('inactive draw controls are ignored on keep and clamps initialize only mobile atoms',()=>{
  const f=frame(true);
  for(const a of f.atoms)a.velocity=[.01,0,0];
  const keep={...custom,velocityLoop:'all',velocity:'keep'};
  for(const p of [build(keep,f),build({workflow:flow(keep)},f)]){
    assert.deepEqual(draw(p),[]);
    assert.match(content(p,'structure.data'),/^Velocities/m);
    assert.ok(!p.warnings.some(w=>w.code==='initialDrift'));
  }
  const p=build({workflow:flow({target:'selection',freeze:true,velocity:'create',velocityDist:'uniform'}),
    selectedIndices:[0,1]},f);
  assert.deepEqual(draw(p),['velocity wbMobile create 300 4928459 mom yes rot no dist uniform loop geom']);
  assert.match(p.script,/^velocity wbTarget set 0 0 0 units box$/m);
  assert.doesNotMatch(content(p,'structure.data'),/^Velocities/m);
});

// Optional real engine check. No user structures or force files. Each unmodified
// generated deck runs under its own temporary directory and writes only there.
test('WSL LAMMPS initializes a reproducible velocity field with selected momentum and rotation controls',
  {skip:!(process.platform==='win32'&&process.env.RDT_LMP_WSL==='1')},()=>{
    const plans=[{}, {velocityLoop:'all'}, {velocityDist:'uniform'}, {velocityLoop:'geom'},
      {velocityLoop:'local'}, {velocityZeroAngular:true}, {velocityZeroLinear:false},
      {workflow:flow({velocityZeroAngular:true})}, {workflow:flow({velocityDist:'uniform'})}];
    const files=plans.map(o=>{
      const p=build(o);
      return {'in.workbench':p.script,'structure.data':content(p,'structure.data')};
    });
    const code=[
      'import json,pathlib,sys,tempfile,subprocess,os',
      'os.environ["OMP_NUM_THREADS"]="1"',
      'results=[]',
      'for files in json.load(sys.stdin):',
      ' with tempfile.TemporaryDirectory(prefix="wb-draw-") as tmp:',
      '  root=pathlib.Path(tmp)',
      '  for name,body in files.items(): (root/name).write_text(body)',
      '  p=subprocess.run(["lmp-latest","-in","in.workbench","-log","none"],cwd=root,text=True,capture_output=True,timeout=30)',
      '  if p.returncode: sys.exit(p.stdout[-680:]+p.stderr[-240:])',
      '  s=sorted(root.glob("*.lammpstrj"))[0].read_text().split("ITEM: ATOMS ",1)[1].splitlines()',
      '  names=s[0].split()',
      '  speed={int(row[0]):[float(row[names.index(k)]) for k in ("vx","vy","vz")] for row in (line.split() for line in s[1:9])}',
      '  results.append([speed[i+1] for i in range(8)])',
      'print(json.dumps(results,allow_nan=False))'
    ].join('\n');
    const proc=spawnSync('wsl.exe',['-e','python3','-c',code],{input:JSON.stringify(files),encoding:'utf8',timeout:120000,windowsHide:true});
    assert.equal(proc.status,0,proc.error?.message||proc.stderr);
    const runs=JSON.parse(proc.stdout);
    assert.equal(runs.length,plans.length);
    assert.deepEqual(runs[0],runs[1]);
    assert.deepEqual(runs[2],runs[8]);
    assert.deepEqual(runs[5],runs[7]);
    assert.notDeepEqual(runs[0],runs[2]);
    assert.notDeepEqual(runs[0],runs[5]);
    const sum=y=>y.reduce((a,b)=>a+b,0),xyz=frame().atoms.map(a=>a.position.map(x=>x-3.5));
    const momentum=v=>Math.hypot(...[0,1,2].map(j=>sum(v.map(r=>r[j]))));
    const rotation=v=>Math.hypot(...[0,1,2].map(j=>{
      const x=(j+1)%3,y=(j+2)%3;
      return sum(v.map((r,i)=>xyz[i][x]*r[y]-xyz[i][y]*r[x]));
    }));
    for(const [i,v] of runs.entries()){
      assert.equal(v.length,8);
      assert.ok(v.flat().every(Number.isFinite));
      assert.ok(i===6?momentum(v)>.001:momentum(v)<1e-10);
      const t=28.085*1.0364269e-4*sum(v.flat().map(x=>x*x))/(21*8.617333262e-5);
      assert.ok(Math.abs(t-300)<.002,String(t));
    }
    assert.ok(rotation(runs[0])>.01);
    assert.ok(rotation(runs[5])<1e-10);
  });
