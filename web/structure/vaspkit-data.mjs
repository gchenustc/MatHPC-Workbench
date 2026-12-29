import {bare,lines,number,count,fail,resultType,datFile,atomSpec} from './spectra-core.mjs';

const spinOf=s=>/(?:^|[-_.])(?:up|u|spin1)$/i.test(s)?'up':/(?:^|[-_.])(?:dw|down|dn|spin2)$/i.test(s)?'down':'';
const stripSpin=s=>s.replace(/[-_.](?:up|dw|down|dn|spin[12])$/i,'');
const stem=name=>bare(name).replace(/\.dat$/i,'');
const valHeader=s=>s.replace(/^\s*#+\s*/,'').replace(/\s*\((?:eV|1\/[AaÅ]|Å-1|states?\/eV)\)/ig,'').trim().split(/\s+/);
function namesOf(header,width,start,warn){
    const cols=header?.slice(start);
    if(!cols||cols.length!==width-start||cols.some(x=>!x||x.length>80)){
        warn.add('unknownColumns');return Array.from({length:width-start},(_,i)=>'col_'+(start+i+1));
    }
    const counts=new Map();
    return cols.map(x=>{
        const n=(counts.get(x)||0)+1;counts.set(x,n);
        return n===1?x:x+'_'+n;
    });
}
const newBlock=(id,width)=>({id,cols:Array.from({length:width},()=>[])});
function rowInto(block,vals,line){
    if(block.cols.length!==vals.length)fail('width',line);
    for(let i=0;i<vals.length;i++)block.cols[i].push(number(vals[i],line));
}
function segment(x){
    const gaps=new Uint8Array(x.length);
    let direction=0;
    for(let i=1;i<x.length;i++){
        const sign=Math.sign(x[i]-x[i-1]);
        if(!sign){gaps[i]=1;direction=0;}
        else if(direction&&sign!==direction)fail('pathGrid',i+1);
        else direction=sign;
    }
    return gaps;
}
export function parseKlabels(text){
    const result=[];
    for(const {s,line} of lines(text,2048)){
        if(/^(?:#|!|\*|K[- ]?Labels?\b|High[- ]symmetry|Give |Please |Note\b|[-=]{3,})/i.test(s))continue;
        const fields=s.split(/[#!]/)[0].trim().split(/\s+/);
        if(fields.length<2||fields.length>6)fail('labels',line);
        const value=number(fields.pop(),line);
        const label=fields.join('').replace(/\\?Gamma/ig,'Γ').replace(/\$/g,'');
        if(label.length>45||!label||result.length>500)fail('labels',line);
        const last=result.at(-1);
        if(last && last.value>value+1e-7)fail('labels',line);
        if(last&&Math.abs(last.value-value)<1e-7){
            if(!last.label.split('|').includes(label))last.label+='|'+label;
        }else result.push({label,value});
    }
    if(result.length<2)fail('labels');
    return result;
}
export function verifyKlabels(data,ticks){
    if(!ticks?.length)return;
    const values=data.bands[0].x;
    let lo=Infinity,hi=-Infinity;
    for(const x of values){lo=Math.min(lo,x);hi=Math.max(hi,x);}
    if(Math.abs(ticks[0].value-lo)>.003||Math.abs(ticks.at(-1).value-hi)>.003)fail('labelRange');
    return ticks.map(t=>({...t,value:Math.max(lo,Math.min(hi,t.value))}));
}
export function vaspkitProjection(name){
    const label=stripSpin(stem(name)).replace(/^(?:pband|i?pdos)[_-]/i,'');
    if(label===stripSpin(stem(name)))return null;
    const atom=/^A(\d+)$/i.exec(label);
    if(atom)return {site:Number(atom[1])};
    if(/^[A-Z][a-z]?$/.test(label))return {element:label};
    return null;
}
export function projectionSites(frame,projection,manual=''){
    if(!frame)return new Set();
    if(manual.trim())return atomSpec(manual,frame.atoms.length);
    if(!projection)return new Set();
    const {site,element}=projection;
    if(site!=null){
        if(!(site>0&&site<=frame.atoms.length))fail('siteOrder',site);
        return new Set([site-1]);
    }
    const group=new Set();
    for(const [i,a] of frame.atoms.entries())if(a.element===element)group.add(i);
    if(!group.size)fail('siteOrder',element);
    return group;
}

export function parseVaspkit(text,name,{type=resultType(name),layout='auto'}={}){
    if(!['band','dos'].includes(type))fail('vkType');
    const path=type==='band',file=stem(name),fileSpin=spinOf(file);
    const isPB=/^PBAND(?:$|[-_])/i.test(file);
    let projected=layout==='projected'||layout==='auto'&&isPB;
    let wide=layout==='wide'||layout==='auto'&&/[-_]REFORMATTED(?:$|[-_])/i.test(file);
    const blocks=[],warnings=new Set(),ids=new Set();
    let header,width=0,nk,nb,active=0,block,cells=0;
    function push(id){
        if(ids.has(id))fail('duplicate',id);
        if(blocks.length>=12000)fail('size');
        ids.add(id);block=newBlock(id,width);blocks.push(block);
    }
    for(const {s,line} of lines(text)){
        const clean=s.replace(/^[#!]+\s*/,'').trim();
        const index=/^Band[-_ ]?Index\s*[:=]?\s*(\d+)\s*$/i.exec(clean);
        if(index){
            if(!path||active||wide||blocks.length&&!blocks[0].id)fail('bandIndex',line);
            active=count(index[1],line);continue;
        }
        const sizes=/^NKPTS\s*(?:&|and|,)?\s*NBANDS\s*[:=]?\s*(\d+)[,\s]+(\d+)/i.exec(clean);
        if(sizes){
            const a=count(sizes[1],line),b=count(sizes[2],line);
            if(nk&&(nk!==a||nb!==b))fail('duplicate',line);
            nk=a;nb=b;continue;
        }
        if(/^(?:K[-_ ]?Path|K[-_ ]?Distance|Energy\b|E[-_]F\b)/i.test(clean)){
            const tokens=valHeader(clean);
            if(header&&tokens.join('|')!==header.join('|'))fail('headerChange',line);
            header=tokens;continue;
        }
        if(/^[#!]/.test(s))continue;
        const values=s.split(/[#!]/,1)[0].trim().split(/\s+/);
        if(values.length<2||(cells+=values.length)>10000000)fail(values.length<2?'width':'size',line);
        if(!width){
            width=values.length;
            if(width>12001||!path&&width>512)fail('size',line);
            if(path&&layout==='auto'&&!isPB&&!wide&&active&&width>3&&header?.length===width)projected=true;
            if(path&&layout==='auto'&&!isPB&&!active&&width>3&&header?.length===2)wide=true;
            if(path&&(wide&&projected||projected&&width<3||!wide&&!projected&&width>3))fail('bandFormat',line);
        }
        if(active){
            push(active);active=0;
        }else if(!block)push(0);
        if(block.cols[0].length>=500000)fail('size');
        rowInto(block,values,line);
    }
    if(active||!width)fail('truncated');
    const projection=vaspkitProjection(name);
    if(!path){
        const [x,...cols]=block.cols;
        if(x.some((v,i)=>i&&v<=x[i-1]))fail('energyGrid');
        const total=/^I?TDOS$/i.test(file);
        const names=total&&width<=3&&(!header||header.length!==width)?
            (width===2?['DOS']:['DOS-UP','DOS-DW']):namesOf(header,width,1,warnings);
        const channels=cols.map((values,i)=>({
            label:names[i],spin:spinOf(names[i])||fileSpin,values:Float64Array.from(values)
        }));
        return {type,integral:/^I[TP]DOS/i.test(file),projection,x:Float64Array.from(x),channels,warnings:[...warnings]};
    }
    if(!wide&&blocks.length===1&&!block.id&&nb>1)fail('bandIndex');
    if(nk&&blocks.some(b=>b.cols[0].length!==nk)||nb&&nb!==(wide?width-1:blocks.length))fail('truncated');
    if(blocks.some(b=>b.cols[0].length!==blocks[0].cols[0].length))fail('truncated');
    const bands=[],orbitalNames=projected?namesOf(header,width,2,warnings):[];
    if(wide){
        if(blocks.length!==1||fileSpin===''&&header?.some(s=>spinOf(s)))fail('bandFormat');
        const x=Float64Array.from(block.cols[0]),gaps=segment(x);
        for(let i=1;i<width;i++)bands.push({id:i,spin:fileSpin,x,gaps,energy:Float64Array.from(block.cols[i])});
    }else{
        for(const {id,cols} of blocks){
            const x=Float64Array.from(cols[0]),gaps=segment(x);
            if(!id&&!nk&&width===3&&!projected&&!header?.some(s=>spinOf(s)))fail('bandFormat');
            if(projected){
                bands.push({id:id||1,spin:fileSpin,x,gaps,energy:Float64Array.from(cols[1]),
                    weights:cols.slice(2).map(z=>Float64Array.from(z))});
            }else{
                if(width===3&&fileSpin)fail('bandFormat');
                for(let i=1;i<width;i++)bands.push({id:id||1,spin:width===3?(i===1?'up':'down'):fileSpin,x,gaps,energy:Float64Array.from(cols[i])});
            }
        }
    }
    if(!nk)warnings.add('unknownSize');
    return {type,bands,wide,projected,projection,nk:bands[0].x.length,nb:wide?width-1:blocks.length,orbitalNames,warnings:[...warnings]};
}
export function referenceShift(mode,ef){
    if(mode==='absolute'){
        if(!Number.isFinite(ef))fail('fermi');
        return ef;
    }
    if(!['relative','unknown'].includes(mode))fail('fermi');
    return 0;
}
// Keep the reference and its numeric shift together. Already-relative data
// and absolute data at EF=0 share a shift but have different provenance.
export function spectrumReference(mode,ef,primary){
    if(mode==='same'&&primary)return primary;
    if(primary?.mode==='unknown')fail('fermi');
    const shift=referenceShift(mode,ef);
    return {mode,shift,note:'Reference: '+mode+' | shift_eV='+shift};
}
export function bandWeight(band,chosen){
    if(!band.weights||!chosen.length)return;
    const w=new Float64Array(band.x.length);
    for(const index of chosen){
        if(!band.weights[index])fail('orbital');
        for(let i=0;i<w.length;i++)w[i]+=band.weights[index][i];
    }
    return w;
}
export function bandSelection(data,{spin='',from=1,to=Infinity,orbitals=[],min=-Infinity,max=Infinity,shift=0}={}){
    if(from>to||from<1||!(min<max)||!Number.isFinite(shift))fail('limits');
    const rows=data.bands.filter(b=>b.id>=from&&b.id<=to&&(!spin||spin===b.spin)&&
        b.energy.some(v=>v-shift>=min&&v-shift<=max)).map(b=>({...b,weight:bandWeight(b,orbitals)}));
    if(!rows.length)fail('noRows');
    return rows;
}
export function dosSelection(data,{indices,style='raw',sum=false}={}){
    const active=indices??data.channels.map((c,i)=>i);
    if(!active.length||active.some(i=>!data.channels[i]))fail('noRows');
    const channels=active.map(i=>{
        const c=data.channels[i],mirror=style==='mirror'&&c.spin==='down';
        const y=style==='raw'?c.values:Float64Array.from(c.values,v=>mirror?-Math.abs(v):
            style==='positive'&&c.spin==='down'?Math.abs(v):v);
        return {label:c.label,raw:c.values,spin:c.spin,y};
    });
    if(!sum)return channels;
    const bySpin=new Map();
    for(const c of channels){
        let item=bySpin.get(c.spin);
        if(!item){
            item={spin:c.spin,label:'Σ '+(c.spin||''),y:new Float64Array(data.x.length),raw:new Float64Array(data.x.length)};
            bySpin.set(c.spin,item);
        }
        for(let i=0;i<c.y.length;i++){item.y[i]+=c.y[i];item.raw[i]+=c.raw[i];}
    }
    return [...bySpin.values()];
}
export function bandDat(bands,shift,notes=[],orbitals=[]){
    return datFile([...notes,'E_display = E_file - '+shift+' eV. Original order, segment starts at 1.'],
        ['band','spin','segment','k_A^-1','E_file_eV','E_display_eV',...(orbitals.length?['weight_sum',...orbitals.map(x=>x.label)]:[])],
        (function*(){
            for(const b of bands){
                let seg=1;
                for(const [j,k] of b.x.entries()){
                    if(j&&b.gaps[j])seg++;
                    yield [b.id,b.spin||'none',seg,k,b.energy[j],b.energy[j]-shift,
                        ...(orbitals.length?[b.weight?.[j],...orbitals.map(o=>b.weights[o.index][j])]:[])];
                }
            }
        })());
}
export function dosDat(x,channels,shift,notes=[]){
    return datFile([...notes,'E_display = E_file - '+shift+' eV. Display values reflect the selected spin convention.'],
        ['E_file_eV','E_display_eV',...channels.flatMap(c=>[c.label+'_file',c.label+'_display'])],
        (function*(){for(const [i,e] of x.entries())yield [e,e-shift,...channels.flatMap(c=>[c.raw[i],c.y[i]])];})());
}
