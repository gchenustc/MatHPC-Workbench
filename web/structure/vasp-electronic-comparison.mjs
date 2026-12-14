import {sourceCheck} from './vasp-electronic-series.mjs';
import {partialStateList} from './partial-states.mjs';
import {afterReferenceRead,referenceReport} from './vasp-reference-health.mjs';

export const baseName=path=>path.split('/').at(-1);
export const companionPath=(path,name)=>path.slice(0,path.lastIndexOf('/')+1)+name+sourceSuffix(path);
const sourceSuffix=path=>/^(?:EIGENVAL|DOSCAR|OUTCAR|PROCAR|LOCPOT)([._-].+)$/i.exec(baseName(path))?.[1] || '';
export const calculationKey=path=>path.slice(0,path.lastIndexOf('/')+1)+sourceSuffix(path);
export const referenceLabel={fermi:'各算例费米能',vbm:'各算例价带顶',manual:'用户指定公共能级',vacuum:'各算例真空能级'};
const fmt=value=>Number.isFinite(value) ? String(Number(value.toPrecision(8))) : '—';

export function groupElectronicSources(band,densities,peer) {
    const groups=new Map();
    const bands=[band,peer].filter(Boolean);
    for (const source of [...bands,...densities]) {
        const key=calculationKey(source.path);
        const group=groups.get(key) || {key,paths:[]};
        group.paths.push(source.path);
        if (bands.includes(source)) group.band ??=source;
        else group.dos=source;
        groups.set(key,group);
    }
    return [...groups.values()];
}

