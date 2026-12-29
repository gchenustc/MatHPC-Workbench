import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kPackageFiles,cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';

const molecule=z=>[{element:'O',position:[0,0,z]},{element:'H',position:[.757,.586,z]},{element:'H',position:[-.757,.586,z]}];
const water={units:'angstrom',atoms:molecule(0)};
function make(changes,frame=water) {
  return buildCp2kInput(frame,{...defaultCp2kOptions(frame,'water'),run:'ENERGY',cutoff:120,relativeCutoff:25,
    box:[9,9,9],epsScf:1e-6,maxScf:75,...changes});
}
const local={ldos:true,ldosGroups:'1\n2 3;1 2 3',ldosComponents:true};
test('WB10 #12: grouped projections keep COORD order and are separate from total DOS and packaged inputs',()=>{
  for(const ldosSyntax of ['9.1','2026.2']) for(const ldosComponents of [false,true]){
    const input=make({...local,ldosSyntax,ldosComponents});
    assert.equal((input.text.match(/&LDOS\n/g)||[]).length,3);
    assert.equal((input.text.match(/COMPONENTS TRUE/g)||[]).length,ldosComponents?3:0);
    assert.equal(input.text.includes('&DOS ON'),ldosSyntax==='2026.2');
    assert.equal(input.text.includes('&PDOS ON'),ldosSyntax==='9.1');
    assert.equal(input.text,make({...local,ldosSyntax,ldosComponents,pdos:true}).text);
    assert.deepEqual(input.ldos.groups,[[1],[2,3],[1,2,3]]);
    assert.ok(!cp2kPackageFiles(cp2kPackagePlan(input,'water')).some(f=>/\.(?:pdos|dos)$/i.test(f.name)));
    const src=cp2kInitialSource(readCp2kInput(input.text)),frame=src.getFrame(0);
    const opts=defaultCp2kOptions(frame,'test',src.cp2kSettings);
    assert.equal(Boolean(opts.reviewTotalDos),false);
    assert.deepEqual(buildCp2kInput(frame,opts).ldos,input.ldos);
  }
  assert.equal(make({...local,ldos:false}).text,make({}).text);
  assert.equal(make({...local,run:'MD'}).text,make({run:'MD'}).text);
  assert.match(make({pdos:true}).text,/&PDOS ON\s+NLUMO -1\s+&END PDOS/);
});
test('WB10 #12: invalid and ambiguous lists are never emitted or inferred',()=>{
  for(const ldosGroups of ['','0','1 1','1;','2;;1','2 4','1:2','-1','1\n&END DFT','1\n'.repeat(33),'3.0','1e0','1!','1a','1 02']){
    assert.throws(()=>make({...local,ldosGroups}),e=>e.cp2kField==='ldosGroups',ldosGroups);
  }
  for(const settings of [{solver:'ot'},{smearing:true},{unrestricted:true},{functional:'BLYP'},{ldosSyntax:'other'}])
    assert.throws(()=>make({...local,...settings}),e=>e.cp2kField?.startsWith('ldos'));
  const source=make(local).text;
  for(const text of [source.replace('LIST 1','LIST 0'),source.replace('LIST 1','LIST 1\nLIST 2'),
    source.replace('PDOS ON','PDOS OFF'),source.replace('COMPONENTS TRUE','COMPONENTS FALSE'),
    source.replace('NLUMO -1','FILENAME =custom\nNLUMO -1')]){
    const parsed=readCp2kInput(text).settings;
    assert.equal(parsed.reviewLdos,true);
    assert.equal(parsed.ldos,undefined);
  }
});
const {CP2K_WB10_C_BINARY:bin,CP2K_WB10_C_DATA:data,CP2K_WB10_C_EVIDENCE:root,CP2K_WB10_C_VERSION:target='9.1'}=process.env;
test('Optional CP2K: small-molecule transition search, excitations, counterpoise and sum of disjoint projections',
  {skip:bin&&data&&root?false:'requires a CP2K executable, stock data and a new isolated directory',timeout:420000},()=>{
    assert.ok(['9.1','2026.2'].includes(target));
    // Opt in explicitly. Windows paths stay with Node, Linux paths go to
    // CP2K unchanged. Use argv directly, including for paths with spaces.
    const wsl=process.platform==='win32'&&process.env.CP2K_WB10_C_WSL==='1';
    if(wsl)assert.ok(bin.startsWith('/')&&data.startsWith('/'),'WSL requires absolute Linux binary and data paths');
    const execute=(args,cwd,timeout)=>{
      const opts={encoding:'utf8',cwd,timeout,windowsHide:true};
      const env={OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',CP2K_DATA_DIR:wsl?data:resolve(data)};
      if(!wsl)return spawnSync(resolve(bin),args,{...opts,env:{...process.env,...env}});
      return spawnSync('wsl.exe',['--cd',cwd,'--exec','env',...Object.entries(env).map(([k,v])=>k+'='+v),bin,...args],opts);
    };
    const version=execute(['--version'],process.cwd(),10000);
    assert.ifError(version.error);
    assert.equal(version.status,0,version.stderr);
    assert.equal(version.stdout.match(/CP2K version (\d+\.\d+)/)?.[1],target);
    mkdirSync(root);
    const cases={
      tddfpt:make({tddfpt:true,tddfptStates:2}),
      bsse:make({run:'BSSE',bsseA:'1 2 3',bsseB:'4 5 6',bsseNeutral:true},{units:'angstrom',atoms:[...molecule(0),...molecule(3)]}),
      dimer:make({run:'GEO_OPT',optimizer:'CG',dimer:true,dimerVector:'0 0 0; .2 0 0; -.2 0 0',iterations:2}),
      ldos:make({...local,ldosSyntax:target})
    };
    for(const [name,{text}] of Object.entries(cases)){
      const cwd=join(root,name);
      mkdirSync(cwd);
      writeFileSync(join(cwd,'case.inp'),text,{flag:'wx'});
      const run=execute(['-i','case.inp','-o','case.out'],cwd,150000);
      assert.ifError(run.error);
      const log=readFileSync(join(cwd,'case.out'),'utf8');
      assert.equal(run.status,0,log.slice(-1400));
      assert.match(log,/PROGRAM ENDED/);
      assert.match(log,/SCF run converged/i);
      assert.doesNotMatch(log,/SCF run NOT converged|\[ABORT\]/i);
      if(name==='dimer'){
        // The step cap checks both algorithms. This geometry is not a saddle point validation.
        assert.match(log,/DIMER ROTATION/i);
        assert.match(log,/DIMER.*Translation/i);
      }
      if(name==='bsse'){
        assert.equal((log.match(/BSSE CALCULATION\s+FRAGMENT/g)||[]).length,5);
        assert.match(log,/BSSE-free interaction energy:\s+-?\d+\.\d+/);
      }
      if(name==='tddfpt'){
        const levels=[...log.matchAll(/TDDFPT\|[ \t]+\d+[ \t]+(\d+\.\d+)/g)].map(m=>+m[1]);
        assert.equal(levels.length,2);assert.ok(levels[0]>0&&levels[1]>=levels[0]);
      }
      if(name==='ldos'){
        const files=readdirSync(cwd);
        assert.equal(files.filter(f=>f.endsWith('.dos')).length,target==='2026.2'?1:0);
        const lists=files.filter(f=>/-list\d+-1\.pdos$/.test(f)).sort();
        assert.equal(lists.length,3);
        const [a,b,all]=lists.map(f=>{
          const lines=readFileSync(join(cwd,f),'utf8').split(/\r?\n/);
          const header=lines.find(s=>/^#\s+MO\s/.test(s));
          assert.ok(header?.includes('Occupation') && header.includes('py'));
          const channels=header.split('Occupation')[1].trim().split(/\s+/);
          const rows=lines.filter(s=>/^\s*\d/.test(s)).map(s=>s.trim().split(/\s+/).map(Number));
          assert.ok(rows.length>=4);
          assert.ok(rows.every(r=>r.length>6&&r.every(Number.isFinite)));
          assert.ok(rows.every(r=>r.length===3+channels.length));
          return {rows,channels};
        });
        for(const part of [a,b]){
          assert.equal(part.rows.length,all.rows.length);
          assert.ok(part.channels.every(k=>all.channels.includes(k)));
        }
        // The H basis has no d functions. A missing angular channel contributes
        // zero, but each individual file must still have its full set of columns.
        all.rows.forEach((row,i)=>{
          for(const part of [a,b])assert.deepEqual(part.rows[i].slice(0,3),row.slice(0,3));
          const weight=(part,k)=>part.channels.includes(k)?part.rows[i][3+part.channels.indexOf(k)]:0;
          for(const k of all.channels)
            assert.ok(Math.abs(weight(a,k)+weight(b,k)-weight(all,k))<3e-7,'orbital '+row[0]+' column '+k);
        });
      }
    }
  });
