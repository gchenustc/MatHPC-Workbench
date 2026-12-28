import {paintNotes,noteTargets} from './illustration.mjs';
import {atomNumberLookup,paintAtomNumbers} from './atom-numbers.mjs';
import {add, sub, norm, dot} from './bonds.mjs';
import {elementStyle, displayRadius, hasFixedAxis, FIXED_OUTLINE_COLOR} from './elements.mjs';
import {encodeTiff} from './image-export.mjs';
import {bondCenterDepth,bondDashVisible,bondTilt,mayRenderDepth} from './surface-depth.mjs';
import {createSurfaceLighting,defaultSurface,lamps,paintSwatch} from './materials.mjs';
import {createSurfaceRenderer} from './surface-renderer.mjs';
import {splitCellWires,paintCellWires} from './cell-depth.mjs';
import {createVectorContext} from './vector-context.mjs';
import {depthBlurFraction} from './lens.mjs';
export {depthBlurFraction} from './lens.mjs';
import {FIXED_LAYER_COLOR,FIXED_LAYER_STRENGTH,FIXED_LIQUID_COLOR,immersesAtom,immersionCoverage,mixImmersion} from './fixed-layer.mjs';
import {observeCanvasResize} from '../canvas-resize.mjs';

import {fitCamera,VIEW_SCALE} from './fit-camera.mjs';

const AXES = ['X', 'Y', 'Z'];
const CELL_AXES = ['a', 'b', 'c'];
export function imageCaptureGeometry(w,h,scale,dimensions) {
  const width=dimensions?.width ?? Math.round(w*scale);
  const height=dimensions?.height ?? Math.round(h*scale);
  const valid=Boolean(w && h && (dimensions || [1,2,3].includes(scale)) && [width,height].every(n=>
    Number.isSafeInteger(n) && n>0 && n<=8192) && width*height<=16e6);
  const ratio=valid && dimensions ? width/height : w/h;
  const cropWidth=valid ? Math.min(w,h*ratio) : w;
  const cropHeight=valid ? Math.min(h,w/ratio) : h;
  const crop={x:(w-cropWidth)/2,y:(h-cropHeight)/2,width:cropWidth,height:cropHeight};
  return {w,h,width,height,crop,valid};
}
const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const compose = (a,b) => a.map(row=>IDENTITY.map((_,i)=>row[0]*b[0][i]+row[1]*b[1][i]+row[2]*b[2][i]));
function rotation([x,y,z],angle) {
  const c=Math.cos(angle),s=Math.sin(angle),t=1-c;
  return [[c+x*x*t,x*y*t-z*s,x*z*t+y*s],[y*x*t+z*s,c+y*y*t,y*z*t-x*s],[z*x*t-y*s,z*y*t+x*s,c+z*z*t]];
}
const fromAngles=(yaw,pitch)=>compose(rotation(IDENTITY[0],pitch),rotation(IDENTITY[1],yaw));
const initialOrientation=()=>fromAngles(-.47,.31);
function validOrientation(rows) {
  return Array.isArray(rows) && rows.length===3 && rows.every(row=>Array.isArray(row) && row.length===3 && row.every(Number.isFinite)) &&
    rows.every((row,i)=>rows.every((other,j)=>Math.abs(dot(row,other)-Number(i===j))<1e-5));
}
const AXIS_COLORS = ['#fda4af', '#86efac', '#93c5fd'];
const DARK_AXIS_COLORS = ['#b91c30', '#16653b', '#2457ac'];
export const PRIMARY_IMAGE = {shift:[0, 0, 0], delta:[0, 0, 0]};
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const FOCUS_BANDS = 8;
const MAX_DEFOCUS = 16;

