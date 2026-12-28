import {visibilityAtomKey,createPeriodicVisibility} from '../periodic-visibility.mjs';
import {periodicDisplayRegion,periodicBoundaryImages,wrapPeriodic,crystalLayer,knownPeriodicAxes,mirrorAtomSample} from '../geometry-edit.mjs';
import {isAngstrom,findBonds} from './bonds.mjs';
import {structureSection,restrictLayer} from './section.mjs';
import {fixedLayer} from './fixed-layer.mjs';
import {displayRadius} from './elements.mjs';
import {PRIMARY_IMAGE,collectSparseBonds} from './viewport.mjs';

const integer=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
export function planMovie(raw,available,canTrace=true){
    const {mode,format,fps,axis,angle,magnification,stamp,dt,width,height,first,last,stride,frames}=raw;
    if(!['spin','path','both'].includes(mode)||!['apng','webm'].includes(format))throw Error('format');
    const trace=mode!=='spin',spin=mode!=='path';
    if(trace&&(!canTrace||!integer(first,1,available)||!integer(last,first+1,available)||!integer(stride,1,last-first)))throw Error('range');
    if(!integer(fps,1,60))throw Error('fps');
    const count=trace?1+Math.floor((last-first)/stride):frames;
    if(!integer(count,2,3600))throw Error('frames');
    if(!integer(width,160,4096)||!integer(height,120,4096)||width*height>8847360)throw Error('size');
    if(spin&&(!integer(axis,0,2)||!Number.isFinite(angle)||Math.abs(angle)>3600))throw Error('angle');
    if(!Number.isFinite(magnification)||magnification<.1||magnification>10)throw Error('zoom');
    if(trace&&['step-time','frame-time'].includes(stamp)&&(!Number.isFinite(dt)||dt<=0||dt>1e9))throw Error('time');
    const loop=spin&&!trace&&angle&&Math.abs(angle%360)<1e-10&&magnification===1;
    const spec={count,width,height,fps,format};
    return {...spec,trace,spin,seconds:count/fps,transparent:format==='apng'&&!!raw.transparent,
        sample(i){
            if(!integer(i,0,count-1))throw Error('range');
            const t=i/(loop?count:count-1);
            const u=raw.ease?(1-Math.cos(t*Math.PI))/2:t;
            return {index:trace?first-1+i*stride:undefined,axis,angle:spin?angle*u*Math.PI/180:0,magnification:magnification**u};
        },
        caption(i,frame,initialStep){
            if(stamp==='none')return '';
            const p=this.sample(i);
            if(!trace)return Math.round(p.angle*180/Math.PI*100)/100+'°';
            const frameText='Frame '+(p.index+1);
            if(stamp==='frame')return frameText;
            if(stamp==='frame-time')return frameText+'   ·   Δt = '+Number((dt*(p.index-first+1)).toPrecision(8))+' fs';
            if(!Number.isSafeInteger(frame.step))throw Error('step');
            if(stamp==='step')return frameText+'   ·   Step '+frame.step;
            if(!Number.isSafeInteger(initialStep)||frame.step<initialStep)throw Error('step');
            return frameText+'   ·   Δt = '+Number(((frame.step-initialStep)*dt).toPrecision(8))+' fs';
        }};
}

export function alignMovieFrame(ref,f,assumeOrder){
    if(!f?.atoms||f.atoms.length!==ref.atoms.length||!f.atoms.length||!!f.explicitIds!==!!ref.explicitIds)throw Error('identity');
    if(isAngstrom(f)!==isAngstrom(ref)||!isAngstrom(f)&&f.units!==ref.units||!!f.cell!==!!ref.cell||
        knownPeriodicAxes(f).some((v,k)=>v!==knownPeriodicAxes(ref)[k]))throw Error('cell');
    if(!ref.explicitIds&&!assumeOrder)throw Error('order');
    const keys=f.atoms.map(visibilityAtomKey),map=new Map(keys.map((k,i)=>[k,i]));
    if(map.size!==keys.length)throw Error('identity');
    const atoms=ref.atoms.map((a,i)=>{
        const j=map.get(visibilityAtomKey(a));
        if(j==null||!f.explicitIds&&i!==j||a.label!==f.atoms[j].label)throw Error('identity');
        map.delete(keys[j]);return f.atoms[j];
    });
    return {...f,atoms};
}

