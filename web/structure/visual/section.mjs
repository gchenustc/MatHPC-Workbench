import {coordinateTransform} from '../geometry-edit.mjs';
import {dot,cross,sub,norm} from './bonds.mjs';

const zero=[0,0,0];
const fail=key=>{throw Object.assign(new Error(key),{issue:key});};
const coord=(v,limit=1e10)=>Number.isFinite(v)&&Math.abs(v)<=limit;
const triple=v=>Array.isArray(v)&&v.length===3&&v.every(x=>coord(x));
export const defaultSection=()=>({basis:'hkl',vector:[0,0,1],side:'below',offset:.5,width:2,guide:true,enabled:false});
export function sectionConfig(raw){
    const c={...defaultSection(),...raw};
    if(!['hkl','normal'].includes(c.basis)||!['below','above','slab'].includes(c.side)||
        !triple(c.vector)||norm(c.vector)<1e-12)fail('normal');
    if(c.basis==='hkl' && c.vector.some(x=>!Number.isInteger(x)||Math.abs(x)>9999))fail('hkl');
    if(!coord(c.offset)||!coord(c.width)||c.width<0||c.side==='slab'&&c.width===0)fail('limits');
    return {basis:c.basis,side:c.side,vector:[...c.vector],offset:c.offset,width:c.width,guide:c.guide===true,enabled:c.enabled===true};
}
function cornersOf(frame) {
    if(frame.cell){
        const {toCartesian}=coordinateTransform(frame.cell,frame.origin||zero);
        return Array.from({length:8},(_,i)=>toCartesian([i&1,(i>>1)&1,i>>2]));
    }
    const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
    for(const a of frame.atoms)for(let j=0;j<3;j++){
        min[j]=Math.min(min[j],a.position[j]);max[j]=Math.max(max[j],a.position[j]);
    }
    if(!min.every(Number.isFinite))return [];
    const pad=Math.max(norm(sub(max,min))*.08,.5);
    return Array.from({length:8},(_,i)=>min.map((x,k)=>(i>>k)&1?max[k]+pad:x-pad));
}
export function sectionContour(corners,distance,normal,level){
    const points=[],values=corners.map(p=>distance(p)-level);
    for(let i=0;i<corners.length;i++){
        const a=corners[i],u=values[i];
        if(Math.abs(u)<=1e-9)points.push(a);
        for(const bit of [1,2,4]){
            if(i&bit)continue;
            const b=corners[i|bit],v=values[i|bit];
            if(Math.abs(u)>1e-9&&Math.abs(v)>1e-9&&u*v<0)points.push(a.map((x,k)=>x+(b[k]-x)*u/(u-v)));
        }
    }
    if(points.length<3)return points;
    const mid=zero.map((_,i)=>points.reduce((sum,p)=>sum+p[i],0)/points.length);
    const a=sub(points[0],mid),b=cross(normal,a);
    const angle=p=>Math.atan2(dot(sub(p,mid),b),dot(sub(p,mid),a));
    return points.sort((p,q)=>angle(p)-angle(q));
}

// The reciprocal normal has no 2π factor. Cartesian offsets are signed distances
// from the cell origin. Only visible copies whose own centers pass the test survive.
export function structureSection(frame,raw){
    const c=sectionConfig(raw),miller=c.basis==='hkl',origin=frame.origin||zero;
    if(miller&&!frame.cell)fail('cell');
    let vector=c.vector,corners;
    try{
        if(miller){
            const {toFractional}=coordinateTransform(frame.cell);
            vector=zero.map((_,i)=>dot(c.vector,toFractional(zero.map((_,j)=>+(i===j)))));
        }
        corners=cornersOf(frame);
    }catch{fail('cell');}
    const length=norm(vector),normal=vector.map(x=>x/length),spacing=miller?1/length:1;
    const offset=c.offset*spacing,half=c.side==='slab'?c.width/2:0;
    if(!normal.every(Number.isFinite)||!Number.isFinite(offset))fail('limits');
    const lo=c.side==='below'?-Infinity:offset-half,hi=c.side==='above'?Infinity:offset+half;
    const distance=p=>(p[0]-origin[0])*normal[0]+(p[1]-origin[1])*normal[1]+(p[2]-origin[2])*normal[2];
    const contains=p=>{
        const d=distance(p),tol=Math.max(1e-9,32*Number.EPSILON*(Math.abs(d)+Math.abs(offset)));
        return Number.isFinite(d)&&d>=lo-tol&&d<=hi+tol;
    };
    const matching=new Set();
    let lower=Infinity,upper=-Infinity;
    for(const p of corners){const d=distance(p);lower=Math.min(lower,d);upper=Math.max(upper,d);}
    for(const [i,a] of frame.atoms.entries()){
        const d=distance(a.position);
        if(contains(a.position))matching.add(i);
        lower=Math.min(lower,d);upper=Math.max(upper,d);
    }
    if(!Number.isFinite(lower)||!Number.isFinite(upper))fail('limits');
    const polygons=c.guide?[lo,hi].filter(Number.isFinite).map(v=>sectionContour(corners,distance,normal,v)).filter(p=>p.length):[];
    return {normal,offset,spacing,matching,contains,polygons,range:[lower/spacing,upper/spacing],at:p=>distance(p)/spacing};
}

export function restrictLayer(layer,section){
    if(!section)return layer;
    if(!layer?.isolate)return {...section,isolate:true};
    const matching=new Set([...layer.matching].filter(i=>section.matching.has(i)));
    return {isolate:true,matching,contains:p=>layer.contains(p)&&section.contains(p)};
}
