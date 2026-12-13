import {coordinateTransform} from './geometry-edit.mjs';
import {nearestImageSolver,sub,imagePosition} from './visual/bonds.mjs';
import {currentSites} from './network-series.mjs';
import {networkColors,groupColor,eventColors} from './evolution-data.mjs';

const plus=(a,b)=>a.map((v,k)=>v+b[k]);
const minus=(a,b)=>a.map((v,k)=>v-b[k]);
const zero=[0,0,0];
const ringTint='#e4a226';
const inactive='#94a3b8';

export function mappedEvents(scan,frame,items){
    const map=currentSites(scan,frame);
    return items.map(event=>{
        const {i,j,pair}=scan.intervals[event.ref];
        return {i:map[i],j:map[j],pair,formed:event.formed};
    });
}

export function networkPaint(detail,frame,{mode='dimension',cluster,ringSize,example,events=[]}){
    const {group,dim,rings,axes}=detail,lines=[],hits=new Set();
    let color;
    if(mode==='cluster'){
        for(let i=0;i<group.length;i++)if(group[i]===cluster)hits.add(i);
        color=(_,i)=>group[i]===cluster?'#f2ad24':groupColor(group[i]);
    }else if(mode==='rings'){
        const counts=rings.members?.[ringSize];
        if(example){
            for(let k=0;k<example.length;k++){
                const a=example[k],b=example[(k+1)%example.length];
                hits.add(a.i);
                lines.push({i:a.i,j:b.i,start:a.s,end:b.s,color:ringTint});
            }
        }else if(counts)for(let i=0;i<counts.length;i++)if(counts[i])hits.add(i);
        color=(_,i)=>hits.has(i)?ringTint:inactive;
    }else if(mode==='events'){
        const flags=new Uint8Array(group.length);
        const nearest=nearestImageSolver(frame.cell,axes);
        for(const {i,j,formed} of events){
            if(i<0 || j<0)continue;
            const type=formed?1:2;
            flags[i]|=type;flags[j]|=type;
            hits.add(i);hits.add(j);
            if(lines.length>=500)continue;
            const image=nearest(sub(frame.atoms[j].position,frame.atoms[i].position));
            if(image)lines.push({i,j,start:zero,end:image.shift,color:eventColors[type-1],broken:!formed});
        }
        color=(_,i)=>eventColors[flags[i]-1]||inactive;
    }else if(mode==='dimension')color=(_,i)=>networkColors[dim[i]];

    // Use the same translation for every point of an example, including a
    // loop through several images of a single source site. Rebase wrapped
    // display coordinates so a boundary contact never spans the box.
    function drawing(display,shown){
        if(!color || !lines.length)return {color,lines:[]};
        const base=(display.cell && frame!==display)?coordinateTransform(display.cell):null;
        const wrap=i=>base?base.toFractional(sub(frame.atoms[i].position,display.atoms[i].position)).map(Math.round):zero;
        const anchor=mode==='rings'?wrap(lines[0].i):null;
        const result=[];
        for(const {i,j,start,end,color,broken} of lines){
            const orig=anchor||wrap(i);
            const a=minus(plus(start,wrap(i)),orig),b=minus(plus(end,wrap(j)),orig);
            if(!shown(i,a) || !shown(j,b))continue;
            const isPrimary=!a.some(Boolean);
            result.push({indices:isPrimary && !broken?[i,j]:undefined,from:imagePosition(display,i,a),to:imagePosition(display,j,b),
                shift:b,color,width:broken?3.2:5,opacity:.98,dash:broken?[6,5]:null});
        }
        return {color,lines:result};
    }
    return {color,drawing,hits,limited:mode==='events' && events.length>500};
}
