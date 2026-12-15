import {coordinateTransform} from '../geometry-edit.mjs';
import {dot,cross,sub,norm} from './bonds.mjs';

const zero=[0,0,0];
const fail=key=>{throw Object.assign(new Error(key),{issue:key});};
const coord=(v,limit=1e10)=>Number.isFinite(v)&&Math.abs(v)<=limit;
const triple=v=>Array.isArray(v)&&v.length===3&&v.every(x=>coord(x));
export const defaultSectionStyle=()=>({line:'dash',width:1.6,color:null,opacity:.22});
export function sectionStyle(raw){
    const d=defaultSectionStyle();
    if(!raw || typeof raw!=='object')return d;
    return {
        line:['solid','dash','dot'].includes(raw.line)?raw.line:d.line,
        width:Number.isFinite(raw.width)&&raw.width>=.5&&raw.width<=8?raw.width:d.width,
        color:typeof raw.color==='string'&&/^#[0-9a-f]{6}$/i.test(raw.color)?raw.color.toLowerCase():null,
        opacity:Number.isFinite(raw.opacity)&&raw.opacity>=0&&raw.opacity<=1?raw.opacity:d.opacity
    };
}
export const defaultSection=()=>({basis:'hkl',vector:[0,0,1],side:'below',offset:.5,width:2,guide:true,enabled:false,style:defaultSectionStyle()});
export function sectionConfig(raw){
    const c={...defaultSection(),...raw},style=sectionStyle(c.style);
    if(c.basis==='axis-range'){
        const index=['x','y','z'].indexOf(c.axis);
        if(index<0)fail('normal');
        if(!coord(c.min) || !coord(c.max) || c.min>=c.max)fail('axisRange');
        return {basis:c.basis,axis:c.axis,min:c.min,max:c.max,side:'slab',
            vector:zero.map((_,i)=>+(i===index)),offset:c.min+(c.max-c.min)/2,width:c.max-c.min,
            guide:c.guide===true,enabled:c.enabled===true,style};
    }
    if(!['hkl','normal'].includes(c.basis)||!['below','above','slab'].includes(c.side)||
        !triple(c.vector)||norm(c.vector)<1e-12)fail('normal');
    if(c.basis==='hkl' && c.vector.some(x=>!Number.isInteger(x)||Math.abs(x)>9999))fail('hkl');
    if(!coord(c.offset)||!coord(c.width)||c.width<0||c.side==='slab'&&c.width===0)fail('limits');
    return {basis:c.basis,side:c.side,vector:[...c.vector],offset:c.offset,width:c.width,guide:c.guide===true,enabled:c.enabled===true,style};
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
    const c=sectionConfig(raw),miller=c.basis==='hkl',axisRange=c.basis==='axis-range';
    const origin=axisRange ? zero : frame.origin||zero;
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
    const lo=axisRange ? c.min : c.side==='below'?-Infinity:offset-half;
    const hi=axisRange ? c.max : c.side==='above'?Infinity:offset+half;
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
    // Intersect display edges in the original coordinates before camera or vacuum mapping.
    const clipEdge=axisRange ? (a,b)=>{
        const u=distance(a),v=distance(b),d=v-u;
        if(!Number.isFinite(u) || !Number.isFinite(v))return null;
        if(!d)return contains(a) ? [a,b] : null;
        const t0=(lo-u)/d,t1=(hi-u)/d;
        const from=Math.max(0,Math.min(t0,t1)),to=Math.min(1,Math.max(t0,t1));
        if(from>=to)return null;
        const point=t=>t===0?a:t===1?b:a.map((x,i)=>x+t*(b[i]-x));
        return [point(from),point(to)];
    } : undefined;
    return {normal,offset,spacing,matching,contains,polygons,style:c.style,clipEdge,range:[lower/spacing,upper/spacing],at:p=>distance(p)/spacing};
}

export function restrictLayer(layer,section){
    if(!section)return layer;
    if(!layer?.isolate)return {...section,isolate:true};
    const matching=new Set([...layer.matching].filter(i=>section.matching.has(i)));
    return {isolate:true,matching,contains:p=>layer.contains(p)&&section.contains(p)};
}
