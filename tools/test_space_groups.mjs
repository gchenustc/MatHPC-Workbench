// Offline synthetic fixtures. Check provenance separately with:
// python -B tools/generate_space_groups.py --check   (spglib==2.8.0)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NEW_STRUCTURE_GROUPS as groups,NEW_STRUCTURE_SETTINGS as settings,newStructureSettings,
    newStructureCell,buildNewStructure,exportNewStructure} from '../web/structure/new-structure.mjs';
import {parseCif,parseVasp} from '../web/structure/vasp.mjs';

const metrics={
    triclinic:[[4,5,6],[76,82,71]],
    'monoclinic-a':[[4,5,6],[102,90,90]],
    'monoclinic-b':[[4,5,6],[90,102,90]],
    'monoclinic-c':[[4,5,6],[90,90,102]],
    orthorhombic:[[4,5,6],[90,90,90]],
    tetragonal:[[4,4,6],[90,90,90]],
    hexagonal:[[4,4,6],[90,90,120]],
    rhombohedral:[[4,4,4],[76,76,76]],
    cubic:[[4,4,4],[90,90,90]]
};
function model(hall,position=[.12345,.27182,.39473]){
    const g=settings[hall-1];
    const [lengths,angles]=metrics[g.metric];
    return {group:g.number,hall,lengths,angles,basis:'fractional',sites:[{element:'Si',position}]};
}
function coords(frame){
    return frame.atoms.map(a=>a.position.map(x=>Math.round(x*1e8)).join(',')).sort();
}
test('one default for every IT number, exact Hall serials and immutable choices',()=>{
    assert.deepEqual(groups.map(g=>g.number),Array.from({length:230},(_,i)=>i+1));
    assert.deepEqual(settings.map(g=>g.hall),Array.from({length:530},(_,i)=>i+1));
    assert.equal(settings.reduce((n,g)=>n+g.count,0),7388);
    assert.deepEqual(groups.flatMap(g=>newStructureSettings(g.number)),settings);
    for(const g of groups){
        assert.equal(newStructureSettings(g.number)[0],g);
        assert.equal(newStructureCell({...model(g.hall),hall:undefined}).spaceGroup,g);
    }
    assert.throws(()=>{settings[0].hall=15;});
    assert.throws(()=>newStructureSettings(14).pop());
    for(const bad of [null,0,-1,1.5,231,'14',NaN])assert.throws(()=>newStructureSettings(bad));
    for(const bad of [null,0,82.5,531,'81',NaN,90])assert.throws(()=>newStructureCell({...model(81),hall:bad}));
});

test('all 530 settings: exact group closure, general multiplicity, CIF and POSCAR round trips',()=>{
    for(const g of settings){
        const label='IT '+g.number+' Hall '+g.hall;
        const built=buildNewStructure(model(g.hall));
        assert.equal(built.spaceGroup,g,label);
        assert.equal(built.frame.atoms.length,g.count,label);
        assert.equal(built.sites[0].multiplicity,g.count,label);
        assert.equal(new Set(built.expressions).size,g.count,label);
        assert.equal(built.expressions[0],'x,y,z',label);
        const cif=exportNewStructure(built,'cif').text;
        assert.ok(cif.includes("_space_group_name_Hall '"+g.hallSymbol+"'"),label);
        assert.ok(cif.includes('# spglib Hall serial '+g.hall),label);
        const poscar=exportNewStructure(built,'poscar').text;
        for(const source of [parseCif(cif),parseVasp(poscar)])
            assert.deepEqual(coords(source.getFrame(0)),coords(built.frame),label);
    }
});

test('unique axes, H/R settings and two origins are distinct and cannot poison the cache',()=>{
    const mutable=model(81);
    const b=buildNewStructure(mutable);
    assert.equal(b.spaceGroup.choice,'b1');
    assert.ok(b.expressions.includes('-x,y+1/2,-z+1/2'));
    assert.match(exportNewStructure(b,'cif').text,/_space_group_name_H-M_alt 'P 1 2_1\/c 1'/);
    assert.throws(()=>buildNewStructure({...mutable,hall:84}));
    assert.throws(()=>buildNewStructure({...mutable,hall:87}));
    for(const hall of [84,87])assert.equal(buildNewStructure(model(hall)).frame.atoms.length,4);
    const h=buildNewStructure(model(458)),r=buildNewStructure(model(459));
    assert.equal(h.spaceGroup.choice,'H');assert.equal(h.frame.atoms.length,36);
    assert.equal(r.spaceGroup.choice,'R');assert.equal(r.frame.atoms.length,12);
    assert.throws(()=>buildNewStructure({...model(458),hall:459}));
    assert.throws(()=>buildNewStructure({...model(459),hall:458}));
    const origin=[0,0,0];
    const c1=buildNewStructure(model(525,origin)),c2=buildNewStructure(model(526,origin));
    assert.equal(c1.spaceGroup.number,227);assert.equal(c2.spaceGroup.number,227);
    assert.equal(c1.frame.atoms.length,8);assert.equal(c2.frame.atoms.length,16);
    assert.deepEqual(coords(buildNewStructure(model(525,origin)).frame),coords(c1.frame));
});

test('bad lattice metric rejected before preview/export for each non-triclinic choice',()=>{
    for(const setting of settings){
        if(setting.metric==='triclinic')continue;
        const input=model(setting.hall);
        newStructureCell(input);
        assert.throws(()=>newStructureCell({...input,angles:[81,76,92]}),'Hall '+setting.hall);
        if(['tetragonal','hexagonal','rhombohedral','cubic'].includes(setting.metric))
            assert.throws(()=>newStructureCell({...input,lengths:[4,4.0001,4]}),'Hall '+setting.hall);
    }
});
