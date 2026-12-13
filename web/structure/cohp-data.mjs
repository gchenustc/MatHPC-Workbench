import {number,count,fail,groupPair,lines,datFile} from './spectra-core.mjs';
import {textLines} from './spectra-text.mjs';
import {bondToken,streamedBonds} from './cohp-group.mjs';
export {bondToken};
import {imagePosition,norm,sub,isAngstrom} from './visual/bonds.mjs';

const spinTotal=values=>values?.reduce((s,x)=>s+x,0);
const near=(a,b)=>Math.abs(a-b)<=5.1e-4;
const atom=(token,line)=>{
    const match=/^([A-Z][a-z]?)(\d+)(?:_([^\s]+)|\[(.+)\])?$/.exec(token);
    if(!match||token.length>160)fail('cohpSite',line);
    return {element:match[1],index:count(match[2],line)-1,orbital:match[3]||match[4]||''};
};
function pair(id,a,b,d,line){
    const u=atom(a,line),v=atom(b,line),length=number(d,line);
    if(!(length>0) || Boolean(u.orbital)!==Boolean(v.orbital))fail('cohpSite',line);
    return {id:count(id,line),i:u.index,j:v.index,a:u.element,b:v.element,length,
        kind:groupPair(u.element,v.element),orbital:u.orbital?u.orbital+' → '+v.orbital:''};
}
const samePair=(x,y)=>x.i===y.i&&x.j===y.j&&x.a===y.a&&x.b===y.b&&near(x.length,y.length);
const sameSites=(x,y)=>samePair(x,y) && x.shift?.join()===y.shift?.join() && x.multiplicity===y.multiplicity;
const newTotal=p=>({...p,orbitals:[]});

