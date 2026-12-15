const assert=require('node:assert/strict');
const test=require('node:test');
const modules=Promise.all([import('../web/structure/cp2k-input.mjs'),import('../web/structure/index.mjs')]);

const input=[
  '&GLOBAL',' RUN_TYPE MD','&END GLOBAL','&FORCE_EVAL',' &SUBSYS',
  '  &CELL','   ABC 6 7 8','   ALPHA_BETA_GAMMA 90 90 75','   PERIODIC XYZ','  &END CELL',
  '  &TOPOLOGY','    COORD_FILE_FORMAT XYZ','    COORD_FILE_NAME "outside dir/coords.xyz"','  &END TOPOLOGY',
  ' &END SUBSYS','&END FORCE_EVAL','&MOTION',' &CONSTRAINT','  &FIXED_ATOMS','   COMPONENTS_TO_FIX XZ',
  '   LIST 2..3','  &END FIXED_ATOMS',' &END CONSTRAINT','&END MOTION'
].join('\n');

test('CP2K independent coordinates use the input lattice, order and fractional fixed masks',async()=>{
  const [{readCp2kInput,prepareCp2kReference,decorateCp2kFrame,exportCp2kPair,cp2kInitialSource},{parseStructure}]=await modules;
  const model=readCp2kInput(input);
  assert.equal(model.coordinate,'outside dir/coords.xyz');
  assert.equal(model.atoms.length,0);
  const coords=await parseStructure('3\nstep=0\nH 0 0 0\nO 1 1 1\nH 2 2 2\n','xyz').getFrame(0);
  const linked=decorateCp2kFrame(coords,prepareCp2kReference({model,expected:['H','O','H']}));
  assert.deepEqual(linked.atoms.map(a=>a.movable),[[true,true,true],[false,true,false],[false,true,false]]);
  assert.equal(linked.cell[0][0],6);
  const pair=exportCp2kPair(linked,{precision:11,constraintBasis:'lattice'});
  assert.deepEqual(pair.files.map(file=>file.suffix),['.inc','-fixed.inp']);
  assert.doesNotMatch(pair.files[1].text,/^\s*&(CONSTRAINT|CELL|COORD)\b/m);
  const reopened=cp2kInitialSource(readCp2kInput(pair.files.map(file=>file.text).join('\n'))).getFrame(0);
  assert.deepEqual(reopened.atoms.map(a=>a.movable),linked.atoms.map(a=>a.movable));
  assert.ok(reopened.cell.flat().every((value,i)=>Math.abs(value-linked.cell.flat()[i])<1e-9));
  const reversed=decorateCp2kFrame({...coords,atoms:[coords.atoms[1],coords.atoms[0],coords.atoms[2]]},
    prepareCp2kReference({model,expected:['H','O','H'],trustOrder:true}));
  assert.ok(reversed.atoms.every(atom=>!atom.movable));assert.match(reversed.warnings.join(' '),/顺序/);
  assert.throws(()=>exportCp2kPair(linked,{precision:9,constraintBasis:'cartesian'}),/分数坐标/);
  assert.doesNotMatch(exportCp2kPair(linked,{precision:9,constraintBasis:'lattice',includeCell:false}).files[0].text,/&CELL/);
});

test('CP2K input fragments distinguish valid bare coordinates from parameter and fixed-only files',async()=>{
  const [{readCp2kInput,expandCp2kInput}]=await modules;
  const files=new Map([['/case/job.inp','@SET coords body.inc\n&SUBSYS\n@INCLUDE ${coords}\n&END SUBSYS'],
    ['/case/body.inc','&CELL\nABC 3 4 5\n&END CELL\n&COORD\nSCALED TRUE\nC 0.5 0.5 0.5\n&END COORD']]);
  const expanded=await expandCp2kInput('/case/job.inp',file=>{assert.ok(files.has(file));return files.get(file);});
  assert.ok(readCp2kInput(expanded).atoms[0].position.every((value,i)=>Math.abs(value-[1.5,2,2.5][i])<1e-10));
  assert.equal(readCp2kInput('EPS_SCF 1E-6\nCUTOFF 350\n',{allowBare:true}).atoms.length,0);
  assert.equal(readCp2kInput('&FIXED_ATOMS\nLIST 1\n&END FIXED_ATOMS',{allowBare:true}).atoms.length,0);
  assert.equal(readCp2kInput('O 0 0 0\nH 1 0 0\n',{allowBare:true}).atoms.length,2);
  await assert.rejects(expandCp2kInput('/case/job.inp',()=> '@INCLUDE job.inp'),/循环/);
});

