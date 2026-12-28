import test from 'node:test';
import assert from 'node:assert/strict';
import {readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {cp2kDependencies,readCp2kEditableProject} from '../web/structure/cp2k-workflows.mjs';
import {cp2kFileAlerts,indexCp2kProject,stageCp2kGeometry,stageCp2kParameter} from '../web/structure/cp2k-project.mjs';
import {input,water,schema,stringOf,fromMap} from './cp2k-lab-cases.mjs';
import {restartEvidence} from '../web/structure/cp2k-lab-dynamics.mjs';
import {recovery} from '../web/structure/cp2k-lab-experiments.mjs';
import {parseDraft} from '../web/structure/cp2k-lab-source.mjs';
import {directSites} from '../web/structure/cp2k-lab-geometry.mjs';
import {dependencyRows} from '../web/structure/cp2k-lab-target.mjs';
import {cp2kTemplates,saveCp2kTemplate} from '../web/structure/cp2k-templates.mjs';
import {cp2kPackageFiles,cp2kPackagePlan} from '../web/structure/cp2k-delivery.mjs';
import {batchArchive,readStoredArchive} from '../web/structure/batch.mjs';

const xyz='2\npair\nH 1 1 1\nH 2 2 2\n';
const main='job.inp',file='pair atoms.xyz';
const system=(rows,extra='')=>['&FORCE_EVAL','&SUBSYS','&CELL','ABC 9 9 9','&END CELL',
  '&topology ! source',rows,'&end TOPOLOGY',extra,'&END SUBSYS','&END FORCE_EVAL',''].join('\n');
const draft=text=>parseDraft(main,new Map([[main,text]]));
const store=()=>({getItem(){return this.data},setItem(k,v){this.data=v}});
const baseline={atoms:[{element:'H',id:1,position:[1,1,1]},{element:'H',id:2,position:[2,2,2]}]};
const frame={atoms:[baseline.atoms[0],{...baseline.atoms[1],position:[3,3,3]}]};
test('a FIST project with a hyphenated Lennard-Jones block still resolves its XYZ and points to file issues in included input',async()=>{
  const ff=['&MM','&FORCEFIELD','&NONBONDED','&LENNARD-JONES','ATOMS H H','EPSILON 20',
    'SIGMA [angstrom] 2.0','&END LENNARD-JONES','&END','&END','&END'].join('\n');
  const src=system('@INCLUDE geom.inc').replace('&SUBSYS','METHOD FIST\n'+ff+'\n&SUBSYS');
  const geom='  coord_file "pair  atoms.xyz" # ref\n  coordinate XYZ';
  const p=await parseDraft(main,new Map([[main,src],['geom.inc',geom]]));
  assert.equal(p.error,undefined);
  assert.ok(p.sections.some(n=>n.path==='FORCE_EVAL/MM/FORCEFIELD/NONBONDED/LENNARD-JONES'));
  assert.equal(readCp2kInput(p.expanded).coordinate,'pair  atoms.xyz');
  assert.deepEqual(cp2kFileAlerts(p).map(a=>[a.mode,a.row.name,a.row.index]),[['literal','geom.inc',0]]);
  assert.throws(()=>readCp2kInput(p.expanded.replace('&END LENNARD-JONES','&END OTHER')),/不一致/);
  assert.deepEqual(cp2kFileAlerts(await draft(src.replace('@INCLUDE geom.inc','COORD_FILE atom.xyz'))),[]);
});
test('a bare coordinate path can contain an apostrophe without truncating the template attachment',async()=>{
  const path="o'neil.xyz",text=system('COORD_FILE '+path+'\nCOORDINATE XYZ');
  const p=await draft(text),storage=store();
  assert.equal(readCp2kInput(text).coordinate,path);
  assert.deepEqual(cp2kDependencies(text),[{value:path,data:false}]);
  await saveCp2kTemplate(storage,'apostrophe',p,p.documents,k=>{assert.equal(k,path);return xyz});
  assert.deepEqual(cp2kTemplates(storage)[0].files,[[main,text],[path,xyz]]);
});
async function stage(text,read) {
  const project=await readCp2kEditableProject('/case/'+main,()=>text);
  const index=indexCp2kProject(project);
  return stageCp2kGeometry({project,index,system:index.systems[0],frame,baseline,read,options:{coordinates:true}});
}

test('literal CP2K file names preserve whitespace for reads, source locations, ZIPs and shared-file protection',async()=>{
  const path="模型/o'neil  atoms.xyz";
  for(const key of ['COORD_FILE_NAME','coord_file']){
    const src=system(key+'   '+path+'   \nCOORDINATE XYZ'),p=await draft(src),storage=store();
    assert.equal(readCp2kInput(src).coordinate,path);
    const [ref]=dependencyRows(p);
    assert.equal(ref.value,path);
    assert.equal(ref.row.index,6);
    await saveCp2kTemplate(storage,'pair',p,p.documents,n=>{assert.equal(n,path);return xyz});
    assert.deepEqual(cp2kTemplates(storage)[0].files,[[main,src],[path,xyz]]);
    const plan=cp2kPackagePlan({text:src,fragments:[]},'job',new Map([[path,new TextEncoder().encode(xyz)]]));
    assert.equal(plan.dependencies[0].status,'packed');
    assert.equal(plan.dependencies[0].path,path);
    const staged=await stage(src,n=>{assert.equal(n,'/case/'+path);return xyz});
    assert.match(staged.files.get(path),/H 3\.0+ 3\.0+ 3\.0+/);
    await assert.rejects(stage(src+system('COORD_FILE_NAME ./'+path),()=>assert.fail('shared read')),/共用/);
  }
});

test('explicit file parameter edits preserve standalone comments without changing unrelated literals or line endings',async()=>{
  for(const [path,key,spelling,file] of [
    ['SUBSYS/TOPOLOGY','COORD_FILE_NAME','coord_file','pair atoms.data'],
    ['SUBSYS/CELL','CELL_FILE_NAME','CELL_FILE_NAME','lattice.cell'],
    ['DFT','WFN_RESTART_FILE_NAME','RESTART_FILE_NAME','seed.wfn']
  ]){
    const text=water.replace('&'+path.split('/').at(-1)+'\n',m=>m+'    '+spelling+' old.dat ! source\n');
    const content=path==='SUBSYS/TOPOLOGY'?water.replace('&SUBSYS\n','&SUBSYS\n  &TOPOLOGY\n    coord_file old.dat ! source\n  &END TOPOLOGY\n'):text;
    const prior=content.replaceAll('\n','\r\n'),p=await input(prior);
    const section='FORCE_EVAL/'+path,node=p.sections.find(n=>n.path===section);
    const spec=schema.get(section).keywords.find(k=>k.name===key);
    const edited=stringOf(stageCp2kParameter(p,p,spec,node,file));
    assert.equal(cp2kFileAlerts(p).length,1);
    assert.deepEqual(cp2kFileAlerts(await input(edited)),[]);
    assert.ok(prior.includes('old.dat'));
    assert.equal(edited,prior.replace(spelling+' old.dat ! source','! source\r\n    '+spelling+' '+file));
    if(key!=='CELL_FILE_NAME')assert.throws(()=>stageCp2kParameter(p,p,spec,node,'"'+file+'"'),/引号/);
    else {
      const quoted=stringOf(stageCp2kParameter(p,p,spec,node,'"'+file+'"'));
      assert.match(quoted,/CELL_FILE_NAME "lattice.cell"\r\n/);
      assert.deepEqual(cp2kFileAlerts(await input(quoted)),[]);
    }
  }
});

test('a matching WFN name with a trailing comment or quotes does not establish a valid restart',async()=>{
  const origin=await input(water),wfn={name:'seed.wfn',size:80};
  const state=(p,w=wfn)=>restartEvidence(p,{origin,wfn:w}).rows.find(x=>x.key==='WFN');
  for(const key of ['WFN_RESTART_FILE_NAME','RESTART_FILE_NAME'])for(const ref of ['seed.wfn ! keep','"seed.wfn"',"'seed.wfn'",'old.wfn # origin']){
    const src=water.replace('&DFT\n','&DFT\n    '+key+' '+ref+'\n').replace('SCF_GUESS ATOMIC','SCF_GUESS RESTART');
    const p=await input(src);
    assert.equal(state(p).state,'file-syntax');
    const rec=await recovery(p,{origin,wfn});
    assert.equal(state(await fromMap(rec.files)).state,'inputs-match');
    const output=stringOf(rec.files);
    assert.ok(output.includes('    '+key+' seed.wfn\n'));
    if(ref.includes('!'))assert.ok(output.includes('    ! keep\n    '+key));
    if(ref.includes('#'))assert.ok(output.includes('    # origin\n    '+key));
  }
  const spaced='other  seed.wfn';
  const p=await input(water.replace('&DFT\n','&DFT\n    WFN_RESTART_FILE_NAME '+spaced+'\n').replace('SCF_GUESS ATOMIC','SCF_GUESS RESTART'));
  assert.equal(state(p,{...wfn,name:spaced}).state,'inputs-match');
  assert.equal(state(p).state,'name');
});

for (const name of ['COORD_FILE_NAME','coord_file']) for (const format of ['COORD_FILE_FORMAT','coordinate']) {
  test(name+' and '+format+' resolve the same XYZ in a project, template and ZIP',async()=>{
    const text=system(name+' "./'+file+'" # reference\n'+format+" 'xyz' ! mode");
    const model=readCp2kInput(text);
    assert.equal(model.coordinate,'./'+file);
    assert.equal(model.format,'XYZ');
    const p=await draft(text),deps=dependencyRows(p);
    assert.deepEqual(cp2kDependencies(text),[{value:'./'+file,data:false}]);
    assert.equal(deps.length,1);
    assert.equal(deps[0].key,'COORD_FILE_NAME');
    assert.equal(deps[0].row.raw,name+' "./'+file+'" # reference');
    const storage=store();
    await saveCp2kTemplate(storage,'pair',p,p.documents,path=>{assert.equal(path,file);return xyz});
    assert.deepEqual(cp2kTemplates(storage)[0].files,[[main,text],[file,xyz]]);
    const plan=cp2kPackagePlan({text,fragments:[]},'job',new Map([[file,new TextEncoder().encode(xyz)]]));
    const zip=readStoredArchive(new Uint8Array(await batchArchive(cp2kPackageFiles(plan)).arrayBuffer()));
    const decode=name=>new TextDecoder().decode(zip.get(name));
    assert.equal(decode(file),xyz);
    assert.equal(decode(main),text);
    assert.deepEqual(JSON.parse(decode('manifest.json')).dependencies,
      [{key:'COORD_FILE_NAME',value:'./'+file,data:false,path:file,status:'packed'}]);
    const staged=await stage(text+system('COORD_FILE other.xyz'),path=>{assert.equal(path,'/case/'+file);return xyz});
    assert.equal(staged.files.get(main),text+system('COORD_FILE other.xyz'));
    assert.match(staged.files.get(file),/H 3\.0+ 3\.0+ 3\.0+/);
    assert.equal(staged.files.has('other.xyz'),false);
  });
}

test('ambiguous TOPOLOGY declarations fail instead of selecting one spelling',()=>{
  for (const rows of ['COORD_FILE a\nCOORD_FILE_NAME a','COORD_FILE_NAME a\ncoord_file b',
    'COORD_FILE_NAME a\nCOORD_FILE_NAME b','COORDINATE XYZ\nCOORD_FILE_FORMAT PDB',
    'COORD_FILE_FORMAT XYZ\ncoordinate XYZ','COORD_FILE','COORD_FILE ""','COORDINATE XYZ PDB'])
    assert.throws(()=>readCp2kInput(system(rows)),/TOPOLOGY.*COORD_FILE/);
  assert.throws(()=>readCp2kInput(system('COORD_FILE a','&TOPOLOGY\nCOORD_FILE b\n&END')),/TOPOLOGY/);
});

test('each SUBSYS sharing a path blocks XYZ staging before reading the external file',async()=>{
  for (const key of ['COORD_FILE_NAME','COORD_FILE']) {
    const first=system(key+' pair.xyz\nCOORDINATE XYZ');
    for (const other of ['COORD_FILE_NAME "./pair.xyz"','coord_file pair.xyz ! shared',
      'COORD_FILE other.xyz\nCOORD_FILE_NAME pair.xyz','COORD_FILE_NAME other.xyz\nCOORD_FILE pair.xyz'])
      await assert.rejects(stage(first+system(other),()=>assert.fail('unexpected file read')),/共用/);
    for (const section of ['REPLICA','FRAME'])
      await assert.rejects(stage(first+'&'+section+'\nCOORD_FILE_NAME pair.xyz\n&END',()=>assert.fail('unexpected file read')),/共用/);
    const p=await draft(system(key+' pair.xyz','&COORD\nH 0 0 0\n&END'));
    assert.throws(()=>directSites(p),/COORD/);
  }
});

test('scope, quotes, comments, continuations and source lines survive dependency discovery',async()=>{
  const text=['&COORD','COORD_FILE 1 2 3','COORD_FILE_NAME 4 5 6','&END','&GLOBAL','COORD_FILE 1','&END',
    '&TOPOLOGY','# COORD_FILE junk','COORD_FILE_EXTRA junk','COORD_FILE \\',"'a # b!c.xyz' ! note",'&END',
    '&REPLICA','COORD_FILE junk','COORD_FILE_NAME replica.xyz','&END','&FRAME','COORD_FILE_NAME frame.xyz','&END'].join('\r\n');
  const p=await draft(text);
  assert.equal(readCp2kInput(text).coordinate,'a # b!c.xyz');
  assert.deepEqual(dependencyRows(p).map(d=>[d.value,d.row.index]),
    [['a # b!c.xyz',10],['replica.xyz',15],['frame.xyz',18]]);
  const unrelated='&COORD\nCOORD_FILE 1 2 3\n&END\n&GLOBAL\nCOORD_FILE file.xyz\nCOORDINATE XYZ\n&END';
  assert.equal(readCp2kInput(unrelated).coordinate,undefined);
  assert.equal(readCp2kInput(unrelated).format,'');
  assert.deepEqual(cp2kDependencies(unrelated),[]);
});

test('aliases preserve the existing project-relative path checks',async()=>{
  for (const key of ['COORD_FILE','COORD_FILE_NAME']) for (const path of ['/x.xyz','../x.xyz','C:/x.xyz']) {
    const text=system(key+' '+path+'\nCOORDINATE XYZ'),p=await draft(text);
    const storage=store(),read=()=>assert.fail('unexpected file read');
    await saveCp2kTemplate(storage,'pair',p,p.documents,read);
    assert.deepEqual(cp2kTemplates(storage)[0].files,[[main,text]]);
    assert.equal(cp2kPackagePlan({text,fragments:[]},'job').dependencies[0].status,'external');
    await assert.rejects(stage(text,read),/相对 XYZ/);
  }
});

test('included aliases retain the source location and equal dependencies are read once',async()=>{
  const fragment='  coord_file "pair atoms.xyz" # shared\n  coordinate XYZ';
  const src=system('@INCLUDE coordinates.inc')+system('COORD_FILE_NAME "pair atoms.xyz"\nCOORD_FILE_FORMAT XYZ');
  const p=await parseDraft(main,new Map([[main,src],['coordinates.inc',fragment]]));
  const deps=dependencyRows(p);
  assert.equal(deps.length,1);
  assert.equal(deps[0].row.name,'coordinates.inc');
  assert.equal(deps[0].row.index,0);
  const reads=[];
  await saveCp2kTemplate(store(),'pair',p,p.documents,path=>{reads.push(path);return xyz});
  assert.deepEqual(reads,[file]);
});
