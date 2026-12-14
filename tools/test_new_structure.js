import test from 'node:test';
import assert from 'node:assert/strict';
import {NEW_STRUCTURE_GROUPS,newStructureTemplate as template,buildNewStructure as build,
    newStructureCell,convertNewStructureSites as convert,exportNewStructure as pack,parseSiteNumber} from '../web/structure/new-structure.mjs';
import {parseVasp,parseCif} from '../web/structure/vasp.mjs';
import {dot,norm} from '../web/structure/periodic-distance.mjs';

const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const same=(a,b)=>a.forEach((n,i)=>close(n,b[i]));
const site=(element,position=[0,0,0],occupancy=1)=>({element,position,occupancy});
const base=()=>({...template(),sites:[site('Cu')]});
const sorted=frame=>frame.atoms.map(a=>[a.element,...a.position.map(n=>Number(n.toFixed(10)))].join(':')).sort();
function roundtrip(m) {
    const cif=pack(m,'cif'),poscar=pack(m,'poscar');
    assert.equal(cif.name,'new-structure.cif');assert.equal(poscar.name,'POSCAR');
    for (const parsed of [parseCif(cif.text).getFrame(0),parseVasp(poscar.text).getFrame(0)]) {
        parsed.cell.forEach((v,i)=>same(v,m.frame.cell[i]));
        assert.deepEqual(sorted(parsed),sorted(m.frame));
    }
}

test('Cu FCC, Fe BCC and NaCl templates yield conventional cells, without duplicated boundary atoms',()=>{
    for (const [key,number,composition,sites] of [['fcc',225,{Cu:4},1],['bcc',229,{Fe:2},1],['nacl',225,{Na:4,Cl:4},2]]) {
        const input=template(key), before=structuredClone(input);
        const m=build(input);
        assert.equal(m.spaceGroup.number,number);assert.deepEqual(m.composition,composition);
        assert.equal(m.sites.length,sites);assert.equal(m.partial,false);
        assert.equal(m.previewFrame.atoms.length,m.frame.atoms.length);
        roundtrip(m);
        assert.deepEqual(input,before);
        input.lengths[0]=999;assert.notEqual(template(key).lengths[0],999);
    }
    assert.deepEqual(build(template('fcc')).previewFrame.atoms.map(a=>a.fractional),[
        [0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0]
    ]);
    assert.deepEqual(build(template('bcc')).previewFrame.atoms[1].fractional,[.5,.5,.5]);
});

test('all 230 groups; complete symmetry group order at general positions, special positions deduplicated',()=>{
    assert.deepEqual(NEW_STRUCTURE_GROUPS.map(g=>g.number),Array.from({length:230},(_,i)=>i+1));
    for (const [group,n] of [[1,1],[2,2],[221,48],[225,192],[229,96]]) {
        const m=build({...base(),group,sites:[site('Si',[.123,.271,.39])]});
        assert.equal(m.frame.atoms.length,n);
        assert.equal(new Set(m.expressions).size,n);
        assert.equal(m.sites[0].multiplicity,n);
        assert.equal(parseCif(pack(m,'cif').text).getFrame(0).atoms.length,n);
    }
    const inv=build({...base(),group:2,sites:[site('C',[.5,0,0]),site('O',[.1,.3,.2])]});
    assert.equal(inv.frame.atoms.length,3);
    same(inv.previewFrame.atoms[2].fractional,[.9,.7,.8]);
    assert.equal(build({...base(),group:227}).frame.atoms.length,8);
    assert.throws(()=>build({...base(),group:231}));
    assert.throws(()=>build({...base(),group:225,lengths:[3.6,3.4,3.6]}));
    assert.throws(()=>build({...base(),group:229,angles:[90,90,120]}));
});