export function movieScene(source,base,config){
    const {range,edges,keepOnly=false,section,visualOnly=false,planes=[],plane,cutoffs,uniform,mic,bondMode,bondKey,hidden,outside,wet}=config;
    const frame=config.wrap&&source.cell&&knownPeriodicAxes(source).some(Boolean)?wrapPeriodic(source).frame:source;
    const {bonds,issue}=base.renderMode==='ball-stick'?findBonds(frame,cutoffs,mic,uniform,bondMode):{bonds:[]};
    if(issue&&!['units','elements','topology','coincident'].includes(issue))throw Error('bonds');
    const outsideMask=createPeriodicVisibility();
    outsideMask.setFrame(frame);outsideMask.restore(outside);
    const filter=frame.cell?outsideMask.view(keepOnly):null;
    const region=periodicDisplayRegion(frame,range),all=new Map(region.images.map(v=>[v.shift.join(','),v]));
    if(edges){
        const added=periodicBoundaryImages(frame,region,edges.unit,edges.thresholds);
        if(added.limited)throw Error('images');
        for(const v of added.images)all.set(v.shift.join(','),{...v,bondCandidates:new Set()});
    }
    for(const v of filter?.images||[])if(!all.has(v.shift.join(',')))
        all.set(v.shift.join(','),{...v,retainedOnly:true,bondCandidates:new Set()});
    const images=[...all.values()],showPrimary=region.includePrimary;
    const at=s=>showPrimary&&!s.some(Boolean)?PRIMARY_IMAGE:all.get(s.join(','));
    const sampled=images.filter(v=>!v.boundaryAtoms).length;
    if(collectSparseBonds(images,bonds,at,filter))throw Error('images');
    const cut=section&&!visualOnly&&section.enabled?structureSection(frame,section):null;
    const sectionGuides=[],sectionGuideStyles=[];
    const seenGuides=new Set();
    const guideKey=result=>{
        const points=(result.polygons??[]).flat().map(point=>point.map(x=>Math.round(x*1e9)/1e9))
            .map(point=>point.join(',')).sort();
        return JSON.stringify(points);
    };
    const addGuides=result=>{
        if(!result.polygons?.length)return;
        const key=guideKey(result);
        if(seenGuides.has(key))return;
        seenGuides.add(key);
        for(const polygon of result.polygons??[]){
            sectionGuides.push(polygon);sectionGuideStyles.push(result.style);
        }
    };
    if(visualOnly&&section&&!section.suppressCurrentPlane){
        try{
            const result=structureSection(frame,{...section,enabled:false,guide:true});
            addGuides(result);
        }catch{}
    }
    for(const value of planes){
        try{
            const result=structureSection(frame,{...value,enabled:false,guide:true});
            addGuides(result);
        }catch{}
    }
    const shell=plane&&crystalLayer(frame,plane);
    const layer=restrictLayer(shell&&plane.mode!=='all'?{...shell,isolate:plane.mode==='only'}:null,cut);
    const model=wet.enabled?fixedLayer(frame,{...wet,radiusFor:(atom,spacing)=>
        (isAngstrom(frame)?displayRadius(atom.element,base.renderMode,base.radiusProfile):.035*spacing)*base.size*(base.styles.get(atom.element)?.size??1)}):null;
    const settings={...base,images,showPrimary,layer,bonds,
        hiddenBonds:hidden.size?new Set(bonds.filter(b=>hidden.has(bondKey(frame,b)))):null,
        sectionGuides:sectionGuides.length?sectionGuides:cut?.polygons,
        sectionGuideStyles,
        sectionGuideStyle:section?.style??cut?.style,sectionClip:cut?.clipEdge,outside:filter,isOutsideAtom:outsideMask.isOutside,requiredMirrorAtoms:filter?.required,
        allowImplicitEndpoints:!edges,repeatImageBonds:keepOnly||sampled*bonds.length<=12000,
        cellGrid:region.images.length?{cell:frame.cell,origin:frame.origin,bounds:region.bounds}:undefined,
        mirrorSample:mirrorAtomSample(frame.atoms.length,sampled,base.visible,-1),physicalGrid:false,
        fixedLayer:model&&!model.reason?{...model,includeBonds:wet.includeBonds,liquidColor:wet.liquidColor,atomTint:wet.atomTint}:null,
        plane:shell&&plane.show?shell.polygon:null,cutPlane:false,markKeptAtoms:false,
        selectedBond:null,selectedBondImage:null,selectionHighlight:null,previewSites:null,isAtomSelected:null,isBondSelected:null,
        analysisLines:[],analysisPoints:[],fieldFaces:null,coordination:null,paths:null,
        atomColor:config.colors?(a,i)=>config.colors[i]:null,
        bondOpacityFor:config.bondOpacity.size?b=>config.bondOpacity.get(bondKey(frame,b)):null};
    return {source:frame,settings,clean:true};
}