test('optional CP2K fragments round-trip fractional coordinates and KIND labels from a shifted skew cell',async()=>{
  const [{readCp2kInput},{exportStructure}]=await modules;
  const frame={units:'angstrom',origin:[1,-2,3],cell:[[5,0,0],[1,4,0],[0,0,6]],pbc:[true,true,false],pbcKnown:[true,true,true],
    atoms:[{element:'O',label:'O_surface',position:[4,-.8,5.4],movable:[false,true,false]},
      {element:'H',position:[1,-2,3]}]};
  const pack=exportStructure(frame,'cp2k',{precision:9,scaled:true,includeKinds:true,includeFixed:false});
  assert.deepEqual(pack.files.map(f=>f.suffix),['.inc','-kind.inc']);
  assert.match(pack.files[0].text,/SCALED TRUE/);
  assert.match(pack.files[0].text,/PERIODIC XY/);
  assert.match(pack.warnings.join(' '),/省略 1 个原子/);
  const reopened=readCp2kInput(pack.files.map(file=>file.text).join('\n'));
  assert.equal(reopened.atoms[0].element,'O');
  assert.equal(reopened.atoms[0].label,'O_surface');
  assert.ok(reopened.atoms[0].position.every((value,index)=>Math.abs(value-[3,1.2,2.4][index])<1e-8));
  assert.match(pack.files[1].text,/&KIND O_surface\n  ELEMENT O\n&END KIND/);
  assert.throws(()=>exportStructure({...frame,cell:null},'cp2k',{precision:9,scaled:true}),/分数坐标导出需要有效的晶胞/);
  assert.throws(()=>exportStructure({...frame,atoms:[...frame.atoms,{element:'H',label:'O_surface',position:[0,0,0]}]},'cp2k',
    {precision:9,includeKinds:true,includeFixed:false}),/KIND 标签存在冲突/);
});

test('CP2K numeric guidance matches the exact section for overloaded keywords',async()=>{
  const {cp2kProjectParameterGuide:guide}=await import('../web/structure/cp2k-parameter-guide.mjs');
  assert.match(guide('FORCE_EVAL/DFT/MGRID','CUTOFF'),/300、400、500 Ry/);
  assert.equal(guide('FORCE_EVAL/DFT/QS','CUTOFF'),undefined);
  assert.match(guide('MOTION/MD/THERMOSTAT/CSVR','TIMECON'),/50、100、200 fs/);
  assert.match(guide('MOTION/MD/BAROSTAT','TIMECON'),/1,000 fs/);
});

