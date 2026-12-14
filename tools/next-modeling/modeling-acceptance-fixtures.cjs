'use strict';

// Shared *synthetic* inputs and independent checks for the API and renderer.
const assert = require('node:assert/strict');
const {crc32} = require('node:zlib');

const bulk = ['Cu FCC','1','3.6 0 0','0 3.6 0','0 0 3.6','Cu','4','Direct',
    '0 0 0','0 .5 .5','.5 0 .5','.5 .5 0',''].join('\n');
const slab = ['Cu slab','1','12 0 0','2 12 0','0 0 26','Cu','4','Selective dynamics','Cartesian',
    '1 1 3 F F F','4 1 3 F F F','1 1 5 T T T','4 1 5 T T T',''].join('\n');
// The closest pair is 0.3 Å apart only across the periodic a boundary.
const contact = ['Cu and O','1','10 0 0','0 10 0','0 0 24','Cu O','1 1','Cartesian',
    '0.1 4 5','9.8 4 5',''].join('\n');
const recipe = {version:1,steps:[
    {op:'slab',indices:[1,1,1],layers:4,vacuum:15},
    {op:'fixBottom',count:2,tolerance:0.15},
    {op:'adsorb',adsorbate:'CO',site:'top',height:1.85}
],sweep:{step:1,field:'layers',values:[4,5]}};
const water = {confirmSlab:true,waterCount:6,saltPairs:1,thickness:6,gap:2.4,seed:42};
const privateData = /workbench-local-|Simulation files|private-[a-z]+\.vasp|demo\.example\.invalid|\/fixture\/|[a-z]:\\Users\\/i;

function zipEntries(bytes) {
    const data=Buffer.from(bytes), files=new Map();
    let p=0;
    while (data.readUInt32LE(p)===0x04034b50) {
        assert.equal(data.readUInt16LE(p+8),0,'stored ZIP');
        const end=p+30+data.readUInt16LE(p+26), name=data.toString('utf8',p+30,end);
        assert.doesNotMatch(name,/(?:^|\/)\.\.(?:\/|$)|^\/|[:\\]/);
        assert.ok(!files.has(name),'duplicate archive path '+name);
        const body=end+data.readUInt16LE(p+28), next=body+data.readUInt32LE(p+18);
        assert.equal(crc32(data.subarray(body,next)),data.readUInt32LE(p+14),name);
        const text=data.toString('utf8',body,next);
        assert.doesNotMatch(text,privateData);
        files.set(name,text);
        p=next;
    }
    assert.equal(data.readUInt32LE(p),0x02014b50);
    assert.equal(data.readUInt32LE(data.length-22),0x06054b50);
    assert.equal(data.readUInt16LE(data.length-12),files.size);
    return files;
}

function checkCopper(frame,layers) {
    const {atoms,cell}=frame;
    assert.equal(atoms.length,4*layers+2);
    const copper=atoms.filter(a=>a.element==='Cu');
    assert.equal(copper.length,4*layers);
    const normal=cell[2].map(v=>v/Math.hypot(...cell[2]));
    const height=a=>a.position.reduce((z,v,i)=>z+v*normal[i],0);
    const levels=new Set(copper.map(a=>height(a).toFixed(4)));
    assert.equal(levels.size,layers);
    copper.sort((a,b)=>height(a)-height(b));
    for (const [i,a] of copper.entries())
        assert.deepEqual(a.movable,[i>=8,i>=8,i>=8],'only the two bottom Cu planes fixed');
    const carbon=atoms.find(a=>a.element==='C'), oxygen=atoms.find(a=>a.element==='O');
    assert.ok(Math.abs(height(carbon)-height(copper.at(-1))-1.85)<1e-4,'CO adsorption height');
    assert.ok(Math.abs(height(oxygen)-height(carbon)-1.15)<1e-4,'vertical CO bond');
    assert.ok(Math.abs(Math.hypot(...cell[2])-height(copper.at(-1))+height(copper[0])-15)<1e-4,'slab vacuum');
}

function checkWater(frame) {
    const {atoms,cell}=frame;
    assert.equal(atoms.length,4+3*water.waterCount+2*water.saltPairs);
    const byElement=symbol=>atoms.filter(a=>a.element===symbol);
    assert.equal(byElement('Cu').length,4);
    assert.equal(byElement('Na').length,1);
    assert.equal(byElement('Cl').length,1);
    assert.equal(byElement('O').length,water.waterCount);
    assert.equal(byElement('H').length,2*water.waterCount);
    const distance=(a,b)=>{
        let best=Infinity;
        for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++)
            best=Math.min(best,Math.hypot(...a.position.map((x,k)=>x-b.position[k]+i*cell[0][k]+j*cell[1][k])));
        return best;
    };
    const used=new Set();
    for (const o of byElement('O')) {
        const h=byElement('H').filter(a=>distance(o,a)<1.1);
        assert.equal(h.length,2,'one H2O per oxygen, even at a cell edge');
        for (const a of h) {
            assert.ok(!used.has(a),'no shared H');
            used.add(a);
            assert.ok(Math.abs(distance(o,a)-0.96)<0.02);
        }
        assert.ok(Math.abs(distance(...h)-1.52)<0.03);
    }
    for (let i=0;i<atoms.length;i++) {
        const a=atoms[i];
        if (a.element==='Cu') assert.deepEqual(a.movable,Array(3).fill(a.position[2]>4));
        else assert.ok(a.position[2]>5 && a.position[2]<26,'initial solvent above slab, inside cell');
        for (const b of atoms.slice(i+1)) assert.ok(distance(a,b)>0.9,'no overlapping ions or molecules');
    }
}

module.exports={bulk,slab,contact,recipe,water,privateData,zipEntries,checkCopper,checkWater};
