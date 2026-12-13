// E = a dk² + b dk + c in eV, dk in Å⁻¹. hbar² / (2 m_e) in eV Å².
export const kineticCoefficient=3.809982116;
const bad=issue=>{throw Object.assign(Error(issue),{issue});};
const sq=v=>v*v;
const sum=(rows,fn)=>rows.reduce((s,r)=>s+fn(r),0);
export function pathSection(path,k){
    if(path?.kind!=='line'||!path.positions?.length)bad('distance');
    if(!Number.isSafeInteger(k)||k<1||k>path.positions.length)bad('k');
    let first=k,last=k;
    while(first>1&&!path.gaps[first-1])first--;
    while(last<path.positions.length&&!path.gaps[last])last++;
    const dir=path.directions?.find(d=>d.first===first);
    return {first,last,unit:dir?.unit,labels:dir?.labels};
}
export function suggestedWindow(path,k,n=7){
    const s=pathSection(path,k);
    if(!Number.isInteger(n)||n<3||n>301)bad('window');
    const first=Math.max(s.first,Math.min(k-Math.floor(n/2),s.last-n+1));
    return {first,last:Math.min(s.last,first+n-1)};
}
export function samePathSites(bands,path,k){
    if(path?.kind!=='line'||!bands?.points?.[k-1])return [];
    const start=bands.points[k-1];
    return bands.points.flatMap((row,i)=>{
        if(!start.slice(0,3).every((v,j)=>Math.abs(v-row[j]-Math.round(v-row[j]))<1e-6))return [];
        return [{k:i+1,...pathSection(path,i+1)}];
    });
}
// Orthogonalize the quadratic against the constant and linear terms after
// scaling both variables around the selected sample. Large energy offsets
// and tiny reciprocal intervals then avoid loss of significance.
export function fitParabola(xs,ys){
    const n=xs.length;
    if(n!==ys.length||n<3||n>301)bad('count');
    const x0=xs[0],y0=ys[0],w=xs[n-1]-x0;
    if(!(w>1e-10)||!Number.isFinite(w))bad('spacing');
    const points=Array.from(xs,(x,i)=>{
        if(!Number.isFinite(x)||!Number.isFinite(ys[i]) || i && x-xs[i-1]<=1e-12)bad('spacing');
        return {u:(x-x0)/w,v:ys[i]-y0};
    });
    const mu=sum(points,p=>p.u)/n,mv=sum(points,p=>p.v)/n;
    for(const p of points){p.u-=mu;p.v-=mv;}
    const xx=sum(points,p=>sq(p.u)),tilt=sum(points,p=>p.u**3)/xx,center=xx/n;
    for(const p of points)p.q=p.u*p.u-tilt*p.u-center;
    const qq=sum(points,p=>sq(p.q));
    if(!(qq>1e-12))bad('spacing');
    const d2=sum(points,p=>p.q*p.v)/qq,d1=sum(points,p=>p.v*p.u)/xx-tilt*d2,d0=mv-center*d2;
    const residual=sum(points,p=>sq(p.v-d2*(sq(p.u)-center)-d1*p.u));
    const variance=sum(points,p=>p.v*p.v);
    if(!Number.isFinite(variance)||variance<1e-18||Math.abs(d2)<Math.max(1e-10,1e-8*Math.sqrt(variance/n)))bad('flat');
    const a=d2/(w*w),b=d1/w-2*a*(mu*w+x0),c=y0+d0-d1*(mu+x0/w)+a*sq(mu*w+x0);
    const vertex=-b/(2*a),evaluate=x=>(a*x+b)*x+c;
    const mass=kineticCoefficient/a,rsq=1-residual/variance,rms=Math.sqrt(residual/n);
    if(![a,b,c,vertex,mass,rsq,rms].every(Number.isFinite))bad('flat');
    return {a,b,c,mass,vertex,vertexEnergy:evaluate(vertex),rsq,rms,evaluate,
        relativeError:n>3?Math.sqrt(residual/(n-3)/qq)/Math.abs(d2):undefined};
}
export function fitBandMass({bands,path,incar,center,band,spin=0,first,last,offset=0,role='manual'}){
    if(incar?.mode===0)bad('md');
    if(!bands || !Number.isFinite(offset))bad('bands');
    const section=pathSection(path,center);
    if(!Number.isInteger(band)||band<1||band>bands.nb||!Number.isInteger(spin)||spin<0||spin>=bands.spin)bad('band');
    if(!Number.isInteger(first)||!Number.isInteger(last)||first>center||last<center||last-first>300)bad('window');
    if(first<section.first||last>section.last)bad('gap');
    if(last-first<2)bad('count');
    if(incar?.noncollinear && bands.spin!==1)bad('spin');
    const rows=[],origin=path.positions[center-1],energies=bands.energies[spin];
    let separation=Infinity,partial=false,minStep=Infinity,previous;
    const maxOcc=incar?.noncollinear || bands.spin===2?1:2;
    for(let k=first;k<=last;k++){
        const idx=(k-1)*bands.nb+band-1;
        const dk=path.positions[k-1]-origin,e=energies[idx],occ=bands.occupations[spin][idx];
        if(!Number.isFinite(e)||!Number.isFinite(occ))bad('bands');
        if(Math.abs(occ)>5e-3 && Math.abs(occ-maxOcc)>5e-3)partial=true;
        if(band>1)separation=Math.min(separation,e-energies[idx-1]);
        if(band<bands.nb)separation=Math.min(separation,energies[idx+1]-e);
        if(previous!=null)minStep=Math.min(minStep,dk-previous);
        rows.push({k,dk,coords:bands.points[k-1].slice(0,3),raw:e,e:e-offset,occupation:occ});
        previous=dk;
    }
    const fit=fitParabola(rows.map(p=>p.dk),rows.map(p=>p.e));
    const warnings=[],left=rows[0].dk,right=rows.at(-1).dk;
    if(incar==null)warnings.push('noIncar');
    if(first===center||last===center)warnings.push('oneSide');
    if(rows.length<5)warnings.push('few');
    if(separation<.01)warnings.push('degenerate');
    if(partial)warnings.push('partial');
    if(role==='vbm'&&fit.a>0 || role==='cbm'&&fit.a<0)warnings.push('sign');
    if(fit.vertex<left-.5*minStep||fit.vertex>right+.5*minStep||Math.abs(fit.vertex)>minStep*1.05)
        warnings.push('offCenter');
    if(fit.rsq<.99||fit.relativeError>.15)warnings.push('quality');
    const unreliable=warnings.some(k=>['sign','offCenter','quality','degenerate','partial'].includes(k));
    for(const row of rows){row.fitted=fit.evaluate(row.dk);row.residual=row.e-row.fitted;}
    return {rows,fit,origin,section,first,last,center,band,spin,role,offset,warnings,separation,
        unreliable,carrier:unreliable?'curvature':fit.mass>0?'electron':'hole'};
}
export function massDat(result){
    const {rows,fit,section,first,last,center,band,spin,role,offset,warnings,carrier}=result;
    const lines=['# MatHPC directional curvature | E = a dk^2 + b dk + c | energies in eV, dk in 1/angstrom',
        '# reference_eV='+offset+' center='+center+' band='+band+' spin_column='+(spin+1)+' role='+role,
        '# segment='+section.first+'-'+section.last+' window='+first+'-'+last+' direction_cartesian='+(section.unit?.join(' ')||'unknown'),
        '# a='+fit.a+' b='+fit.b+' c='+fit.c+' R2='+fit.rsq+' RMS_eV='+fit.rms+' vertex_dk='+fit.vertex,
        '# signed_curvature_mass_me='+fit.mass+' interpretation='+carrier+
            (carrier==='curvature'?'':' carrier_mass_me='+Math.abs(fit.mass)),
        '# diagnostics='+warnings.join(','),
        'k_index\tkx\tky\tkz\tdk_A^-1\tenergy_raw_eV\tenergy_aligned_eV\tfit_eV\tresidual_eV\toccupation'];
    for(const p of rows)lines.push([p.k,...p.coords,p.dk,p.raw,p.e,p.fitted,p.residual,p.occupation].join('\t'));
    return lines.join('\n')+'\n';
}
