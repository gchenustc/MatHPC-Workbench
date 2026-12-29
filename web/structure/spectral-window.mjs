import {windowIntegral} from './lattice-math.mjs';
import {infoFold,fmt} from './spectra-ui.mjs';
import {datFile,fail} from './spectra-core.mjs';

// Keep the compact table format unless rounding hides the selected window.
function energyText(value,span){
    if(!Number.isFinite(value))return fmt(value);
    for(let digits=7;digits<=16;digits++){
        const rounded=Number(value.toPrecision(digits));
        if(Math.abs(rounded-value)<=span*1e-6)return String(rounded);
    }
    return String(value);
}

export function energyInterval(low,high){
    return '['+energyText(low,high-low)+', '+energyText(high,high-low)+'] eV';
}

// The input grids are already expressed as E − EF. A single point at zero
// is sufficient as an upper bound, but never as a whole occupied interval.
export function integrationDomain(min,max){
    if(!Number.isFinite(min)||!Number.isFinite(max)||min>max)return {state:'empty',end:null};
    if(min===max)return {state:'point',end:null};
    if(min>=0)return {state:'above',end:max};
    if(max<0)return {state:'below',end:max};
    return {state:'fermi',end:0};
}

export function setupEnergyReset(button,min,max,tr){
    const {state,end}=integrationDomain(min,max);
    const hint=state==='empty'?tr('没有共同能区，无法积分。','No common energy interval to integrate.'):
        state==='point'?tr('只有一个能量点，无法积分。','A single energy point cannot be integrated.'):
        state==='above'?tr('没有费米能以下的数据。','No energies below EF.'):
        state==='below'?tr('可用能区未到费米能。','The available range ends below EF.'):'';
    button.textContent=state==='fermi'?tr('至费米能','Up to EF'):tr('全区间','Full range');
    button.disabled=end===null;
    button.title=end===null?hint:tr('重置积分范围','Reset integration limits')+'  '+energyInterval(min,end);
    return {end,hint};
}

export function spectrumMoments(x,y,low,high){
    // A linear density is a mixture of falling and rising triangles. Their
    // means are w/3 and 2w/3, both with variance w²/18. Merge the central
    // moments about a local origin, without subtracting two large raw moments.
    let weight=0,origin=0,offset=0,width=0;
    const r=windowIntegral(x,y,low,high,(a,w,l,h,area)=>{
        const scale=Math.max(l,h),t=(h/scale)/(l/scale+h/scale);
        const mean=w*((1+t)/3),sd=w*Math.sqrt((1+2*t*(1-t))/18);
        if(!weight){
            origin=a;offset=mean;width=sd;weight=area;
            return;
        }
        const sum=weight+area,f=area/sum,g=weight/sum;
        const delta=(a-origin)+(mean-offset);
        width=Math.hypot(Math.sqrt(g)*width,Math.sqrt(f)*sd,Math.sqrt(f*g)*delta);
        if(area>weight){origin=a;offset=mean-g*delta;}
        else offset+=f*delta;
        weight=sum;
    });
    // Permit the same small numerical undershoot as before, excluding it
    // from the distribution. A uniformly faint positive signal is not empty.
    const valid=r.area>0&&r.negative>=-1e-9*r.area;
    return {...r,center:valid?origin+offset:null,width:valid?width:null};
}

