import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {input,water,periodic,main,fromMap,stringOf,schema} from './cp2k-lab-cases.mjs';
import {purpose,purposeDraft,taskAdvice,systemAdvice,impactRows,changeLiteral,repairAdvice,
  schemaMatrix,localDefinitions,sourceLinks,jointEdit} from '../web/structure/cp2k-lab-advice.mjs';
import {analyzeSyntax} from '../web/structure/cp2k-lab-language.mjs';
import {fileHistory} from '../web/structure/cp2k-lab-source.mjs';
test('06 · system, task and boundary specific advice and editable starting points',async()=>{
  const a=await input(water),b=await input(periodic);
  for(const system of Object.keys(systemAdvice)){
    const p=system==='molecule'?a:b;
    for(const task of Object.keys(taskAdvice)){
      const x=purpose(p,system,task);
      assert.ok(x.items.length>=3);
      if(system!=='crystal'&&task==='CELL_OPT'){assert.throws(()=>purposeDraft(p,system,task));continue;}
      const next=await fromMap(purposeDraft(p,system,task));
      assert.match(next.expanded,new RegExp('RUN_TYPE '+task));
      assert.deepEqual(analyzeSyntax(next).issues,[]);
    }
  }
  assert.ok(purpose(b,'surface','GEO_OPT').mismatch);
  assert.throws(()=>purposeDraft(a,'crystal','CELL_OPT'));
});
test('07 · parameter graph preserves units and original source comments',async()=>{
  const p=await input(water.replace('90','90 # keep')),rows=impactRows(p),r=rows.find(x=>x.row.key==='CUTOFF');
  assert.equal(r.spec.unit,'Ry');assert.ok(r.rule[6].includes('STRESS'));
  assert.match(stringOf(changeLiteral(p,r,'[Ry] 130')),/CUTOFF \[Ry\] 130 # keep/);
  for(const v of ['bad','Infinity','100\n#','[Ry] 90 80'])assert.throws(()=>changeLiteral(p,r,v));
});
test('08 · several explainable options for conflicting OT and smearing, spelling, WFN and SCF failure',async()=>{
  const p=await input(periodic.replace('&SCF','&KPOINTS\n SCHEME MONKHORST-PACK 2 2 2\n&END KPOINTS\n&SCF\n&SMEAR ON\n&END SMEAR'));
  const {checks,cases}=repairAdvice(p,'OT incompatible with smearing');
  assert.ok(checks.some(x=>x.code==='ot-k'));assert.ok(cases.every(x=>x.physics&&x.rows.every(r=>r.name===main)));
  const [diag,ot]=cases.map(x=>stringOf(x.make()));
  assert.match(diag,/ADDED_MOS 4/);assert.match(diag,/KPOINTS/);assert.doesNotMatch(diag,/&OT/);
  assert.doesNotMatch(ot,/KPOINTS|SMEAR/);
  const q=repairAdvice(await input(water.replace('EPS_SCF','EPS_SCX')),'SCF did not converge\nWFN not found');
  assert.equal(q.cases.length,4);assert.match(stringOf(q.cases[0].make()),/EPS_SCF/);
  assert.match(stringOf(q.cases[1].make()),/MAX_SCF 200/);
  assert.equal(repairAdvice(await input(water),'unknown').cases.length,0);
});
test('an atomic guess repair removes either DFT wavefunction spelling, never a geometry restart',async()=>{
  for(const key of ['WFN_RESTART_FILE_NAME','RESTART_FILE_NAME']){
    const p=await input(water.replace('&DFT','&DFT\n    '+key+' seed.wfn').replace('SCF_GUESS ATOMIC','SCF_GUESS RESTART')+
      '\n&EXT_RESTART\n  RESTART_FILE_NAME positions.restart\n&END EXT_RESTART\n');
    const advice=repairAdvice(p,'WFN not found').cases.find(c=>c.tool===40);
    assert.ok(advice.rows.some(r=>r.key===key));
    const text=stringOf(advice.make());
    assert.match(text,/SCF_GUESS ATOMIC/);
    assert.doesNotMatch(text,/seed\.wfn/);
    assert.match(text,/RESTART_FILE_NAME positions\.restart/);
  }
});
test('09 · compare keywords and units across multiple target XML-derived schemas',async()=>{
  const p=await input(water);
  const ref=localDefinitions(readFileSync(new URL('../web/structure/cp2k-91-schema.json',import.meta.url),'utf8'));
  const next=structuredClone(ref),path='FORCE_EVAL/DFT/MGRID';
  next.schema.get(path).keywords.find(v=>v.name==='CUTOFF').unit='eV';
  assert.equal(schemaMatrix(p,[{schema},ref,next],'MGRID/CUTOFF')[0].state,'diff');
  next.schema.delete(path);assert.equal(schemaMatrix(p,[ref,next],'MGRID/CUTOFF')[0].state,'absent');
  assert.ok(schemaMatrix(p,[ref],'NGRIDS',true).length);
  assert.throws(()=>localDefinitions('{"version":"x"}'));assert.throws(()=>localDefinitions('<!ENTITY xxx>'));
});
test('10 · multi-file edits follow variable uses and do not silently edit inactive branches',async()=>{
  const p=await input('@SET C 100\n@SET K 1\n'+water.replace('CUTOFF [Ry] 90','@INCLUDE mesh.inc').replace('MAX_SCF 100','MAX_SCF $C'),
    {'mesh.inc':'@IF $K == 1\n CUTOFF [Ry] $C\n@ENDIF\n@IF $K /= 1\n CUTOFF [Ry] 777\n@ENDIF'});
  const {editable,edges}=sourceLinks(p);
  assert.ok(edges.some(x=>x.kind==='include'&&x.to==='mesh.inc'));
  const it=(label,text)=>({...editable.find(x=>x.label===label),text});
  const result=await jointEdit(p,[it('@SET C','200'),it('EPS_SCF','1e-7')]);
  assert.equal(result.diff.length,3);assert.ok(result.diff.some(([k])=>k.startsWith('mesh.inc')));
  assert.equal(result.files.get('mesh.inc'),p.files.get('mesh.inc'));
  const q=await jointEdit(p,[it('@SET K','2')]);assert.match((await fromMap(q.files)).expanded,/777/);
  await assert.rejects(jointEdit(p,[it('EPS_SCF','invalid')]));
  await assert.rejects(jointEdit(p,[it('@SET C','0\n@IF 1')]));
  const h=fileHistory(p.files);h.apply(result.files);h.undo();assert.deepEqual(h.files,p.files);
});
