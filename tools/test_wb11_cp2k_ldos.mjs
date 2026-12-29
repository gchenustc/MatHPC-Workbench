import test from 'node:test';
import assert from 'node:assert/strict';
import {cp2kPdosCurves,cp2kPdosFigure,parseCp2kPdos} from '../web/structure/cp2k-pdos.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {hartreeEv} from '../web/structure/cp2k-neb.mjs';
import {appendCp2kLdosSelection,cp2kLdosOverlap,cp2kPdosOrbitalIndices} from '../web/structure/cp2k-ldos-evidence.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {readCp2kInput} from '../web/structure/cp2k-input.mjs';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';

// Hand-computable reconstruction of upstream 9.1 and 2026.2 unbroadened print formats.
// https://github.com/cp2k/cp2k/blob/v9.1.0/src/qs_pdos.F#L724-L731
// https://github.com/cp2k/cp2k/blob/v2026.2/src/qs_pdos.F#L862-L896
const group='# Projected DOS for list 1 of 2 atoms, at iteration step i = 0';
const classic=group+', E(Fermi) = -0.10 a.u.\n# MO Eigenvalue [a.u.] Occupation s p\n1 -.25 2 .10 .20\n2 -.15 0 .2 .5\n';
const modern=group+'\n# E(Fermi) = -0.10 a.u. = -2.72114 eV\n# E(HOCO) = -0.25 a.u. = -6.80285 eV\n'+
  '# MO Energy[a.u.] Occupation Total s p\n1 -.25 2 .30 .10 .20\n2 -.15 0 .70 .20 .50\n';
