import {samplingName} from './vasp-electronic-series.mjs';

export function mountElectronicSources({el,button,field,initial,discover,load,onPick}) {
    const results=el('div','electronic-candidate-results');
    const status=el('p','vout-caption');
    status.setAttribute('role','status');
    const filter=Object.assign(el('input'),{type:'search',placeholder:'按名称、目录或采样方式筛选',maxLength:90});
    let groups=initial?.files.length ? [initial] : [],job,loaded=false;
    const inspect=button('刷新候选文件',()=>void scan());
    const panel=el('details','electronic-card electronic-candidates');
    panel.append(el('summary','','匹配计算文件'),field('筛选候选文件',filter),inspect,status,results);
    panel.addEventListener('toggle',()=>{if (panel.open && !loaded && !job) void scan();});
    filter.addEventListener('input',render);

    function render() {
        const query=filter.value.trim().toLowerCase(),rows=[];
        for (const group of groups) {
            const sampling=samplingName(group.sampling),files=group.files.filter(file=>
                [file.path,sampling].some(value=>value.toLowerCase().includes(query)));
            if (!files.length) continue;
            const section=el('section','electronic-remote-folder');
            const name=el('strong','electronic-folder-name',group.directory);
            name.title=group.directory;
            section.append(name,el('p','vout-caption',sampling+
                (group.settings?.mode===0 ? ' · 分子动力学' :
                    group.sampling?.kind==='grid' && Number.isFinite(group.settings?.icharg) && group.settings.icharg<10 ? ' · INCAR 自洽设置' : '')));
            for (const file of files) {
                const row=el('div','electronic-remote-file');
                row.append(el('span','',file.name));
                const actions=el('div','vout-actions');
                if (file.kind==='band') actions.append(button('用作能带',()=>onPick(file,'band')),button('加入能带对比',()=>onPick(file,'peer')));
                if (file.kind==='dos') actions.append(button('添加 DOS',()=>onPick(file,'dos')));
                if(file.kind==='procar')actions.append(button('用作能带与投影',()=>onPick(file,'procar')));
                if (file.kind==='locpot') actions.append(button('查看真空势',()=>onPick(file,'locpot')));
                const separate=/^(?:OUTCAR|DOSCAR)[._-]/i.test(file.name);
                if (['dos','ref'].includes(file.kind) && (separate || group.sampling?.kind!=='line' && group.settings?.mode!==0)) {
                    const reference=button('用作参考',()=>onPick(file,'ref'));
                    if (separate) reference.title='读取时核对相同后缀的 KPOINTS 和 INCAR';
                    actions.append(reference);
                }
                row.append(actions);section.append(row);
            }
            rows.push(section);
        }
        results.replaceChildren(...rows);
        if (!rows.length) results.append(el('p','vout-caption','没有匹配的能带、DOS 或 OUTCAR 文件。'));
    }

    async function scan() {
        if (!discover || job) return;
        const controller=job=new AbortController(),{signal}=controller;
        inspect.disabled=true;status.textContent='正在查找同目录与相邻目录…';
        try {
            const result=await discover(signal);
            const scanned=[];
            for (let i=0;i<result.groups.length;i+=2) {
                const batch=await Promise.all(result.groups.slice(i,i+2).map(async group=>{
                    const read=(format,name)=>name ? load(format,group.directory.replace(/\/$/,'')+'/'+name,signal).catch(()=>undefined) : undefined;
                    const [sampling,settings]=await Promise.all([read('kpoints',group.kpoints),read('incar',group.incar)]);
                    return {...group,sampling,settings};
                }));
                signal.throwIfAborted();
                scanned.push(...batch);
            }
            groups=scanned;loaded=true;render();
            status.textContent=[groups.length+' 个目录含候选文件',
                result.limited ? '已优先扫描 12 个相邻目录' : '',
                result.unavailable ? result.unavailable+' 个目录未能读取' : ''].filter(Boolean).join(' · ');
        } catch (error) {if (!signal.aborted) status.textContent=error.message;}
        finally {job=undefined;inspect.disabled=false;}
    }
    render();
    return {panel,dispose:()=>job?.abort()};
}
