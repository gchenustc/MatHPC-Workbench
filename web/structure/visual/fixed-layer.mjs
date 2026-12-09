import {coordinateTransform,crystalLayer,knownPeriodicAxes} from '../geometry-edit.mjs';
import {add,dot,sub} from './bonds.mjs';
import {hasFixedAxis} from './elements.mjs';

export const FIXED_LAYER_COLOR='#59bfd4';
export const FIXED_LIQUID_COLOR='#28b9a7';
export const FIXED_LAYER_STRENGTH=.52;
const axes=['a','b','c'];

export function mixImmersion(channel,tint,coverage) {
  return Math.round(channel+(tint-channel)*FIXED_LAYER_STRENGTH*coverage);
}

export function fullyFixed(atom) {
  const mask=atom?.movable;
  return mask?.length===3 && mask[0]===false && mask[1]===false && mask[2]===false;
}

export function immersesAtom(atom,includePartial) {
  return includePartial ? hasFixedAxis(atom) : fullyFixed(atom);
}

export function fixedLayer(frame,{axis='auto',includePartial=false,radiusFor=()=>0}={}) {
  const periodic=knownPeriodicAxes(frame);
  if (!frame?.cell || !periodic.some(Boolean)) return {reason:'cell'};
  const automatic=periodic.filter(Boolean).length===2 ? periodic.indexOf(false) : 2;
  const index=axis==='auto' ? automatic : axes.indexOf(axis);
  if (index<0) return {reason:'cell'};
  try {
    const {toFractional,toCartesian}=coordinateTransform(frame.cell,frame.origin);
    const indices=axes.map((_,i)=>Number(i===index));
    const {normal,polygon:base,spacing}=crystalLayer({...frame,atoms:[]},{indices,level:0,lower:0,upper:0});
    let upper=-Infinity;
    for (const atom of frame.atoms) if (immersesAtom(atom,includePartial)) {
      const fraction=toFractional(atom.position)[index];
      const radius=Math.max(0,radiusFor(atom,spacing));
      upper=Math.max(upper,fraction+radius/spacing);
    }
    if (!Number.isFinite(upper)) return {reason:'fixed'};
    const level=Math.max(.04,upper+.005),rise=frame.cell[index].map(value=>value*level);
    const polygon=base.map(vertex=>add(vertex,rise));
    const point=toCartesian(indices.map(v=>v*level));
    return {axis:axes[index],level,normal,polygon,base,includePartial,distance:position=>dot(normal,sub(position,point))};
  } catch {
    return {reason:'cell'};
  }
}

// Y is positive up in the view. The raster's sphere coordinates are positive down.
export function immersionCoverage({normal,offset},x,y,z,edge) {
  const distance=offset+normal[0]*x-normal[1]*y+normal[2]*z;
  return Math.max(0,Math.min(1,.5-distance/edge));
}
