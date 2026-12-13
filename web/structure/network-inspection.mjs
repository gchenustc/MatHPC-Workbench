import {networkPaint,mappedEvents} from './network-visual.mjs';
import {networkColors,eventColors,groupColor,rateInfo} from './evolution-data.mjs';
import {prettyNumber as fmt} from './research-ui.mjs';

export function networkInspection(kit,{jump,setMap,selectMany,selected,save}){
    const {el,tr,row,box,tag,choice,act,form,options,tip,stats}=kit;
    const detail=box('ne-inspect');
    const mode=choice('color',[['dimension','连接维度'],['cluster','指定团簇'],['rings','环成员'],['events','成键变化'],['off','原有颜色']]);
    const paint=act('select','选中高亮原子',()=>{if(targets?.size)selectMany([...targets]);});
    const legend=tag('legend',box('ne-legend'));
    const picked=tag('picked',tip(''));
    const dimension=choice('dimension',[['all','全部组分'],['finite','有限分子及团簇'],['isolated','孤立原子'],['1','一维网络'],['2','二维网络'],['3','三维网络']]);
    const formula=choice('formula',[]),component=choice('component',[]);
    const clusterInfo=tag('cluster-info',tip(''));
    const smaller=act('prev-group','上一组',()=>moveGroup(-1));
    const larger=act('next-group','下一组',()=>moveGroup(1));
    const locate=act('from-atom','按选中原子查找',()=>{
        const i=selected();if(!(i>=0) || data.group[i]==null)return;
        dimension.value='all';formula.value='';fillGroups(data.group[i]);mode.value='cluster';apply();
    });
    const clusterView=box('ne-section',row(form('组分类型',dimension),form('组成',formula)),form('当前组分',component),
        row(smaller,larger,locate),clusterInfo);
    const ringSize=choice('ring-size',[]),example=choice('example',[]);
    const ringInfo=tag('ring-info',tip(''));
    const ringView=box('ne-section',row(form('环尺寸',ringSize),form('查看环',example)),ringInfo);
    const eventPair=choice('event-pair',[]),type=choice('event-type',[['all','全部变化'],['formed','仅成键'],['broken','仅断键']]);
    const back=act('prev-event','上一事件',()=>go(-1)),next=act('next-event','下一事件',()=>go(1));
    const near=tag('event-info',tip(''));
    const life=tag('lifetime',box('ne-stats'));
    const rates=tag('rates',tip(''));
    const eventSelect=choice('event-index',[]);
    const eventBox=box('ne-section',row(form('元素对',eventPair),form('事件类型',type)),
        life,rates,form('事件帧',eventSelect),row(back,next),near,
        row(act('events-dat','事件 DAT',()=>save('events',eventPair.value,type.value)),
            act('lifetimes','键寿命 DAT',()=>save('lifetimes',eventPair.value))),
        tip('寿命仅统计两端都观察到的完整区间。频率按扫描跨度计算，寿命和频率随采样间隔改变。'));
    const warning=tag('map-note',tip(''));
    const summary=tag('counts',box('ne-stats'));
    const title=tag('focus',el('strong','ne-title'));
    detail.append(title,summary,row(form('临时着色',mode),paint),legend,warning,
        clusterView,ringView,eventBox,picked);
    let data,scan,frame,axis,k,maps,targets,painted,events=[],groups=[],activeEvent=-1,previous,previousAxis;
    const rank=i=>[tr('有限','Finite'),tr('一维链','1D chain'),tr('二维层','2D sheet'),tr('三维网','3D net')][i];
    const number=i=>tr('帧 ','Frame ')+i;
    function moveGroup(delta){
        const i=groups.indexOf(+component.value)+delta;
        if(groups[i]!==undefined){fillGroupOptions(groups[i]);apply();}
    }
    function fillGroupOptions(id){
        const pos=groups.indexOf(id),start=Math.max(0,Math.floor(pos/200)*200);
        options(component,groups.slice(start,start+200).map(index=>{
            const c=data.clusters[index];
            return [index,'#'+(index+1)+' · '+c.name+' · '+rank(c.rank)+' · '+c.size];
        }),id);
    }
    function fillGroups(use){
        const match=dimension.value,freq=new Map();
        const all=[];
        data.clusters.forEach(({rank,size,name},i)=>{
            if(!(match==='all' || match==='finite' && !rank && size>1 || match==='isolated' && !rank && size===1 ||
                match===String(rank)))return;
            freq.set(name,(freq.get(name)||0)+1);all.push(i);
        });
        const bySize=(a,b)=>data.clusters[b].size-data.clusters[a].size || a-b;
        options(formula,[['',tr('全部','All')],...[...freq].sort((a,b)=>b[1]-a[1]).map(([f,n])=>[f,f+' × '+n])],formula.value);
        groups=all.filter(i=>!formula.value || data.clusters[i].name===formula.value).sort(bySize);
        fillGroupOptions(groups.includes(use)?use:groups[0]);
    }
    function fillExamples(use){
        const n=+ringSize.value;
        options(example,[['',tr('全部成员','All sites')],...(data.rings.examples?.[n]||[]).map((_,i)=>[i,'#'+(i+1)])],use);
    }
    function eventList(){
        if(!scan)return;
        const pair=eventPair.value,filter=type.value;
        const grouped=new Map();
        for(const e of scan.events){
            if(pair && scan.intervals[e.ref].pair!==pair || filter!=='all' && e.formed!==(filter==='formed'))continue;
            if(!grouped.has(e.k))grouped.set(e.k,{k:e.k,items:[],births:0});
            const entry=grouped.get(e.k);
            entry.items.push(e);if(e.formed)entry.births++;
        }
        events=[...grouped.values()];
        maps=grouped;
        const s=rateInfo(scan,axis,pair);
        const unit=axis.unit==='step'?tr('步','step'):axis.unit==='frame'?tr('帧','frame'):axis.unit;
        stats(life,[[tr('成键 / 断键','Formed / broken'),s.births+' / '+s.deaths],
            [tr('平均寿命','Mean lifetime')+' · '+unit,fmt(s.mean,5)]]);
        rates.textContent=tr('完整寿命 ','Complete intervals ')+s.samples+' · '+
            tr('成 / 断频率 ','Formation / loss rates ')+fmt(s.formationRate,4)+' / '+fmt(s.breakRate,4)+' ('+unit+'⁻¹)';
    }
    function fillEvents(){
        if(!scan)return;
        const nextIndex=events.findIndex(e=>e.k>=k);
        activeEvent=nextIndex<0?events.length:nextIndex;
        const use=events[activeEvent]?.k===k;
        const start=Math.max(0,Math.floor(activeEvent/200)*200);
        const range=events.slice(start,start+200);
        options(eventSelect,[['',events.length?tr('跳到事件…','Jump to event…'):tr('无匹配事件','No matching events')],
            ...range.map(e=>[e.k,number(scan.rows[e.k].frame)+' · +'+e.births+'  −'+(e.items.length-e.births)])],use?k:'');
        back.disabled=!activeEvent;
        next.disabled=activeEvent+(use?1:0)>=events.length;
    }
    function go(dir){
        const at=dir<0?activeEvent-1:activeEvent+(events[activeEvent]?.k===k?1:0);
        if(events[at])jump(events[at].k);
    }
    function pick(){
        if(!data || detail.hidden)return;
        const i=selected(),show=i>=0 && data.group[i]!=null;
        locate.disabled=!show;
        picked.hidden=!show;
        if(!show)return;
        const group=data.group[i],g=data.clusters[group];
        const n=+ringSize.value;
        const text='#'+(i+1)+' '+data.labels[i]+' · '+tr('组分 ','Group ')+'#'+(group+1)+' '+g.name+' · '+rank(g.rank)+
            ' · CN '+data.cn[i]+(data.rings.members?.[n]?' · '+n+tr(' 元环 × ','-rings × ')+data.rings.members[n][i]:'');
        if(picked.textContent!==text)picked.textContent=text;
    }
    function apply(){
        if(!data || detail.hidden)return;
        const m=mode.value,cluster=component.value===''?-1:+component.value;
        const g=data.clusters[cluster],n=+ringSize.value;
        const reveal=example.value===''?undefined:data.rings.examples?.[n]?.[+example.value];
        const points=m==='events' && scan?mappedEvents(scan,frame,maps.get(k)?.items||[]):[];
        painted=networkPaint(data,frame,{mode:m,cluster,ringSize:n,example:reveal,events:points});
        targets=painted.hits;
        const note=[];
        if(m==='dimension'){
            for(let i=0;i<4;i++)note.push([networkColors[i],rank(i)]);
        }else if(m==='cluster' && g)note.push(['#f2ad24',g.name+' · '+g.size]);
        else if(m==='rings')note.push(['#e4a226',tr('参与原子 ','Member sites ')+targets.size]);
        else if(m==='events')note.push([eventColors[0],tr('成键','Formed')],[eventColors[1],tr('断键','Broken')],[eventColors[2],tr('两者','Both')]);
        legend.replaceChildren(...note.map(([colour,label])=>{
            const dot=el('i');dot.style.background=colour;
            return box('ne-key',dot,el('span','',label));
        }));
        legend.hidden=!note.length;
        paint.disabled=!targets.size;paint.hidden=!['cluster','rings','events'].includes(m);
        ringView.hidden=m!=='rings';clusterView.hidden=m!=='cluster';eventBox.hidden=m!=='events';
        const pos=groups.indexOf(cluster);
        smaller.disabled=pos<=0;larger.disabled=pos<0 || pos===groups.length-1;
        clusterInfo.textContent=!g?tr('没有匹配组分。','No groups match.'):
            (pos+1)+' / '+groups.length+' · '+g.name+' · '+g.size+
            (g.rank?tr(' 个胞内位点。组成按输入胞计。',' sites per input cell.'):tr(' 个原子。',' atoms.'))+
            tr('组号只在本帧有效。',' Group numbers are frame-local.');
        const count=data.rings.counts?.[n]||0;
        ringInfo.textContent=data.rings.limited?tr('该帧超出环搜索预算，环数未计入。','Ring search budget reached. No counts were retained.'):
            n?count+tr(' 个环',' rings')+(count>256?tr('，仅列出前 256 个示例。',' · first 256 examples listed.'):'')+
            (reveal?' · '+reveal.map(v=>'#'+(v.i+1)+(v.s.some(Boolean)?' ['+v.s+']':'')).join(' → '):''):
            tr('本帧没有符合条件的环。','No qualifying rings in this frame.');
        near.textContent=points.length?points.slice(0,5).map(p=>(p.formed?'+':'−')+' #'+(p.i+1)+'–#'+(p.j+1)).join(' · ')+
            (points.length>5?' … × '+points.length:''):tr('当前采样帧没有匹配事件。','No matching events in this sample.');
        warning.textContent=painted.limited?tr('本帧最多标出 500 条事件连线，统计保留全部。','Up to 500 event links are drawn. Counts include all events.'):'';
        warning.hidden=!warning.textContent;pick();
        setMap(painted,mode.selectedOptions[0]?.textContent);
    }
    function statsFor(row){
        stats(summary,[[tr('总键数','Bonds'),row.bonds],[tr('有限团簇','Clusters'),row.molecules],
            [tr('孤立原子','Isolated'),row.isolated],[tr('周期网络占比','In networks'),fmt(row.netPct,4)+'%'],
            [tr('链 / 层 / 三维','1D / 2D / 3D'),row.chains+' / '+row.sheets+' / '+row.frameworks],
            [tr('最短路径环','Shortest-path rings'),row.rings??'—']]);
    }
    function set(values){
        ({data,scan,frame,k,axis}=values);
        const same=previous && previous===(scan||data);
        detail.hidden=false;
        title.textContent=number(data.row.frame)+(data.row.step!=null?' · '+tr('步 ','Step ')+data.row.step:'');
        statsFor(data.row);
        mode.querySelector('[value=events]').disabled=!scan;
        mode.querySelector('[value=rings]').disabled=!!data.rings.disabled;
        if(!same){
            mode.value='dimension';dimension.value='all';formula.value='';type.value='all';
            if(scan)options(eventPair,[['',tr('全部元素对','All pairs')],...[...new Set(scan.intervals.map(b=>b.pair))].sort().map(p=>[p,p])],'');
        }
        if(!same || axis!==previousAxis){
            if(scan)eventList();
            previousAxis=axis;
        }
        previous=scan||data;fillEvents();fillGroups();
        const list=(data.rings.counts||[]).flatMap((count,size)=>size>=3?[[size,size+tr(' 元环','-rings')+' × '+count]]:[]);
        const chosen=list.find(([n])=>data.rings.counts[n])?.[0];
        options(ringSize,list,same && ringSize.value?ringSize.value:chosen);
        fillExamples();apply();
    }
    dimension.onchange=formula.onchange=()=>{fillGroups();apply();};
    component.onchange=example.onchange=mode.onchange=apply;
    ringSize.onchange=()=>{fillExamples();apply();};
    eventPair.onchange=type.onchange=()=>{eventList();fillEvents();apply();};
    eventSelect.onchange=()=>{if(eventSelect.value!=='')jump(+eventSelect.value);};
    return {detail,set,pick,off(){mode.value='off';apply();},
        display(value){mode.value=value;apply();},
        reset(){data=scan=frame=targets=maps=previous=painted=previousAxis=undefined;events=[];groups=[];detail.hidden=true;}};
}