export function energyWindow(ctx,key,redraw){
    const {ui,errorOf}=ctx,{tr,el,row,field,input,btn,ref}=ui;
    const bonding=key==='co';
    const low=input('number',key+'-low',{step:'any'}),high=input('number',key+'-high',{step:'any'});
    const list=ref(el('div','sp-table'),key+'-integrals'),note=el('p','rs-sub');
    const apply=btn(tr('计算区间','Integrate'),key+'-integrate',redraw,'plain');
    // A displayed default still follows the common grid as sources and EF change.
    const manual=new Set();
    const occupied=btn('',key+'-occupied',()=>{manual.clear();redraw();},'plain');
    const actions=row(field(tr('能量下限 (eV)','Minimum (eV)'),low),field(tr('上限 (eV)','Maximum (eV)'),high),apply,occupied);
    actions.classList.add('sp-window');
    const box=infoFold(ui,bonding?tr('能量区间 · 成键与反键','Energy window · bonding and antibonding'):
        tr('能量区间 · 积分、中心与宽度','Energy window · area, center and width'),actions,note,list);
    ref(box,key+'-window');
    for(const n of [low,high]){
        n.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();redraw();}};
        n.oninput=()=>{
            if(n.value===''&&!n.validity.badInput)manual.delete(n);
            else manual.add(n);
            request=null;list.replaceChildren();note.classList.remove('sp-caution');
            note.textContent=tr('请点击计算区间以更新结果。','Select Integrate to update.');
        };
    }
    let request=null;
    function show(curves,notes,items){
        request=null;
        list.replaceChildren();note.classList.remove('sp-caution');
        box.hidden=!curves?.length;
        if(box.hidden)return;
        const min=Math.max(...curves.map(c=>c.x[0])),max=Math.min(...curves.map(c=>c.x.at(-1)));
        const {end,hint}=setupEnergyReset(occupied,min,max,tr);
        low.disabled=high.disabled=apply.disabled=end===null;
        if(!manual.has(low))low.value=end===null?'':min;
        if(!manual.has(high))high.value=end??'';
        if(end===null){
            note.textContent=hint;note.classList.add('sp-caution');
            return;
        }
        const domain=energyInterval(min,max);
        try{
            const a=low.valueAsNumber,b=high.valueAsNumber;
            const rows=curves.map(c=>{
                const r=bonding?windowIntegral(c.x,c.y,a,b):spectrumMoments(c.x,c.y,a,b);
                return [c.label,...(bonding?[r.negative,r.positive,r.area]:[r.area,r.center,r.width])];
            });
            const titles=bonding?[tr('成键 ≤ 0','Bonding ≤ 0'),tr('反键 ≥ 0','Antibonding ≥ 0'),tr('净值','Net')]:
                [tr('积分','Area'),tr('中心','Center'),tr('标准差','Std. dev.')];
            const columns=bonding?['bonding_eV','antibonding_eV','net_eV']:['area','center_eV','width_eV'];
            const table=el('table'),head=el('thead'),body=el('tbody'),labels=el('tr');
            for(const v of [tr('曲线','Curve'),...titles])labels.append(el('th','',v));
            head.append(labels);
            for(const [name,...values] of rows){
                const r=el('tr');r.append(el('td','',name));
                values.forEach((v,i)=>{
                    const cell=el('td','',!bonding&&i===1?energyText(v,b-a):fmt(v));
                    if(Number.isFinite(v))cell.title=String(v);
                    r.append(cell);
                });
                body.append(r);
            }
            table.append(head,body);list.append(table);
            note.textContent=(bonding?tr('按原始 COHP 正负分段积分，单位 eV。仅计区间内的曲线，可能与累计 ICOHP(EF) 不同。','Integrates signed COHP in eV. A finite window can differ from cumulative ICOHP(EF).'):
                tr('使用未镜像的密度。中心和标准差单位为 eV，有明显负权重或无态时留空。','Uses unmirrored densities. Center and standard deviation in eV are blank for appreciably signed or empty densities.'))+
                '   '+tr('可用范围','Domain')+' '+domain+(hint?' · '+hint:'');
            const lines=[...notes,'E - EF from '+a+' to '+b+' eV | piecewise linear quadrature'];
            request=[lines,['curve',...columns],rows];
            items.push({filename:key+'-integrals',label:tr('能量区间积分','Window integrals'),make:()=>{
                if(!request||low.valueAsNumber!==a||high.valueAsNumber!==b)fail('updateWindow');
                return datFile(...request);
            }});
        }catch(e){
            request=null;
            note.textContent=errorOf(e)+' · '+domain;note.classList.add('sp-caution');
        }
    }
    return {box,show};
}
