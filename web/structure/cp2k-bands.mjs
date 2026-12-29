const real=token=>token?.trim() ? Number(token.replace(/[dD]/,'e')) : NaN;
const finite=Number.isFinite;
const close=(a,b,tolerance=1e-6)=>a.every((value,i)=>Math.abs(value-b[i])<=tolerance);
const esc=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[char]);
const format=n=>Number(n.toPrecision(8)).toString();

export function parseCp2kBands(text) {
  const groups=[];
  let group=[],set,point,hasSpinTwo=false,dropped=0,count=0;
  function finishGroup() {
    // CP2K uses one spin count for every k-point set in the same sweep.
    const confirmed=hasSpinTwo ? group.filter(row=>row.spins.length===2) : group;
    dropped+=group.length-confirmed.length;
    if (confirmed.length) groups.push(confirmed);
    group=[];hasSpinTwo=false;
  }
  function complete() {
    if (!set) return;
    const spins=[...new Set(set.points.map(point=>point.spin))].sort();
    const ordered=spins.map(spin=>set.points.filter(point=>point.spin===spin));
    if (set.bad || set.special.length!==set.nSpecial || ![1,2].includes(spins.length) || spins[0]!==1 ||
        spins.length===2 && spins[1]!==2 || ordered.some(points=>points.length!==set.nPoints ||
          points.some((point,i)=>point.index!==i+1 || point.bands.length!==set.nBands ||
            !close(point.k,ordered[0][i].k)))) dropped++;
    else {
      set.spins=spins;set.paths=ordered;group.push(set);
    }
    set=point=undefined;
  }
  let lineNumber=0;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    lineNumber++;
    const line=raw.trim();
    const head=/^#\s*Set\s+(\d+):\s*(\d+) special points,\s*(\d+) k-points,\s*(\d+) bands/i.exec(line);
    if (head) {
      const [id,nSpecial,nPoints,nBands]=head.slice(1).map(Number);
      const previous=set?.id;
      complete();
      if (previous!==undefined && id<=previous) finishGroup();
      if (nSpecial<1 || nPoints<1 || nBands<1 || nPoints*nBands>1_500_000)
        throw Error('CP2K 能带块的点数或带数超出支持范围。');
      set={id,nSpecial,nPoints,nBands,special:[],points:[],headerLine:lineNumber};continue;
    }
    if (!set || !line) continue;
    const tokens=line.split(/\s+/);
    const special=/^#\s*Special point\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*?)$/i.exec(line);
    if (special) {
      const k=special.slice(2,5).map(real);
      if (Number(special[1])!==set.special.length+1 || !k.every(finite)) set.bad=true;
      else set.special.push({k,label:special[5] || 'k'+special[1],line:lineNumber});
      continue;
    }
    const marker=/^#\s*Point\s+(\d+)\s+Spin\s+(\d+):\s*(.+)$/i.exec(line);
    if (marker) {
      if (+marker[2]===2) hasSpinTwo=true;
      const [a,b,c,weight]=marker[3].trim().split(/\s+/).map(real);
      if (![a,b,c].every(finite)) {set.bad=true;point=undefined;continue;}
      point={index:+marker[1],spin:+marker[2],k:[a,b,c],weight,bands:[],line:lineNumber};set.points.push(point);continue;
    }
    if (!point || line.startsWith('#')) continue;
    const [id,energy,occupation]=tokens.map(real);
    if (tokens.length!==3 || id!==point.bands.length+1 || !finite(energy) || !finite(occupation)) {set.bad=true;continue;}
    if (++count>1_500_000) throw Error('能带文件超过 150 万个本征值。');
    point.bands.push({id,energy,occupation});
  }
  complete();finishGroup();
  if (!groups.length) throw Error('未读到完整的 CP2K .bs 路径与占据数据。请在 BAND_STRUCTURE 中设置 FILE_NAME。');
  return {groups,dropped};
}