function shade(color, amount) {
  const target = amount < 0 ? 0 : 255, strength = Math.abs(amount);
  const channels = [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
  return `rgb(${channels.map(v => Math.round(v+(target-v)*strength)).join(',')})`;
}

function cellCorners(frame) {
  const cell=frame?.cell ?? frame?.referenceCell;
  if (!cell) return [];
  return Array.from({length:8}, (_, mask) => cell.reduce((point, row, i) => (
    mask & (1 << i) ? point.map((n, j) => n + row[j]) : point
  ), frame.origin || [0, 0, 0]));
}

export function imageAtomShown(index,image,{outside,mirrorSample,requiredMirrorAtoms}) {
  if (!image) return false;
  const boundary=image.boundaryAtoms;
  const retainedOnly=image.retainedOnly || Boolean(boundary && !boundary.has(index));
  if (retainedOnly && !outside || outside?.atom(index,image.shift,retainedOnly)===false) return false;
  return image===PRIMARY_IMAGE || Boolean(boundary) || !mirrorSample || mirrorSample.has(index) || Boolean(requiredMirrorAtoms?.has(index));
}

export function bondImagePlacement(frame,bond,image,scene,imageAt) {
  const {visible,hiddenBonds,outside,layer,repeatImageBonds,allowImplicitEndpoints=true}=scene;
  const primary=image===PRIMARY_IMAGE;
  const sparse=Boolean(image.bondCandidates);
  if (visible && (!visible.has(bond.i) || !visible.has(bond.j))) return null;
  if (primary && hiddenBonds?.has(bond)) return null;
  if (sparse && !image.bondCandidates.has(bond) || !primary && !sparse && repeatImageBonds===false) return null;
  if (!imageAtomShown(bond.i,image,scene)) return null;
  const targetShift=add(image.shift,bond.shift), wrapped=bond.shift.some(Boolean);
  const targetShown=imageAtomShown(bond.j,imageAt(targetShift),scene);
  if (!targetShown && (!allowImplicitEndpoints || outside?.atom(bond.j,targetShift)===false ||
      !primary && !outside?.keptBond(bond,image.shift))) return null;
  if (outside?.bond(bond,image.shift,image.retainedOnly,targetShown)===false) return null;
  const start=add(frame.atoms[bond.i].position,image.delta);
  const finish=wrapped ? add(start,bond.delta) : add(frame.atoms[bond.j].position,image.delta);
  if (layer?.isolate) {
    const fromLayer=primary ? layer.matching.has(bond.i) : layer.contains(start);
    const toLayer=primary && !wrapped ? layer.matching.has(bond.j) : layer.contains(finish);
    if (!fromLayer || !toLayer) return null;
  }
  const implicitEndpoint=wrapped && !targetShown;
  return {start,finish,targetShift,targetShown,implicitEndpoint};
}

export function mountViewport(canvas, {onPlace,onPick,onBondPick,onImagePick,onPathPick,onBoxPick,onBoxRect,onBlockedPick,onUnavailable,onCamera,onCameraChange}) {
  const win = canvas.ownerDocument.defaultView;
  let ctx;
  try { ctx = canvas.getContext('2d'); } catch { /* Keep the form controls usable without a canvas context. */ }
  let frame, corners = [], selected = -1, marks = [], showCell = true, panMode = false, boxMode = false, options = {};
  let stopped = false, raf = null, center = [0, 0, 0], extent = 1, hits = [], bondHits = [], pathHits = [], drag = null;
  let orientation=initialOrientation(),zoom=1,panX=0,panY=0;
  const sprites = new Map();
  const renderSurfaces=createSurfaceRenderer(canvas.ownerDocument);
  let surfaceKey,depthCanvas,depthContext,depthHits=false;
  let guideCanvas,wetSprite,wetMask;
  const schedule = () => { if (!stopped && ctx && raf === null) raf = win.requestAnimationFrame(draw); };
  const camera = () => ({orientation:orientation.map(row=>[...row]),zoom,panX,panY,extent,center:[...center]});
  const setCamera = view => {
    if (!view || ![view.zoom,view.panX,view.panY,view.extent].every(Number.isFinite) ||
        !Array.isArray(view.center) || view.center.length !== 3 || !view.center.every(Number.isFinite) ||
        view.extent <= 0 || view.zoom < .05 || view.zoom > 100) return;
    if (validOrientation(view.orientation)) orientation=view.orientation.map(row=>[...row]);
    else if ([view.yaw,view.pitch].every(Number.isFinite)) orientation=fromAngles(view.yaw,view.pitch);
    else return;
    ({zoom,panX,panY,extent,center} = {...view,center:[...view.center]});
    schedule();
  };
  const inLayer = (index, position, ghost,layer=options.layer) => ghost ? layer.contains(position) : layer.matching.has(index);
  function* atomIndices(image,scene=options,source=frame) {
    const ghost=image!==PRIMARY_IMAGE, boundary=image.boundaryAtoms;
    if (boundary) {
      for (const i of boundary) if (!scene.visible || scene.visible.has(i)) yield i;
      for (const i of scene.requiredMirrorAtoms || []) if (!boundary.has(i) && (!scene.visible || scene.visible.has(i))) yield i;
      return;
    }
    const indices = (ghost && scene.mirrorSample) || scene.visible;
    if (indices) {
      yield* indices;
      if (ghost && scene.mirrorSample) for (const i of scene.requiredMirrorAtoms || [])
        if (!indices.has(i) && (!scene.visible || scene.visible.has(i))) yield i;
    }
    else for (let i = 0; i < (source?.atoms.length ?? 0); i++) yield i;
  }
  function visitFit(points,accept){
    const vacuum=options.vacuumCompression;
    const include=vacuum ? (point,atom,sampled)=>accept(vacuum.mapPoint(point),atom,sampled) : accept;
    function includeCell(vertices) {
      const clip=options.sectionClip;
      if(!clip)for(const point of vertices)include(point);
      if(!vacuum && !clip)return;
      // On an oblique cell, a break can project farther than both ends of
      // the compressed edge. Fit the same mapped vertices used by paint().
      for(let i=0;i<8;i++)for(const bit of [1,2,4])if(!(i&bit)&&vertices[i|bit]){
        const edge=clip ? clip(vertices[i],vertices[i|bit]) : [vertices[i],vertices[i|bit]];
        if(!edge)continue;
        if(clip)for(const point of edge)include(point);
        if(vacuum){
          const parts=vacuum.splitEdge(...edge);
          for(let j=1;j<parts.length;j++)accept(parts[j].a);
        }
      }
    }
    if(points){
      // Explicit local framing (e.g. a coordination shell) excludes the rest of the cell.
      const shell=options.coordination,atoms=new Map();
      if(shell){
        const central=frame.atoms[shell.center??selected];
        if(central)atoms.set(central.position,central);
        for(const neighbor of shell.neighbors)atoms.set(neighbor.position,frame.atoms[neighbor.index]);
      }
      for(const p of points)include(p,atoms.get(p));
      return;
    }
    const {images=[],showPrimary=true,cellGrid:grid}=options;
    const displayed=showPrimary?[PRIMARY_IMAGE,...images]:images;
    const fitOpacity=(atom,i,exterior)=>options.atomOpacityFor?.(atom,i)??
      (exterior&&(options.mirrorStyle??'dash')==='dash'?1:options.lighting?.atomOpacity??1);
    let transparentAtoms=false;
    for(const image of displayed){
      const ghost=image!==PRIMARY_IMAGE;
      for(const i of atomIndices(image)){
        if(!imageAtomShown(i,image,options))continue;
        const atom=frame.atoms[i],point=ghost?add(atom.position,image.delta):atom.position;
        if(options.layer?.isolate&&!inLayer(i,point,ghost))continue;
        const exterior=ghost||options.isOutsideAtom?.(i,image.shift);
        if(fitOpacity(atom,i,exterior)>0)include(point,atom,ghost&&!!options.mirrorSample&&!image.boundaryAtoms);
        else transparentAtoms=true;
      }
      if(showCell&&(!ghost?!grid:!options.primaryCellOnly&&(!grid||options.physicalGrid)&&!image.retainedOnly&&!image.boundaryAtoms))
        includeCell(ghost ? corners.map(point=>add(point,image.delta)) : corners);
    }
    if(showCell&&grid&&corners.length){
      includeCell(Array.from({length:8},(_,mask)=>grid.cell.reduce((point,axis,i)=>
        add(point,axis.map(c=>c*grid.bounds[i][(mask>>i)&1])),grid.origin??[0,0,0])));
    }
    // Visible bonds still span the centers of transparent atoms. Use the same
    // placement as paint() for hidden, repeated and implicit periodic endpoints.
    if((options.renderMode??'ball-stick')==='ball-stick'&&options.bonds?.length&&(transparentAtoms||options.allowImplicitEndpoints!==false)){
      const imagesByShift=new Map(displayed.map(image=>[image.shift.join(','),image]));
      const imageAt=shift=>imagesByShift.get(shift.join(','));
      for(const image of displayed)for(const bond of image.bondCandidates??(image===PRIMARY_IMAGE||options.repeatImageBonds!==false?options.bonds:[])){
        if(!transparentAtoms&&!bond.shift.some(Boolean))continue;
        if((options.bondOpacityFor?.(bond)??options.bondStyle?.opacity??1)<=0)continue;
        const placement=bondImagePlacement(frame,bond,image,options,imageAt);
        if(!placement)continue;
        if(transparentAtoms)include(placement.start);
        if(placement.implicitEndpoint){
          const atom=frame.atoms[bond.j];
          include(placement.finish,fitOpacity(atom,bond.j,true)>0?atom:undefined);
        }else if(transparentAtoms)include(placement.finish);
      }
    }
    for(const polygon of [options.plane,...(options.sectionGuides||[])])for(const point of polygon??[])include(point);
    for(const face of options.fieldFaces??[])for(const point of face.points)include(point);
    for(const line of options.vectors??[]){include(line.from);include(line.to);}
    for(const line of options.analysisLines??[]){include(line.from);include(line.to);}
    for(const mark of options.analysisPoints??[])include(mark.position,frame.atoms[mark.anchor]);
    for(const track of options.paths?.tracks??[])
      for(let i=0;i<track.points.length;i+=3)include(track.points.subarray(i,i+3));
    const shell=options.coordination;
    if(shell){
      const vertices=new Set([...shell.faces.flat(),...shell.edges.flat(),shell.picked]);
      for(const i of vertices){
        const neighbor=shell.neighbors[i];
        if(neighbor)include(neighbor.position,frame.atoms[neighbor.index]);
      }
    }
  }
  const fitBounds = points => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    let hasPoints = false;
    visitFit(points,point=>{
      if (!point.every(Number.isFinite)) return;
      hasPoints = true;
      point.forEach((n, i) => { lo[i] = Math.min(lo[i], n); hi[i] = Math.max(hi[i], n); });
    });
    const center = hasPoints ? lo.map((n, i) => n / 2 + hi[i] / 2) : [0, 0, 0];
    const radius = hasPoints ? Math.hypot(...sub(hi, center)) || 1 : 1;
    return {center,extent:Number.isFinite(radius) ? radius : Math.max(...hi.map(Math.abs), ...lo.map(Math.abs), 1)};
  };
  let lastFit;
  function frameToCanvas(points,w,h){
    ({center,extent}=fitBounds(points));
    let result;
    for(let attempt=0;attempt<12;attempt++){
      result=fitCamera(w,h,orientation,{center,extent},options,include=>visitFit(points,include));
      // Degenerate tiny cells can hit the camera's lower zoom limit before fitting.
      if(result.fits!==false||!options.angstrom||attempt===11||!Number.isFinite(extent*2))break;
      extent*=2;
    }
    ({zoom,panX,panY}=result);
    lastFit={points,w,h,center,orientation,zoom,panX,panY};
  }
  const fit = points => {
    frameToCanvas(points,canvas.clientWidth,canvas.clientHeight);
    schedule();
  };
  const viewportSize=()=>Math.max(1,Math.min(canvas.clientWidth,canvas.clientHeight));
  function captureRelativeView() {
    const bounds=fitBounds(), size=viewportSize();
    return {orientation:orientation.map(row=>[...row]),zoom,extent:extent/bounds.extent,
      center:center.map((value,i)=>(value-bounds.center[i])/bounds.extent),pan:[panX/size,panY/size]};
  }
  function applyRelativeView(view) {
    if (!validOrientation(view?.orientation) || !Array.isArray(view.pan) || view.pan.length!==2 ||
        !Array.isArray(view.center) || view.center.length!==3) return false;
    const bounds=fitBounds(), size=viewportSize();
    const previous=camera();
    setCamera({orientation:view.orientation,zoom:view.zoom,extent:bounds.extent*view.extent,
      center:view.center.map((value,i)=>bounds.center[i]+value*bounds.extent),panX:view.pan[0]*size,panY:view.pan[1]*size});
    return JSON.stringify(previous)!==JSON.stringify(camera());
  }
  function draw() {
    raf = null;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) { hits = []; bondHits = []; pathHits = []; return; }
    // Resize only a still-fitted view. The first manual pan, rotation, zoom or restored
    // camera cancels this behavior; repainting a trajectory does not chase its atoms.
    if(lastFit&&(lastFit.w!==w||lastFit.h!==h)){
      if(lastFit.center===center&&lastFit.orientation===orientation&&lastFit.zoom===zoom&&lastFit.panX===panX&&lastFit.panY===panY)
        frameToCanvas(lastFit.points,w,h);
      else lastFit=undefined;
    }
    const dpr = Math.min(win.devicePixelRatio || 1, 2, Math.sqrt(6e6 / (w * h)));
    const width = Math.max(1, Math.round(w * dpr)), height = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.setTransform(width / w, 0, 0, height / h, 0, 0);
    paint(ctx, w, h, false, true);
  }
  const snapshot=()=>({frame,corners,selected,marks,showCell,options,...camera()});
  let numberCache;
  function paint(ctx,w,h,transparent,live,scene=snapshot(),crop={x:0,y:0,width:w,height:h}) {
    const {frame,corners,selected,marks,showCell,options,orientation,zoom,panX,panY,center,extent}=scene;
    ctx.clearRect(0, 0, w, h);
    const {background, styles, size = 1, bondLabels} = options;
    const channels = background && /^#[a-f0-9]{6}$/i.test(background)
      ? [1,3,5].map(i => parseInt(background.slice(i, i+2), 16)) : null;
    const light = channels && (channels[0]*.213 + channels[1]*.715 + channels[2]*.072) > 155;
    if (!transparent) {
      if (channels) ctx.fillStyle = background;
      else {
        const gradient = ctx.createRadialGradient(w*.5,h*.42,0,w*.5,h*.42,Math.max(w,h)*.65);
        gradient.addColorStop(0, '#1f3045'); gradient.addColorStop(1, '#0c1522');
        ctx.fillStyle = gradient;
      }
      ctx.fillRect(0, 0, w, h);
    }

    const rotate = ([x,y,z]) => orientation.map(([a,b,c])=>a*x+b*y+c*z);
    const scale = Math.min(w, h) * VIEW_SCALE * zoom;
    // Coordinates used for matching, measurement and export remain untouched.
    // All pick/depth geometry is derived from the same display transform.
    const vacuum=options.vacuumCompression;
    const projectDisplay = point => {
      const [x, y, z] = rotate(point.map((n, i) => (n - center[i]) / extent));
      const depth = options.projection === 'orthographic' ? 1 : 1 / (1 - clamp(z / 4, -0.7, 0.7));
      return {x:w / 2 + panX + scale * x * depth, y:h / 2 + panY - scale * y * depth, z, depth};
    };
    const project=vacuum ? point=>projectDisplay(vacuum.mapPoint(point)) : projectDisplay;
    const line = (a, b) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
    const {images = [], repeatImageBonds = true, mirrorSample, cellStyle = {}} = options;
    const wires=[],mirrorLabels=[];
    function addWire(a,b,color,dash,r,opacity) {
      if(!(opacity>0 && r>0) || ![a.x,a.y,a.z,b.x,b.y,b.z].every(Number.isFinite)) return;
      const pad=r+1;
      if(Math.max(a.x,b.x)<-pad || Math.min(a.x,b.x)>w+pad ||
         Math.max(a.y,b.y)<-pad || Math.min(a.y,b.y)>h+pad) return;
      wires.push({kind:'wire',a,b,r,color,dash,opacity});
    }
    function collectCells() {
      if (!showCell || !corners.length) return;
      const r=(cellStyle.width ?? 1)/2,opacity=cellStyle.opacity ?? 1;
      const dashes={solid:null,dash:[4,4],dot:[1,5]};
      const primary=[0,1,2].map(axis=>{
        const known=Boolean(frame.cell) && frame.pbcKnown?.[axis]!==false,periodic=known && frame.pbc?.[axis]===true;
        const color=cellStyle.color || (light ? (periodic ? '#426181' : '#657084') : periodic ? '#79a8c7' : '#7e8c9e');
        const dash=Object.hasOwn(dashes,cellStyle.line)?dashes[cellStyle.line]:periodic?null:known?[4,4]:[1,5];
        return {color,dash};
      });
      const mirror={color:cellStyle.mirrorColor || '#657990',
        dash:Object.hasOwn(dashes,cellStyle.mirrorLine)?dashes[cellStyle.mirrorLine]:[2,4]};
      const clip=options.sectionClip;
      const worldEdges=Boolean(vacuum||clip);
      const edge=(a,b,style)=>{
        if(clip){const part=clip(a,b);if(!part)return;[a,b]=part;}
        if (!vacuum) return addWire(clip?project(a):a,clip?project(b):b,style.color,style.dash,r,opacity);
        // splitEdge returns display-space endpoints: applying mapPoint here
        // again would shrink the gap twice. Keep the material portion solid
        // even when a non-periodic axis would normally be drawn dashed.
        const parts=vacuum.splitEdge(a,b);
        const normalDash=parts.some(part=>part.dashed) ? null : style.dash;
        for(const part of parts)
          addWire(projectDisplay(part.a),projectDisplay(part.b),style.color,part.dashed?[6,4]:normalDash,r,opacity);
      };
      const wirePoint=worldEdges ? point=>point : project;
      const grid=options.cellGrid;
      if (grid) {
        const {cell,origin=[0,0,0],bounds}=grid;
        const position=point=>wirePoint(cell.reduce((value,axis,i)=>add(value,axis.map(n=>n*point[i])),origin));
        const divisions=cellStyle.divisions!==false;
        const latticeValues=bounds.map(([lo,hi])=>divisions ? Array.from({length:hi-lo+1},(_,i)=>lo+i) : [lo,hi]);
        const containsPrimary=bounds.every(([lo,hi])=>lo<=0 && hi>=1);
        for (const axis of [0,1,2]) {
          const u=(axis+1)%3,v=(axis+2)%3;
          const [lo,hi]=bounds[axis];
          const intervals=divisions ? latticeValues[axis].slice(0,-1).map(n=>[n,n+1]) : [[lo,hi]];
          for (const i of latticeValues[u]) for (const j of latticeValues[v]) for (const [start,end] of intervals) {
            const from=[],to=[];
            from[axis]=start;to[axis]=end;from[u]=to[u]=i;from[v]=to[v]=j;
            const main=!divisions || containsPrimary && start===0 && (i===0 || i===1) && (j===0 || j===1);
            edge(position(from),position(to),main?primary[axis]:mirror);
          }
        }
      } else if (options.showPrimary!==false) {
        const projected=corners.map(wirePoint);
        for (let i=0;i<8;i++) for (let axis=0;axis<3;axis++) {
          const bit=1<<axis;
          if (i&bit) continue;
          edge(projected[i],projected[i|bit],primary[axis]);
        }
      }

      for (const {delta,shift,retainedOnly,boundaryAtoms} of options.primaryCellOnly || grid && !options.physicalGrid ? [] : images) {
        if (retainedOnly || boundaryAtoms) continue;
        const shifted = corners.map(point => wirePoint(add(point, delta)));
        for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) {
          if (!(i & bit)) edge(shifted[i], shifted[i | bit],mirror);
        }
        if(!clip || options.layer?.contains?.(shifted[0]))mirrorLabels.push({shift,p:worldEdges?project(shifted[0]):shifted[0]});
      }
    }
    function drawMirrorLabels() {
      if(!mirrorLabels.length) return;
      ctx.save();ctx.globalAlpha=cellStyle.opacity ?? 1;
      ctx.fillStyle=light ? '#43536a' : '#b6c4d2';ctx.font='11px system-ui';
      for(const {shift,p} of mirrorLabels) ctx.fillText(`[${shift.join(', ')}]`,p.x+3,p.y-3);
      ctx.restore();
    }
    collectCells();
    if (!mirrorSample) drawMirrorLabels();

    const atoms=frame?.atoms || [],objects=[],surfaces=[];
    const numbered=options.atomNumbers ? [] : null;
    if (!numbered) numberCache=undefined;
    else if (numberCache?.atoms!==atoms || numberCache.style!==options.atomNumbers)
      numberCache={atoms,style:options.atomNumbers,lookup:atomNumberLookup(atoms,options.atomNumbers)};
    // A single scale bar cannot describe a piecewise-compressed image.
    const notes=vacuum ? (options.notes||[]).filter(item=>item.kind!=='scale') : options.notes||[];
    const pending=live?options.pendingNotes||[]:[];
    const targets=notes.length||pending.length?noteTargets(notes,pending,atoms):null;
    let useDepth=false, compositedBase=false;
    const addFace=(points,color,opacity)=>{
      for (let i=1;i<points.length-1;i++) surfaces.push({kind:'face',points:[points[0],points[i],points[i+1]],color,opacity});
    };
    const {renderMode = 'ball-stick', overlays = true, visible, bonds = [], selectedBond, coordination, layer} = options;
    const {color:fixedColor=FIXED_OUTLINE_COLOR,width:fixedWidth=1.5}=options.fixedRing ?? {};
    const fixedLayer=options.fixedLayer, untouchedDisks=[];
    const waterNormal=fixedLayer && rotate(fixedLayer.normal);
    const {material=defaultSurface.material,direction='left',intensity=defaultSurface.intensity,ambient=.31,shadows=false,atomOpacity=1,
      renderStyle='studio',highlights=1,rim=defaultSurface.rim,contact=defaultSurface.contact,
      depthBlur:blurAmount=0,depthSlope=1,depthClear=.08}=options.lighting ?? {};
    const depthBlur=depthSlope>0 ? blurAmount : 0;
    const lamp = lamps[direction] ?? lamps.left;
    const physicalScale = options.angstrom ? scale / extent : 15 * Math.sqrt(zoom);
    const lighting = {lamp,intensity,ambient,renderStyle,highlights,rim,scale,contact:material==='flat' ? 0 : contact,
      centerX:w/2+panX,centerY:h/2+panY,contactRadius:clamp(.18*physicalScale,3,18)};
    const {cssOf} = createSurfaceLighting(lighting);
    const appearanceKey = [material,direction,intensity,ambient,renderStyle,highlights,rim].join('|');
    if (surfaceKey !== appearanceKey) {sprites.clear(); surfaceKey = appearanceKey;}
    const bondStyle = options.bondStyle ?? {};
    const bondOpacity = bondStyle.opacity ?? 1, bondMaterial = bondStyle.material ?? 'cylinder';
    const showBonds = renderMode === 'ball-stick' && (bondOpacity > 0 || options.bondOpacityFor) && bonds.length > 0;
    const atomColor = (atom,index) => options.atomColor?.(atom,index) || styles?.get(atom.element)?.color || elementStyle(atom.element).color;
    const radius = (p, atom) => clamp(Math.max(2.6, displayRadius(atom.element,renderMode,options.radiusProfile) * physicalScale * p.depth)
      * size * (styles?.get(atom.element)?.size ?? 1) * (options.atomScale?.(atom) ?? 1), 1, 150);
    const atomVisible = i => !visible || visible.has(i);
    const mirrorStyle=options.mirrorStyle ?? 'dash';
    function styleOutside(p,external,override) {
      p.surfaceRing=external && mirrorStyle==='dash';
      p.opacity=(override ?? (p.surfaceRing ? 1 : atomOpacity)) *
        (p.surfaceRing ? (p.sampled ? .58 : .85) : external && mirrorStyle==='translucent' ? .42 : 1);
    }
    if (live) { hits = []; bondHits = []; pathHits = []; }
    const labels = [];
    const displayed = options.showPrimary===false ? images : [PRIMARY_IMAGE,...images];
    const depthTiles = new Map(), tileSize = 64;
    const previewMarkers=[];
    function addFixedOutline(p,atom,ghost) {
      if (!overlays || !hasFixedAxis(atom)) return;
      const picked=p.outsidePicked || options.isAtomSelected?.(p.index,p.shift) || !ghost && p.index===selected;
      p.fixedRadius=p.r+(picked ? 5 : 1)+Math.max(1,fixedWidth/2);
      surfaces.push({kind:'ring',p,r:p.fixedRadius,color:fixedColor,width:fixedWidth,opacity:1,solid:true});
    }
    function applyImmersion(p,atom) {
      if (!fixedLayer) return;
      if (!immersesAtom(atom,fixedLayer.includePartial)) {
        if (!p.surfaceRing) untouchedDisks.push(p);
        return;
      }
      // Virtual occurrences use the height within their own translated cell.
      const offset=fixedLayer.distance(atom.position)/(p.depthRadius*extent);
      if (offset>=1.01) return;
      p.immersion={normal:waterNormal,offset,color:fixedLayer.atomTint ?? FIXED_LAYER_COLOR};
      if (p.surfaceRing) {
        p.ghostOutline=p.opacity;
        p.surfaceRing=false;
        p.opacity*=.55;
      }
    }
    function addAtomBody(p,color) {
      surfaces.push({kind:p.surfaceRing ? 'ring' : 'atom',p,r:p.r,dz:p.depthRadius,color,material,opacity:p.opacity,immersion:p.immersion});
      if (p.ghostOutline)
        surfaces.push({kind:'ring',p,r:p.r+.45,color,opacity:p.ghostOutline});
    }
    let nearZ=-Infinity,farZ=Infinity;
    const includeFocusDepth=z=>{nearZ=Math.max(nearZ,z);farZ=Math.min(farZ,z);};
    function visitTiles(left,top,right,bottom,visit) {
      const lastY = Math.min(Math.floor(h/tileSize),Math.floor(bottom/tileSize));
      const lastX = Math.min(Math.floor(w/tileSize),Math.floor(right/tileSize));
      for (let y=Math.max(0,Math.floor(top/tileSize));y<=lastY;y++) {
        for (let x=Math.max(0,Math.floor(left/tileSize));x<=lastX;x++) visit(`${x},${y}`);
      }
    }
    const ghostRadius = (p,atom,sampled) => sampled ? Math.min(radius(p,atom),clamp(.7*Math.sqrt(zoom),.7,2)) : radius(p,atom);
    for (const image of displayed) for (const i of atomIndices(image,options,frame)) {
      const ghost=image!==PRIMARY_IMAGE;
      if (!imageAtomShown(i,image,options)) continue;
      const point=ghost ? add(atoms[i].position, image.delta) : atoms[i].position;
      const matched = layer && inLayer(i, point, ghost,layer);
      if (layer?.isolate && !matched) continue;
      const p = project(point);
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      p.r=radius(p,atoms[i]);p.index=i;p.shift=ghost && image.shift.some(Boolean) ? image.shift : undefined;
      p.outsidePicked=options.outside?.focusAtom(i,image.shift);
      p.sampled = Boolean(ghost && mirrorSample && !image.boundaryAtoms);
      if (p.sampled) p.r = ghostRadius(p,atoms[i],true);
      if (p.x < -p.r - 12 || p.x > w + p.r + 12 || p.y < -p.r - 12 || p.y > h + p.r + 12) continue;
      const atom = atoms[i];
      const override=options.atomOpacityFor?.(atom,i);
      styleOutside(p,ghost || options.isOutsideAtom?.(i,image.shift),override);
      if (!ghost && options.previewSites?.has(i)) previewMarkers.push(p);
      if (p.opacity<=0) continue;
      targets?.register?.(p,point);
      p.depthRadius=p.r/(scale*p.depth);
      applyImmersion(p,atom);
      if (showBonds || numbered) visitTiles(p.x-p.r,p.y-p.r,p.x+p.r,p.y+p.r,key => {
        const tile=depthTiles.get(key);
        if (tile) tile.push(p);else depthTiles.set(key,[p]);
      });
      const color=atomColor(atom,i);
      if (!ghost && shadows && p.r>=2.6) surfaces.push({kind:'atom',p:{x:p.x-lamp[0]*p.r*.85,y:p.y-lamp[1]*p.r*.85+p.r*.23,
        z:p.z-p.depthRadius},r:p.r*1.09,dz:0,color:'#050b13',material:'flat',opacity:.17*p.opacity,focusZ:p.z});
      addAtomBody(p,color);
      addFixedOutline(p,atom,ghost);
      if (depthBlur>0 && !ghost) includeFocusDepth(p.z);
      objects.push({z:p.z,sphere:p.surfaceRing ? undefined : p,opaque:!ghost,paintBase:target=>paintAtomSurface(target,p,atom,ghost),draw:order=>{
        paintAtom(p, atom, ghost);
        if (numbered && atomVisible(i)) numbered.push(p);
        if (matched && !layer.isolate) {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 8, 0, 2 * Math.PI);
          ctx.strokeStyle = '#c9bfff'; ctx.lineWidth = 1.5; ctx.stroke();
        }
        if (live) hits.push({...p,order});
      }});
    }
    const imageKeys=new Map(displayed.map(image=>[image.shift.join(','),image]));
    const imageAt=shift=>imageKeys.get(shift.join(','));
    const drawnEndpoints=new Set();
    const orderKey=(i,j,shift)=>i<=j ? i+':'+j+':'+shift.join(',') : j+':'+i+':'+shift.map(n=>-n).join(',');
    const orderStyles=new Map(),styledOrders=new Set();
    for (const item of options.analysisLines ?? []) {
      if (item.indices) orderStyles.set(orderKey(item.indices[0],item.indices[1],item.shift),item);
    }
    if (showBonds) for (const image of displayed) for (const bond of
      image.bondCandidates ?? (image===PRIMARY_IMAGE || repeatImageBonds ? bonds : [])) {
      const override=options.bondOpacityFor?.(bond);
      const baseOpacity=override ?? bondOpacity;
      if (baseOpacity<=0) continue;
      const placement=bondImagePlacement(frame,bond,image,options,imageAt);
      if (!placement) continue;
      const {start,finish,targetShift,targetShown,implicitEndpoint}=placement;
      const a=atoms[bond.i],b=atoms[bond.j];
      const first = project(start), second = project(finish);
      if (![first.x, first.y, second.x, second.y].every(Number.isFinite)) continue;
      if ((first.x < -20 && second.x < -20) || (first.x > w + 20 && second.x > w + 20) ||
        (first.y < -20 && second.y < -20) || (first.y > h + 20 && second.y > h + 20)) continue;
      const dx = second.x-first.x, dy = second.y-first.y, length = Math.hypot(dx,dy), dz = second.z-first.z;
      const targetRadius=ghostRadius(second,b,Boolean(targetShown && mirrorSample && targetShift.some(Boolean) && !imageAt(targetShift)?.boundaryAtoms));
      if (implicitEndpoint) {
        const key=bond.j+':'+targetShift.join(',');
        if (!drawnEndpoints.has(key)) {
          drawnEndpoints.add(key);
          const point={...second,r:targetRadius,index:bond.j,shift:targetShift,
            outsidePicked:options.outside?.focusAtom(bond.j,targetShift)};
          styleOutside(point,true,options.atomOpacityFor?.(b,bond.j));
          point.depthRadius=point.r/(scale*point.depth);
          if (point.opacity>0) {
            targets?.register?.(point,finish);
            applyImmersion(point,b);
            addAtomBody(point,atomColor(b,bond.j));
            addFixedOutline(point,b,true);
            objects.push({z:point.z,sphere:point.surfaceRing ? undefined : point,paintBase:target=>paintAtomSurface(target,point,b,true),draw:order=>{
              paintAtom(point,b,true);
              if (live) hits.push({...point,order});
            }});
          }
        }
      }
      if (!(length > 0 && Number.isFinite(length))) continue;
      const lo = ghostRadius(first,a,Boolean(mirrorSample && image!==PRIMARY_IMAGE && !image.boundaryAtoms))/length;
      const hi = 1-targetRadius/length;
      if (lo >= hi) continue;
      // Interpolate along the perspective projection, including bond depth.
      const fractionAt=t=>t*first.depth/((1-t)*second.depth+t*first.depth);
      const at = t => {
        const u = fractionAt(t);
        return {x:first.x+dx*t,y:first.y+dy*t,z:first.z+dz*u,depth:first.depth+(second.depth-first.depth)*u};
      };
      const midpoint = at((lo+hi)/2);
      if (depthBlur>0 && image===PRIMARY_IMAGE) {includeFocusDepth(at(lo).z);includeFocusDepth(at(hi).z);}
      const orderStyle=image===PRIMARY_IMAGE && orderStyles.size ? orderStyles.get(orderKey(bond.i,bond.j,bond.shift)) : undefined;
      if (orderStyle) styledOrders.add(orderStyle);
      const width = orderStyle?.width ?? clamp(clamp(0.14 * physicalScale * (first.depth + second.depth) / 2, 2, 13) * (bondStyle.width ?? 1),.5,40);
      const active=options.isBondSelected?.(bond,image.shift) ||
        selectedBond===bond && image.shift.every((n,i)=>n===(options.selectedBondImage?.[i] ?? 0));
      if (bondLabels && image === PRIMARY_IMAGE && !active && labels.length < 100) labels.push({bond, midpoint});
      const cuts = new Set([lo,hi]);
      if (lo<.5 && hi>.5) cuts.add(.5);
      const bondRadius=(width/2)/(scale*midpoint.depth), worldRadius=bondRadius*extent;
      const tilt=bondTilt(first,second,scale);
      // Extend the depth-tested cylinder under the sphere. An endpoint cut
      // exactly at its silhouette leaves two square gaps on thicker bonds.
      const joint=(radius,nearer)=>{
        const tube=Math.min(.8*radius,width/2);
        const chord=Math.sqrt(radius*radius-tube*tube);
        const inset=nearer ? chord : chord*tilt.cosine-tube*Math.abs(tilt.sine);
        return Math.max(.12*radius,inset-.5)/length;
      };
      const solid=baseOpacity===1 && image===PRIMARY_IMAGE && bondMaterial!=='dash';
      const atomSolid=(atom,index)=>(options.atomOpacityFor?.(atom,index) ?? atomOpacity)===1 &&
        !options.isOutsideAtom?.(index,PRIMARY_IMAGE.shift);
      const begin=solid && atomSolid(a,bond.i) ? joint(lo*length,dz<=0) : lo;
      const finishAt=solid && !targetShift.some(Boolean) && atomSolid(b,bond.j) ? 1-joint(targetRadius,dz>=0) : hi;
      const tint=fixedLayer?.atomTint ?? FIXED_LAYER_COLOR;
      const wetStarts=fixedLayer?.includeBonds && !active && [a,b].map(atom=>
        immersesAtom(atom,fixedLayer.includePartial) ? fixedLayer.distance(atom.position) : undefined);
      // Each half follows the liquid level of its endpoint's translated cell.
      const wetStep=wetStarts && dot(fixedLayer.normal,sub(finish,start));
      const wetOffset=(t,side)=>(wetStarts[side]+(fractionAt(t)-side)*wetStep)/worldRadius;
      if (wetStep) for (const [side,distance] of wetStarts.entries()) {
        if (distance===undefined) continue;
        for (const level of [-1,-.5,0,.5,1]) {
          const u=side+(level*worldRadius-distance)/wetStep;
          if (u<=0 || u>=1) continue;
          const t=u*second.depth/((1-u)*first.depth+u*second.depth);
          if (t>lo && t<hi && (t<.5 ? 0 : 1)===side) cuts.add(t);
        }
      }
      if (depthBlur>0 && Math.abs(dz)>.08 && bonds.length<1400) {
        for (let i=1;i<8;i++) {
          const t=lo+(hi-lo)*i/8;
          if (Math.abs(t-.5)>1e-8) cuts.add(t);
        }
      }
      if (depthTiles.size) {
        const from = at(lo), to = at(hi), pad = width*.5 + (active ? 2 : .6);
        visitTiles(Math.min(from.x,to.x)-pad,Math.min(from.y,to.y)-pad,
          Math.max(from.x,to.x)+pad,Math.max(from.y,to.y)+pad,key => {
            for (const p of depthTiles.get(key) ?? []) {
              const f=((p.x-first.x)*dx+(p.y-first.y)*dy)/(length*length);
              const normal=Math.hypot(p.x-first.x-dx*f,p.y-first.y-dy*f), silhouette=p.r+pad;
              if (normal>silhouette) continue;
              const reach=Math.sqrt(silhouette*silhouette-normal*normal)/length;
              const left=Math.max(lo,f-reach),right=Math.min(hi,f+reach);
              if (right<=left) continue;
              if (left>lo) cuts.add(left);
              if (right<hi) cuts.add(right);
              if (Math.abs(dz)>1e-10) {
                const front=p.z+p.depthRadius*Math.sqrt(Math.max(0,1-(normal/p.r)**2));
                const u=(front-first.z)/dz;
                const t=u*second.depth/((1-u)*first.depth+u*second.depth);
                if (u>0 && u<1 && t>left && t<right) cuts.add(t);
              }
            }
          });
      }
      const slices = [...cuts].sort((x,y) => x-y);
      const nx=-dy/length,ny=dx/length;
      let brushes;
      function bondBrush(target,color) {
        if (material==='flat' || !intensity) return color;
        const rx=nx*width/2,ry=ny*width/2;
        const gradient=target.createLinearGradient(midpoint.x-rx,midpoint.y-ry,midpoint.x+rx,midpoint.y+ry);
        for (const normal of [-1,-.94,-.84,-.72,-.6,-.5,-.4,-.3,-.2,-.1,0,.1,.2,.3,.4,.5,.6,.72,.84,.94,1]) {
          const front=Math.sqrt(1-normal*normal);
          gradient.addColorStop((normal+1)/2,cssOf(color,nx*normal-ny*tilt.sine*front,
            ny*normal+nx*tilt.sine*front,front*tilt.cosine,material));
        }
        return gradient;
      }
      const shadowPoint=point=>({x:point.x-lamp[0]*width*.6,y:point.y+(.42-lamp[1]*.6)*width,z:point.z-width/(scale*point.depth),depth:point.depth});
      for (let i=1;i<slices.length;i++) {
        const start = slices[i-1], end = slices[i], middle = (start+end)/2;
        const from=at(start),to=at(end),atom=middle<.5 ? a : b;
        const color=orderStyle?.color ?? (bondStyle.scheme==='uniform' ? bondStyle.color : atomColor(atom,middle<.5 ? bond.i : bond.j));
        const opacity=orderStyle?.opacity!=null ? orderStyle.opacity*baseOpacity : baseOpacity*(image===PRIMARY_IMAGE ? 1 : .66);
        const focusZ=at(middle).z;
        const side=middle<.5 ? 0 : 1;
        const t0=start===lo ? begin : start,t1=end===hi ? finishAt : end;
        const wet=wetStarts && wetStarts[side]!==undefined ? {normal:waterNormal,color:tint,from:wetOffset(t0,side),to:wetOffset(t1,side)} : undefined;
        const surface={kind:'bond',a:start===t0 ? from : at(t0),b:end===t1 ? to : at(t1),tilt,
          r:width*.5+(active ? 1.5 : 0),dz:bondRadius/Math.max(.35,tilt.cosine),focusZ,immersion:wet,
          color:active ? '#fce282' : color,material,opacity,offset:(start-lo)*length,
          dash:!orderStyle && bondMaterial==='dash' ? [Math.max(3,width*2.4),Math.max(2,width*1.2)] : null};
        const shadow=shadows && image===PRIMARY_IMAGE && width>=2 ? {...surface,a:shadowPoint(from),b:shadowPoint(to),
          r:width*.54,dz:0,color:'#050b13',material:'flat',opacity:opacity*.17,immersion:undefined} : null;
        if (shadow) surfaces.push(shadow);
        surfaces.push(surface);
        function paintBase(target) {
          const stroke=(start,end)=>{target.beginPath();target.moveTo(start.x,start.y);target.lineTo(end.x,end.y);target.stroke();};
          target.lineCap='butt';
          if (surface.dash) {target.setLineDash(surface.dash);target.lineDashOffset=surface.offset;}
          if (shadow) {
            target.globalAlpha=shadow.opacity;target.lineWidth=shadow.r*2;target.strokeStyle=shadow.color;
            stroke(shadow.a,shadow.b);
          }
          target.globalAlpha=opacity;
          if (active) {target.lineWidth=width+4;target.strokeStyle='#fce282';stroke(from,to);}
          target.lineWidth=width;
          const amount=wet && immersionCoverage({normal:waterNormal,offset:wetOffset(middle,side)},0,0,.5,1.2);
          const brushedColor=amount ? '#'+[1,3,5].map(i=>mixImmersion(
            parseInt(color.slice(i,i+2),16),parseInt(tint.slice(i,i+2),16),amount).toString(16).padStart(2,'0')).join('') : color;
          brushes ??= new Map();
          if (!brushes.has(brushedColor)) brushes.set(brushedColor,bondBrush(target,brushedColor));
          target.strokeStyle=brushes.get(brushedColor);
          stroke(from,to);
          target.setLineDash([]);target.lineDashOffset=0;target.globalAlpha=1;
        }
        objects.push({z:focusZ,paintBase,draw:order=>{
          if (live) bondHits.push({from:useDepth ? surface.a : from,to:useDepth ? surface.b : to,
            bond,order,width,shift:image.shift,dash:surface.dash,offset:surface.offset,
            radius:useDepth ? surface.r : width/2+(active ? 2 : 0),depthRadius:useDepth ? surface.dz : bondRadius});
          if (!compositedBase) paintBase(ctx);
        }});
      }
    }
    const shellPoint = i => project(coordination.neighbors[i].position);
    const projectable = p => [p.x, p.y, p.z].every(Number.isFinite);
    if (fixedLayer?.polygon.length===4) drawWaterVolume();
    for(const [i,guide] of [options.plane,...(options.sectionGuides||[])].entries()){
      const slice=i>0,style=slice?(options.sectionGuideStyles?.[i-1] ?? options.sectionGuideStyle):null,plane=guide?.map(project);
      if (plane?.length && plane.every(projectable)) {
        const faceColor=style?.color??(slice?'#28bbd0':options.cutPlane ? '#2dd4bf' : '#a78bfa');
        const lineColor=style?.color??(slice?(light?'#0c748b':'#86eaff'):options.cutPlane ? (light ? '#087b75' : '#5eead4') : '#b8a8fa');
        const opacity=style?.opacity??.22;
        const dash=slice?(style?.line==='solid'?[]:style?.line==='dot'?[1,4]:[6,3]):options.cutPlane?[6,3]:[];
        if (plane.length>2 && opacity>0) addFace(plane,faceColor,opacity);
        objects.push({z:plane.reduce((sum, p) => sum + p.z, 0) / plane.length, draw:() => {
          ctx.save();ctx.beginPath(); ctx.strokeStyle = lineColor; ctx.lineWidth = style?.width??1.6;
          ctx.setLineDash(dash);
          if (plane.length === 1) ctx.arc(plane[0].x, plane[0].y, 4, 0, 2 * Math.PI);
          else {
            ctx.moveTo(plane[0].x, plane[0].y);
            for (const p of plane.slice(1)) ctx.lineTo(p.x, p.y);
            if (plane.length > 2) {ctx.closePath();if (!useDepth && opacity>0) {ctx.save();ctx.fillStyle=faceColor;ctx.globalAlpha=opacity;ctx.fill();ctx.restore();}}
          }
          ctx.stroke();ctx.restore();
        }});
    }
    }
    if (coordination) {
      const {faces, edges, neighbors} = coordination;
      for (const face of faces) {
        const points = face.map(shellPoint);
        if (!points.every(projectable)) continue;
        addFace(points,'#5eead4',.23);
        objects.push({z:points.reduce((sum, p) => sum + p.z, 0) / points.length, draw:() => {
          ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
          for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
          ctx.closePath();if (!useDepth) {ctx.fillStyle='#5eead43b';ctx.fill();}
        }});
      }
      for (const edge of edges) {
        const [a, b] = edge.map(shellPoint);
        if (!projectable(a) || !projectable(b)) continue;
        addWire(a,b,'#6ee7d5',null,.75,206/255);
      }
      for (const i of new Set([...faces.flat(), ...edges.flat()])) {
        const neighbor = neighbors[i], atom = atoms[neighbor.index];
        if (atomVisible(neighbor.index) && imageAtomShown(neighbor.index,imageAt(neighbor.shift),options)) continue;
        const p = shellPoint(i);
        if (projectable(p)) {
          Object.assign(p,{r:radius(p,atom),index:neighbor.index,surfaceRing:true,opacity:.85});
          surfaces.push({kind:'ring',p,r:p.r,color:atomColor(atom,neighbor.index),opacity:.85});
          addFixedOutline(p,atom,true);
          objects.push({z:p.z,paintBase:target=>paintAtomSurface(target,p,atom,true),draw:()=>paintAtom(p,atom,true)});
        }
      }
    }
    for (const {points:vertices,color,opacity} of options.fieldFaces ?? []) {
      const points=vertices.map(project);
      if (!points.every(projectable)) continue;
      addFace(points,color,opacity);
      objects.push({z:(points[0].z+points[1].z+points[2].z)/3,draw:()=>{
        if (useDepth) return;
        ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);ctx.lineTo(points[1].x,points[1].y);
        ctx.lineTo(points[2].x,points[2].y);ctx.closePath();ctx.fillStyle=color;ctx.globalAlpha=opacity;ctx.fill();ctx.globalAlpha=1;
      }});
    }
    for (const item of options.analysisLines ?? []) {
      if (styledOrders.has(item)) continue;
      const a=project(item.from),b=project(item.to);
      if (!projectable(a) || !projectable(b)) continue;
      const {color,width,opacity,dash}=item;
      surfaces.push({kind:'bond',a,b,r:width/2,dz:0,color,material:'flat',opacity,dash});
      objects.push({z:(a.z+b.z)/2,draw:()=>{
        if (useDepth) return;
        ctx.strokeStyle=color;ctx.globalAlpha=opacity;ctx.lineWidth=width;
        ctx.setLineDash(dash ?? []);line(a,b);ctx.setLineDash([]);ctx.globalAlpha=1;
      }});
    }
    for (const item of options.analysisPoints ?? []) {
      const p=project(item.position);
      if (!projectable(p)) continue;
      const {color,size=3,opacity=1,label}=item;
      const anchor=atoms[item.anchor],ring=Boolean(anchor);
      const r=ring ? radius(p,anchor)+Math.max(2,size/2) : size;
      const bondWidth=clamp(clamp(.14*physicalScale*p.depth,2,13)*(bondStyle.width ?? 1),.5,40);
      const depth=item.onBond && showBonds ? p.z+(bondWidth/2+.2)/(scale*p.depth) : p.z;
      surfaces.push({kind:ring ? 'ring' : 'atom',p:{...p,z:depth},r,dz:0,color,material:'flat',opacity,solid:ring});
      objects.push({z:depth,draw:()=>{
        if (!useDepth) {
          ctx.fillStyle=ctx.strokeStyle=color;ctx.globalAlpha=opacity;ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI);
          if (ring) {ctx.lineWidth=1.5;ctx.stroke();} else ctx.fill();
          ctx.globalAlpha=1;
        }
        if (label) {
          ctx.font='12px system-ui';ctx.textAlign='left';ctx.fillStyle=color;ctx.fillText(label,p.x+r+3,p.y-4);
        }
      }});
    }
    const paths = options.paths;
    if (paths?.length > 1) {
      const stride = Math.max(1,Math.ceil(paths.length*paths.tracks.length/16000));
      ctx.save();
      for (const [i,track] of paths.tracks.entries()) {
        const highlight = i === paths.selected;
        ctx.lineWidth = highlight ? 3.5 : 1.8;
        ctx.globalAlpha = highlight || paths.selected < 0 ? .9 : .35;
        let previous = project(track.points.subarray(0,3));
        for (let j=Math.min(stride,paths.length-1);j<paths.length;j=Math.min(j+stride,paths.length-1)) {
          const next = project(track.points.subarray(j*3,j*3+3));
          if (projectable(previous) && projectable(next)) {
            ctx.strokeStyle = paths.color(i,j); line(previous,next);
            if (live && onPathPick) pathHits.push({from:previous,to:next,index:i});
          }
          previous = next;
          if (j === paths.length-1) break;
        }
      }
      ctx.restore();
    }
    if (depthBlur>0 && !Number.isFinite(nearZ)) {
      for (const object of objects) if (object.paintBase) includeFocusDepth(object.z);
    }
    const depthSpan=nearZ-farZ;
    const defocus=depthBlur>0 && depthSpan>1e-6;
    const bandFor=z=>Math.round((FOCUS_BANDS-1)*depthBlurFraction(z,nearZ,depthSpan,depthSlope,depthClear));
    const drawBand=index=>{
      ctx.save();
      if (index) {
        const deviceScale=ctx.getTransform().a;
        ctx.filter=`blur(${MAX_DEFOCUS*depthBlur*index/(FOCUS_BANDS-1)*deviceScale}px)`;
      }
      ctx.drawImage(depthCanvas,0,0,w,h);
      ctx.restore();
    };
    const fallbackBands=()=>{
      const bands=Array.from({length:FOCUS_BANDS},()=>[]);
      for (const item of objects) if (item.paintBase) {
        const p=item.sphere;
        if (!p || bandFor(p.z)===bandFor(p.z+p.depthRadius) || typeof depthContext.clip!=='function') {
          bands[bandFor(item.z)].push(item.paintBase);continue;
        }
        const last=12,bandAt=i=>{
          const radius=(i+.5)/last;
          return bandFor(p.z+p.depthRadius*Math.sqrt(1-radius*radius));
        };
        for (let a=0;a<last;) {
          const band=bandAt(a);
          let b=a+1;
          while (b<last && bandAt(b)===band) b++;
          const inner=p.r*a/last,outer=b===last ? Math.max(p.r*1.7,(p.fixedRadius ?? 0)+fixedWidth/2+1) : p.r*b/last;
          bands[band].push(target=>{
            target.save();target.beginPath();target.arc(p.x,p.y,outer,0,2*Math.PI);
            if (inner) {target.moveTo(p.x+inner,p.y);target.arc(p.x,p.y,inner,0,2*Math.PI);}
            target.clip('evenodd');item.paintBase(target);target.restore();
          });
          a=b;
        }
      }
      return bands;
    };
    objects.sort((a,b)=>a.z-b.z || Number(Boolean(a.opaque))-Number(Boolean(b.opaque)));
    const canLayer=surfaces.length && ctx.drawImage;
    // Wire strokes participate in the same per-pixel depth test as spheres
    // and bonds. They are never selectable and never cast contact shadows.
    if(canLayer) for(const wire of wires) surfaces.push(wire);
    // The disc filter uses the visible depth of each pixel. The banded
    // painter below is only a last resort when the depth path is unavailable.
    const canRenderDepth=canLayer && (mayRenderDepth(w,h,surfaces) || defocus && surfaces.length<=12000);
    if (canRenderDepth) {
      const lens=defocus ? {amount:depthBlur,nearZ,span:depthSpan,slope:depthSlope,clear:depthClear} : null;
      try {compositedBase=useDepth=renderSurfaces(ctx,w,h,surfaces,lighting,lens,live,drag?.moved);}
      catch { /* Keep canvas-only hosts and devices with limited memory usable. */ }
    }
    const fragments=!useDepth && wires.length ? splitCellWires(wires,objects,w,h) : null;
    if(fragments) paintCellWires(ctx,fragments.back);
    if (!compositedBase && canLayer && defocus && typeof ctx.filter==='string') {
      if (!depthCanvas) {
        depthCanvas=canvas.ownerDocument.createElement('canvas');depthContext=depthCanvas.getContext('2d');
      }
      const ratio=Math.min(1.35,Math.sqrt(1050000/(w*h)),live ? Math.max(1,win.devicePixelRatio || 1) : 1.25);
      depthCanvas.width=Math.max(2,Math.round(w*ratio));depthCanvas.height=Math.max(2,Math.round(h*ratio));
    }
    if (!compositedBase && defocus && depthContext) {
      const bands=fallbackBands();
      const {width,height}=depthCanvas;
      depthContext.setTransform(width/w,0,0,height/h,0,0);
      for (let index=bands.length-1;index>=0;index--) if (bands[index].length) {
        depthContext.clearRect(0,0,w,h);
        for (const paintBase of bands[index]) paintBase(depthContext);
        drawBand(index);
      }
      compositedBase=true;
    }
    if (live) depthHits=useDepth;
    objects.forEach((object,order)=>object.draw(order));
    if(fragments) paintCellWires(ctx,fragments.front);
    if (previewMarkers.length) {
      ctx.save();ctx.setLineDash([4,3]);
      for (const p of previewMarkers) {
        ctx.beginPath();ctx.arc(p.x,p.y,p.r+7,0,2*Math.PI);
        ctx.lineWidth=4;ctx.strokeStyle=light ? '#fff' : '#102333';ctx.stroke();
        ctx.lineWidth=2;ctx.strokeStyle=light ? '#00788b' : '#6cf4df';ctx.stroke();
      }
      ctx.restore();
    }
    if (paths?.length) {
      const visibleTracks = paths.selected >= 0 ? [[paths.selected,paths.tracks[paths.selected]]] : paths.tracks.entries();
      ctx.save(); ctx.lineWidth = 1.5;
      for (const [i,track] of visibleTracks) {
        const terminal = track.points.length/3-1;
        for (const [kind,j] of [['start',0],['end',terminal],['current',paths.current]]) {
          if (j < 0 || j >= paths.length) continue;
          const p = project(track.points.subarray(j*3,j*3+3));
          if (!projectable(p) || p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue;
          const r = kind === 'current' ? 7 : 4;
          ctx.strokeStyle = light ? '#13223b' : '#faf5d5';
          ctx.fillStyle = paths.color(i,j);
          ctx.beginPath();
          if (kind === 'current') ctx.arc(p.x,p.y,r,0,2*Math.PI);
          else if (kind === 'start') ctx.rect(p.x-r,p.y-r,r*2,r*2);
          else {
            ctx.moveTo(p.x,p.y-r-1); ctx.lineTo(p.x+r+1,p.y); ctx.lineTo(p.x,p.y+r+1); ctx.lineTo(p.x-r-1,p.y);
            ctx.closePath();
          }
          if (kind !== 'current') ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    for (const {from,to} of options.vectors ?? []) {
      const a = project(from), b = project(to), length = Math.hypot(b.x-a.x,b.y-a.y);
      if (!Number.isFinite(length) || length < 2) continue;
      const dx = (b.x-a.x)/length, dy = (b.y-a.y)/length, tip = Math.min(8,length*.45);
      ctx.strokeStyle = '#ffcf73'; ctx.lineWidth = 1.4;
      line(a,b);
      ctx.beginPath(); ctx.moveTo(b.x-(dx+dy*.45)*tip,b.y-(dy-dx*.45)*tip);
      ctx.lineTo(b.x,b.y); ctx.lineTo(b.x-(dx-dy*.45)*tip,b.y-(dy+dx*.45)*tip); ctx.stroke();
    }
    if (mirrorSample) drawMirrorLabels();
    function spriteFor(color) {
      if (material === 'flat' || !intensity || !canvas.ownerDocument.createElement) return null;
      if (sprites.has(color)) return sprites.get(color);
      if (sprites.size >= 128) sprites.clear();
      const sprite = canvas.ownerDocument.createElement('canvas');
      sprite.width = sprite.height = 176;
      const brush = sprite.getContext('2d');
      if (!brush) return null;
      try { if (!paintSwatch(sprite,color,material,lighting)) return null; }
      catch {return null;}
      sprites.set(color,sprite);
      return sprite;
    }
    function drawWaterVolume() {
      guideCanvas ??= canvas.ownerDocument.createElement('canvas');
      const pixelRatio=Math.min(1.5,Math.sqrt(900000/(w*h)));
      const width=Math.max(2,Math.round(w*pixelRatio)),height=Math.max(2,Math.round(h*pixelRatio));
      if (guideCanvas.width!==width) guideCanvas.width=width;
      if (guideCanvas.height!==height) guideCanvas.height=height;
      const guide=ctx.isVector===true ? ctx : guideCanvas.getContext('2d');
      if (!guide || ctx.isVector!==true && !ctx.drawImage) return;
      if (ctx.isVector===true) ctx.beginLiquid(untouchedDisks);
      guide.setTransform(width/w,0,0,height/h,0,0);
      guide.clearRect(0,0,w,h);
      const liquid=fixedLayer.liquidColor ?? FIXED_LIQUID_COLOR;
      const faces=[];
      const addVolumeFace=(kind,points,world)=>{
        faces.push({kind,points,world,depth:points.reduce((sum,p)=>sum+p.z,0)/points.length});
      };
      for (const image of displayed) {
        if (image.retainedOnly || image.boundaryAtoms) continue;
        const world=fixedLayer.polygon.map(point=>add(point,image.delta));
        const top=world.map(project), bottom=fixedLayer.base.map(point=>project(add(point,image.delta)));
        if (!top.every(projectable) || !bottom.every(projectable)) continue;
        addVolumeFace('top',top,world);
        addVolumeFace('bottom',bottom);
        for (let i=0;i<4;i++) {
          const next=(i+1)%4;
          addVolumeFace('side',[top[i],top[next],bottom[next],bottom[i]]);
        }
      }
      faces.sort((a,b)=>a.depth-b.depth);
      for (const {kind,points,world} of faces) {
        guide.beginPath();guide.moveTo(points[0].x,points[0].y);
        for (const vertex of points.slice(1)) guide.lineTo(vertex.x,vertex.y);
        guide.closePath();
        const y=points.map(point=>point.y),top=Math.min(...y),bottom=Math.max(...y);
        const gradient=guide.createLinearGradient(0,top,0,Math.max(top+1,bottom));
        gradient.addColorStop(0,liquid);
        gradient.addColorStop(1,shade(liquid,kind==='top' ? .28 : -.36));
        guide.globalAlpha=kind==='top' ? .4 : kind==='bottom' ? .17 : .43;
        guide.fillStyle=gradient;guide.fill();
        guide.globalAlpha=kind==='top' ? .81 : .44;
        guide.strokeStyle=shade(liquid,kind==='top' && light ? -.34 : .48);
        guide.lineWidth=kind==='top' ? 1.25 : .8;guide.stroke();
        if (world) drawRipples(world);
      }
      if (ctx.isVector===true) {ctx.endLiquid();return;}
      if (untouchedDisks.length) {
        guide.globalCompositeOperation='destination-out';
        guide.globalAlpha=1;
        guide.fillStyle='#000';
        guide.beginPath();
        for (const {x,y,r} of untouchedDisks) {
          guide.moveTo(x+r+1,y);guide.arc(x,y,r+1,0,2*Math.PI);
        }
        guide.fill();
        guide.globalCompositeOperation='source-over';
      }
      guide.globalAlpha=1;
      ctx.drawImage(guideCanvas,0,0,w,h);

      function drawRipples([a,b,c,d]) {
        const mix=(from,to,t)=>from.map((value,i)=>value+(to[i]-value)*t);
        guide.globalAlpha=.68;
        guide.strokeStyle=shade(liquid,light ? -.35 : .8);
        guide.lineWidth=.9;
        for (const [i,position] of [.23,.45,.69].entries()) {
          guide.beginPath();
          for (let j=0;j<=24;j++) {
            const u=.08+.84*j/24;
            const v=position+Math.sin(j/4+i*1.45)*.028*Math.sin(Math.PI*j/24);
            const p=project(mix(mix(a,b,u),mix(d,c,u),v));
            if (!j) guide.moveTo(p.x,p.y);else guide.lineTo(p.x,p.y);
          }
          guide.stroke();
        }
      }
    }
    function immersedSprite(color,immersion) {
      const base=spriteFor(color);
      const size=64;
      if (!wetSprite) {
        wetSprite=canvas.ownerDocument.createElement('canvas');
        wetMask=canvas.ownerDocument.createElement('canvas');
      }
      for (const image of [wetSprite,wetMask]) if (image.width!==size || image.height!==size) image.width=image.height=size;
      const result=wetSprite.getContext('2d'),maskContext=wetMask.getContext('2d');
      if (!result || !maskContext) return base;
      result.clearRect(0,0,size,size);
      if (base) result.drawImage(base,0,0,size,size);
      else {
        result.fillStyle=color;
        result.beginPath();result.arc(size/2,size/2,size/2,0,2*Math.PI);result.fill();
      }
      result.globalCompositeOperation='source-atop';
      if (immersion.offset<=-1.02) {
        result.fillStyle=immersion.color;
        result.globalAlpha=FIXED_LAYER_STRENGTH;
        result.fillRect(0,0,size,size);
        result.globalAlpha=1;
      } else {
        const mask=maskContext.createImageData(size,size);
        const color=[1,3,5].map(index=>parseInt(immersion.color.slice(index,index+2),16));
        for (let y=0,i=0;y<size;y++) for (let x=0;x<size;x++,i+=4) {
          const dx=(2*x+1)/size-1,dy=(2*y+1)/size-1;
          const z=Math.sqrt(Math.max(0,1-dx*dx-dy*dy));
          mask.data[i]=color[0];mask.data[i+1]=color[1];mask.data[i+2]=color[2];
          mask.data[i+3]=255*FIXED_LAYER_STRENGTH*immersionCoverage(immersion,dx,dy,z,2/size);
        }
        maskContext.putImageData(mask,0,0);
        result.drawImage(wetMask,0,0);
      }
      result.globalCompositeOperation='source-over';
      return wetSprite;
    }
    function paintAtomSurface(target,p,atom,ghost) {
      const color = atomColor(atom,p.index);
      if (!ghost && shadows && p.r>=2.6) {
        target.globalAlpha=p.opacity;
        target.fillStyle = light ? '#202e4a30' : '#00000055';
        target.beginPath(); target.ellipse(p.x-lamp[0]*p.r*.85,p.y-lamp[1]*p.r*.85+p.r*.24,p.r*1.13,p.r*.83,0,0,2*Math.PI); target.fill();
      }
      target.beginPath();target.arc(p.x,p.y,p.r,0,2*Math.PI);
      target.globalAlpha=p.opacity ?? .85;
      if (p.surfaceRing) {
        target.strokeStyle = color; target.lineWidth = p.sampled ? 0.85 : 1.5;
        target.setLineDash([3, 2]); target.stroke(); target.setLineDash([]);
      } else if (target.isVector===true) {
        target.atom(p,color,material,lighting);
      } else {
        const sprite = p.immersion ? immersedSprite(color,p.immersion) : spriteFor(color);
        if (sprite) target.drawImage(sprite,p.x-p.r,p.y-p.r,2*p.r,2*p.r);
        else {target.fillStyle=color;target.fill();}
      }
      if (p.ghostOutline) {
        target.globalAlpha=p.ghostOutline;target.strokeStyle=color;target.lineWidth=p.sampled ? .85 : 1.5;
        target.beginPath();target.arc(p.x,p.y,p.r+.45,0,2*Math.PI);target.setLineDash([3,2]);target.stroke();target.setLineDash([]);
      }
      target.globalAlpha=1;
      if (p.fixedRadius) {
        target.beginPath();target.arc(p.x,p.y,p.fixedRadius,0,2*Math.PI);
        target.strokeStyle=fixedColor;target.lineWidth=fixedWidth;target.stroke();
      }
    }
    function paintAtom(p, atom, ghost = false) {
      if (!compositedBase) paintAtomSurface(ctx,p,atom,ghost);
      if (p.outsidePicked) {
        ctx.beginPath();ctx.arc(p.x,p.y,p.r+4,0,2*Math.PI);
        ctx.strokeStyle=light ? '#007289' : '#a1ecff';ctx.lineWidth=2;ctx.stroke();
      } else if (options.isAtomSelected?.(p.index,p.shift) || !ghost && (p.index===selected || options.highlight?.has(p.index))) {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 3, 0, 2 * Math.PI);
        ctx.strokeStyle = '#fce282'; ctx.lineWidth = 2; ctx.stroke();
      } else if (live && options.sourceFamily?.has(p.index) && !options.selectionHighlight?.has(p.index)) {
        // A cue on visible siblings only, not a hit target or an exported annotation.
        ctx.beginPath();ctx.arc(p.x,p.y,Math.max(p.r+4,(p.fixedRadius ?? 0)+fixedWidth/2+2),0,2*Math.PI);
        ctx.strokeStyle='#0891b2';ctx.lineWidth=1.5;ctx.setLineDash([4,3]);ctx.stroke();ctx.setLineDash([]);
      }
      if (options.selectionHighlight?.has(p.index)) {
        const offset=p.outsidePicked || options.isAtomSelected?.(p.index,p.shift) || !ghost && p.index===selected ? 6 : 4;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(p.r+offset,(p.fixedRadius ?? 0)+fixedWidth/2+2), 0, 2*Math.PI);
        ctx.strokeStyle = light ? '#007289' : '#7de3f9'; ctx.lineWidth = 1.5; ctx.stroke();
      }
      if (options.markKeptAtoms && options.outside.keptAtom(p.index,p.shift ?? PRIMARY_IMAGE.shift)) {
        const x=p.x+(p.r+5)*.7, y=p.y-(p.r+5)*.7;
        ctx.beginPath(); ctx.moveTo(x,y-4); ctx.lineTo(x+4,y); ctx.lineTo(x,y+4); ctx.lineTo(x-4,y); ctx.closePath();
        ctx.fillStyle=light ? '#008f83' : '#4de6cf'; ctx.fill();
        ctx.strokeStyle=light ? '#f4fffb' : '#092e2c'; ctx.lineWidth=1; ctx.stroke();
      }
    }

    if (numbered && numberCache.lookup) paintAtomNumbers(ctx,numbered,numberCache.lookup,{w,h,light,
      nearby:p=>depthTiles.get(Math.floor(p.x/tileSize)+','+Math.floor(p.y/tileSize)) ?? []});
    ctx.font = '11px system-ui';
    for (const {bond, midpoint} of labels) {
      const text = Number(bond.length.toPrecision(5)).toString();
      ctx.lineWidth = 3; ctx.strokeStyle = light ? '#ffffff' : '#0c1522';
      ctx.fillStyle = light ? '#192636' : '#f4f7ff';
      ctx.strokeText(text, midpoint.x + 3, midpoint.y - 5);
      ctx.fillText(text, midpoint.x + 3, midpoint.y - 5);
    }
    const pick = coordination?.neighbors[coordination.picked];
    if (pick && atoms[selected]) {
      const centerPoint = project(atoms[selected].position), p = project(pick.position);
      if (projectable(centerPoint) && projectable(p)) {
        ctx.strokeStyle = '#a7f3d0'; ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]); line(centerPoint, p); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(p.x, p.y, radius(p, atoms[pick.index]) + 4, 0, 2 * Math.PI); ctx.stroke();
      }
    }
    // A local plane is a triangle plus D→F, not a torsion chain A→B→C→D.
    // Screen-space guides do not create atom hits or change the scene depth.
    function drawLocalPlane(path,foot,color,active) {
      if (!path.every(projectable) || foot && !projectable(foot)) return;
      ctx.save();ctx.strokeStyle=color;ctx.lineWidth=active?2:1.6;ctx.setLineDash([]);
      if (path.length>=3) {
        ctx.beginPath();ctx.moveTo(path[0].x,path[0].y);ctx.lineTo(path[1].x,path[1].y);
        ctx.lineTo(path[2].x,path[2].y);ctx.closePath();
        ctx.fillStyle=color+(active?'28':'12');ctx.fill();ctx.stroke();
      }
      if (foot) {
        ctx.setLineDash([5,3]);line(path[3],foot);ctx.setLineDash([]);
        ctx.fillStyle=light ? '#fff' : '#101a2a';
        ctx.beginPath();ctx.arc(foot.x,foot.y,4,0,2*Math.PI);ctx.fill();ctx.stroke();
      }
      if (active) {
        ctx.font='bold 13px system-ui';ctx.textAlign='start';ctx.textBaseline='middle';
        const labels=foot ? [...path,foot] : path;
        labels.forEach((p,i)=>{
          const x=p.x+(i===4?-17:8),y=p.y+(i===4?11:-10);
          ctx.fillStyle=light ? '#ffffffeb' : '#101a2aeb';ctx.fillRect(x-2,y-8,14,16);
          ctx.fillStyle=color;ctx.fillText('ABCDF'[i],x,y);
        });
      }
      ctx.restore();
    }
    if (live && options.localPlane) {
      const {points,foot}=options.localPlane;
      drawLocalPlane(points.map(project),foot && project(foot),light?'#92400e':'#fde68a',true);
    }
    // Pinned readings are UI annotations only. Never add hit targets, change
    // Fit bounds, or feed them to offscreen, vector or movie rendering.
    if (live && options.pinnedMeasurements?.length) {
      const palette=light ? ['#006655','#712bb1','#9f3505','#1748a7'] : ['#61ebd3','#dfbaff','#ffb170','#9bcaff'];
      const occupied=[];
      ctx.save();ctx.font='600 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
      for (const {points,foot,label,number} of options.pinnedMeasurements) {
        const path=points.map(project);
        if (!path.every(projectable)) continue;
        const color=palette[(number-1)%palette.length];
        const projectedFoot=foot && project(foot);
        if (projectedFoot) drawLocalPlane(path,projectedFoot,color,false);
        else {
          ctx.lineWidth=2;ctx.strokeStyle=color;ctx.setLineDash([6,4]);
          for (let i=1;i<path.length;i++) line(path[i-1],path[i]);
          ctx.setLineDash([]);
        }
        const first=projectedFoot || path[Math.floor((path.length-1)/2)];
        const last=foot?path[3]:path[Math.floor(path.length/2)];
        const mx=(first.x+last.x)/2,my=(first.y+last.y)/2;
        if (mx<0 || mx>w || my<0 || my>h) continue;
        const half=Math.min(w/2,ctx.measureText(label).width/2+6),x=clamp(mx,half,w-half);
        for (const offset of [-21,21,-43,43,-65,65]) {
          const y=my+offset;
          if (y<10 || y>h-10 || occupied.some(r=>Math.abs(r.y-y)<21 && Math.abs(r.x-x)<half+r.half+2)) continue;
          occupied.push({x,y,half});
          ctx.fillStyle=light?'#ffffffed':'#101a2aee';
          ctx.fillRect(x-half,y-10,half*2,20);
          ctx.fillStyle=color;ctx.fillText(label,x,y,w-4);
          break;
        }
      }
      ctx.restore();
    }
    const markedPoints = marks.map(project);
    ctx.strokeStyle = '#fde68a'; ctx.fillStyle = '#fff0a9'; ctx.lineWidth = 2;
    ctx.font = 'bold 13px system-ui';
    markedPoints.forEach((p, i) => {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      if (i && Number.isFinite(markedPoints[i - 1].x) && Number.isFinite(markedPoints[i - 1].y)) line(markedPoints[i - 1], p);
      ctx.fillText(String(i + 1), p.x + 7, p.y - 6);
    });
    if (selectedBond && renderMode === 'ball-stick' && bondOpacity > 0 && atomVisible(selectedBond.i) && atomVisible(selectedBond.j)) {
      const a = atoms[selectedBond.i], b = atoms[selectedBond.j];
      const pickedImage=images.find(image=>image.shift.every((n,i)=>n===(options.selectedBondImage?.[i] ?? 0)));
      const origin=add(a.position,pickedImage?.delta || PRIMARY_IMAGE.delta);
      const first=project(origin),second=project(add(origin,selectedBond.delta));
      const text = `${Number(selectedBond.length.toPrecision(5))} ${options.units}`;
      const x = (first.x + second.x) / 2, y = (first.y + second.y) / 2 - 10;
      if ([x, y].every(Number.isFinite) && b) {
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = '#0c1522'; ctx.fillRect(x - tw / 2 - 4, y - 13, tw + 8, 17);
        ctx.fillStyle = '#fff0a9'; ctx.fillText(text, x - tw / 2, y);
      }
    }

    ctx.font = '600 12px system-ui';
    const latticeAxes = frame?.cell?.length === 3;
    const axisLabels = latticeAxes ? CELL_AXES : AXES;
    const start = {x:41, y:h - 40};
    const axes = axisLabels.map((axis, i) => {
      const vector = latticeAxes ? frame.cell[i] : IDENTITY[i];
      const length = norm(vector) || 1;
      const [x,y,z] = rotate(vector.map(n => n / length));
      return {axis, i, x, y:-y, z};
    });
    const colors = light ? DARK_AXIS_COLORS : AXIS_COLORS;
    for (const {axis,i,x,y,z} of axes.sort((a,b) => a.z - b.z)) {
      const end = {x:start.x + x*27, y:start.y + y*27};
      const reach = Math.hypot(x,y);
      ctx.strokeStyle = ctx.fillStyle = colors[i];
      ctx.lineWidth = 1.6;
      if (reach < .14) {
        ctx.beginPath(); ctx.arc(end.x, end.y, z >= 0 ? 3 : 4, 0, 2 * Math.PI);
        if (z >= 0) ctx.fill(); else ctx.stroke();
        ctx.fillText(axis, end.x + 7, end.y - 5);
        continue;
      }
      const dx = x / reach, dy = y / reach;
      line(start, end);
      ctx.beginPath(); ctx.moveTo(end.x, end.y);
      ctx.lineTo(end.x - 6*dx + 3*dy, end.y - 6*dy - 3*dx);
      ctx.lineTo(end.x - 6*dx - 3*dy, end.y - 6*dy + 3*dx);
      ctx.closePath(); ctx.fill();
      ctx.fillText(axis, end.x + 7*dx - 3, end.y + 7*dy + 4);
    }
    if(targets)paintNotes(ctx,{items:notes,preview:pending,targets,w,h,project,pxPerUnit:scale/extent,
      unitName:options.units,angstrom:options.angstrom,live,projection:options.projection});
    if (vacuum) {
      const length=n=>Number(n.toPrecision(5));
      const caption='Vacuum '+length(vacuum.original)+' Å → '+length(vacuum.target)+' Å (display only)';
      ctx.save();
      ctx.globalAlpha=1;ctx.font='600 12px system-ui';ctx.textAlign='right';ctx.textBaseline='alphabetic';
      const measured=ctx.measureText(caption).width || caption.length*7;
      const size=Math.min(12,Math.max(1,(crop.width-16)*12/measured),Math.max(1,crop.height*.22));
      const width=measured*size/12,right=crop.x+crop.width-6,bottom=crop.y+crop.height-5;
      ctx.font='600 '+size+'px system-ui';
      ctx.fillStyle=light?'rgba(255,255,255,.9)':'rgba(12,21,34,.9)';
      ctx.fillRect(right-width-4,bottom-size-5,width+8,size+6);
      ctx.fillStyle=light?'#25374a':'#dbeafe';
      ctx.fillText(caption,right,bottom-2);
      ctx.restore();
    }
    if (!atoms.length) {
      ctx.fillStyle = '#bccbdf'; ctx.font = '14px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(frame ? '此帧没有原子' : '暂无可显示的结构', w / 2, h / 2); ctx.textAlign = 'start';
    }
  }
  const updateZoom = (factor, anchor) => {
    const next = clamp(zoom * factor, 0.12, 32);
    if (next===zoom) return;
    const before=onCameraChange && camera();
    if (anchor) {
      const ratio = next / zoom;
      const x = anchor.x - canvas.clientWidth / 2, y = anchor.y - canvas.clientHeight / 2;
      panX = x + (panX - x) * ratio;
      panY = y + (panY - y) * ratio;
    }
    zoom = next; schedule(); onCamera?.(camera());onCameraChange?.(before,anchor ? 'wheel' : undefined);
  };
  function rotateOnScreen(dx,dy) {
    const distance=Math.hypot(dx,dy);
    if (distance) orientation=compose(rotation([dy/distance,dx/distance,0],distance),orientation);
  }
  const onDown = event => {
    if (!ctx || drag || ![0, 1, 2].includes(event.button)) return;
    if (boxMode && event.button===0 && options.interactive===false) {onBlockedPick?.();return;}
    canvas.setPointerCapture?.(event.pointerId);
    canvas.focus({preventScroll:true});
    const box=boxMode && !options.placingNote && event.button===0 && options.interactive!==false;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,startX:event.clientX,startY:event.clientY,
      moved:false,box,before:!box && onCameraChange && camera(),additive:event.shiftKey,pan:panMode || event.button!==0 || event.shiftKey,pick:event.button===0};
    canvas.classList.add('is-dragging');
  };
  const onMove = event => {
    if (event.pointerId !== drag?.id) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.x = event.clientX; drag.y = event.clientY; drag.moved = true;
    if (drag.box) { onBoxRect?.(selectionRect(drag)); return; }
    if (drag.pan) { panX += dx; panY += dy; }
    else rotateOnScreen(dx*.01,dy*.01);
    schedule();
    onCamera?.(camera());
  };
  function selectionRect({startX,startY,x,y}) {
    const rect=canvas.getBoundingClientRect(), w=canvas.clientWidth, h=canvas.clientHeight;
    const px=value=>clamp((value-rect.left)*w/(rect.width || 1),0,w);
    const py=value=>clamp((value-rect.top)*h/(rect.height || 1),0,h);
    return {left:px(Math.min(startX,x)),right:px(Math.max(startX,x)),
      top:py(Math.min(startY,y)),bottom:py(Math.max(startY,y))};
  }
  function pickBox(rect,additive) {
    const {left,right,top,bottom}=rect;
    const atoms=hits.filter(({x,y})=>x>=left && x<=right && y>=top && y<=bottom);
    const bonds=new Map();
    for (const hit of bondHits) {
      const {from,to,bond,shift,dash,offset}=hit;
      const key=bond.i+':'+[bond.j,...bond.shift,...shift].join(',');
      if (bonds.has(key)) continue;
      let first=0,last=1;
      for (const [a,b,lower,upper] of [[from.x,to.x,left,right],[from.y,to.y,top,bottom]]) {
        if (a===b) {
          if (a<lower || a>upper) first=Infinity;
          continue;
        }
        const t0=(lower-a)/(b-a),t1=(upper-a)/(b-a);
        first=Math.max(first,Math.min(t0,t1)); last=Math.min(last,Math.max(t0,t1));
      }
      if (first>last) continue;
      if (dash) {
        const length=Math.hypot(to.x-from.x,to.y-from.y), period=dash[0]+dash[1];
        const phase=(offset+first*length)%period;
        if (phase>=dash[0] && (last-first)*length<period-phase) continue;
      }
      bonds.set(key,hit);
    }
    onBoxPick?.(atoms,bonds.values(),additive);
  }
  const onUp = event => {
    if (event.pointerId!==drag?.id) return;
    const gesture=drag;
    const additive=gesture.additive || event.shiftKey;
    drag=null;
    canvas.classList.remove('is-dragging');
    if (gesture.box) onBoxRect?.(null);
    if (!gesture.box && gesture.moved) {schedule();onCameraChange?.(gesture.before);}
    if (event.type!=='pointerup') return;
    if (options.interactive===false) {if (gesture.pick && !gesture.moved) onBlockedPick?.();return;}
    if (gesture.box && gesture.moved) {
      if (raf!==null) { win.cancelAnimationFrame(raf); draw(); }
      pickBox(selectionRect({...gesture,x:event.clientX,y:event.clientY}),additive);
      return;
    }
    if (!gesture.pick || gesture.moved) return;
    if (raf !== null) { win.cancelAnimationFrame(raf); draw(); }
    const rect=canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x=(event.clientX-rect.left)*canvas.clientWidth/rect.width;
    const y=(event.clientY-rect.top)*canvas.clientHeight/rect.height;
    let exact,nearby;
    function consider(target,depth,onSurface) {
      const previous=onSurface ? exact : nearby;
      const priority=depthHits ? depth : target.order;
      if (previous && (priority<previous.priority || priority===previous.priority && target.order<previous.target.order)) return;
      const candidate={target,priority};
      if (onSurface) exact=candidate;
      else nearby=candidate;
    }
    for (const p of hits) {
      const distance=Math.hypot(x-p.x,y-p.y);
      if (distance>p.r+3) continue;
      const onSurface=p.surfaceRing ? Math.abs(distance-p.r)<=1 : distance<=p.r;
      const depth=p.z+(p.surfaceRing ? 0 : p.depthRadius*Math.sqrt(Math.max(0,1-(distance/p.r)**2)));
      consider(p,depth,onSurface);
    }
    for (const hit of bondHits) {
      const {from,to,width,radius,depthRadius,dash,offset}=hit,dx=to.x-from.x,dy=to.y-from.y;
      const length=Math.hypot(dx,dy),projected=((x-from.x)*dx+(y-from.y)*dy)/(length*length || 1);
      const between=projected>=0 && projected<=1;
      if (dash && (!between || !bondDashVisible(dash,offset+projected*length))) continue;
      const t=clamp(projected,0,1),distance=Math.hypot(x-from.x-dx*t,y-from.y-dy*t);
      if (distance>Math.max(5,width+1)) continue;
      const depth=bondCenterDepth(from,to,t)+depthRadius*Math.sqrt(Math.max(0,1-(distance/radius)**2));
      consider(hit,depth,between && distance<=radius);
    }
    const chosen=(exact || nearby)?.target;
    if (options.placingNote && onPlace) {
      onPlace({x,y,w:canvas.clientWidth,h:canvas.clientHeight,atom:chosen&&!chosen.bond?frame?.atoms[chosen.index]:null,shift:chosen?.shift});
      return;
    }
    if (chosen) {
      if (chosen.bond) onBondPick?.(chosen.bond,chosen.shift,additive);
      else if (chosen.shift) onImagePick?.(chosen.index,chosen.shift,additive);
      else onPick?.(chosen.index,additive);
      return;
    }
    let nearest = 7, hit;
    for (const {from,to,index} of pathHits) {
      const dx = to.x-from.x, dy = to.y-from.y;
      const t = clamp(((x-from.x)*dx+(y-from.y)*dy)/(dx*dx+dy*dy || 1),0,1);
      const distance = Math.hypot(x-from.x-dx*t,y-from.y-dy*t);
      if (distance < nearest) { nearest = distance; hit = index; }
    }
    if (hit!==undefined && !additive) { onPathPick(hit); return; }
    onPick?.(-1,additive);
  };
  const onWheel = event => {
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1);
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * canvas.clientWidth / rect.width;
    const y = (event.clientY - rect.top) * canvas.clientHeight / rect.height;
    if (!Number.isFinite(delta)) return;
    updateZoom(Math.exp(-clamp(delta, -400, 400) * 0.002), Number.isFinite(x) && Number.isFinite(y) ? {x,y} : null);
  };
  const onKey = event => {
    if (event.key==='Escape' && drag?.box) {
      drag=null;
      canvas.classList.remove('is-dragging');
      onBoxRect?.(null);
      event.preventDefault();
      return;
    }
    const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (dx || dy) {
      const before=onCameraChange && camera();
      if (panMode || event.shiftKey) { panX += dx * 16; panY += dy * 16; }
      else rotateOnScreen(dx*.13,dy*.13);
      schedule();
      onCamera?.(camera());onCameraChange?.(before,'arrows');
    } else if (event.key === '+' || event.key === '=') updateZoom(1.2);
    else if (event.key === '-') updateZoom(1 / 1.2);
    else if (event.key === 'Home') { const before=onCameraChange && camera();orientation=initialOrientation();fit();onCamera?.(camera());onCameraChange?.(before); }
    else return;
    event.preventDefault();
  };
  const ignoreContext = event => event.preventDefault();
  const listeners = {pointerdown:onDown, pointermove:onMove, pointerup:onUp, pointercancel:onUp, lostpointercapture:onUp, wheel:onWheel, keydown:onKey, contextmenu:ignoreContext};
  for (const [name, listener] of Object.entries(listeners)) canvas.addEventListener(name, listener, name === 'wheel' ? {passive:false} : undefined);
  const stopCanvasResize=ctx ? observeCanvasResize([canvas],schedule) : undefined;
  if (!ctx) onUnavailable?.();
  const captureSize=(scale,dimensions)=>imageCaptureGeometry(canvas.clientWidth,canvas.clientHeight,scale,dimensions);
  return {
    captureSize,
    // Own the output canvas and camera. Never seek or update the interactive viewport.
    publicationView(){
      if(!ctx||!frame)throw Error('empty');
      const state=snapshot(),w=canvas.clientWidth,h=canvas.clientHeight;
      return {frame,settings:options,w,h,
        draw(output,{source=state.frame,settings=state.options,axis=1,angle=0,magnification=1,transparent=false,clean=false,contain=false}={}){
          if(source!==state.frame && (state.options.vacuumCompression || settings.vacuumCompression))
            throw Error('制作动画前请先关闭真空压缩。');
          const {width,height}=output;
          const {crop,valid}=imageCaptureGeometry(w,h,1,{width,height});
          const target=output.getContext('2d');
          if(stopped||!valid||!target)throw Error('size');
          const factor=Math.min(width/w,height/h);
          const cw=contain?width/factor:w,ch=contain?height/factor:h;
          const fitZoom=contain?Math.min(w,h)/Math.min(cw,ch):1;
          const sx=contain?factor:width/crop.width,sy=contain?factor:height/crop.height;
          target.save();
          try{
            target.setTransform(sx,0,0,sy,contain?0:-crop.x*sx,contain?0:-crop.y*sy);
            paint(target,cw,ch,transparent,false,{...state,frame:source,corners:cellCorners(source),options:settings,
              orientation:angle?compose(rotation(IDENTITY[axis],angle),state.orientation):state.orientation,
              zoom:clamp(state.zoom*magnification,.05,100)*fitZoom,selected:clean?-1:state.selected,marks:clean?[]:state.marks},contain?undefined:crop);
          }finally{target.restore();}
        }};
    },
    async capture({format, transparent, scale, dimensions}) {
      if (!ctx || !frame) throw new Error('当前没有可导出的结构画面。');
      const {w,h,width,height,crop,valid}=captureSize(scale,dimensions);
      if (!valid) {
        throw new Error('画面过大，请降低导出分辨率。');
      }
      if (format==='svg' || format==='pdf') {
        const vector=createVectorContext({width,height,crop},ctx,format==='pdf' ? 16*1024*1024 : undefined);
        paint(vector,w,h,transparent && format==='svg',false,snapshot(),crop);
        return new Blob([vector.finish()],{type:'image/svg+xml;charset=utf-8'});
      }
      const output = canvas.ownerDocument.createElement('canvas');
      output.width = width; output.height = height;
      const target = output.getContext('2d', {willReadFrequently:format === 'tiff'});
      if (!target) throw new Error('无法创建图片画布。');
      const sx=width/crop.width,sy=height/crop.height;
      target.setTransform(sx,0,0,sy,-crop.x*sx,-crop.y*sy);
      paint(target, w, h, transparent, false,snapshot(),crop);
      if (format === 'tiff') return new Blob([encodeTiff(target.getImageData(0,0,width,height), transparent)], {type:'image/tiff'});
      return new Promise((resolve, reject) => output.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法编码 PNG。')), 'image/png'));
    },
    // Only explicit geometry reviews must see a successful paint before Apply.
    // Consume their pending frame once; ordinary interactions stay on rAF.
    flushPreview() {
      if (!ctx || stopped || !frame || !canvas.clientWidth || !canvas.clientHeight || ctx.isContextLost?.())
        throw Error('无法创建图片画布。');
      if (raf!==null) win.cancelAnimationFrame(raf);
      draw();
    },
    update(value, index, measured, settings) {
      if (frame!==value) {
        if (drag?.box) {
          drag=null;
          canvas.classList.remove('is-dragging');
          onBoxRect?.(null);
        } else if (drag) drag.pick=false;
        if(lastFit?.points)lastFit=undefined;
        frame=value; corners=cellCorners(frame);
      }
      const previous=options.vacuumCompression, next=settings.vacuumCompression;
      selected = index; marks = measured; options = settings;
      if ((previous || next) && previous!==next && frame) fit();
      else schedule();
    },
    fit, camera, setCamera, captureRelativeView, applyRelativeView,
    lookAlong([x, y, z]) {
      const radial = Math.hypot(x, z);
      if (!Number.isFinite(Math.hypot(radial, y)) || (!radial && !y)) return;
      orientation=fromAngles(radial ? Math.atan2(-x,z) : 0,Math.atan2(y,radial));
      fit();
    },
    rotateAboutStructureAxis(vector,angle) {
      if (!Array.isArray(vector) || vector.length!==3 || !vector.every(Number.isFinite) || !Number.isFinite(angle) || !angle) return;
      const scale=Math.max(...vector.map(Math.abs));
      if (!Number.isFinite(scale) || !scale) return;
      const scaled=vector.map(n=>n/scale),length=Math.hypot(...scaled);
      // Projection uses orientation * (point - center). Right multiplication
      // fixes every point on center + t * vector, even after dragging the view.
      orientation=compose(orientation,rotation(scaled.map(n=>n/length),angle));schedule();
    },
    rotateAboutScreenAxis(axisIndex,angle) {
      const axis=IDENTITY[axisIndex];
      if (!axis || !Number.isFinite(angle)) return;
      orientation=compose(rotation(axis,angle),orientation);schedule();
    },
    centerOn(point) { center = options.vacuumCompression?.mapPoint(point) ?? [...point]; panX = panY = 0; schedule(); },
    reset() { orientation=initialOrientation();fit(); },
    zoom: updateZoom,
    showCell(value) { showCell = value; schedule(); },
    setPanMode(value) { panMode = value; },
    setBoxSelection(value) {
      const next=Boolean(value && onBoxPick);
      if (drag && boxMode!==next) {
        if (drag.box) onBoxRect?.(null);
        drag=null;canvas.classList.remove('is-dragging');
      }
      boxMode=next;canvas.classList.toggle('is-box-selecting',boxMode);
    },
    dispose() {
      stopped = true;
      if (raf !== null) win.cancelAnimationFrame(raf);
      stopCanvasResize?.();
      for (const [name, listener] of Object.entries(listeners)) canvas.removeEventListener(name, listener);
    }
  };
}

export function collectSparseBonds(images,bonds,imageAt,filter) {
  const sparse=images.filter(image=>image.bondCandidates);
  if (!bonds.length || !sparse.length) return false;
  const byStart=new Map();
  for (const bond of bonds) {
    if (!byStart.has(bond.i)) byStart.set(bond.i,[]);
    byStart.get(bond.i).push(bond);
  }
  let count=0,limited=false;
  const scene={outside:filter};
  for (const image of sparse) {
    const starts=new Set([...(image.boundaryAtoms ?? []),...(filter?.required ?? [])]);
    for (const index of starts) {
      if (!imageAtomShown(index,image,scene)) continue;
      for (const bond of byStart.get(index) ?? []) {
        if (filter?.keptBond(bond,image.shift)) {image.bondCandidates.add(bond);continue;}
        const targetShift=image.shift.map((n,i)=>n+bond.shift[i]);
        if (!imageAtomShown(bond.j,imageAt(targetShift),scene) || filter?.bond(bond,image.shift,image.retainedOnly,true)===false) continue;
        if (count>=12_000) {limited=true;continue;}
        image.bondCandidates.add(bond);count++;
      }
    }
  }
  return limited;
}

