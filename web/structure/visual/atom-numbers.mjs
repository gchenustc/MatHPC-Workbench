// Ordinals belong to the current frame, not to its visible subset or atom IDs.
// A translated image uses its original atom index.
export const MAX_ATOM_NUMBERS=300;

export function atomNumberLookup(atoms,{mode,element}={}) {
    if(mode==='global')return i=>String(i+1);
    if(mode!=='element')return null;
    const counts=new Map(),serials=new Uint32Array(atoms.length);
    for(let i=0;i<atoms.length;i++){
        const symbol=atoms[i].element||'X';
        if(element&&element!==symbol)continue;
        const rank=(counts.get(symbol)||0)+1;
        counts.set(symbol,rank);serials[i]=rank;
    }
    return i=>serials[i] ? (atoms[i].element||'X')+serials[i] : '';
}

function occluded(p,neighbors){
    const z=p.z+(p.surfaceRing?0:p.depthRadius);
    for(const q of neighbors){
        if(q===p||q.surfaceRing||q.opacity<1)continue;
        const r2=((p.x-q.x)**2+(p.y-q.y)**2)/(q.r*q.r);
        if(r2<1&&q.z+q.depthRadius*Math.sqrt(1-r2)>z+1e-10)return true;
    }
    return false;
}

// The viewport provides projected, drawn atoms in painter's order. Work from
// the front and suppress colliding captions without altering hit-test targets.
export function paintAtomNumbers(ctx,points,lookup,{w,h,light,nearby}){
    const occupied=[];
    ctx.save();
    try {
        ctx.font='600 12px system-ui';ctx.textAlign='center';ctx.lineWidth=3;
        ctx.setLineDash([]);ctx.lineJoin='round';
        ctx.strokeStyle=light?'#fff':'#0c1522';
        ctx.fillStyle=light?'#182637':'#f4f7ff';
        for(let i=points.length-1;i>=0&&occupied.length<MAX_ATOM_NUMBERS;i--){
            const p=points[i];
            if(p.x<0||p.x>w||p.y<0||p.y>h)continue;
            const text=lookup(p.index);
            if(!text)continue;
            // Keep the whole ordinal and its outline inside the canvas even when
            // toggled after fitting. Only the label moves, never the pick target.
            const half=ctx.measureText(text).width/2+3;
            if(w<2*half||h<18)continue;
            const x=Math.max(half,Math.min(w-half,p.x)),y=Math.max(9,Math.min(h-9,p.y));
            if(occupied.some(b=>Math.abs(b.y-y)<16&&Math.abs(b.x-x)<half+b.half))continue;
            if(occluded(p,nearby(p)))continue;
            occupied.push({x,y,half});
            ctx.strokeText(text,x,y+4);ctx.fillText(text,x,y+4);
        }
    } finally {ctx.restore();}
    return occupied.length;
}