export function mountElectronicAlignment({el,button,field,select,onChange,onLoad}) {
    const panel=el('div','electronic-case-alignment'), rows=el('div','electronic-case-reference-list');
    const controls=new Map();
    let groups=[], saved={}, evaluated=new Map();
    const warning=el('p','vout-caption','各算例可用自己的费米能或价带顶。用真空能级等公共基准时，分别填入每个算例的原始参考值。');
    const apply=button('读取各算例参考',()=>void onLoad());
    const english=()=>String(panel.ownerDocument.defaultView?.rdtLocale?.language||panel.ownerDocument.documentElement.lang||'').startsWith('en');
    const tr=(zh,en)=>english()?en:zh;
    const report=requested=>referenceReport(groups,get,english(),requested);
    const summary=el('p','vout-caption electronic-reference-health');
    summary.setAttribute('role','status');
    function showReport(){
        const counts=report();summary.textContent=counts.caption;
        summary.classList.toggle('is-source-mismatch',Boolean(counts.stale||counts.missing));
    }
    panel.append(warning,summary,rows,apply);
    const defaultConfig={kind:'fermi',path:'',value:''};
    const config=key=>{
        const row=controls.get(key);
        return row ? {kind:row.kind.value,path:row.path.value.trim(),value:row.value.value,
            vacuumSide:row.vacuumSide.value,tolerance:row.tolerance,minWidth:row.minWidth,vacuumBounds:row.vacuumBounds} : defaultConfig;
    };
    function renderRow(row) {
        const choice=config(row.group.key);
        const label=choice.kind==='vbm' ? 'EIGENVAL 路径' : choice.kind==='vacuum' ? 'LOCPOT 路径' : '自洽 OUTCAR 或 DOSCAR 路径';
        row.pathLabel.hidden=choice.kind==='manual';
        row.pathLabel.firstElementChild.textContent=label;
        row.path.placeholder=choice.kind==='vbm' ? '留空使用同算例 EIGENVAL' :
            choice.kind==='vacuum' ? '留空使用同算例 LOCPOT' : '留空使用同算例网格 DOSCAR';
        row.valueLabel.hidden=choice.kind!=='manual';row.vacuumLabel.hidden=choice.kind!=='vacuum';
        const ref=get(row.group.key);
        const previous=ref?.stale;
        const staleLabel=ref?.accepted?tr('使用已确认的旧值','Using a confirmed previous value'):tr('旧值未使用','Previous value excluded');
        row.status.textContent=ref ? (ref.error || (previous?staleLabel+' · ':'')+'E₀ = '+fmt(ref.offset)+' eV · '+ref.source+
            (ref.note ? ' · '+ref.note : '')+(previous?' · '+ref.refreshError:'')) : tr('待读取参考','Reference pending');
        row.status.classList.toggle('is-source-mismatch',Boolean(previous||ref?.error));
        row.status.title=ref?.source || '';
        row.retry.textContent=tr('重试此算例','Retry this case');
        row.retry.hidden=!previous&&!ref?.error;
        row.accept.hidden=!previous;
        row.accept.textContent=ref?.accepted?tr('停用旧值','Exclude previous value'):tr('确认使用旧值','Use previous value');
        row.accept.setAttribute('aria-pressed',String(Boolean(ref?.accepted)));
    }
    function setGroups(next,{retain=false}={}) {
        for (const key of controls.keys()) saved[key]=config(key);
        groups=next;controls.clear();
        // A data reload can change the file behind an identical path. Until
        // its reference is reread, even a previously accepted value is stale.
        const pending={error:tr('数据已重载，参考待复核。','Data reloaded. Recheck this reference.')};
        evaluated=retain ? new Map(next.filter(group=>evaluated.has(group.key)).map(group=>
            [group.key,afterReferenceRead(evaluated.get(group.key),pending)])) : new Map();
        rows.replaceChildren(...groups.map(group=>{
            const draft=saved[group.key] || defaultConfig, card=el('section','electronic-case-reference');
            const name=el('strong','',group.paths[0].split('/').filter(Boolean).slice(-2,-1)[0] || '/');
            name.title=group.paths.join('\n');
            name.append(el('small','',' · '+group.paths.map(baseName).join(' + ')));
            const kind=select([['fermi','费米能'],['vbm','价带顶'],['vacuum','真空能级'],['manual','公共基准数值']],draft.kind);
            const path=Object.assign(el('input'),{type:'text',maxLength:4096,value:String(draft.path || '')});
            const value=Object.assign(el('input'),{type:'number',step:'any',value:String(draft.value || '')});
            const vacuumSide=select(['a','b','c'].flatMap((axis,i)=>[[i+':plus',axis+' 正法向'],[i+':minus',axis+' 负法向']]),
                draft.vacuumSide || '2:plus');
            const status=el('p','vout-caption');
            const pathLabel=field('参考文件路径',path),valueLabel=field('原始参考值 (eV)',value);
            const vacuumLabel=field('真空平台位置',vacuumSide);
            const retry=button(tr('重试此算例','Retry this case'),()=>void onLoad(group.key));
            const accept=button(tr('确认使用旧值','Use previous value'),()=>{
                const current=evaluated.get(group.key);
                if(!current?.stale)return;
                evaluated.set(group.key,{...current,accepted:!current.accepted});
                renderRow(row);showReport();onChange();
            });
            retry.dataset.rs='reference-retry';accept.dataset.rs='reference-accept';
            const row={group,kind,path,value,status,retry,accept,pathLabel,valueLabel,vacuumSide,vacuumLabel,tolerance:draft.tolerance,
                minWidth:draft.minWidth,vacuumBounds:draft.vacuumBounds};
            card.append(name,field('对齐基准',kind),pathLabel,valueLabel,vacuumLabel,status,retry,accept);
            controls.set(group.key,row);
            for (const node of [kind,path,value,vacuumSide]) node.addEventListener('change',()=>{
                if (node!==value) row.vacuumBounds=undefined;
                evaluated.delete(group.key);renderRow(row);showReport();onChange();
            });
            renderRow(row);
            return card;
        }));
        apply.disabled=!groups.length;showReport();
    }
    function get(key) {
        const draft=config(key);
        if (draft.kind==='manual' && draft.value && Number.isFinite(Number(draft.value)))
            return {offset:Number(draft.value),source:'用户指定公共能级',kind:'manual'};
        return evaluated.get(key);
    }
    return {
        panel,groups:()=>groups,config,get,setGroups,report,
        refreshLanguage(){
            for(const row of controls.values())renderRow(row);
            showReport();
        },
        result(key,value) {
            evaluated.set(key,afterReferenceRead(evaluated.get(key),value));
            renderRow(controls.get(key));showReport();
        },
        chooseVacuum(key,path,axis,side,{tolerance,minWidth,bounds},ref) {
            const row=controls.get(key);
            if (!row) throw Error('请先加载要对齐的 EIGENVAL 或 DOSCAR。');
            row.kind.value='vacuum';row.path.value=path;row.vacuumSide.value=axis+':'+side;
            row.tolerance=tolerance;row.minWidth=minWidth;row.vacuumBounds=bounds;
            evaluated.set(key,ref);renderRow(row);showReport();onChange();
        },
        setPending(pending) {
            apply.disabled=pending || !groups.length;
            for (const row of controls.values()) row.retry.disabled=row.accept.disabled=row.kind.disabled=row.path.disabled=row.value.disabled=row.vacuumSide.disabled=pending;
        },
        capture:()=>Object.fromEntries([...controls.keys()].map(key=>[key,config(key)])),
        restore(value) {
            controls.clear();
            saved=value && typeof value==='object' ? {...value} : {};
        }
    };
}

