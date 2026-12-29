import {prettyNumber as fmt,setNote} from './research-ui.mjs';
import {phononFactor} from './phonon-data.mjs';
import {modeParticipation,qParticipation,contributionsDat,participationDat} from './phonon-participation.mjs';

const share=x=>fmt(100*x,5)+'%';
const labelOf=r=>Number.isInteger(r.i)?(r.element||'')+' #'+(r.i+1):r.element+' × '+r.indices.length;
export function participationPanel(ui,{nameOf,change,pickSite,pickMode,mark}){
    const {tr,el,row,field,select,input,ref,btn}=ui;
    const head=el('div','sc-pr-head'),ranking=el('div','sc-pr-rank');
    const basis=select('ph-basis',[['motion',tr('位移平方','Squared displacement')],['eigen',tr('本征矢模平方','Eigenvector power')]]);
    const group=select('ph-group',[['single',tr('当前模态','Single mode')],['group',tr('合并近简并模态','Near-degenerate group')]]);
    const tolerance=input('number','ph-tol',{value:.0001,min:0,step:'any'});
    const precision=field(tr('最大频差 (THz)','Max span (THz)'),tolerance);
    const grouping=select('ph-by',[['site',tr('按原子','By site')],['element',tr('按元素','By element')]]);
    const view=select('ph-pr-chart',[['weights',tr('振动贡献','Contributions')],['modes',tr('当前 q 点的参与率','Participation at this q')]]);
    const message=ref(el('p','sc-alert'),'ph-pr-note'),summary=ref(el('div','sc-pr-summary'),'ph-pr-value');
    const colors=input('checkbox','ph-tint',{checked:true});
    const colorLabel=field(tr('按权重着色','Tint by weight'),colors);
    const bands=ref(el('div','sc-pr-bands'),'ph-rank'),status=ref(el('span','rs-sub'),'ph-leaders');
    const prev=btn('‹','ph-pr-prev',()=>{page--;renderRows();},'plain'),next=btn('›','ph-pr-next',()=>{page++;renderRows();},'plain');
    prev.setAttribute('aria-label',tr('上一页','Previous page'));next.setAttribute('aria-label',tr('下一页','Next page'));
    const apply=btn(tr('在工作台标出','Mark in workbench'),'ph-mark',()=>mark?.(chosen.indices),'plain');
    const guide=el('details','sc-fold');
    guide.append(el('summary','',tr('如何理解贡献与参与率','Reading contributions and PR')),
        el('p','rs-sub',tr('位移取 |eᵢ|²/Mᵢ，本征矢取 |eᵢ|²，均归一化为 wᵢ。X、Y、Z 是各方向占全部贡献的比例。颜色从浅蓝到深橙，按本模态最大原子贡献标度。','Displacement uses |eᵢ|²/Mᵢ and eigenvector power uses |eᵢ|². Both normalize to wᵢ. X, Y and Z are shares of the full weight. Light blue to deep orange indicates zero to the largest site weight in this mode.')),
        el('p','rs-sub',tr('IPR = Σwᵢ²，PR = 1/(N × IPR)。若只有一个原子振动，PR = 1/N。若所有原子均分，PR = 1。N 是输入晶胞原子数，预览扩胞不影响统计。','IPR = Σwᵢ² and PR = 1/(N × IPR). One active site gives 1/N. Equal weights give 1. N counts input sites, independent of animation repeats.')),
        el('p','rs-sub',tr('同一 q 点按频率排序，从低到高按最大频差分组。先对本征矢正交归一，再求投影总权重。合并只用于贡献和当前统计，动画、整条谱的参与率与逐模态 DAT 均按单个模态。','Group sorted frequencies at one q with a bounded span. Add projector weights after orthonormalization. Grouping affects contributions and summary only. Motion, mode plots and the full PR table retain individual modes.')));
    const settings=row(field(tr('权重','Weights'),basis),field(tr('范围','Scope'),group),precision);
    head.append(settings,message,summary,row(field(tr('绘图','Chart'),view),grouping,colorLabel));
    grouping.setAttribute('aria-label',tr('贡献分组','Group contributions'));
    ranking.append(row(status,apply,prev,next),bands,guide);
    let data,qIndex,result,entries=[],chosen,page=0,cache,active=false,chart,unit;
    const pageSize=6;
    const contribution=()=>result&&(grouping.value==='site'?result.sites:result.elements);
    function renderRows(){
        const count=entries.length;
        prev.disabled=page<=0;next.disabled=(page+1)*pageSize>=count;
        prev.hidden=next.hidden=count<=pageSize;apply.hidden=!mark||!chosen;
        bands.replaceChildren();
        if(!count)return;
        const end=Math.min(count,(page+1)*pageSize);
        status.textContent=tr('贡献排名 ','Rank ')+(page*pageSize+1)+'–'+end+' / '+count;
        for(let i=page*pageSize;i<end;i++){
            const r=entries[i],b=btn('','ph-rank-'+(i+1),()=>choose(r),'plain');
            b.setAttribute('aria-pressed',String(r===chosen));
            b.append(el('strong','',labelOf(r)),el('span','sc-pr-pct',share(r.weight)),
                el('span','sc-pr-axes',r.axes.map((x,i)=>'XYZ'[i]+' '+share(x)).join('   ')));
            b.style.setProperty('--pr',100*r.weight+'%');bands.append(b);
        }
    }
    function choose(r,send=true){
        if(!r)return;
        chosen=r;page=Math.max(0,Math.floor(entries.indexOf(r)/pageSize));
        renderRows();
        if(send)pickSite(r.indices[0]);
    }
    function buildChart(name){
        const where='q '+(qIndex+1)+' · '+result.indices.map(j=>'#'+(j+1)).join(', ');
        const weight=basis.selectedOptions[0].textContent;
        if(view.value==='modes'){
            if(!cache||cache.data!==data||cache.qi!==qIndex||cache.basis!==basis.value)
                cache={data,qi:qIndex,basis:basis.value,rows:qParticipation(data,qIndex,basis.value)};
            const qs=data.qs[qIndex].modes;
            const freq=j=>fmt(qs[j].frequency*result.scale*phononFactor[unit],7)+' '+unit;
            return {title:'PR · q '+(qIndex+1)+' · '+weight,note:name,xLabel:tr('模态编号','Mode index'),yLabel:'PR',ylim:[0,1.05],
                curves:[{label:'PR',x:qs.map((_,i)=>i+1),y:cache.rows.map(r=>r.pr),xUnit:'index',unit:'1',pointsOnly:true}],
                vlines:result.indices.map(j=>({value:j+1})),
                hint:tr('每个点对应一个模态。点击跳转到相应振动。','Each point is one mode. Pick a point to inspect that vibration.'),
                describe:({j,y})=>'#'+(j+1)+' · '+freq(j)+' · PR '+fmt(y,6)};
        }
        const rows=contribution(),isSite=grouping.value==='site';
        const x=rows.map((r,i)=>i+1);
        return {title:weight+' · '+where,note:name,xLabel:isSite?tr('原子编号','Site index'):tr('元素','Element'),
            xlim:[.5,rows.length+.5],groupedBars:true,
            yLabel:tr('贡献 (%)','Contribution (%)'),ylim:[0,Math.max(1,Math.max(...rows.map(r=>r.weight))*108)],
            xTicks:rows.length<=30?rows.map((r,i)=>({value:i+1,label:isSite?String(r.i+1):r.element})):undefined,
            curves:[tr('总计','Total'),'X','Y','Z'].map((label,k)=>({label,x,xUnit:'index',unit:'%',
                y:rows.map(r=>100*(k===0?r.weight:r.axes[k-1])),pointsOnly:true,
                radii:new Float32Array(x.length).fill(k===0?5:3)})),
            hint:tr('点选原子或元素，在结构中标出对应位点。','Pick a site or element to highlight it in the structure.'),
            describe:({j,c,y})=>labelOf(rows[j])+' · '+c.label+' '+fmt(y,5)+'%'};
    }
    function update(state){
        const {qi,mi,scale,name}=state;
        if(state.data!==data){
            cache=null;chosen=null;group.value='single';grouping.value='site';view.value='weights';
            basis.value=state.data&&!state.data.massScaled&&!state.data.structure?.points.every(p=>p.mass>0)?'eigen':'motion';
        }
        const old=chosen;
        data=state.data;qIndex=qi;unit=state.unit;
        active=!!state.active;head.hidden=ranking.hidden=!active;
        result=chart=chosen=null;entries=[];summary.replaceChildren();
        if(!active)return;
        precision.hidden=group.value!=='group';
        grouping.options[1].disabled=!data.structure;
        if(!data.structure)grouping.value='site';
        try{
            result=modeParticipation(data,qi,mi,{basis:basis.value,scale,
                tolerance:group.value==='group'?tolerance.valueAsNumber:undefined});
            entries=contribution().slice().sort((a,b)=>b.weight-a.weight);
            summary.append(...[['PR',result.pr],['IPR',result.ipr],[tr('有效原子数','Effective sites'),result.effective]].map(([label,value])=>{
                const item=el('span','',label);item.append(el('strong','',fmt(value,6)));return item;
            }));
            const one=result.indices.length===1;
            setNote(message,one?(group.value==='group'?tr('容差内仅当前模态。','Only this mode is within tolerance.'):''):
                tr('合并模态 ','Combined modes ')+result.indices.map(j=>'#'+(j+1)).join(', ')+tr('。动画仅演示所选模态。','. Motion shows the selected mode only.'));
            const chosenRow=state.keep&&old&&entries.find(v=>v.i===old.i&&v.element===old.element);
            chart=buildChart(name);
            choose(chosenRow||entries[0],false);
            if(chosen)pickSite(chosen.indices[0]);
        }catch(e){
            result=chosen=null;entries=[];ranking.hidden=true;
            setNote(message,nameOf(e),true);
        }
    }
    for(const n of [tolerance,basis,group,grouping,view,colors])n.onchange=()=>change(n===view||n===colors,n===grouping||n===view);
    return {head,settings,ranking,update,get active(){return active;},get result(){return result;},get chart(){return chart;},
        get exportType(){return view.value==='modes'?'pr':grouping.value==='element'?'elements':'sites';},
        chartPick(j){if(view.value==='modes')pickMode(qIndex,j);else choose(contribution()?.[j]);},
        picked(i){if(result)choose(contribution().find(r=>r.indices.includes(i)),false);},
        highlights(sites){
            if(!chosen)return;
            const set=new Set(chosen.indices);
            return new Set(sites.flatMap((p,i)=>set.has(p.k)?[i]:[]));
        },
        tint(){
            if(!result||!colors.checked)return;
            return result.sites.map(r=>{
                const f=Math.sqrt(r.weight/result.peak);
                return '#'+[141,202,247].map((a,i)=>Math.round(a+([245,109,26][i]-a)*f).toString(16).padStart(2,'0')).join('');
            });
        },
        dat(type,signal,progress){
            if(type==='pr')return participationDat(data,result.basis,result.scale,signal,progress);
            return contributionsDat(data,result,type==='elements');
        }
    };
}