test('CP2K input generation validates physical switches and preserves fractional fixed axes',async()=>{
  const {buildCp2kInput,defaultCp2kOptions}=await import('../web/structure/cp2k-builder.mjs');
  const [{readCp2kInput,cp2kInitialSource}]=await modules;
  const frame=cp2kInitialSource(readCp2kInput(`&CELL
ABC 8 9 10
ALPHA_BETA_GAMMA 90 90 75
&END CELL
&COORD
H 1 1 1
H 2 1 1
&END COORD
&FIXED_ATOMS
COMPONENTS_TO_FIX YZ
LIST 1
&END FIXED_ATOMS`)).getFrame(0);
  const options={...defaultCp2kOptions(frame),run:'MD',ensemble:'NPT_I',timestep:.25,
    printForce:true,printStress:true,stride:2};
  const built=buildCp2kInput(frame,options,{constraintBasis:'lattice'});
  assert.match(built.text,/TIMESTEP \[fs\] 0.25/);
  assert.match(built.text,/COMPONENTS_TO_FIX YZ/);
  assert.match(built.text,/&BAROSTAT/);
  assert.doesNotMatch(built.text,/&END KIND H/);
  assert.deepEqual(cp2kInitialSource(readCp2kInput(built.text)).getFrame(0).atoms[0].movable,[true,false,false]);
  assert.throws(()=>buildCp2kInput(frame,{...options,solver:'ot',kpoints:[2,1,1]},{constraintBasis:'lattice'}),/对角化/);
  assert.throws(()=>buildCp2kInput(frame,{...options,periodic:'XY'},{constraintBasis:'lattice'}),/三维周期/);
  assert.throws(()=>buildCp2kInput(frame,{...options,multiplicity:2},{constraintBasis:'lattice'}),/不相容/);
});
test('CP2K variable cell trajectory requires a time-matched cell and preserves the input masks',async()=>{
  const [{readCp2kInput,decorateCp2kFrame,prepareCp2kReference}]=await modules;
  const model=readCp2kInput(input.replace(' &CONSTRAINT',' &MD\n ENSEMBLE NPT_I\n &END MD\n &CONSTRAINT'));
  const frame={title:'i = 2, time = 1.000, E = -2.5',step:2,atoms:['H','O','H'].map((element,id)=>({element,id:id+1,position:[0,0,0]})),units:'angstrom'};
  const expected=['H','O','H'],cellVectors=[[7,0,0],[0,8,0],[0,0,9]];
  assert.equal(decorateCp2kFrame(frame,prepareCp2kReference({model,expected})).cell,null);
  assert.equal(decorateCp2kFrame(frame,prepareCp2kReference({model,expected,cells:[{step:2,time:2,cellVectors}]})).cell,null);
  const linked=decorateCp2kFrame(frame,prepareCp2kReference({model,expected,cells:[{step:2,time:1.0001,cellVectors}]}));
  assert.deepEqual(linked.cell,cellVectors);assert.deepEqual(linked.atoms[1].movable,[false,true,false]);
});

// Hand fixture: the fixed-width PDB name CA may denote the alpha carbon
// (element C) or calcium (Ca). Its two sites here are exactly 4 Å apart.
test('a CP2K coordinate label identifies one element with or without a KIND include',async()=>{
  const [{exportCp2kPair},{parseStructure,exportWorkbenchStructure}]=await modules;
  const {structurePreflight}=await import('../web/structure/structure-preflight.mjs');
  const frame=parseStructure("CRYST1   10.000   10.000   10.000  90.00  90.00  90.00 P 1           1\nATOM      1  CA  ALA A   1       1.000   2.000   1.000  1.00  0.00           C  \nHETATM    2 CA    CA B   2       5.000   2.000   1.000  1.00  0.00          CA  \nEND\n",'pdb').getFrame(0);
  assert.deepEqual(frame.atoms.map(a=>[a.id,a.label,a.element]),[[1,'CA','C'],[2,'CA','Ca']]);
  const before=structuredClone(frame);
  const check=(frame,options)=>structurePreflight(frame,{format:'cp2k',...options}).errors.find(e=>e.code==='cp2k-kind');
  for(const includeKinds of [false,true])for(const scaled of [false,true]){
    const options={precision:10,includeKinds,scaled};
    for(const label of ['CA','Ca',undefined,'!']){
      const variant=structuredClone(frame);
      variant.atoms[1].label=label; // Fallback symbol "Ca" also collides.
      assert.deepEqual(check(variant,options).indices,[0,1]);
      assert.throws(()=>exportCp2kPair(variant,options),/KIND 标签存在冲突/);
      assert.throws(()=>exportWorkbenchStructure(variant,'cp2k',options),/KIND 标签存在冲突/);
    }
  }
  assert.equal(check(frame,{format:'pdb'}),undefined);
  assert.deepEqual(frame,before);
});

test('CP2K retains same-element aliases and explicit mappings for distinct kinds',async()=>{
  const [{readCp2kInput,exportCp2kPair}]=await modules;
  const {structurePreflight}=await import('../web/structure/structure-preflight.mjs');
  const frame={units:'angstrom',atoms:[['C','C_alpha'],['C','C_alpha'],['C','C_beta'],['Ca','Ca_ion']]
    .map(([element,label],i)=>({id:i+1,element,label,position:[i*2,0,0]}))};
  for(const includeKinds of [false,true]){
    const pack=exportCp2kPair(frame,{precision:8,includeKinds,includeFixed:false});
    assert.equal(pack.files.length,includeKinds ? 2 : 1);
    assert.deepEqual(readCp2kInput(pack.files.map(f=>f.text).join('\n')).atoms.map(a=>[a.element,a.label]),
      frame.atoms.map(a=>[a.element,a.label]));
    assert.ok(!structurePreflight(frame,{format:'cp2k',includeKinds}).errors.some(e=>e.code==='cp2k-kind'));
    if(includeKinds)assert.equal((pack.files[1].text.match(/^&KIND /gm)||[]).length,3);
  }
  // Preserve the existing spelling rule specifically for an emitted mapping file.
  frame.atoms[0].label='c_Alpha';
  assert.doesNotThrow(()=>exportCp2kPair(frame,{precision:8,includeKinds:false}));
  assert.throws(()=>exportCp2kPair(frame,{precision:8,includeKinds:true}),/KIND 标签存在冲突/);
  assert.ok(structurePreflight(frame,{format:'cp2k',includeKinds:true}).errors.some(e=>e.code==='cp2k-kind'));
});

