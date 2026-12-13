import {windowIntegral} from './lattice-math.mjs';
import {infoFold,fmt} from './spectra-ui.mjs';
import {datFile,fail} from './spectra-core.mjs';

export function spectrumMoments(x,y,low,high){
    const r=windowIntegral(x,y,low,high);
    // The second central moment is defined for non-negative densities.
    const valid=r.area>1e-12&&r.negative>=-1e-9*r.area;
    return {...r,center:valid?r.center:null,width:valid?Math.sqrt(Math.max(0,r.m2/r.area-r.center**2)):null};
}

export function energyWindow(ctx,key,redraw){
    const {ui,errorOf}=ctx,{tr,el,row,field,input,btn,ref}=ui;
    const bonding=key==='co';
    const low=input('number',key+'-low',{step:'any'}),high=input('number',key+'-high',{step:'any'});
    const list=ref(el('div','sp-table'),key+'-integrals'),note=el('p','rs-sub');
    const apply=btn(tr('计算区间','Integrate'),key+'-integrate',redraw,'plain');
    const occupied=btn(tr('至费米能','Up to EF'),key+'-occupied',()=>{low.value=high.value='';redraw();},'plain');
    const actions=row(field(tr('能量下限 (eV)','Minimum (eV)'),low),field(tr('上限 (eV)','Maximum (eV)'),high),apply,occupied);
    actions.classList.add('sp-window');
    const box=infoFold(ui,bonding?tr('能量区间 · 成键与反键','Energy window · bonding and antibonding'):
        tr('能量区间 · 积分、中心与宽度','Energy window · area, center and width'),actions,note,list);
    ref(box,key+'-window');
    for(const n of [low,high]){
        n.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();redraw();}};
        n.oninput=()=>{list.replaceChildren();note.textContent=tr('请点击计算区间以更新结果。','Select Integrate to update.');};
    }
    let request=null;
    function show(curves,notes,items){
        request=null;
        list.replaceChildren();note.classList.remove('sp-caution');
        box.hidden=!curves?.length;
        if(box.hidden)return;
        const min=Math.max(...curves.map(c=>c.x[0])),max=Math.min(...curves.map(c=>c.x.at(-1)));
        try{
            if(!(min<max))fail('limits');
            const a=low.value===''&&!low.validity.badInput?min:low.valueAsNumber;
            const b=high.value===''&&!high.validity.badInput?min<0&&max>=0?0:max:high.valueAsNumber;
            low.value=a;high.value=b;
            const rows=curves.map(c=>{
                const r=spectrumMoments(c.x,c.y,a,b);
                return [c.label,...(bonding?[r.negative,r.positive,r.area]:[r.area,r.center,r.width])];
            });
            const titles=bonding?[tr('成键 ≤ 0','Bonding ≤ 0'),tr('反键 ≥ 0','Antibonding ≥ 0'),tr('净值','Net')]:
                [tr('积分','Area'),tr('中心','Center'),tr('标准差','Std. dev.')];
            const columns=bonding?['bonding_eV','antibonding_eV','net_eV']:['area','center_eV','width_eV'];
            const table=el('table'),head=el('thead'),body=el('tbody'),labels=el('tr');
            for(const v of [tr('曲线','Curve'),...titles])labels.append(el('th','',v));
            head.append(labels);
            for(const [name,...values] of rows){
                const r=el('tr');r.append(el('td','',name),...values.map(x=>el('td','',fmt(x))));body.append(r);
            }
            table.append(head,body);list.append(table);
            note.textContent=(bonding?tr('按原始 COHP 正负分段积分，单位 eV。仅计区间内的曲线，可能与累计 ICOHP(EF) 不同。','Integrates signed COHP in eV. A finite window can differ from cumulative ICOHP(EF).'):
                tr('使用未镜像的密度。中心和宽度单位为 eV，有负权重或无态时留空。','Uses unmirrored densities. Center and width in eV are blank for signed or empty densities.'))+
                '   '+tr('可用范围','Domain')+' ['+fmt(min)+', '+fmt(max)+'] eV';
            const lines=[...notes,'E - EF from '+a+' to '+b+' eV | piecewise linear quadrature'];
            request=[lines,['curve',...columns],rows];
            items.push({filename:key+'-integrals',label:tr('能量区间积分','Window integrals'),make:()=>{
                if(!request||low.valueAsNumber!==a||high.valueAsNumber!==b)fail('updateWindow');
                return datFile(...request);
            }});
        }catch(e){
            request=null;
            note.textContent=errorOf(e)+' · ['+fmt(min)+', '+fmt(max)+'] eV';note.classList.add('sp-caution');
        }
    }
    return {box,show};
}
