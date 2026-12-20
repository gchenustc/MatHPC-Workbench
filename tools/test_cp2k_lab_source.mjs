import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {DFT,SCF,PAIR,only,one,plan,localize,combine,fileHistory} from '../web/structure/cp2k-lab-source.mjs';
import {omittedFields,pinDefault,analyzeSyntax,unitFields,convertField,fieldTransfers,transferFields,cursorScope,
  keyChoices,closeSections,completeKey,echoProject,effectiveDiff,insertAt} from '../web/structure/cp2k-lab-language.mjs';
import {readProfile,runTarget,dependencyRows,fingerprintRows,electrons,dispersionChecks,layeredCheck,trialDraft,
  trialOutcome} from '../web/structure/cp2k-lab-target.mjs';
import {schema,input,rebuild,water,md,noType,noDispersion,main,stringOf,fromMap} from './cp2k-lab-cases.mjs';

test('01 · D3 model and parameter file omissions survive independently',async()=>{
  for(const type of ['DFTD3(BJ)','DFTD3',null])for(const file of ['dftd3.dat',null]){
    const text=(type?water.replace('DFTD3(BJ)',type):noType).replace(/^\s*PARAMETER_FILE_NAME .+\n/m,s=>file?s:'');
    const roundtrip=rebuild(text);
    assert.equal(roundtrip.match(/^\s*TYPE (\S+)/m)?.[1]??null,type);
    assert.equal(roundtrip.match(/^\s*PARAMETER_FILE_NAME (\S+)/m)?.[1]??null,file);
    assert.equal(rebuild(roundtrip),roundtrip);
  }
  const p=await input(noType),f=omittedFields(p).find(x=>x.node.path===PAIR&&x.key==='TYPE');
  assert.equal(f.r,undefined);
  assert.throws(()=>pinDefault(p,f,null));
  const actual=await echoProject(water,schema);
  assert.match(stringOf(pinDefault(p,f,actual)),/TYPE DFTD3\(BJ\)/);
  assert.doesNotMatch(p.files.get(main),/\bTYPE DFTD3/);
});

const config={mode:'wsl',executable:'auto',directory:'/tmp'};
test('02 · profile keeps reference separate, rejects stale schemas, stale engines and remote trials',async()=>{
  const src=JSON.parse(readFileSync(new URL('../web/structure/cp2k-91-schema.json',import.meta.url),'utf8'));
  src.version='CP2K version 2026.2';
  src.keywords[src.sections.find(s=>s[0]===PAIR)[3].find(i=>src.keywords[i][0]==='TYPE')][3]='DFTD3(BJ)';
  const response={schema:gzipSync(JSON.stringify(src)).toString('base64'),version:'2026.2',target:'wsl',executable:'/bin/cp2k'};
  const profile=await runTarget(async()=>response,config,'profile');
  assert.equal(profile.schema.get(PAIR).keywords.find(x=>x.name==='TYPE').defaultValue,'DFTD3(BJ)');
  assert.notEqual(schema.get(PAIR).keywords.find(x=>x.name==='TYPE').defaultValue,'DFTD3(BJ)');
  await assert.rejects(readProfile({...response,version:'9.1'}));
  await assert.rejects(runTarget(async()=>({...response,version:'9.1'}),config,'preflight',await input(water),{profile}));
  await assert.rejects(runTarget(()=>assert.fail('remote trial attempted'),{mode:'remote'},'trial',await input(water)),/WSL/);
  await assert.rejects(runTarget(async()=>({error:'offline'}),config,'profile'),/offline/);
});

test('03 · compare actual echoes and trace omitted TYPE without flagging comments',async()=>{
  const before=await input(noType),after=await input(water.replace('DFTD3(BJ)','DFTD3'));
  const echo=await echoProject(water,schema);
  const delta=effectiveDiff(before,after,echo,after);
  assert.equal(delta.length,1);
  assert.equal(delta[0].path,PAIR);
  assert.ok(delta[0].important && delta[0].wasOmitted && delta[0].right.raw.includes('TYPE'));
  assert.deepEqual(effectiveDiff(before,await input(noType+'# comment'),echo,echo),[]);
  await assert.rejects(runTarget(async()=>({target:'wsl',original:{code:1,text:'bad origin'}}),config,'compare',after,{original:before}),/bad origin/);
});

