import {coordinateTransform,crystalLayer,knownPeriodicAxes} from '../geometry-edit.mjs';
import {dot,sub} from './bonds.mjs';

export const FIXED_LAYER_COLOR='#59bfd4';
export const FIXED_LAYER_STRENGTH=.52;
const axes=['a','b','c'];

export function fullyFixed(atom) {
  const mask=atom?.movable;
  return mask?.length===3 && mask[0]===false && mask[1]===false && mask[2]===false;
}

export function fixedLayer(frame,{axis='auto',height=null}={}) {
  const periodic=knownPeriodicAxes(frame);
  if (!frame?.cell || !periodic.some(Boolean)) return {reason:'cell'};
  const automatic=periodic.filter(Boolean).length===2 ? periodic.indexOf(false) : 2;
  const index=axis==='auto' ? automatic : axes.indexOf(axis);
  if (index<0 || height!==null && !(Number.isFinite(height) && height>=0 && height<=1)) return {reason:'cell'};
  try {
    const {toFractional,toCartesian}=coordinateTransform(frame.cell,frame.origin);
    let highest=-Infinity;
    for (const atom of frame.atoms) if (fullyFixed(atom)) highest=Math.max(highest,toFractional(atom.position)[index]);
    if (highest===-Infinity) return {reason:'fixed'};
    const level=height ?? Math.min(1,Math.max(0,highest));
    const indices=axes.map((_,i)=>Number(i===index));
    const {normal,polygon}=crystalLayer({...frame,atoms:[]},{indices,level,lower:0,upper:0});
    const point=toCartesian(indices.map(v=>v*level));
    return {axis:axes[index],level,normal,polygon,distance:position=>dot(normal,sub(position,point))};
  } catch {
    return {reason:'cell'};
  }
}

// Y is positive up in the view. The raster's sphere coordinates are positive down.
export function immersionCoverage({normal,offset},x,y,z,edge) {
  const distance=offset+normal[0]*x-normal[1]*y+normal[2]*z;
  return Math.max(0,Math.min(1,.5-distance/edge));
}