test('CP2K restart line continuations preserve every fixed atom and mask', async()=>{
  const [{readCp2kInput,parseCp2kInputTree,loadCp2kModelWithSource,cp2kInitialSource},{parseStructure}]=await modules;
  const slash=String.fromCharCode(92);
  const rows=['&FORCE_EVAL',' &SUBSYS','  &CELL','   ABC 8 9 10','  &END CELL','  &COORD',
    ...Array.from({length:8},(_,i)=>'   H '+i+' 0 0'),'  &END COORD',' &END SUBSYS','&END FORCE_EVAL',
    '&MOTION',' &CONSTRAINT','  &FIXED_ATOMS','   COMPONENTS_TO_FIX XZ',
    '   LIST 2..3 '+slash+'  ! trailing comment','   # ignored while retrieving the next value',
    '    5..6 '+slash,'     7','   LIST 8','  &END FIXED_ATOMS',' &END CONSTRAINT','&END MOTION'];
  const expected=[2,3,5,6,7,8], flags=f=>f.atoms.flatMap((atom,i)=>atom.movable?.includes(false)?[i+1]:[]);
  for(const sep of ['\n','\r\n','\r']){
    const text=rows.join(sep);
    const model=readCp2kInput(text);
    assert.deepEqual(model.fixed,[{mode:'XZ',ranges:[[2,3],[5,6],[7,7],[8,8]]}]);
    const frame=cp2kInitialSource(model).getFrame(0);
    assert.deepEqual(flags(frame),expected);
    assert.deepEqual(frame.atoms[6].movable,[false,true,false]);
    assert.deepEqual(frame.atoms[3].movable,[true,true,true]);
    assert.deepEqual(flags(await parseStructure(text,'cp2k-input').getFrame(0)),expected);
    const viaReader=await loadCp2kModelWithSource('/case/run-1.restart',async()=>text);
    assert.deepEqual(flags(cp2kInitialSource(viaReader).getFrame(0)),expected);
    const locations=new WeakMap(),{root}=parseCp2kInputTree(text,{locations});
    const constraint=root.sections[1].sections[0].sections[0];
    assert.equal(locations.get(constraint.rows[1]),rows.findIndex(r=>r.startsWith('   LIST')));
    assert.equal(locations.get(constraint.rows[2]),rows.indexOf('   LIST 8'));
  }
});

test('CP2K continuation keeps quoted backslashes and rejects incomplete or malformed lists',async()=>{
  const [{readCp2kInput,parseCp2kInputTree,expandCp2kInput}]=await modules;
  const slash=String.fromCharCode(92);
  const quoted='NAME "C:'+slash+'data'+slash+'"';
  assert.equal(parseCp2kInputTree(quoted).root.rows[0][1],'C:'+slash+'data'+slash);
  for(const tail of ['', '\n # comment only', '\n&END FIXED_ATOMS']) {
    const text='&FIXED_ATOMS\n LIST 1 '+slash+tail;
    assert.throws(()=>readCp2kInput(text),/第 2 行.*续行/);
    await assert.rejects(expandCp2kInput('/case/fixed.inp',async()=>text),/第 2 行.*续行/);
  }
  assert.throws(()=>readCp2kInput('&FIXED_ATOMS\n LIST 2..1\n&END FIXED_ATOMS'),/2\.\.1/);
  assert.throws(()=>readCp2kInput('&FIXED_ATOMS\n LIST 2 '+slash+' 3\n&END FIXED_ATOMS'),/原子编号/);
});