test('04 · only selected literal changes across BOM, CRLF, comments, include and duplicates',async()=>{
  const text='\ufeff'+water.replace('MAX_SCF 100','@INCLUDE scf.inc').replace('    &QS','    &EFIELD\n    &END EFIELD\n    &QS').replaceAll('\n','\r\n');
  const inc='\ufeff  MAX_SCF\t80  # e\nMAX_SCF 100 ! preserve\r\n EPS_X 1.0000000D-10';
  const p=await input(text,{'scf.inc':inc});
  const opt=fieldTransfers(p,await input(water.replace('MAX_SCF 100','MAX_SCF 120'))).find(o=>o.key==='MAX_SCF');
  assert.equal(opt.targets.length,2);
  assert.throws(()=>transferFields(p,[{option:opt}]));
  const next=transferFields(p,[{option:opt,target:opt.targets[0]}]);
  assert.equal(next.get('scf.inc'),inc.replace('80','120'));
  assert.equal(next.get(main),text);
  assert.equal((await fromMap(next)).error,undefined);
});

test('05 · syntax, file, electron, and run evidence stay in separate layers',async()=>{
  const p=await input(water.replace('EPS_SCF','EPS_SFC'));
  const labs=layeredCheck(p,null,null);
  assert.deepEqual(labs.map(x=>x.id),['syntax','files','physics','trial']);
  assert.equal(labs[0].items[0].code,'spelling');
  assert.ok(labs.slice(1).every(x=>!x.items.some(r=>r.code==='spelling')&&!x.verified));
  const good=await input(water);
  const missing=layeredCheck(good,null,{check:{code:0,text:'parsed'},dependencies:[{state:'missing'}]});
  assert.ok(missing[0].verified);
  assert.equal(missing[1].items[0].row.key,'BASIS_SET_FILE_NAME');
  assert.equal(missing[1].items[0].code,'missing');
  assert.equal(missing[3].verified,false);
});

test('06 · bounded trial only edits the disposable copy and checks completion evidence',async()=>{
  const orig=water.replace('SCF_GUESS ATOMIC','SCF_GUESS RESTART').replace('    CHARGE','    WFN_RESTART_FILE_NAME a.wfn\n    CHARGE')+'\n&EXT_RESTART\n RESTART_FILE_NAME old.restart\n&END EXT_RESTART\n';
  const p=await input(orig),copy=await trialDraft(p,'MD',1);
  assert.equal(stringOf(p.files),orig);
  assert.doesNotMatch(copy.expanded,/old\.restart|a\.wfn|SCF_GUESS RESTART/);
  assert.match(copy.expanded,/WBPROBE-vel\.xyz/);
  assert.match(copy.expanded,/STEPS 1\b/);
  await assert.rejects(trialDraft(p,'MD',4));
  const result=(text,code=0,timeout=false,task='ENERGY',outputs)=>trialOutcome(task,{trial:{text,code,timeout},outputs}).state;
  assert.equal(result('ABORT',1),'initialization');
  assert.equal(result('',-1,true),'timeout');
  assert.equal(result('SCF run NOT converged',1),'scf-failed');
  const good='SCF run converged in 10\n ENERGY| total [hartree] -17.2\n PROGRAM ENDED AT 10';
  assert.equal(result(good),'success');
  assert.equal(result(good,0,false,'ENERGY_FORCE'),'incomplete');
  assert.equal(result(good,0,false,'MD'),'incomplete');
  const frame='1\ni = 1, time = 1.5\nO 0 0 0\n';
  const outputs={'WBPROBE-pos.xyz':frame,'WBPROBE-vel.xyz':frame};
  assert.equal(result(good,0,false,'MD',outputs),'success');
  assert.equal(result(good,0,false,'MD',{...outputs,'WBPROBE-pos.xyz':frame+'1\nincomplete'}),'incomplete');
  for(const bad of [frame+frame,frame.replace('1.5','nan'),frame.replace('O ','H '),frame.replace('1.5','2.0')])
    assert.equal(result(good,0,false,'MD',{...outputs,'WBPROBE-vel.xyz':bad}),'incomplete');
  for(const expected of [{steps:2},{steps:1,elements:['H']}])
    assert.equal(trialOutcome('MD',{trial:{text:good,code:0},outputs,expected}).state,'incomplete');
});