// Spin-polarized lists can be two blocks (earlier versions) or one block
// with two ICOHP columns. Six-column lists give multiplicity, not a cell shift.
export function parseIcohp(text){
    const map=new Map(),record=new Map();
    let channel=0,declared=0,cols=0,head=false,any=false,total=0;
    for(const {s,line} of lines(text,4096)){
        if(/^(?:#\s*)?(?:COHP#|ICOHP\b|.*\batomMU\b|for\s+spin\s+)/i.test(s)){
            if(/\b(?:COBI|COOP|ICOBI|ICOOP)(?:#|\b)/i.test(s))fail('cohpType',line);
            const spins=Array.from(s.matchAll(/\bspin\s*(?:channel\s*)?(\d+)/ig),x=>count(x[1],line,1,2));
            if(spins.length>1){
                if(any||spins.join()!=='1,2')fail('spin',line);
                declared=2;
            }else if(spins.length===1){
                const next=spins[0]-1;
                if(next===1&&(!any||channel===1)||next===0&&any)fail('spin',line);
                channel=next;declared=Math.max(declared,next+1);
            }else if(head && any){
                if(channel===1)fail('spin',line);
                channel=1;declared=2;
            }
            head=true;continue;
        }
        if(/^#/.test(s))continue;
        if(!head)fail('icoHeader',line);
        const p=s.split(/\s+/);
        cols ||= p.length;
        if(![6,8,9].includes(cols)||cols!==p.length)fail('width',line);
        if(++total>550000)fail('size');
        const row=pair(...p.slice(0,4),line);
        row.shift=cols===6?null:p.slice(4,7).map(v=>count(v,line,-100000,100000));
        row.multiplicity=cols===6?count(p[5],line):1;
        const values=(cols===6?[p[4]]:p.slice(7)).map(v=>number(v,line));
        const key=row.id+'/'+row.orbital;
        if(cols===9&&channel)fail('spin',line);
        if(!channel){
            if(record.has(key))fail('duplicate',line);
            const main=map.get(row.id);
            if(!row.orbital){
                if(main)fail('duplicate',line);
                const obj=newTotal({...row,values});
                record.set(key,obj);map.set(row.id,obj);
            }else{
                if(!main||!sameSites(main,row))fail('cohpSite',line);
                const part={orbital:row.orbital,values};
                record.set(key,part);main.orbitals.push(part);
            }
        }else{
            const prev=record.get(key);
            if(!prev||prev.values.length!==1||!sameSites(map.get(row.id),row))fail('spin',line);
            prev.values.push(values[0]);
        }
        any=true;
    }
    if(!map.size)fail('icoHeader');
    const spins=Math.max(cols===9?2:1,declared);
    for(const item of record.values()){
        if(item.values.length!==spins)fail('spin');
        item.ico=spinTotal(item.values);
    }
    return {items:[...map.values()],spins,legacy:cols===6};
}

function descriptor(s,line){
    const m=/^No\.\s*(\d+)\s*:\s*(\S+?)\s*->\s*(\S+)\s*\(\s*([.\dEeDd+-]+)\s*\)\s*$/i.exec(s);
    if(!m)fail('cohpHeader',line);
    return pair(m[1],m[2],m[3],m[4],line);
}
function makeMatrix(defs,spins,n,only){
    const keep=[],all=2*n*spins*defs.length<=6000000;
    const totals=2*n*spins*defs.filter(d=>!d.orbital).length<=6000000;
    // An explicit request loads just one bond/orbital on the same immutable
    // worker snapshot. The initial pass retains total curves when affordable.
    const selected=only==null?null:new Set(only);
    const arrays=[];
    for(const [index,def] of defs.entries()){
        if(!(selected?selected.has(index):all||totals&&!def.orbital||!index))continue;
        if(2*n*spins*(keep.length+1)>6500000)fail('size');
        keep.push(index);
        const channels=[];
        for(let s=0;s<spins;s++)channels.push({y:new Float64Array(n),integral:new Float64Array(n)});
        arrays.push({index,channels});
    }
    if(selected&&keep.length!==selected.size)fail('pairFiles');
    const columns=new Map();
    for(const {index,channels} of arrays)channels.forEach(({y,integral},s)=>{
        const k=1+2*(s*defs.length+index);
        columns.set(k,y);columns.set(k+1,integral);
    });
    return {columns,arrays,readFermi:!totals||!!selected};
}
function readEnergy(s,line,ncols,columns,row,buffer){
    let col=0,energy;
    // One pass over the line. Avoid a split array with thousands of
    // intermediate strings when only a small subset of columns is requested.
    const re=/\S+/g;
    for(let m;(m=re.exec(s));){
        const target=columns.get(col);
        if(!col)energy=number(m[0],line);
        else if(buffer&&target!==undefined)buffer[target]=number(m[0],line);
        else if(target)target[row]=number(m[0],line);
        else if(!Number.isFinite(+m[0])||/^[-+]?0[xob]/i.test(m[0]))number(m[0],line);
        col++;
    }
    if(col!==ncols)fail('width',line);
    return energy;
}
export async function parseCohp(data,{only,progress,batch}={}){
    const stream=typeof data==='string'?lines(data,8388608):textLines(data,{progress});
    let stage=0,n=0,spins=0,points=0,fermi,row=0,matrix,x,zero=-1;
    const defs=[],totals=new Map(),labels=new Set();
    for await(const {s,line} of stream){
        if(stage===0){
            if(!/COHP/i.test(s)||/COOP|COBI/i.test(s))fail('cohpType',line);
            stage++;continue;
        }
        if(stage===1){
            const parts=s.split(/\s+/);
            if(parts.length<6)fail('cohpHeader',line);
            n=count(parts[0],line,2,200000);
            spins=count(parts[1],line,1,2);points=count(parts[2],line,1,250000);
            if(2*n*points*spins>120000000)fail('size');
            number(parts[3],line);number(parts[4],line);fermi=number(parts[5],line);
            x=new Float64Array(points);stage++;continue;
        }
        if(defs.length<n){
            if(!defs.length){
                if(!/^average\b/i.test(s))fail('cohpHeader',line);
                defs.push({id:0,index:0,orbital:'',orbitals:[]});continue;
            }
            const item=descriptor(s,line);
            item.index=defs.length;
            const key=item.id+'/'+item.orbital;
            if(labels.has(key))fail('duplicate',line);
            labels.add(key);
            if(!item.orbital){
                item.orbitals=[];totals.set(item.id,item);
            }else{
                const parent=totals.get(item.id);
                if(!parent||!samePair(parent,item))fail('cohpOrbital',line);
                parent.orbitals.push({index:item.index,orbital:item.orbital});
            }
            defs.push(item);
            if(defs.length===n)matrix=batch?streamedBonds(batch,defs,spins,points):makeMatrix(defs,spins,points,only);
            continue;
        }
        if(row>=points)fail('trailing',line);
        x[row]=readEnergy(s,line,1+n*spins*2,matrix.columns,row,matrix.buffer);
        if(row&&x[row]<=x[row-1])fail('energyGrid',line);
        if(Math.abs(x[row])<1e-8){
            zero=row;
            // Keep just the total ICOHP values at EF even if the full curves
            // are deferred. This also validates the entire companion list.
            if(matrix.readFermi){
                let k=0;
                for(const [value] of s.matchAll(/\S+/g)){
                    if(k>=2&&k%2===0){
                        const slot=k/2-1,item=defs[slot%n];
                        if(item.index&&!item.orbital)(item.efValues??=[])[Math.floor(slot/n)]=number(value,line);
                    }
                    k++;
                }
            }
        }
        if(batch)matrix.push(row,x[row]);
        row++;
    }
    if(!totals.size||row!==points||!matrix)fail('truncated',row);
    if(batch)return matrix.finish(x);
    // LOBSTER stores E-E_F as column one. Header E_F is metadata only.
    return {items:[...totals.values()],x,spins,fermi,zero,arrays:matrix.arrays,columns:n};
}

export function parseLobsterout(text){
    const channels=[],warnings=[],basis=[];
    let version='',index=0,reading=false,finished=false;
    for(const {s,line} of lines(text,65536)){
        const v=/^LOBSTER\s+v?(\d+(?:\.\d+)+)/i.exec(s);
        if(v){if(version)fail('duplicate',line);version=v[1];}
        const spin=/spillings? for spin channel\s*(\d+)/i.exec(s);
        if(spin)index=count(spin[1],line,1,2)-1;
        const spill=/^(abs\.\s*)?(total|charge)\s+spilling\s*:\s*(\S+?)\s*%/i.exec(s);
        if(spill){
            const name=(spill[1]?'abs_':'')+spill[2].toLowerCase();
            const values=channels[index]??={};
            if(name in values)fail('duplicate',line);
            values[name]=number(spill[3],line);
        }
        if(/^WARNING|^ERROR|^FATAL/i.test(s)&&warnings.length<32)warnings.push(s.slice(0,300));
        if(reading){
            if(/^[A-Z][a-z]?\s+(?:\(|\d)/.test(s)&&basis.length<128)basis.push(s.slice(0,300));
            else reading=false;
        }
        if(/(?:setting up local basis|basis functions are used|following basis)/i.test(s))reading=true;
        if(/finished|wall time|all done/i.test(s))finished=true;
    }
    if(!version&&!channels.length)fail('quality');
    return {channels,version,basis,warnings,finished};
}
export function combineCohp(list,curves){
    if(!curves&&!list)fail('icoHeader');
    if(!curves)return list;
    if(list && (list.items.length!==curves.items.length||list.spins!==curves.spins))fail('pairFiles');
    const lookup=new Map(curves.items.map(o=>[o.id,o]));
    const arrays=new Map(curves.arrays.map(a=>[a.index,a.channels]));
    let residual=0,compared=0;
    const items=(list||curves).items.map(row=>{
        const def=lookup.get(row.id);
        if(!def||!samePair(row,def))fail('pairFiles',row.id);
        const channels=arrays.get(def.index),reference=curves.zero;
        const values=channels&&reference>=0?channels.map(s=>s.integral[reference]):def.efValues;
        if(values&&list)for(const [i,v] of values.entries()){
            const diff=Math.abs(v-row.values[i]);residual=Math.max(residual,diff);compared++;
            if(diff>.002)fail('fermiMismatch',row.id);
        }
        const map=new Map(row.orbitals.map(t=>[t.orbital,t]));
        const orbitals=def.orbitals.map(t=>({...map.get(t.orbital),...t}));
        return {...row,values:row.values??values,ico:row.ico??spinTotal(values),index:def.index,orbitals};
    });
    return {items,spins:curves.spins,legacy:list?.legacy,residual,compared};
}
export function checkBondGeometry(frame,items,tolerance=.002){
    if(!isAngstrom(frame)||!frame.cell||!items.length)fail('geometry');
    const byBond=new Map();
    for(const item of items){
        const {i,j,a,b,shift,length,id}=item;
        if(!shift)fail('noTranslation',id);
        if(frame.atoms[i]?.element!==a||frame.atoms[j]?.element!==b)fail('siteOrder',id);
        const d=norm(sub(imagePosition(frame,j,shift),frame.atoms[i].position));
        if(!Number.isFinite(d)||Math.abs(d-length)>tolerance)fail('bondDistance',id);
        const key=bondToken(item);
        // Repeated equivalent entries must be resolved in the table.
        byBond.set(key,byBond.has(key)?null:item);
    }
    return byBond;
}
export function filterCohp(items,{kind,atoms,min=0,max=Infinity,order='index',maxIco=Infinity}={}){
    if(!Number.isFinite(min)||min<0||!(max>=min)||!(maxIco>=0))fail('limits');
    const result=items.filter(b=>(!kind||b.kind===kind)&&(!atoms?.size||atoms.has(b.i)||atoms.has(b.j))&&
        b.length>=min&&b.length<=max&&(maxIco===Infinity||Number.isFinite(b.ico)&&b.ico<=-maxIco));
    if(order==='ico')result.sort((a,b)=>(a.ico??Infinity)-(b.ico??Infinity)||a.id-b.id);
    if(order==='distance')result.sort((a,b)=>a.length-b.length||a.id-b.id);
    return result;
}
export function bondLabel(b){
    return '#'+b.id+' '+b.a+(b.i+1)+'–'+b.b+(b.j+1)+(b.shift?' ['+b.shift.join(',')+']':'');
}
export function bondDat(rows,notes=[]){
    return datFile([...notes,'Raw signed ICOHP at EF in eV. Translation is added to the second site. Missing data = NaN.'],
        ['label','site_i','site_j','element_i','element_j','ta','tb','tc','distance_A','multiplicity','spin1_eV','spin2_eV','ICOHP_eV'],
        (function*(){for(const b of rows)yield [b.id,b.i+1,b.j+1,b.a,b.b,...(b.shift||[null,null,null]),b.length,b.multiplicity,
            b.values?.[0],b.values?.[1],b.ico];})());
}
export function cohpSeries(curves,index,{spin='sum',quantity='minus'}={}){
    const channels=curves.arrays.find(a=>a.index===index)?.channels;
    if(!channels)fail('missingCurve');
    const integral=quantity==='integral';
    const series=channels.map(c=>integral?c.integral:c.y);
    const scale=quantity==='minus'?-1:1;
    if(!['sum','both','up','down'].includes(spin)||spin==='down'&&series.length<2)fail('spin');
    const make=(array,name)=>({name,y:Float64Array.from(array,v=>scale*v)});
    if(spin==='both')return series.map((values,i)=>make(values,i?'↓':'↑'));
    if(spin==='sum'&&series.length===2)return [make(Float64Array.from(series[0],(v,i)=>v+series[1][i]),'↑+↓')];
    return [make(series[spin==='down'?1:0],series.length===1?'':spin==='down'?'↓':'↑')];
}
export function curveDat(curves,selected,notes=[]){
    const requested=selected.map(({index,label})=>{
        const channels=curves.arrays.find(a=>a.index===index)?.channels;
        if(!channels)fail('missingCurve');
        return {channels,label};
    });
    const names=['E-EF_eV'],values=[curves.x];
    for(const {channels,label} of requested){
        for(const [i,c] of channels.entries()){
            const prefix=label+'_s'+(i+1)+'_';
            const channel=curves.computed?'COHP':'pCOHP';
            names.push(prefix+channel,prefix+'-'+channel,prefix+'ICOHP_eV');
            values.push(c.y,Float64Array.from(c.y,v=>-v),c.integral);
        }
        if(channels.length===2){
            names.push(label+(curves.computed?'_sum_-COHP':'_sum_-pCOHP'),label+'_sum_ICOHP_eV');
            values.push(Float64Array.from(channels[0].y,(v,i)=>-v-channels[1].y[i]),
                Float64Array.from(channels[0].integral,(v,i)=>v+channels[1].integral[i]));
        }
    }
    return datFile([...notes,'E relative to EF. EF = '+curves.fermi+' eV. ICOHP columns retain the original sign.'],names,
        (function*(){for(let i=0;i<curves.x.length;i++)yield values.map(s=>s[i]);})());
}

export function bondSummary(rows,notes=[]){
    // Modern bond lists already enumerate individual lattice translations.
    // Each endpoint is assigned half the bond. A self-image contributes both.
    const groups=new Map();
    function add(category,id,x,w){
        const key=category+' '+id;
        const row=groups.get(key)||{category,id,count:0,negative:0,positive:0};
        row.count+=w;
        if(x<0)row.negative+=x*w;else row.positive+=x*w;
        groups.set(key,row);
    }
    for(const b of rows){
        if(!Number.isFinite(b.ico)||!b.shift)fail('noTranslation');
        add('pair',b.kind,b.ico,1);
        add('site',b.a+(b.i+1),b.ico,.5);
        add('site',b.b+(b.j+1),b.ico,.5);
    }
    return datFile([...notes,'Each listed bond once per pair, half to each endpoint. Self-image counted once per site.',
        'Signed ICOHP at EF; grouping by bond sign, not energy-resolved contributions.'],
        ['group','label','bond_equivalents','negative_eV','positive_eV','sum_eV','mean_per_bond_eV'],
        [...groups.values()].map(r=>[r.category,r.id,r.count,r.negative,r.positive,r.negative+r.positive,(r.negative+r.positive)/r.count]));
}
