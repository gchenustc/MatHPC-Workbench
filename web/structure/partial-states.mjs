// Store one cursor per page, not an object per partially occupied state.
// The cursor order is k point, spin, band (same as observedGap).
export const partialPageSize=12;
export const occupationTolerance=.005;
export function occupancyKind(value,full){
    if(value>=full-occupationTolerance&&value<=full+occupationTolerance)return 'full';
    return Math.abs(value)<=occupationTolerance?'empty':'partial';
}

export function partialStatePage(gap,bands,page){
    const cursor=gap?.partialStarts?.[page];
    if(!Number.isInteger(cursor))return [];
    const {spin,nb,nk,points,energies,occupations}=bands,rows=[];
    const wanted=Math.min(partialPageSize,gap.partialCount-page*partialPageSize);
    for(let at=cursor;at<nk*spin*nb&&rows.length<wanted;at++){
        const k=Math.floor(at/(spin*nb)),s=Math.floor(at/nb)%spin,b=at%nb;
        if(gap.weightedOnly&&points[k][3]===0)continue;
        const i=k*nb+b,occupation=occupations[s][i];
        if(occupancyKind(occupation,gap.full)!=='partial')continue;
        rows.push({k:k+1,band:b+1,spin:s,energy:energies[s][i],occupation});
    }
    return rows;
}

const fmt=x=>Number.isFinite(x)?String(Number(x.toPrecision(7))):'—';
export function partialStateList({el,button,locate,tr}){
    const box=el('section','electronic-partials'),nav=el('div','rs-row vout-actions');
    box.dataset.rs='partial-states';
    const pageNumber=Object.assign(el('input'),{type:'number',min:1,step:1});
    pageNumber.style.width='5em';
    const stats=el('span'),caption=el('p','rs-sub vout-caption');
    const tableBox=el('div','sp-table');
    tableBox.style.overflowX='auto';
    const prev=button('‹',()=>move(page-1)),next=button('›',()=>move(page+1));
    prev.dataset.rs='partial-prev';next.dataset.rs='partial-next';pageNumber.dataset.rs='partial-page';
    let page=0,selected=-1,source,bands,offset;
    const move=to=>{
        if(Number.isInteger(to)&&to>=0&&to<source.partialStarts.length){page=to;draw();}
        else pageNumber.value=page+1;
    };
    pageNumber.onchange=()=>move(pageNumber.valueAsNumber-1);
    nav.append(prev,pageNumber,next,stats);
    box.append(caption,nav,tableBox);
    function draw(){
        const count=source.partialStarts.length,start=page*partialPageSize;
        const rows=partialStatePage(source,bands,page);
        pageNumber.value=page+1;pageNumber.max=count;
        prev.disabled=!page;next.disabled=page+1>=count;
        prev.setAttribute('aria-label',tr('上一页','Previous page'));
        next.setAttribute('aria-label',tr('下一页','Next page'));
        pageNumber.setAttribute('aria-label',tr('部分占据态页码','Partial state page'));
        stats.textContent=(start+1)+'–'+(start+rows.length)+' / '+source.partialCount;
        caption.textContent=tr('部分占据态 · 满占据 ','Partial states · full occupation ')+source.full+
            ' · ±'+occupationTolerance+tr('。逐点核对，不能据此判定带隙。','. The gap is undetermined.');
        const table=el('table','rs-table electronic-edge-table');
        const head=table.createTHead().insertRow();
        for(const h of ['k · '+tr('带','Band'),tr('占据','Occ.'),tr('图中 (eV)','Plot (eV)'),tr('原始 (eV)','Raw (eV)'),''])
            head.append(el('th','',h));
        const body=table.createTBody();
        function mark(){
            for(const [j,row] of Array.from(body.rows).entries()){
                const active=selected===start+j;
                row.classList.toggle('is-picked',active);
                row.querySelector('button').setAttribute('aria-pressed',String(active));
            }
        }
        rows.forEach((item,j)=>{
            const row=body.insertRow(),coords=bands.points[item.k-1].slice(0,3).map(fmt).join(', ');
            const state='k'+item.k+' · #'+item.band+(bands.spin===2?(item.spin?' ↓':' ↑'):'');
            row.insertCell().textContent=state;
            row.title='k = ['+coords+']';
            for(const value of [item.occupation,item.energy-offset,item.energy])row.insertCell().textContent=fmt(value);
            const action=button(tr('定位','Locate'),()=>{selected=start+j;mark();locate(item);});
            action.dataset.rs='partial-locate-'+(start+j+1);
            action.setAttribute('aria-label',tr('定位 ','Locate ')+state+' ['+coords+']');
            row.insertCell().append(action);
        });
        mark();tableBox.replaceChildren(table);
    }
    return (gap,data,shift)=>{
        if(source!==gap){source=gap;page=0;selected=-1;}
        bands=data;offset=shift;
        if(!source){tableBox.replaceChildren();return;}
        draw();return box;
    };
}