export function bandPath(sets,spin=0) {
  const ticks=[],paths=[],specialPoints=[];
  let length=0, offset=0;
  for (const set of sets) {
    const first=set.paths[0];
    const distance=first.map((point,i)=>{
      if (i) length+=Math.hypot(...point.k.map((value,j)=>value-first[i-1].k[j]));
      return length;
    });
    // A path can return to the same k position. Never reuse an earlier sample
    // or move the cursor past a later valid label when one declaration is missing.
    let next=0;
    for (const [index,node] of set.special.entries()) {
      let found=next;
      while (found<first.length && !close(first[found].k,node.k,1e-5)) found++;
      const evidence={set:set.id,ordinal:index+1,line:node.line,k:node.k,label:node.label};
      if (found<first.length) {
        evidence.point=first[found].index;
        evidence.pointLine=first[found].line;
        evidence.at=distance[found];
        const label=node.label.replace(/^gamma$/i,'Γ');
        const last=ticks.at(-1);
        if (last && Math.abs(last.at-distance[found])<1e-12 && !last.label.split(' | ').includes(label)) last.label+=' | '+label;
        else if (!last || last.at!==distance[found]) ticks.push({label,at:distance[found]});
        next=found+1;
      }
      specialPoints.push(evidence);
    }
    for (const setPoints of set.paths) if (!spin || spin===setPoints[0].spin)
      paths.push({set:set.id,fullOccupation:set.spins.length===2 ? 1 : 2,
        points:setPoints.map((point,i)=>({...point,x:distance[i],ordinal:offset+i}))});
    offset+=first.length;
  }
  return {paths,ticks,length,specialPoints};
}

export function sampledBandEdges(paths) {
  let vmax,cmin,partial=false;
  for (const {set,points,fullOccupation} of paths) for (const point of points) for (const band of point.bands) {
    if (band.occupation>1e-5 && Math.abs(band.occupation-fullOccupation)>1e-5) partial=true;
    const item={...band,spin:point.spin,k:point.k,x:point.x,index:point.index,set};
    if (band.occupation>1e-5) {if (!vmax || band.energy>vmax.energy) vmax=item;}
    else if (!cmin || band.energy<cmin.energy) cmin=item;
  }
  return {vmax,cmin,partial,gap:!partial && vmax && cmin ? cmin.energy-vmax.energy : undefined};
}

