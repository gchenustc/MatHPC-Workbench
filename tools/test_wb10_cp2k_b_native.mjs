import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';

const xyz=[[8,0,0],[0,8,0],[0,0,24]],abc=[[8,0,0],[0,8,0],[0,0,8]];
const water=(x,y,z,zH=0)=>[{element:'O',position:[x,y,z]},
  {element:'H',position:[x+.757,y+.586*(zH ? .25 : 1),z+.568*zH]},
  {element:'H',position:[x-.757,y+.586*(zH ? .25 : 1),z+.568*zH]}];
const isolated={units:'angstrom',atoms:water(0,0,0)};
const periodic={units:'angstrom',cell:abc,pbc:[true,true,true],atoms:water(4,4,4)};
// The four molecules form a neutral repeated polar monolayer: all H pairs
// point toward +Z from their O plane. This is a smoke model, not a material.
const sheet={units:'angstrom',cell:xyz,pbc:[true,true,true],atoms:[
  ...water(2,2,10,1),...water(2,6,10,1),...water(6,2,10,1),...water(6,6,10,1)]};
const silicon={units:'angstrom',cell:[[0,2.715,2.715],[2.715,0,2.715],[2.715,2.715,0]],pbc:[true,true,true],
  atoms:[{element:'Si',position:[0,0,0]},{element:'Si',position:[1.3575,1.3575,1.3575]}]};
function deck(frame,options) {
  const settings={...defaultCp2kOptions(frame,'wb10-physical'),run:'ENERGY',cutoff:120,relativeCutoff:25,
    box:frame.cell?.map(row=>Math.hypot(...row)) ?? [9,9,9],epsScf:1e-6,maxScf:75,...options};
  return buildCp2kInput(frame,settings).text;
}
const sccsReference={cutoff:240,relativeCutoff:40,mixingMethod:'DIRECT_P_MIXING',mixingAlpha:.2,epsScf:1e-3};
const cases={
  gapw:()=>deck(isolated,{gapw:true,functional:'PADE',cutoff:150}),
  'periodic-water':()=>deck(periodic,sccsReference),
  sccs:()=>deck(periodic,{...sccsReference,sccs:true}),
  'polar-sheet':()=>deck(sheet,{}),
  'polar-sheet-corrected':()=>deck(sheet,{slabDipole:true,slabConfirm:true,slabAxis:'Z'}),
  dos:()=>deck(silicon,{kpoints:[2,2,2],totalDos:true})
};
const sha=text=>createHash('sha256').update(text).digest('hex');
const writeDecks=(root)=>{
  mkdirSync(root);
  const hashes={};
  for(const [id,make] of Object.entries(cases)){
    const input=make(), file=id+'.inp';
    writeFileSync(join(root,file),input,{flag:'wx'});
    hashes[file]=sha(input);
  }
  writeFileSync(join(root,'deck-hashes.json'),JSON.stringify(hashes,null,2)+'\n',{flag:'wx'});
};
if (process.env.CP2K_WB10_B_DECK_DIR) writeDecks(resolve(process.env.CP2K_WB10_B_DECK_DIR));
test('B smoke uses real all-electron data, dielectric treatment, a matched polar monolayer, and native weighted DOS',()=>{
  const files=Object.fromEntries(Object.entries(cases).map(([k,make])=>[k,make()]));
  assert.doesNotMatch(files.gapw,/GTH/);
  const strip=text=>text.replace(/^    (?:SURFACE_DIPOLE_CORRECTION|SURF_DIP_DIR).*\n/gm,'');
  assert.equal(strip(files['polar-sheet-corrected']),files['polar-sheet']);
  assert.equal(files.sccs.replace(/^    &SCCS ON\n[\s\S]+?^    &END SCCS\n/m,''),files['periodic-water']);
  assert.match(files.dos,/SCHEME MONKHORST-PACK 2 2 2/);
  assert.doesNotMatch(files.dos,/WEIGHT|&PDOS/);
});

const bin=process.env.CP2K_WB10_B_BINARY, data=process.env.CP2K_WB10_B_DATA, evidence=process.env.CP2K_WB10_B_EVIDENCE;
test('Optional official CP2K 9.1: run six frozen B decks without any private structures',
  {skip:bin&&data&&evidence ? false : 'requires official 9.1 executable/data and a new isolated evidence root',timeout:300000},()=>{
    const exe=resolve(bin);
    const version=spawnSync(exe,['--version'],{encoding:'utf8',timeout:10000});
    assert.match(version.stdout,/CP2K version 9\.1\b/);
    mkdirSync(evidence);
    for(const [id,make] of Object.entries(cases)){
      const cwd=join(evidence,id);
      mkdirSync(cwd);
      const generated=make();
      writeFileSync(join(cwd,'case.inp'),generated,{flag:'wx'});
      const run=spawnSync(exe,['-i','case.inp','-o','case.out'],{cwd,encoding:'utf8',timeout:45000,
        env:{...process.env,OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',CP2K_DATA_DIR:resolve(data)}});
      assert.ifError(run.error);
      const log=readFileSync(join(cwd,'case.out'),'utf8');
      assert.equal(run.status,0,log.slice(-4000));
      assert.match(log,/SCF run converged/i);
      if (id==='gapw') {
        assert.match(log,/GAPW/i);
        assert.match(log,/Number of electrons:\s*10\b/i);
      } else if(id==='sccs') {
        assert.match(log,/SCCS.*iter/i);
        assert.match(log,/SCCS.*energy|energy.*SCCS/i);
      } else if(id==='polar-sheet-corrected') {
        const moment=/Total dipole moment perpendicular to\s+the slab \[electrons-Angstroem\]:\s+([-\d.E+]+)/i;
        const reference=readFileSync(join(evidence,'polar-sheet','case.out'),'utf8');
        assert.doesNotMatch(reference,moment);
        assert.ok(Math.abs(Number(moment.exec(log)?.[1]))>1e-5,'nonzero slab dipole in native output');
        const energy=output=>Number(/ENERGY\| Total FORCE_EVAL .*?:\s+([-\d.E+]+)/.exec(output)?.[1]);
        assert.ok(Math.abs(energy(log)-energy(reference))>1e-7,'dipole correction changed the slab energy');
      } else if(id==='dos') {
        const entries=readdirSync(cwd).filter(name=>/-DOS-.*\.dos$/i.test(name));
        assert.equal(entries.length,1);
        const output=readFileSync(join(cwd,entries[0]),'utf8');
        assert.match(output,/Energy\[a\.u\.\].*Density.*Occupation/);
        const rows=output.split(/\r?\n/).map(line=>line.trim()).filter(line=>/^[-+.0-9]/.test(line))
          .map(line=>line.split(/\s+/).map(Number));
        assert.ok(rows.length>1 && rows.every(row=>row.length===3 && row.every(Number.isFinite)));
        assert.ok(Math.abs(rows[1][0]-rows[0][0]-.001)<1e-6,'native bin energy remains Hartree');
        const sum=rows.reduce((v,row)=>[v[0]+row[1],v[1]+row[2]],[0,0]);
        assert.ok(sum[0]>0 && Math.abs(sum[1]-8)<.005,'primitive 2-Si valence count weighted by native k points');
      }
    }
  });
