import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kInitialSource,readCp2kInput,parseCp2kInputTree} from '../web/structure/cp2k-input.mjs';
const molecule=(z)=>[{element:'O',position:[0,0,z]},{element:'H',position:[.757,.586,z]},{element:'H',position:[-.757,.586,z]}];
const frame={units:'angstrom',atoms:[...molecule(0),...molecule(3)]};
const base={run:'BSSE',bsseA:'1 2 3',bsseB:'4 5 6',bsseNeutral:true};
const make=(o={},f=frame)=>buildCp2kInput(f,{...defaultCp2kOptions(f,'wb10-bsse'),...base,...o});
const section=(node,name)=>node.sections.find(item=>item.name===name);
test('WB10 #11 creates disjoint, fully covered 1-based fragments, five reference cases and pure ghost bases',()=>{
  const result=make();
  assert.deepEqual(result.bsse,{a:[1,2,3],b:[4,5,6]});
  assert.equal(result.frame.atoms.length,6);
  const force=section(parseCp2kInputTree(result.text).root,'FORCE_EVAL'),bsse=section(force,'BSSE');
  const configurations=bsse.sections.filter(node=>node.name==='CONFIGURATION');
  const tags=configurations.map(node=>node.rows.map(row=>row.join(' ')).join('|'));
  assert.deepEqual(tags,['1 0|1 0','0 1|0 1','1 1|1 0','1 1|0 1','1 1|1 1']
    .map(pair=>{const [a,b]=pair.split('|');return 'GLB_CONF '+a+'|SUB_CONF '+b+'|CHARGE 0|MULTIPLICITY 1';}));
  for(const ghost of section(force,'SUBSYS').sections.filter(node=>node.args[0]?.endsWith('_ghost'))) {
    assert.ok(ghost.rows.some(row=>row.join(' ')==='GHOST TRUE'));
    assert.ok(!ghost.rows.some(row=>row[0]==='POTENTIAL'));
  }
  assert.equal(section(section(force,'SUBSYS'),'COORD').rows.filter(row=>row[0]!=='UNIT').length,6);
  assert.doesNotMatch(make({run:'ENERGY'}).text,/&BSSE|_ghost/);
  const src=cp2kInitialSource(readCp2kInput(result.text)), f=src.getFrame(0);
  assert.deepEqual(buildCp2kInput(f,defaultCp2kOptions(f,'fallback',src.cp2kSettings)).bsse,result.bsse);
});
test('WB10 #11 rejects bad lists, unconfirmed charges, odd fragment electrons and ghost-name collisions',()=>{
  for(const o of [{bsseA:'1 1 3'}, {bsseB:'4 5'}, {bsseB:'3 4 5 6'}, {bsseA:'0 1 2'}, {bsseA:'01 1 2 3'}])
    assert.throws(()=>make(o),e=>['bsseA','bsseB'].includes(e.cp2kField));
  for(const o of [{bsseNeutral:false},{solver:'ot'},{charge:1,multiplicity:2},{smearing:true},{basisFile:'different'},
    {bsseA:'1 2',bsseB:'3 4 5 6'}])
    assert.throws(()=>make(o),e=>e.cp2kField==='bsseNeutral');
  const collision={...frame,atoms:frame.atoms.map((atom,i)=>i===1?{...atom,label:'H_ghost'}:atom)};
  assert.throws(()=>make({},collision),e=>e.cp2kField==='bsseA');
  const src=cp2kInitialSource(readCp2kInput(make().text.replace('GHOST TRUE','GHOST FALSE'))), f=src.getFrame(0);
  assert.throws(()=>buildCp2kInput(f,defaultCp2kOptions(f,'fallback',src.cp2kSettings)),e=>e.cp2kField==='bsseA');
});