export function alignmentNote(anchor,source) {
    if (anchor.path===source.path) return '';
    const {differences,missing}=sourceCheck(anchor,source);
    return [...differences,...(missing.length ? ['待核对 '+missing.join('、')] : [])].join(' · ');
}

export function mountElectronicBandEdges({el,button,locate}) {
    const panel=el('details','electronic-card electronic-edges');
    const content=el('div','electronic-edge-content');
    const title=el('summary','','带边与带隙');
    const tr=(zh,en)=>String(panel.ownerDocument.defaultView?.rdtLocale?.language||panel.ownerDocument.documentElement.lang||'').startsWith('en')?en:zh;
    const partials=partialStateList({el,button,locate,tr});
    panel.append(title,content);panel.open=true;panel.hidden=true;
    return {panel,render(edges,band,path,offset,settings) {
        panel.hidden=!edges;
        if (!edges?.partial)partials();
        if (!edges) {content.replaceChildren();return;}
        const tags=[edges.scope];
        if (Number.isFinite(settings?.smear)) tags.push('ISMEAR '+settings.smear);
        if (Number.isFinite(settings?.sigma)) tags.push('SIGMA '+fmt(settings.sigma)+' eV');
        title.textContent='带边与带隙'+(edges.gap ? ' · '+fmt(edges.gap)+' eV' : '');
        const pieces=[el('p','vout-caption',tags.join(' · '))];
        if(edges.partial)pieces.push(partials(edges,band,offset));
        if (edges.gap) {
            const table=el('table','electronic-edge-table');
            const head=el('thead'), headings=el('tr');
            for (const name of ['项目','能量 (eV)','采样点','']) headings.append(el('th','',name));
            head.append(headings);table.append(head);
            const body=el('tbody');
            function add(label,energy,index) {
                const row=el('tr');
                let sample='—';
                if (index) {
                    const tick=path.ticks.find(item=>item.x===path.positions[index.k-1]);
                    const spin=band.spin===2 ? (index.spin ? ' ↓' : ' ↑') : '';
                    sample='k'+index.k+(tick?.label ? ' '+tick.label : '')+' · 带 '+index.band+spin;
                }
                row.append(el('th','',label),el('td','',fmt(energy)),el('td','',sample));
                const action=el('td');
                if (index) action.append(button('定位',()=>locate(index)));
                row.append(action);body.append(row);
            }
            add('采样带隙（'+(edges.kind==='direct' ? '直接' : '间接')+'）',edges.gap);
            if (edges.direct && edges.kind==='indirect') {
                add('最小直接隙',edges.direct.gap);
                add('最小直接隙 · 价带',edges.direct.valence.energy-offset,edges.direct.valence);
                add('最小直接隙 · 导带',edges.direct.conduction.energy-offset,edges.direct.conduction);
            }
            add('价带顶 (VBM)',edges.vbm-offset,edges.vIndex);
            add('导带底 (CBM)',edges.cbm-offset,edges.cIndex);
            table.append(body);pieces.push(table);
        }
        if (edges.status) pieces.push(el('p','vout-caption',edges.status+
            (edges.partialCount ? ' 共 '+edges.partialCount+' 个部分占据态。' : '')));
        content.replaceChildren(...pieces);
    }};
}
