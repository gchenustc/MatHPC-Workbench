// Standalone, print-friendly SVG. Curves already carry their physical axes
// and segment boundaries. Never join two segments or bridge a missing value.
const colors=['#185ad0','#c75216','#007a68','#734bb3','#ad315c','#046e98','#606c1b','#594535'];
const coord=v=>v.toFixed(2);
export function escapeHtml(value){
  return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
export function fmt(v,precision=6){
  if(!Number.isFinite(v))return '—';
  if(v===0)return '0';
  return String(+v.toPrecision(precision));
}
// Keep the endpoints and both vertical extremes per bucket. Limits are for
// the illustration only, never the exported values or summary statistics.
function reduceLine(points,max){
  if(points.length<=max)return points;
  const output=[points[0]],step=(points.length-2)/Math.floor((max-2)/2);
  for(let i=1;i<points.length-1;i+=step){
    let low=Math.floor(i),high=low;
    const last=Math.min(points.length-1,Math.floor(i+step));
    for(let j=low+1;j<last;j++){
      if(points[j][1]<points[low][1])low=j;
      if(points[j][1]>points[high][1])high=j;
    }
    output.push(points[Math.min(low,high)]);
    if(low!==high)output.push(points[Math.max(low,high)]);
  }
  output.push(points.at(-1));
  return output;
}
export function reportFigure(chart,tr){
  if(!chart)return '';
  const {curves,xLabel,title}=chart,esc=escapeHtml;
  let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity,decimated=false;
  const groups=[],budget=Math.max(32,Math.floor(3500/Math.max(1,curves.length)));
  for(const curve of curves){
    let group=[];
    const flush=()=>{
      if(!group.length)return;
      if(group.length>budget)decimated=true;
      groups.push({points:reduceLine(group,budget),label:curve.label||'',markers:curve.markers,
        scatter:curve.pointsOnly,hollow:curve.hollow});
      group=[];
    };
    for(let i=0;i<curve.x.length;i++){
      const a=curve.x[i],b=curve.y[i];
      if(!Number.isFinite(a)||!Number.isFinite(b)){flush();continue;}
      xmin=Math.min(a,xmin);xmax=Math.max(a,xmax);ymin=Math.min(b,ymin);ymax=Math.max(b,ymax);
      group.push([a,b]);
    }
    flush();
  }
  if(!groups.length)return '';
  const left=110,right=805,top=18,bottom=207;
  const x=v=>xmin===xmax?(left+right)/2:left+(v-xmin)/(xmax-xmin)*(right-left);
  const y=v=>ymin===ymax?(top+bottom)/2:bottom-(v-ymin)/(ymax-ymin)*(bottom-top);
  const ticks=(lo,hi)=>lo===hi?[lo]:[lo,(hi+lo)/2,hi];
  const tick=(v,lo,hi)=>esc(lo!==hi&&fmt(lo)===fmt(hi)?fmt(v,13):fmt(v));
  const guides=ticks(ymin,ymax).map(v=>'<path class="guide" d="M'+left+' '+coord(y(v))+'H'+right+'"/><text x="100" y="'+coord(y(v)+4)+'" text-anchor="end">'+tick(v,ymin,ymax)+'</text>').join('')+
    ticks(xmin,xmax).map(v=>'<text x="'+coord(x(v))+'" y="230" text-anchor="middle">'+tick(v,xmin,xmax)+'</text>').join('');
  const names=new Map();
  const shapes=groups.map(({points,label,markers,scatter,hollow})=>{
    if(!names.has(label))names.set(label,colors[names.size%colors.length]);
    const color=names.get(label);
    const path=points.map(([a,b],i)=>(i?'L':'M')+coord(x(a))+' '+coord(y(b))).join(' ');
    const pointsOnly=scatter||points.length===1;
    const paint=hollow?'fill="none" stroke="'+color+'" stroke-width="2"':'fill="'+color+'"';
    const dots=pointsOnly||markers&&points.length*groups.length<=100?points.map(([a,b])=>
      '<circle cx="'+coord(x(a))+'" cy="'+coord(y(b))+'" r="3.5" '+paint+'><title>'+esc(label)+' · '+fmt(a)+' / '+fmt(b)+'</title></circle>').join(''):'';
    return (pointsOnly?'':'<path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>')+dots;
  }).join('');
  const legend=names.size<=8?[...names].filter(([name])=>name).map(([name,c])=>'<span><i style="background:'+c+'"></i>'+esc(name)+'</span>').join(''):
    '<span>'+names.size+tr(' 条曲线，逐条数值见结果包。',' series. See the result archive for individual values.')+'</span>';
  return '<figure><figcaption>'+esc(title)+'</figcaption><svg viewBox="0 0 865 267" role="img" aria-label="'+esc(title+' · '+xLabel)+'" xmlns="http://www.w3.org/2000/svg">'+
    guides+'<path class="axis" d="M'+left+' '+top+'V'+bottom+'H'+right+'"/>'+shapes+
    '<text x="457" y="259" text-anchor="middle">'+esc(xLabel)+'</text></svg><div class="legend">'+legend+'</div>'+
    (decimated?'<p class="small">'+tr('图形保留分段极值，完整数据见结果包。','Plot reduced to local extremes. Full values are in the archive.')+'</p>':'')+'</figure>';
}
