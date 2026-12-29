import {compactColumn} from './plot-column-labels.mjs';
import {meanSources} from './plot-uncertainty.mjs';

const key=value=>String(value??'').normalize('NFC').replace(/\s+/g,' ').trim();

function usedLabels(curves){
    const used=new Set();
    for(const c of curves){
        used.add(key(c.label));used.add(key(c.legendLabel));
        // Error bars keep saved values even if the source has been removed.
        for(const axis of ['x','y'])for(const name of c.errors?.[axis]?.sources??[])used.add(key(name));
        for(const name of meanSources(c)??[])used.add(key(name));
    }
    return used;
}
export function uniqueMeanName(curves,label){
    const used=usedLabels(curves);
    let title=label,index=1;
    while(used.has(key(title)))title=label+' · '+(++index);
    return title;
}

// Each accepted import gets a session number. Only the resulting labels, not
// the number ledger or a file name, belong in an exported figure.
export function prepareOverlay(curves,extra,group){
    const used=usedLabels(curves);
    // Reserve literal headers (even "[1] F") before assigning generated names.
    const collisions=extra.map(c=>{
        const name=key(c.label),duplicate=used.has(name);
        used.add(name);
        return duplicate;
    });
    return extra.map((c,i)=>{
        if(!collisions[i])return {...c,overlayGroup:group};
        let label,attempt=0;
        do{
            const prefix='['+group+'] '+(attempt?'#'+attempt+' · ':'');
            label=prefix+compactColumn(c.label,180-prefix.length);
            attempt++;
        }while(used.has(key(label)));
        used.add(key(label));
        return {...c,label,overlayGroup:group};
    });
}

export function overlayControls({el,ref,tr,btn},panel,getCurves,remove){
    const list=ref(el('div','rs-overlay-list'),'overlay-list');
    const summary=panel.querySelector('summary'),count=el('span','rs-table-current');
    summary.append(count);panel.append(list);
    return function sync(namesOnly=false){
        const groups=new Map();
        for(const c of getCurves()){
            if(!c.overlayGroup)continue;
            if(!groups.has(c.overlayGroup))groups.set(c.overlayGroup,[]);
            groups.get(c.overlayGroup).push(c.label);
        }
        list.hidden=!groups.size;
        count.textContent=groups.size?tr(groups.size+' 组',groups.size===1?'1 group':groups.size+' groups'):'';
        // Blur on a name field fires before a click on Remove. Preserve those
        // buttons during a rename so that the pending click still reaches one.
        if(namesOnly){
            const names=list.querySelectorAll('.rs-overlay-names');
            let i=0;
            for(const labels of groups.values()){
                names[i].textContent=labels.join(' · ');
                names[i++].title=labels.join('\n');
            }
            return;
        }
        list.replaceChildren();
        for(const [id,labels] of groups){
            const row=el('div','rs-overlay-row'),n=labels.length,index=list.childElementCount;
            const title=tr('叠加 '+id,'Overlay '+id);
            const info=el('span','rs-overlay-names',labels.join(' · '));
            info.title=labels.join('\n');
            const drop=btn(tr('移除这组','Remove group'),'remove-overlay',()=>{
                remove(id,n);
                const next=list.children[Math.min(index,list.childElementCount-1)];
                (next?.querySelector('button')??summary).focus();
            },'plain');
            drop.setAttribute('aria-label',tr('移除叠加 '+id+' 的 '+n+' 条曲线','Remove overlay '+id+' ('+n+' series)'));
            drop.title=tr('只从当前图中移除，保留原表和已应用的误差值。','Remove from this plot only. Keep the original data and saved uncertainties.');
            const badge=el('strong','','['+id+'] '+tr(n+' 条',n+' series'));
            badge.title=title;
            row.append(badge,info,drop);list.append(row);
        }
    };
}