test('07 · inactive input, variable sources, conservative unresolved directives',async()=>{
  for(const v of ['1','0']) {
    const text=['@SET SELECT '+v,'@IF $SELECT == 1','&GLOBAL',' PROJECT a','&END GLOBAL','@ENDIF',
      '@IF $SELECT /= 1','&GLOBAL',' PROJECT b','&END GLOBAL','@ENDIF'].join('\n');
    const p=await input(text);
    assert.equal(p.error,undefined);
    assert.equal(one(only(p,'GLOBAL'),'PROJECT').expanded,'PROJECT '+(+v?'a':'b'));
    assert.equal(p.directives.filter(x=>x.kind==='inactive').length,3);
    assert.deepEqual(p.directives.filter(x=>x.kind==='use').map(x=>x.source),[0,0].map(index=>({file:main,index})));
  }
  for(const text of ['@IF $MISSING\n@ENDIF','@IF X >= 1\n@ENDIF','@IF 1\n@IF 0\n@ENDIF\n@ENDIF','@IF 1\n','@IF 1\n@ELSE\n@ENDIF']){
    const p=await input(text);
    assert.ok(p.error,text);
    assert.equal(p.errorAt.name,main);
    assert.equal(p.files.get(main),text);
  }
});

test('08 · three references, isolate one including its comments, retain cycle and missing locations',async()=>{
  const text=[1,2,3].map(i=>'&GLOBAL\n @INCLUDE "shared.inc"  # '+i+'\n&END').join('\r\n');
  const p=await input(text,{'shared.inc':'  PROJECT_NAME old ! repeated\n'});
  const refs=p.directives.filter(d=>d.kind==='include');
  assert.equal(refs.length,3);
  assert.throws(()=>plan(p).value(p.records[1],'mine'));
  assert.throws(()=>localize(p,refs[1],'../move.inc'));
  const l=await fromMap(localize(p,refs[1],'mine.inc'));
  assert.equal(stringOf(l.files),text.replace('"shared.inc"  # 2','"mine.inc"  # 2'));
  const copy=await fromMap(plan(l).value(l.records.find(r=>r.name==='mine.inc'),'new').finish());
  assert.deepEqual(copy.records.filter(r=>r.key==='PROJECT_NAME').map(r=>r.expanded),['PROJECT_NAME old','PROJECT_NAME new','PROJECT_NAME old']);
  const circ=await input('@INCLUDE loop.inc',{'loop.inc':'# back\n@INCLUDE demo.inp'});
  assert.match(circ.error,/循环/);assert.deepEqual(circ.errorAt,{name:'loop.inc',index:1});
  const missing=await input('# header\n@INCLUDE none.inc');
  assert.deepEqual(missing.errorAt,{name:main,index:1});
});

test('09 · cursor follows the actual instance and reports misplaced sections, typos, missing closures',async()=>{
  const p=await input(water.replace('EPS_SCF','EPS_SFC').replace('      &OT','      &MGRID\n      &END MGRID\n      &OT')+'# EPS_SFC\n');
  const {issues}=analyzeSyntax(p);
  assert.equal(issues.length,2);
  const a=issues.find(x=>x.kind==='spelling');
  assert.equal(a.suggestions[0].name,'EPS_SCF');
  assert.ok(issues.find(x=>x.kind==='misplaced').paths.includes(DFT+'/MGRID'));
  const c=cursorScope(p,main,a.row.index);
  assert.equal(c.section.route,SCF);
  assert.equal(keyChoices(schema,c.path,c.query)[0].kind,'real');
  const fixed=completeKey(p,a.row,'EPS_SCF');
  assert.equal(stringOf(fixed),stringOf(p.files).replace('EPS_SFC','EPS_SCF'));
  const inserted=insertAt(p,main,a.row.index,{name:'&OUTER_SCF'});
  assert.match(stringOf(inserted),/&OUTER_SCF\n\s*&END OUTER_SCF/);
  const stale=await input('&FORCE_EVAL\n  &DFT\n    &SCF');
  assert.ok(stale.error);
  const closed=await fromMap(closeSections(stale));
  assert.equal(closed.error,undefined);
  assert.ok(only(closed,SCF));
});

