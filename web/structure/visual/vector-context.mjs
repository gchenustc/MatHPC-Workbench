import {createSurfaceLighting,surfaceRGB} from './materials.mjs';
import {FIXED_LAYER_STRENGTH,immersionCoverage,mixImmersion} from './fixed-layer.mjs';

const esc=s=>String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const n=x=>Number.isFinite(x) ? Math.round(x*10000)/10000 : 0;
const point=(x,y)=>n(x)+' '+n(y);
const hex=value=>'#'+[value&255,value>>>8&255,value>>>16&255].map(c=>c.toString(16).padStart(2,'0')).join('');
const solid=value=>/^(?:#[0-9a-f]{3,8}|rgba?\([\d.,% /]+\)|transparent|white|black)$/i.test(value) ? value : '#64839e';
const numericOpacity=a=>Math.min(1,Math.max(0,n(a)));
const attributes=state=>state.globalAlpha===1 ? '' : ' opacity="'+numericOpacity(state.globalAlpha)+'"';

// Only the primitives used by the viewport are implemented. In particular
// there is no bitmap embedding, external reference, CSS or scripting support.
export function createVectorContext({width,height,crop},measure,maxBytes=60*1024*1024) {
  const parts=[],defs=[],history=[],finishes=new Map();
  let bytes=0,path='',shape=null;
  function emit(text,definition=false) {
    bytes+=text.length;
    if (bytes>maxBytes) throw new Error('矢量图过大，请减少显示对象或改用 PNG。');
    (definition ? defs : parts).push(text);
  }
  function gradient(kind,settings) {
    const stops=[];
    let id;
    return {addColorStop(offset,color){stops.push('<stop offset="'+n(offset)+'" stop-color="'+solid(color)+'"/>');},
      ref(){
        if (!id) {
          id='g'+(defs.length+1);
          emit('<'+kind+'Gradient id="'+id+'" '+settings+'>'+stops.join('')+'</'+kind+'Gradient>',true);
        }
        return 'url(#'+id+')';
      }};
  }
  const paint=value=>typeof value==='string' ? solid(value) : value.ref();
  const stroke=c=>'stroke="'+paint(c.strokeStyle)+'" stroke-width="'+n(c.lineWidth)+'" fill="none"'+
    (c.dash.length ? ' stroke-dasharray="'+c.dash.map(n).join(' ')+'" stroke-dashoffset="'+n(-c.lineDashOffset)+'"' : '')+
    (c.lineCap==='round' ? ' stroke-linecap="round"' : '');
  const circle=(x,y,r)=>'<circle cx="'+n(x)+'" cy="'+n(y)+'" r="'+n(r)+'"';
  function draw(c,outline) {
    if (!shape && !path) return;
    emit((shape || '<path d="'+path+'"')+' '+(outline ? stroke(c) : 'fill="'+paint(c.fillStyle)+'"')+attributes(c) +'/>');
  }
  function text(c,value,x,y,outline) {
    const size=/(\d+(?:\.\d+)?)px/.exec(c.font)?.[1] || '12';
    const anchor=c.textAlign==='center' ? 'middle' : c.textAlign==='right' || c.textAlign==='end' ? 'end' : 'start';
    emit('<text x="'+n(x)+'" y="'+n(y)+'" font-size="'+size+'" font-family="Segoe UI, Microsoft YaHei, sans-serif"'+
      (/^(?:600|bold)/.test(c.font) ? ' font-weight="600"' : '')+' text-anchor="'+anchor+'" '+
      (outline ? stroke(c) : 'fill="'+paint(c.fillStyle)+'"')+attributes(c)+'>'+esc(value)+'</text>');
  }
  const context={
    isVector:true,globalAlpha:1,fillStyle:'#000000',strokeStyle:'#000000',font:'12px system-ui',textAlign:'start',
    lineCap:'butt',lineWidth:1,dash:[],lineDashOffset:0,
    clearRect(){},setTransform(){},
    beginPath(){shape=null;path='';},
    moveTo(x,y){path+='M'+point(x,y);},
    lineTo(x,y){path+='L'+point(x,y);},
    closePath(){path+='Z';},
    arc(x,y,r,from,to) {
      if (Math.abs(to-from)>=2*Math.PI-1e-6) shape=circle(x,y,r);
      else path+='M'+point(x+r*Math.cos(from),y+r*Math.sin(from))+'A'+point(r,r)+' 0 '+(to-from>Math.PI?1:0)+' 1 '+point(x+r*Math.cos(to),y+r*Math.sin(to));
    },
    ellipse(x,y,rx,ry){shape='<ellipse cx="'+n(x)+'" cy="'+n(y)+'" rx="'+n(rx)+'" ry="'+n(ry)+'"';},
    rect(x,y,w,h){shape='<rect x="'+n(x)+'" y="'+n(y)+'" width="'+n(w)+'" height="'+n(h)+'"';},
    fillRect(x,y,w,h){const prev=shape;this.rect(x,y,w,h);draw(this,false);shape=prev;},
    setLineDash(values){this.dash=values;},
    stroke(){draw(this,true);},fill(){draw(this,false);},
    strokeText(str,x,y){text(this,str,x,y,true);},fillText(str,x,y){text(this,str,x,y,false);},
    measureText(str){measure.save();measure.font=this.font;const metrics=measure.measureText(str);measure.restore();return metrics;},
    save(){history.push({...this});},restore(){if (history.length) Object.assign(this,history.pop());},
    createLinearGradient(x1,y1,x2,y2) {
      return gradient('linear','gradientUnits="userSpaceOnUse" x1="'+n(x1)+'" y1="'+n(y1)+'" x2="'+n(x2)+'" y2="'+n(y2)+'"');
    },
    createRadialGradient(fx,fy,fr,cx,cy,r) {
      return gradient('radial','gradientUnits="userSpaceOnUse" cx="'+n(cx)+'" cy="'+n(cy)+'" fx="'+n(fx)+'" fy="'+n(fy)+'" r="'+n(r)+'"');
    },
    startLenses(){this.lensEnd=parts.length;},
    lens(a,b,r,zoom){
      const id='lens'+defs.length;
      emit('<clipPath id="'+id+'">'+circle(b.x,b.y,r)+'/></clipPath>',true);
      emit('<g clip-path="url(#'+id+')"><g transform="translate('+point(b.x,b.y)+') scale('+n(zoom)+') translate('+point(-a.x,-a.y)+')">');
      for(let i=0;i<this.lensEnd;i++)emit(parts[i]);
      emit('</g></g>');
    },
    beginLiquid(excluded) {
      const id='liquid'+defs.length;
      emit('<mask id="'+id+'" maskUnits="userSpaceOnUse" x="'+n(crop.x)+'" y="'+n(crop.y)+'" width="'+n(crop.width)+'" height="'+n(crop.height)+'">'+
        '<rect x="'+n(crop.x)+'" y="'+n(crop.y)+'" width="'+n(crop.width)+'" height="'+n(crop.height)+'" fill="white"/>'+
        excluded.map(p=>circle(p.x,p.y,p.r+1)+' fill="black"/>').join('')+'</mask>',true);
      emit('<g mask="url(#'+id+')">');this.save();
    },
    endLiquid(){this.restore();emit('</g>');},
    // Reuse one editable radial paint per element/finish. Sample the same
    // material along the key-to-shade meridian in object bounding-box units.
    atom(p,color,material,lighting) {
      const wet=p.immersion;
      if (wet) {
        const rgb=surfaceRGB(color),tint=surfaceRGB(wet.color);
        const amount=immersionCoverage(wet,0,0,1,1/Math.max(1,p.r));
        color='#'+rgb.map((v,i)=>mixImmersion(v,tint[i],amount).toString(16).padStart(2,'0')).join('');
      }
      const key=material+'|'+color;
      if (!finishes.has(key)) {
        let fill=solid(color);
        if (material!=='flat' && lighting.intensity) {
          const {colorOf}=createSurfaceLighting(lighting),base=surfaceRGB(color);
          const [x,y]=lighting.lamp,len=Math.hypot(x,y),ux=len ? x/len : 0,uy=len ? y/len : -1;
          const amount=lighting.renderStyle==='dramatic' ? .976 : lighting.renderStyle==='daylight' ? .605 :
            lighting.renderStyle==='classic' ? len : .79;
          const focal=len ? Math.sin(Math.asin(amount)/2) : 0;
          const g=gradient('radial','cx=".5" cy=".5" r=".5" fx="'+n(.5+focal*ux/2)+'" fy="'+n(.5+focal*uy/2)+'"');
          for (const offset of [0,.025,.06,.1,.16,.24,.32,.4,.48,.56,.64,.72,.80,.875,.925,.96,.985,1]) {
            const d=focal-(1+focal)*offset;
            g.addColorStop(offset,hex(colorOf(base,d*ux,d*uy,Math.sqrt(Math.max(0,1-d*d)),material)));
          }
          fill=g.ref();
        }
        finishes.set(key,fill);
      }
      emit(circle(p.x,p.y,p.r)+' data-atom="'+n(p.index+1)+'" fill="'+finishes.get(key)+'"'+attributes(this) +'/>');
    },
    finish() {
      const result='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+
        '" viewBox="'+[crop.x,crop.y,crop.width,crop.height].map(n).join(' ')+'" preserveAspectRatio="none">\n<defs>'+
        defs.join('\n')+'</defs>\n'+parts.join('\n')+'\n</svg>';
      if (new TextEncoder().encode(result).length>maxBytes) throw Error('矢量图过大，请减少显示对象或改用 PNG。');
      return result;
    }
  };
  return context;
}
