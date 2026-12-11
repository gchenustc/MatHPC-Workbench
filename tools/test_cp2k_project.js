const assert=require('node:assert/strict');
const {readFile,mkdtemp,mkdir,writeFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const test=require('node:test');

const imports=Promise.all([import('../web/structure/cp2k-project.mjs'),import('../web/structure/cp2k-workflows.mjs'),
  import('../web/structure/cp2k-input.mjs')]);
const input=['! user comments and settings', '&GLOBAL', '  PROJECT linked', '  RUN_TYPE MD', '&END GLOBAL',
  '&FORCE_EVAL', '  METHOD QUICKSTEP', '  &DFT', '    BASIS_SET_FILE_NAME BASIS_MOLOPT',
  '    POTENTIAL_FILE_NAME GTH_POTENTIALS', '    &MGRID', '      CUTOFF 100', '    &END MGRID',
  '    &SCF', '      MAX_SCF 40  ! keep SCF', '    &END SCF', '    &XC', '      &XC_FUNCTIONAL PBE',
  '      &END XC_FUNCTIONAL', '    &END XC', '  &END DFT', '  &SUBSYS', '    @INCLUDE geometry/slab.inc',
  '  &END SUBSYS', '&END FORCE_EVAL', '&MOTION', '  &MD', '    ENSEMBLE NVE', '    STEPS 2', '    TIMESTEP .5',
  '  &END MD', '  &CONSTRAINT', '    &FIXED_ATOMS', '      LIST 1', '    &END FIXED_ATOMS',
  '  &END CONSTRAINT', '  &PRINT', '    &TRAJECTORY ON', '    &END TRAJECTORY', '  &END PRINT', '&END MOTION',''].join('\r\n');
const geometry=['! geometry layout', '&CELL', '  ABC 8 8 8', '  PERIODIC XYZ', '&END CELL',
  '&COORD', '  UNIT ANGSTROM', '  H 1 1 1  ! bottom',
  '  H 2 1 1', '  H 2 2 1', '  H 2 2 2', '&END COORD',
  '&KIND H', '  ELEMENT H', '  BASIS_SET DZVP-MOLOPT-SR-GTH', '  POTENTIAL GTH-PBE-q1',
  '&END KIND','&COLVAR','  &DISTANCE','    ATOMS 1 2','  &END DISTANCE','&END COLVAR',''].join('\n');
const sourceFiles=new Map([['job.inp',input],['geometry/slab.inc',geometry]]);
const read=async file=>{
  const name=file.slice('/sample/'.length);
  if (!sourceFiles.has(name)) throw Error('Missing '+name);
  return sourceFiles.get(name);
};
async function fixture() {
  const [api,{readCp2kEditableProject},{readCp2kInput,cp2kInitialSource,expandCp2kInput}]=await imports;
  const project=await readCp2kEditableProject('/sample/job.inp',read);
  const index=api.indexCp2kProject(project);
  const baseline=cp2kInitialSource(readCp2kInput(project.expanded)).getFrame(0);
  const atoms=baseline.atoms.map(atom=>({...atom,position:atom.position.slice()}));
  const frame={...baseline,atoms:[atoms[1],atoms[0],atoms[2],atoms[3]],cell:[[9,0,0],[0,9,0],[0,0,9]]};
  frame.atoms[2].position[2]=1.25;
  const modified=await api.stageCp2kGeometry({project,index,system:index.systems[0],baseline,frame,read,
    options:{coordinates:true,cell:true,constraintBasis:'lattice'},
    groups:[{indices:[2],kind:'H_surface',baseKind:'H',magnetization:'1',u:'',orbital:'0'}],
    fixedGroups:[{indices:[2],axes:'Z'}],
    collective:[{type:'ANGLE',indices:[1,0,2],target:90,spring:'.01'}]});
  const expanded=await expandCp2kInput('/sample/job.inp',file=>modified.files.get(file.slice('/sample/'.length)));
  return {api,project,index,baseline,frame,modified,expanded,readCp2kInput};
}

test('project synchronization edits the included structure, maps fixed atoms and retains the customized input',async()=>{
  const {api,project,modified,expanded,readCp2kInput}=await fixture();
  assert.deepEqual(modified.mapping,[2,1,3,4]);
  assert.match(modified.warnings.join('\n'),/geometry\/slab\.inc:20 ATOMS/);
  const model=readCp2kInput(expanded);
  assert.deepEqual(model.cell.cell,[[9,0,0],[0,9,0],[0,0,9]]);
  assert.deepEqual(model.atoms.map(atom=>atom.label || atom.element),['H','H','H_surface','H']);
  assert.deepEqual(model.fixed,[{mode:'XYZ',ranges:[[2,2]]},{mode:'Z',ranges:[[3,3]]}]);
  const main=modified.files.get('job.inp');
  assert.match(main,/MAX_SCF 40  ! keep SCF\r\n/);
  assert.match(main,/ENSEMBLE NVE\r\n/);
  assert.match(main,/&TRAJECTORY ON\r\n/);
  assert.match(main,/COLVAR 2\r\n/);
  assert.match(main,/UKS TRUE/);
  assert.match(main,/@INCLUDE geometry\/slab\.inc\r\n/);
  const include=modified.files.get('geometry/slab.inc');
  assert.match(include,/! bottom/);
  assert.match(include,/&KIND H_surface[\s\S]*BASIS_SET DZVP-MOLOPT-SR-GTH[\s\S]*MAGNETIZATION 1/);
  assert.match(include,/H_surface 2\.0+ 2\.0+ 1\.250/);
  assert.deepEqual(api.cp2kProjectChanges(project.documents,modified.files).map(change=>change.name),['job.inp','geometry/slab.inc']);
});

test('a stored template keeps include sources and accepts explicitly replaced geometry with a new project name',async()=>{
  const [api,{readCp2kEditableProject},{readCp2kInput,cp2kInitialSource}]=await imports;
  const {cp2kTemplates,saveCp2kTemplate}=await import('../web/structure/cp2k-templates.mjs');
  const items=new Map();
  const storage={getItem:name=>items.get(name),setItem:(name,value)=>items.set(name,value)};
  const project=await readCp2kEditableProject('/sample/job.inp',read);
  await saveCp2kTemplate(storage,'Periodic system',project,project.documents,read);
  const saved=cp2kTemplates(storage)[0];
  assert.deepEqual(new Map(saved.files),sourceFiles);
  await assert.rejects(()=>saveCp2kTemplate(storage,'periodic system',project,project.documents,read),/名称已存在/);
  const index=api.indexCp2kProject(project);
  const original=cp2kInitialSource(readCp2kInput(project.expanded)).getFrame(0);
  const frame={...original,atoms:original.atoms.slice(0,2).map((atom,i)=>({...atom,movable:[i!==0,true,true]}))};
  const options={coordinates:true,fixed:true,confirmed:true,replaceTemplate:true,projectName:'new-run',constraintBasis:'lattice'};
  const args={project,index,system:index.systems[0],frame,read,options};
  const staged=await api.stageCp2kGeometry(args);
  assert.ok(staged.warnings.some(item=>item.includes('ATOMS')));
  assert.equal(staged.files.get('job.inp').includes('@INCLUDE geometry/slab.inc'),true);
  assert.match(staged.files.get('job.inp'),/PROJECT new-run[\s\S]*MAX_SCF 40  ! keep SCF/);
  const generated=await readCp2kEditableProject('/sample/job.inp',file=>staged.files.get(file.slice('/sample/'.length)));
  const model=readCp2kInput(generated.expanded);
  assert.equal(model.atoms.length,2);
  assert.deepEqual(model.fixed,[{mode:'X',ranges:[[1,1]]}]);
  await assert.rejects(()=>api.stageCp2kGeometry({...args,options:{...options,fixed:false}}),/同时同步/);
});

test('schema-guided editing inserts missing sections, updates aliases and preserves repeated values',async()=>{
  const [{indexCp2kProject,cp2kParameterTargets,stageCp2kParameter},{readCp2kEditableProject}]=await imports;
  const schema=JSON.parse(await readFile(path.join(__dirname,'../web/structure/cp2k-91-schema.json'),'utf8'));
  assert.equal(schema.version,'9.1');
  assert.ok(schema.sections.length>7000);
  const look=(path,name)=>{
    const ids=schema.sections.find(row=>row[0]===path)[3];
    const [key,kind,count,defaultValue,unit,repeat,aliases,choices]=ids.map(id=>schema.keywords[id]).find(row=>row[0]===name);
    return {path,name:key,kind,count,defaultValue,unit,repeat,aliases,choices};
  };
  const project=await readCp2kEditableProject('/sample/job.inp',read);
  const index=indexCp2kProject(project);
  const epsilon=look('FORCE_EVAL/DFT/SCF','EPS_SCF');
  const newFiles=stageCp2kParameter(project,index,epsilon,cp2kParameterTargets(index,epsilon)[0],'1e-7');
  assert.match(newFiles.get('job.inp'),/MAX_SCF 40  ! keep SCF\r\n +EPS_SCF 1e-7/);
  const basis=look('FORCE_EVAL/DFT','BASIS_SET_FILE_NAME');
  const repeat=stageCp2kParameter(project,index,basis,cp2kParameterTargets(index,basis)[0],'"extra basis.dat"',{addAnother:true});
  assert.match(repeat.get('job.inp'),/BASIS_SET_FILE_NAME BASIS_MOLOPT[\s\S]*BASIS_SET_FILE_NAME "extra basis\.dat"/);
  const projectKeyword=look('GLOBAL','PROJECT_NAME');
  const alias=stageCp2kParameter(project,index,projectKeyword,cp2kParameterTargets(index,projectKeyword)[0],'new_job');
  assert.match(alias.get('job.inp'),/PROJECT new_job\r\n/);
  const restart=look('EXT_RESTART','RESTART_POS');
  const inserted=stageCp2kParameter(project,index,restart,cp2kParameterTargets(index,restart)[0],'TRUE');
  assert.match(inserted.get('job.inp'),/&EXT_RESTART\r\n +RESTART_POS TRUE\r\n&END EXT_RESTART/);
  assert.throws(()=>stageCp2kParameter(project,index,epsilon,cp2kParameterTargets(index,epsilon)[0],'wrong'),/类型/);
});

test('project diff separates distant edits and skips unchanged lines',async()=>{
  const [{cp2kChangeHunks,cp2kProjectChanges}]=await imports;
  const [change]=cp2kProjectChanges(new Map([['job.inp','a\nx\nuntouched\nmiddle\ny\nb\n']]),
    new Map([['job.inp','a\nX\nuntouched\nmiddle\nY\nb\n']]));
  assert.deepEqual(cp2kChangeHunks(change),[
    {line:2,nextLine:2,old:['x'],next:['X']},{line:5,nextLine:5,old:['y'],next:['Y']}
  ]);
});

test('only the selected SUBSYS and independent XYZ file are updated',async()=>{
  const [{indexCp2kProject,stageCp2kGeometry},{readCp2kEditableProject}]=await imports;
  const xyz='2\ncoords\nH 1 1 1\nH 2 2 2\n';
  const sub=['&SUBSYS',' &CELL','  ABC 8 8 8',' &END CELL',' &KIND H','  ELEMENT H',' &END KIND',' &TOPOLOGY',
    '  COORD_FILE_FORMAT XYZ','  COORD_FILE_NAME external.xyz',' &END TOPOLOGY','&END SUBSYS'].join('\n');
  const job='&FORCE_EVAL\n'+sub.replace('external.xyz','other.xyz')+'\n&END FORCE_EVAL\n&FORCE_EVAL\n'+sub+'\n&END FORCE_EVAL\n';
  const read=file=>file.endsWith('job.inp') ? job : xyz;
  const project=await readCp2kEditableProject('/case/job.inp',read);
  const index=indexCp2kProject(project);
  const baseline={atoms:[{element:'H',id:8,position:[1,1,1]},{element:'H',id:9,position:[2,2,2]}]};
  const frame={atoms:[baseline.atoms[0],{...baseline.atoms[1],position:[3,3,3]}]};
  const result=await stageCp2kGeometry({project,index,system:index.systems[1],frame,baseline,read,options:{coordinates:true}});
  assert.equal(result.files.get('job.inp'),job);
  assert.match(result.files.get('external.xyz'),/H 3\.0+ 3\.0+ 3\.0+/);
  assert.equal(result.files.has('other.xyz'),false);
  const later=await stageCp2kGeometry({project:{...project,documents:result.files},index,system:index.systems[1],
    frame,baseline,read,options:{coordinates:true}});
  assert.equal(later.files.get('external.xyz'),result.files.get('external.xyz'));
});

test('macros unavailable to the resolver still allow raw editing and ambiguous shared rows cannot be rewritten',async()=>{
  const [{indexCp2kProject,stageCp2kParameter},{readCp2kEditableProject}]=await imports;
  const unresolved=await readCp2kEditableProject('/case/main.inp',()=>['&GLOBAL','@IF ${CUSTOM}','&END GLOBAL'].join('\n'),{allowUnresolved:true});
  assert.ok(unresolved.error);
  assert.match(unresolved.documents.get('main.inp'),/@IF/);
  const project=await readCp2kEditableProject('/case/main.inp',where=>where.endsWith('.inc') ? 'MAX_SCF 20\n' :
    '&FORCE_EVAL\n &DFT\n  &SCF\n @INCLUDE repeated.inc\n @INCLUDE repeated.inc\n  &END SCF\n &END DFT\n&END FORCE_EVAL\n');
  const index=indexCp2kProject(project);
  assert.throws(()=>stageCp2kParameter(project,index,{path:'FORCE_EVAL/DFT/SCF',name:'MAX_SCF',kind:'integer',count:1,
    choices:[],aliases:[]},index.sections.at(-1),'50'),/重复引用/);
});

test('official CP2K 9.1 checks the staged multi-file input with geometry, KIND, and motion changes',{
  skip:process.env.RDT_CP2K_BINARY ? false : 'set RDT_CP2K_BINARY and RDT_CP2K_DATA_DIR to local WSL paths'
},async()=>{
  const {modified}=await fixture();
  const folder=await mkdtemp(path.join(tmpdir(),'rdt-cp2k-linked-project-'));
  try {
    for (const [name,text] of modified.files) {
      const output=path.join(folder,name);
      await mkdir(path.dirname(output),{recursive:true});
      await writeFile(output,text);
    }
    const linux='/mnt/'+folder[0].toLowerCase()+folder.slice(2).replaceAll('\\','/');
    const {checkCp2kInWsl}=require('../electron/cp2k-check.js');
    const {text}=await checkCp2kInWsl({text:modified.files.get('job.inp'),directory:linux,executable:process.env.RDT_CP2K_BINARY,
      dataDirectory:process.env.RDT_CP2K_DATA_DIR,dependencies:[]});
    assert.match(text,/SUCCESS, the input could be parsed correctly/,text);
    assert.match(text,/RDT_CP2K_EXIT=0/);
  } finally {
    if (path.dirname(folder)===tmpdir() && path.basename(folder).startsWith('rdt-cp2k-linked-project-'))
      await rm(folder,{recursive:true,force:true});
  }
});