export function cp2kBandSvg({path,edges,low,high,zero=0,dos=[],labels=[],english=false,record,recordCount}) {
  const width=960,left=89,top=33,bottom=486,right=dos.length ? 654 : 910,end=918,gap=24;
  const x=n=>path.length ? left+(right-left)*n/path.length : (left+right)/2;
  const y=n=>bottom-(bottom-top)*(n-low)/(high-low);
  const colors=['#266bc7','#b6494b','#146856','#8e49b2','#a06522','#50771e'];
  const channels=[...new Set(path.paths.map(({points})=>points[0].spin))];
  const projected=labels.map((text,i)=>[text,colors[(i+2)%colors.length],i>=colors.length?'6 3':'']);
  const legend=[...channels.map(spin=>[(english?'Spin channel ':'自旋通道 ')+spin,colors[spin-1]]),...projected];
  const height=560+Math.ceil(legend.length/2)*20;
  const stroke=(x1,y1,x2,y2,color='#d9e2ee',dash='')=>'<path d="M'+x1+' '+y1+'L'+x2+' '+y2+'" stroke="'+color+'"'+(dash ? ' stroke-dasharray="'+dash+'"' : '')+'/>';
  const label=(x,y,value,anchor='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'">'+esc(value)+'</text>';
  const poly=(points,color,dash='')=>'<path d="'+points.map(([x,y],i)=>(i ? 'L' : 'M')+x.toFixed(2)+' '+y.toFixed(2)).join('')+
    '" stroke="'+color+'" stroke-width="1.2"'+(dash?' stroke-dasharray="'+dash+'"':'')+' fill="none"/>';
  const parts=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'" width="'+width+'" height="'+height+'">',
    '<rect width="100%" height="100%" fill="#fff"/>','<defs><clipPath id="b"><rect x="'+left+'" y="'+top+'" width="'+(right-left)+'" height="'+(bottom-top)+'"/></clipPath>'+
    '<clipPath id="d"><rect x="'+(right+gap)+'" y="'+top+'" width="'+(end-right-gap)+'" height="'+(bottom-top)+'"/></clipPath></defs>',
    '<g fill="#23384f" font-family="sans-serif" font-size="13">'];
  const missing=path.specialPoints?.filter(node=>node.point===undefined) ?? [];
  if (record) parts.push(label(left,19,(english?'Record ':'记录 ')+record+'/'+recordCount+' · E₀ = '+format(zero)+' eV','start'));
  if (missing.length) {
    const warning=(english?'Unmatched k labels · ':'未定位高对称点 · ')+missing.length;
    parts.push('<g fill="#914826"><title>'+esc(missing.map(n=>n.label).join(', '))+'</title>',
      label(end,19,warning,'end'),'</g>');
  }
  for (let i=0;i<=6;i++) {
    const score=low+(high-low)*i/6;
    parts.push(stroke(left,y(score),right,y(score)),label(left-10,y(score)+4,format(score),'end'));
    if (dos.length) parts.push(stroke(right+gap,y(score),end,y(score)));
  }
  for (const node of path.ticks) parts.push(stroke(x(node.at),top,x(node.at),bottom),label(x(node.at),bottom+20,node.label));
  parts.push(stroke(left,top,left,bottom,'#394d62'),stroke(left,bottom,right,bottom,'#394d62'),
    label((left+right)/2,bottom+49,english?'k path (fractional reciprocal coordinates)':'k 路径（倒格矢分量距离）'),
    '<text x="26" y="260" text-anchor="middle" transform="rotate(-90 26 260)">'+(english?'Energy (eV)':'能量（eV）')+'</text>',
    '<g clip-path="url(#b)">');
  if (low<=0 && high>=0) parts.push(stroke(left,y(0),right,y(0),'#77879b','5 4'));
  let pointsDrawn=0;
  for (const {points} of path.paths) for (const {id} of points[0].bands) {
    const values=points.map(point=>point.bands[id-1].energy-zero);
    if (values.every(n=>n<low) || values.every(n=>n>high)) continue;
    pointsDrawn+=points.length;
    if (pointsDrawn>160000) throw Error('图中能带点过多，请缩小能量范围或选择单个自旋。');
    const color=colors[points[0].spin-1];
    if (points[0].x===points.at(-1).x) {
      // One k position has no line length. Draw its samples at the measured
      // energy, including partially occupied states with no band-edge marker.
      for (const value of values) if (value>=low && value<=high)
        parts.push('<circle cx="'+x(points[0].x)+'" cy="'+y(value)+'" r="2.7" fill="'+color+'"/>');
    } else parts.push(poly(values.map((value,i)=>[x(points[i].x),y(value)]),color));
  }
  for (const [tag,row] of [['VBM',edges.vmax],['CBM',edges.cmin]]) if (!edges.partial && row) {
    const xx=x(row.x),yy=y(row.energy-zero),flip=xx>right-45;
    if (yy<top || yy>bottom) continue;
    parts.push('<circle cx="'+xx+'" cy="'+yy+'" r="4" fill="#d17d24"/>',
      label(xx+(flip?-7:7),yy<top+20?yy+16:yy-6,tag,flip?'end':'start'));
  }
  parts.push('</g>');
  if (dos.length) {
    let minDos=0,maxDos=0;
    for (const row of dos) for (let i=0;i<labels.length;i++) {
      const value=row['dos'+i];
      if (!finite(value)) throw Error('投影曲线含非有限数值，请检查权重和展宽。');
      minDos=Math.min(minDos,value);maxDos=Math.max(maxDos,value);
    }
    // Scale before subtracting so a finite signed extent cannot overflow.
    const leftDos=right+gap,scale=Math.max(-minDos,maxDos),mid=(leftDos+end)/2;
    const px=value=>scale ? leftDos+(end-leftDos)*(value/scale-minDos/scale)/(maxDos/scale-minDos/scale) : mid;
    parts.push(stroke(leftDos,top,leftDos,bottom,'#394d62'),stroke(leftDos,bottom,end,bottom,'#394d62'),
      label(mid,bottom+49,english?'PDOS (states/eV)':'PDOS（states/eV）'));
    if (scale) {
      parts.push(label(leftDos,bottom+20,format(minDos),'start'),label(end,bottom+20,format(maxDos),'end'));
      if (minDos<0 && maxDos>0) {
        const origin=px(0);
        parts.push(stroke(origin,top,origin,bottom,'#77879b','5 4'));
        if (origin-leftDos>8*format(minDos).length+8 && end-origin>8*format(maxDos).length+8)
          parts.push(label(origin,bottom+20,'0'));
      }
    } else parts.push(label(mid,bottom+20,english?'Zero PDOS in this range':'当前能区 PDOS 全为零'));
    parts.push('<g clip-path="url(#d)">');
    for (const [i,[,color,dash]] of projected.entries())
      parts.push(poly(dos.map(row=>[px(row['dos'+i]),y(row.ev)]),color,dash));
    parts.push('</g>');
  }
  for (const [i,[text,color,dash]] of legend.entries()) {
    const at=left+(i%2)*429,yy=557+Math.floor(i/2)*20;
    parts.push(stroke(at,yy-4,at+16,yy-4,color,dash),label(at+23,yy,text.length>48 ? text.slice(0,47)+'…' : text,'start'));
  }
  parts.push('</g></svg>');
  return {text:parts.join(''),width,height};
}