test('10 · active alias vs repeatable files and names in different KINDs',async()=>{
  const p=await input(water.replace('PROJECT demo','PROJECT demo\n @INCLUDE alias.inc').replace('BASIS_SET_FILE_NAME','BASIS_SET_FILE_NAME b\n    BASIS_SET_FILE_NAME'),{'alias.inc':'PROJECT_NAME dup\n'});
  const {groups,issues}=analyzeSyntax(p);
  assert.equal(issues.length,1);
  assert.equal(issues[0].kind,'duplicate');
  assert.deepEqual(issues[0].rows.map(r=>r.name),[main,'alias.inc']);
  assert.ok(groups.find(g=>g.key==='BASIS_SET_FILE_NAME').repeat);
  assert.equal(groups.filter(g=>g.key==='BASIS_SET').length,0);
});

test('11 · keep or relabel timestep, reject dimensional errors and expressions',async()=>{
  const p=await input(md);
  const f=unitFields(p).find(f=>f.r.key==='TIMESTEP');
  const kept=convertField(p,f,'ps'),changed=convertField(p,f,'ps',false);
  assert.equal(kept.newText,'[ps] 0.0005');
  assert.equal(kept.before,50);assert.equal(kept.after,50);
  assert.equal(changed.factor,1000);assert.equal(changed.after,50000);
  assert.throws(()=>convertField(p,f,'ry'));
  assert.throws(()=>convertField(p,{...f,values:['1/2']},'fs'));
  assert.match(stringOf(p.files),/TIMESTEP \[fs\] 0\.5/);
});

test('12 · multi-file changes are atomic, undo restores BOM and mixed EOL, overlap and stale edits refused',async()=>{
  const p=await input('\ufeff'+water.replace('MAX_SCF 100','@INCLUDE scf.inc'),{'scf.inc':' MAX_SCF 100  # a\r\n!end\n'});
  const a=plan(p).set(only(p,SCF),'MAX_SCF',120).finish(),b=plan(p).set(only(p,DFT),'CHARGE',1).finish();
  const both=combine(p,[a,b]);
  assert.equal(stringOf(both),stringOf(b));
  assert.equal(both.get('scf.inc'),a.get('scf.inc'));
  assert.throws(()=>combine(p,[a,a]));
  const history=fileHistory(p.files);
  history.apply(both,0);assert.throws(()=>history.apply(a,0));
  history.undo();assert.deepEqual(history.files,p.files);
  history.redo();assert.deepEqual(history.files,both);
  history.undo();history.apply(a);assert.ok(!history.canRedo);
  const created=plan(p).create('n.inc','\ufeff# one\r\nmax 100\n').finish();
  assert.deepEqual(combine(p,[created]),created);
});

function response(p,extra={}) {
  const libraries=[];
  for(const r of fingerprintRows(p)){
    const path=r.role==='potential'?'GTH_POTENTIALS':'BASIS_MOLOPT';
    libraries.push([{state:'ok',path,entries:[{state:'ok',path,name:r.key,valence:r.name==='O'?6:1,
      raw:'raw'+r.name,coefficients:'coeff'+r.name,...extra}]}]);
  }
  return {libraries};
}
test('13 · charge in include and actual potential header, no guess for ghost, smearing, missing or ambiguous entries',async()=>{
  const p=await input(water.replace('CHARGE 0','@INCLUDE charge.inc'),{'charge.inc':'CHARGE 1'});
  const evidence=response(p);
  const result=electrons(p,fingerprintRows(p,evidence));
  assert.equal(result.count,7);
  assert.deepEqual(result.rows.map(r=>[r.label,r.n,r.total]),[['O',1,6],['H',2,2]]);
  assert.equal(result.state,'conflict');
  assert.equal(result.issues.find(i=>i.code==='restricted').row.name,'charge.inc');
  assert.equal(electrons(p,fingerprintRows(p)).count,undefined);
  for(const text of [water.replace('ELEMENT H','ELEMENT H\n GHOST T'),water.replace('&OT','&SMEAR\n &END SMEAR\n &OT')]){
    const q=await input(text);
    assert.equal(electrons(q,fingerprintRows(q,response(q))).state,'unknown');
  }
  const clean=await input(water);
  assert.equal(electrons(clean,fingerprintRows(clean,response(clean))).state,'consistent');
  const changed=electrons(clean,fingerprintRows(clean,response(clean,{valence:2})));
  assert.equal(changed.count,6);
});