test('raw energy, Fermi/HOCO and occupation are independent; modern Total is not summed twice',()=>{
  const [older]=parseCp2kPdos(classic,'list1.pdos'),[newer]=parseCp2kPdos(modern,'list1.pdos');
  for(const block of [older,newer]){
    assert.deepEqual([block.group.index,block.group.count,block.energyUnit,block.fermi],[1,2,'Ha',-.1]);
    assert.deepEqual(block.rows.map(r=>[r.energy,r.occupation]),[[-.25,2],[-.15,0]]);
  }
  assert.equal(older.hoco,undefined);
  assert.equal(newer.hoco,-.25);
  assert.deepEqual(cp2kPdosOrbitalIndices(older,'all'),[0,1]);
  assert.deepEqual(cp2kPdosOrbitalIndices(newer,'all'),[0]);
  assert.deepEqual(cp2kPdosOrbitalIndices(newer,'shell:s'),[1]);
  assert.deepEqual(cp2kPdosOrbitalIndices(newer,'2'),[2]);
  const series=[older,newer].map(block=>({block,indices:cp2kPdosOrbitalIndices(block,'all')}));
  const curve=cp2kPdosCurves(series,{min:-8,max:-2,sigma:.2,reference:'absolute'});
  assert.ok(curve.some(point=>point.dos0>.1));
  for(const point of curve) assert.ok(Math.abs(point.dos0-point.dos1)<1e-12);
});
test('invalid or non-group headers, missing Fermi, reprinted inconsistent Fermi or truncated weights are not guessed',()=>{
  const [kind]=parseCp2kPdos(classic.replace('list 1 of 2 atoms,','atomic kind O'),'looks-like-list1.pdos');
  assert.equal(kind.group,undefined);
  for(const sample of [modern.replace(/# E\(Fermi\).+\n/,''),modern.replace('2 -.15 0 .70 .20 .50','2 -.15 0 .70 .20'),
    modern.replace('# E(HOCO)', '# E(Fermi)'),modern.replace('Total s p','Total s s')])
    assert.throws(()=>parseCp2kPdos(sample));
});
test('selection uses positions, validates all indices and preserves both syntax round trips',()=>{
  const frame={units:'angstrom',atoms:[
    {id:34,element:'O',position:[0,0,0]}, {id:9,element:'H',position:[.757,.586,0]},
    {id:81,element:'H',position:[-.757,.586,0]}
  ]};
  assert.deepEqual(appendCp2kLdosSelection('1 2',[2,0,2],frame.atoms.length),{status:'added',text:'1 2\n1 3',group:[1,3]});
  assert.deepEqual(appendCp2kLdosSelection('1',[],3),{status:'empty'});
  assert.deepEqual(appendCp2kLdosSelection('1',null,3),{status:'unavailable'});
  assert.deepEqual(appendCp2kLdosSelection('1',[34,81],3),{status:'unavailable'});
  assert.deepEqual(appendCp2kLdosSelection('4',[0],3),{status:'invalid'});
  assert.deepEqual(cp2kLdosOverlap([[1,2],[1,3]]),[1]);
  const added=appendCp2kLdosSelection('1 2',[2,0],3);
  for(const ldosSyntax of ['9.1','2026.2']){
    const now=buildCp2kInput(frame,{...defaultCp2kOptions(frame,'wb11'),run:'ENERGY',ldos:true,ldosSyntax,ldosGroups:added.text});
    assert.deepEqual(readCp2kInput(now.text).settings.ldos,{syntax:ldosSyntax,groups:[[1,2],[1,3]],components:false});
    assert.match(now.text,ldosSyntax==='9.1'?/&PDOS ON/:/&DOS ON/);
  }
});
for(const [version,dir] of [['9.1',process.env.WB11_CP2K_NATIVE91],['2026.2',process.env.WB11_CP2K_NATIVE262]]){
  test('Native '+version+' atom-group projections from authorized small synthetic water calculation',
    {skip:dir?false:'No native '+version+' sample directory specified'},async()=>{
      const files=readdirSync(dir).filter(path=>/-list[123]-1\.pdos$/i.test(path)).sort();
      assert.equal(files.length,3);
      const blocks=files.map(name=>parseCp2kPdos(readFileSync(join(dir,name),'utf8'),name)[0]);
      assert.deepEqual(blocks.map(b=>b.group),[{index:1,count:1},{index:2,count:2},{index:3,count:3}]);
      assert.ok(blocks.every(b=>b.rows.length>=4));
      assert.ok(blocks.every(b=>b.modern===(version==='2026.2')));
      assert.ok(blocks.every(b=>b.fermi===blocks[0].fermi));
      const grouped=blocks.map(block=>cp2kPdosOrbitalIndices(block,'all'));
      for(const [i,all] of blocks[2].rows.entries()){
        const a=blocks[0].rows[i],b=blocks[1].rows[i];
        assert.deepEqual([a.energy,a.occupation,b.energy,b.occupation],[all.energy,all.occupation,all.energy,all.occupation]);
        const weight=(r,subset)=>subset.reduce((sum,j)=>sum+r.weights[j],0);
        assert.ok(Math.abs(weight(a,grouped[0])+weight(b,grouped[1])-weight(all,grouped[2]))<1e-6);
      }
      const traces=blocks.map((block,i)=>({block,key:'all',source:join(dir,files[i]),indices:grouped[i]}));
      const ef=blocks[0].fermi*hartreeEv,peak=blocks[0].rows[0].energy*hartreeEv;
      let original;
      for(const reference of ['absolute','fermi']){
        const zero=reference==='fermi'?ef:0;
        const settings={reference,min:peak-zero-1,max:peak-zero+1,sigma:.1};
        const points=cp2kPdosCurves(traces,settings);
        const model=cp2kPdosFigure(traces,points,settings);
        const bytes=new Uint8Array(await (await plotArchive(model,{})).arrayBuffer());
        const {model:{curves}}=await readPlotArchive(bytes);
        assert.deepEqual(curves.map(c=>c.energyReference.file),files);
        assert.ok(curves.every(c=>c.energyReference.shift===zero&&c.energyReference.pdos.projection==='all'));
        const [a,b,total]=curves;
        assert.ok(Math.max(...total.y)>0);
        for(let j=0;j<points.length;j++){
          assert.ok(Math.abs(a.y[j]+b.y[j]-total.y[j])<1e-5);
          assert.equal(total.y[j],points[j].dos2);
          if(original){
            assert.ok(Math.abs(total.x[j]+ef-original.x[j])<1e-12);
            assert.ok(Math.abs(total.y[j]-original.y[j])<1e-10);
          }
        }
        original=total;
      }
    });
}