test('triclinic cell uses alpha(b,c), beta(a,c), gamma(a,b); switching coordinates converts real positions',()=>{
    const p={...base(),lengths:[4,5,6],angles:[81,75,107],sites:[site('si',['1/3','.44','-1/4'])]};
    const m=build(p);
    const [a,b,c]=m.frame.cell;
    const angle=(u,v)=>Math.acos(dot(u,v)/norm(u)/norm(v))*180/Math.PI;
    same([angle(b,c),angle(a,c),angle(a,b)],p.angles);
    same(m.previewFrame.atoms[0].fractional,[1/3,.44,.75]);assert.equal(m.wrapped,1);
    const cart={...p,basis:'cartesian',sites:convert(p,'cartesian')};
    same(build(cart).frame.atoms[0].position,m.frame.atoms[0].position);
    same(convert(cart,'fractional')[0].position,[1/3,.44,-.25]);
    roundtrip(m);
});

test('periodic and symmetry duplicate rows do not inflate atom counts or occupancies',()=>{
    const input={...template('fcc'),sites:[site('Cu'),site('cu',[1,0,-1]),site('Cu',[0,.5,.5])]};
    const m=build(input);
    assert.equal(m.frame.atoms.length,4);
    assert.deepEqual(m.duplicates,[{row:2,original:1},{row:3,original:1}]);
    assert.deepEqual(m.composition,{Cu:4});
    assert.throws(()=>build({...input,sites:[site('Cu'),site('Cu',[1,0,0],.4)]}),/占位率/);
    assert.throws(()=>build({...input,sites:[site('Cu'),site('Ni',[.5,.5,0])]}),/超过/);
    roundtrip(m);
});

test('partial occupancy and mixed sites retain their CIF weights and cannot become POSCAR',()=>{
    const m=build({...template('fcc'),sites:[site('Cu',[0,0,0],'1/4'),site('Ni',[1,.5,.5],'3/4')]});
    assert.deepEqual(m.composition,{Cu:1,Ni:3});
    assert.equal(m.partial,true);assert.equal(m.previewFrame.atoms.length,4);
    assert.equal(m.frame.atoms.length,8);
    assert.ok(m.previewFrame.atoms.every(a=>a.element==='Ni' && a.occupants.length===2));
    const cif=pack(m,'cif').text;
    assert.match(cif,/_atom_site_occupancy/);assert.match(cif,/Cu1 Cu 0 0 0 0\.25 4/);
    assert.match(cif,/Ni2 Ni 0 0 0 0\.75 4/);
    assert.throws(()=>pack(m,'poscar'),/POSCAR/);
    assert.throws(()=>pack({...m,partial:false},'poscar'),/POSCAR/);
    const vacancy=build({...base(),sites:[site('Cu',[0,0,0],.75)]});
    assert.equal(vacancy.partial,true);assert.throws(()=>pack(vacancy,'poscar'));
    assert.throws(()=>parseCif(pack(vacancy,'cif').text),/occupancy/);
});

test('empty, nonphysical, unsupported, oversized and malformed inputs fail before export',()=>{
    for (const n of ['',' ','0x1','1/0','/2','1e+','1/2/3','NaN','<script>']) assert.ok(Number.isNaN(parseSiteNumber(n)));
    close(parseSiteNumber(' +1 / 4 '),.25);
    assert.throws(()=>build(template()));
    assert.throws(()=>template('unknown'));
    for (const patch of [{lengths:[0,1,1]},{lengths:[1,Infinity,1]},{angles:[90,90,180]},
        {angles:[10,10,120]},{angles:[30,30,60]},{angles:[10,10,0]}])
        assert.throws(()=>newStructureCell({...base(),...patch}));
    for (const patch of [{basis:'invalid'},{sites:[site('X')]},{sites:[site('Cu',[0,0,''])]},
        {sites:[site('Cu',[0,0,0],0)]},{sites:[site('C',[0,0,0],1.1)]},{sites:[site('C',[0,0,0],'')]},
        {sites:Array.from({length:129},()=>site('Cu'))},
        {group:225,sites:Array.from({length:11},(_,i)=>site('O',[.01+i*.001,.21,.32]))}])
        assert.throws(()=>build({...base(),...patch}));
    assert.throws(()=>pack(build(base()),'pdb'));
});