test('14 · distinguish changed coefficients, comments, resolution order and ambiguous matches',async()=>{
  const p=await input(water),evidence=response(p);
  const before=fingerprintRows(p,structuredClone(evidence));
  assert.equal(before.length,4);
  evidence.libraries[0][0].entries[0].raw='changed';
  evidence.libraries[1][0].entries[0].coefficients='changed';
  evidence.libraries[2][0].entries[0].path='elsewhere';
  evidence.libraries[3].push(evidence.libraries[3][0]);
  const after=fingerprintRows(p,evidence,before);
  assert.deepEqual(after.map(x=>x.diff),['annotations','coefficients','path','unknown']);
  assert.equal(after[1].name,'O');
  assert.equal(after[3].state,'ambiguous');
  assert.equal(electrons(p,after).count,undefined);
});

test('16 · reference, residual scale, model, inherited filename and no-dispersion control',async()=>{
  const text=water.replace('XC_FUNCTIONAL PBE','XC_FUNCTIONAL BLYP').replace('REFERENCE_FUNCTIONAL PBE','REFERENCE_FUNCTIONAL PBE\n          D3BJ_SCALING 1.0 2.0 3.0 4.0');
  const p=await input(text),a=dispersionChecks(p)[0];
  const stale=water.replace('REFERENCE_FUNCTIONAL PBE','REFERENCE_FUNCTIONAL BLYP\n          D3_SCALING 1.00 2e-2 3.0');
  assert.match(rebuild(stale),/REFERENCE_FUNCTIONAL BLYP\s+PARAMETER_FILE_NAME dftd3.dat\s+D3_SCALING 1\.00 2e-2 3\.0/);
  assert.equal(rebuild(rebuild(stale)),rebuild(stale));
  assert.doesNotMatch(rebuild(water.replace('REFERENCE_FUNCTIONAL PBE','')),/REFERENCE_FUNCTIONAL/);
  assert.ok(a.issues.includes('reference')&&a.issues.includes('custom')&&a.issues.includes('target'));
  assert.match(rebuild(text.replace('XC_FUNCTIONAL BLYP','XC_FUNCTIONAL PBE')),/D3BJ_SCALING\s+1\.0 2\.0 3\.0 4\.0/);
  assert.equal(dispersionChecks(await input(noDispersion))[0].enabled,false);
  const q=await input(water.replace('PARAMETER_FILE_NAME dftd3.dat',''));
  const f=dependencyRows(q).find(x=>x.implicit);
  assert.ok(f?.value && f.row.key==='&PAIR_POTENTIAL');
});

test('12 · a queued append without a final newline never joins the preceding &END',async()=>{
  for (const sep of ['\n','\r\n','\r']) for (const terminal of ['',sep]){
    const p=await input('\ufeff'+water.trimEnd().replaceAll('\n',sep)+terminal);
    const a=plan(p).append(p.root,['&MOTION','&END MOTION']).finish();
    const b=plan(p).set(only(p,DFT),'CHARGE',1).finish();
    assert.deepEqual(combine(p,[a]),a);
    assert.equal(stringOf(combine(p,[b,a])),stringOf(a).replace('CHARGE 0','CHARGE 1'));
    assert.equal((await fromMap(combine(p,[a,b]))).error||'', '');
    const c=plan(p).create('a.inc','one\n\ntwo\n').finish();
    assert.deepEqual(combine(p,[c]),c);
    assert.throws(()=>combine(p,[c,c]));
  }
});

test('03 · normalize real echo round-off but keep fractional changes, identifiers and tiny thresholds',async()=>{
  const base=await input(md);
  const compare=async (a,b)=>{
    const expr=s=>input(md.replace('TIMESTEP [fs] 0.5','TIMESTEP '+s));
    return effectiveDiff(base,base,await expr(a),await expr(b)).filter(d=>d.key==='TIMESTEP');
  };
  assert.equal((await compare('4.9999999999999994E-001','5.0000000000000000E-001')).length,0);
  assert.equal((await compare('0','1.0D-30')).length,1);
  assert.equal((await compare('0.5','0.5000000001')).length,1);
  const project=s=>input(md.replace(/PROJECT .*/,'PROJECT '+s));
  assert.ok(effectiveDiff(base,base,await project('001'),await project('1')).some(c=>c.key.startsWith('PROJECT')));
});