export function cp2kBandDat(path,{source,zero,low,high,dos=[],labels=[],record,recordCount,headerLine,spinFilter,zeroSource,sigma,projections=[]}) {
  const safe=value=>String(value).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ');
  const rows=['# CP2K '+safe(source),'# energy_zero_eV '+zero,'# displayed_energy_range_eV '+low+' '+high];
  if (record) rows.push('# band_record '+record+' of '+recordCount);
  if (headerLine) rows.push('# band_header_line '+headerLine);
  if (spinFilter!==undefined) rows.push('# spin_filter '+(spinFilter||'all'));
  if (zeroSource) rows.push('# energy_zero_source '+safe(zeroSource));
  for (const node of path.specialPoints ?? []) {
    const match=node.point===undefined?'unmatched':'matched point='+node.point+' point_line='+(node.pointLine??'?')+' distance_frac='+node.at;
    rows.push('# k_special set='+node.set+' ordinal='+node.ordinal+' line='+(node.line??'?')+
      ' k_frac='+node.k.join(',')+' status='+match+' label='+safe(node.label));
  }
  rows.push('set\tk_point\tspin\tk_frac_a\tk_frac_b\tk_frac_c\tpath_frac_distance\tband\tenergy_raw_eV\tenergy_aligned_eV\toccupation');
  for (const {set,points} of path.paths) for (const point of points) for (const band of point.bands)
    rows.push([set,point.index,point.spin,...point.k,point.x,band.id,band.energy,band.energy-zero,band.occupation].join('\t'));
  if (dos.length) {
    rows.push('');
    if (finite(sigma)) rows.push('# pdos_gaussian_sigma_eV '+sigma);
    for (const [i,label] of labels.entries()) {
      const trace=projections[i],block=trace?.block;
      const metadata=block?' EF_Ha='+block.fermi+' header_line='+block.headerLine+' iteration='+block.iteration+
        ' spin_label='+safe(trace.spin || 'unspecified')+' filename_spin='+safe(block.spin || 'unspecified')+
        ' columns='+trace.indices.map(index=>index+1).join(','):'';
      rows.push('# dos'+i+' '+safe(label)+metadata);
    }
    rows.push('pdos_energy_aligned_eV\t'+labels.map((_,i)=>'dos'+i+'_states_per_eV').join('\t'),
      ...dos.map(row=>[row.ev,...labels.map((_,i)=>row['dos'+i])].join('\t')));
  }
  return rows.join('\n')+'\n';
}
