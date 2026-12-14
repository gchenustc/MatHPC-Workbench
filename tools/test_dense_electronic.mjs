import test from 'node:test';
import assert from 'node:assert/strict';
import {parseElectronicSource} from '../web/structure/vasp-electronic.mjs';
import {buildDosSeries} from '../web/structure/vasp-electronic-series.mjs';
import {integrateDos} from '../web/structure/vasp-electronic-quantities.mjs';
import {electronicPlotGeometry,electronicFigure,electronicDat} from '../web/structure/vasp-electronic-figure.mjs';

const reference={offset:0},style={title:'Synthetic',line:1,spin:'all',mirror:true};
const rounded=x=>Number(x.toFixed(2));
function draw(model) {
    const svg=electronicFigure(model,{width:1100,height:700});
    const geo=electronicPlotGeometry(model,1100,700);
    const traces=id=>[...svg.split('<g clip-path="url(#'+id+')">')[1]
        .matchAll(/<path d="(M[^"]*|)" fill="none" stroke="[^"]+"/g)]
        .map(m=>[...m[1].matchAll(/([ML])([-\d.]+) ([-\d.]+)/g)].map(([,op,x,y])=>({op,x:+x,y:+y}))).filter(row=>row.length);
    return {svg,geo,traces};
}

test('spin DOS: preserve an isolated peak at either sample parity, including a zoomed and shifted window',async()=>{
    // Synthetic values; five-column spin layout and units per https://vasp.at/wiki/DOSCAR.
    for (const peak of [6501,6500]) {
        const path='/synthetic/DOSCAR',n=13001;
        const rows=['1 1 0 0','1 1 1 1 1','300','CAR','spike','6.5 -6.5 '+n+' 0 1'];
        for (let i=0;i<n;i++) rows.push([(i-6500)/1000,i===peak?80:0,i===peak?40:0,i>=peak?.08:0,i>=peak?.04:0].join(' '));
        const bytes=Buffer.from(rows.join('\n')+'\n');
        const data=await parseElectronicSource('dos',{size:bytes.length,read:async(i,n)=>bytes.subarray(i,i+n)});
        const {series:dos,unit}=buildDosSeries([{path,data}],[{visible:true,path,kind:'total',spin:'all'}]);
        let model={dos,dosKind:'total',dosUnit:unit,style,reference,sources:{},energy:[-6.5,6.5]};
        for(const offset of [0,.125]){
            if(offset) model={...model,dos:dos.map(row=>({...row,reference:{offset}})),energy:[-.126,-.123]};
            const {geo,traces}=draw(model);
            const [up,down]=traces('ed');
            for (const [row,height] of [[up,80],[down,-40]]) {
                assert.ok(row.some(({x,y})=>x===rounded(geo.densityX(height)) && y===rounded(geo.y((peak-6500)/1000-offset))));
                assert.ok(row.every((p,i)=>!i||p.y<=row[i-1].y),'keep source order');
                assert.ok(row.length<=26004);
            }
            const integrals=integrateDos(model);
            assert.ok(Math.abs(integrals[0].value-.08)<1e-12 && Math.abs(integrals[1].value-.04)<1e-12);
            assert.match(electronicDat('dos',model),/\t40\t-40\ttotal\t/);
        }
    }
});

test('dense lines: extrema on both sides of a path break, cropped peaks and the overlay keep their native coordinates',()=>{
    const nk=60000,nb=2;
    const path={kind:'line',positions:Float64Array.from({length:nk},(_,i)=>i),
        gaps:Array.from({length:nk},(_,i)=>i===0||i===30000),ticks:[]};
    const make=(offset,high,low)=>{
        const values=new Float64Array(nk*nb).fill(1+offset);
        values[2*1001]=high+offset;values[2*1003]=low+offset;
        values[2*30001]=low+offset;values[2*30003]=high+offset;
        return {band:{nk,nb,spin:1,energies:[values]},path,reference:{offset}};
    };
    const primary=make(0,3,-1),peer=make(.5,2.5,-.5);
    const model={...primary,style,dos:[],energy:[-1.5,3.5],bandOverlay:{...peer,label:'peer'}};
    const {geo,traces}=draw(model);
    const [main,overlay]=traces('eb');
    for(const [points,high,low] of [[main,3,-1],[overlay,2.5,-.5]]){
        for(const [k,e] of [[1001,high],[1003,low],[30001,low],[30003,high]])
            assert.ok(points.some(p=>p.x===rounded(geo.bandX(k))&&p.y===rounded(geo.y(e))),k+' / '+e);
        for(let i=0;i<points.length;i+=2){
            assert.ok(points[i].x<=points[i+1].x);
            assert.ok(points[i].x>=rounded(geo.bandX(30000)) || points[i+1].x<=rounded(geo.bandX(29999)));
        }
        assert.ok(points.length<230020,'remain bounded');
    }
    const cropped=draw({...model,energy:[-.1,.1]});
    assert.ok(cropped.traces('eb').length===2,'keep segments crossing the energy window');
});
