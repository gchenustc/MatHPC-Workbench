import {isAngstrom} from '../periodic-distance.mjs';
import {detectSlabVacuum,vacuumCompression} from './vacuum-compression.mjs';

let nextPanelId=0;
const lengthText=n=>String(Number(n.toPrecision(7)));

// This is a projection setting only. The scene, not the structure or its
// history, owns the mapping functions. Persist only the user's two controls.
export function mountVacuumCompression({el,input,button,field,help,onChange}) {
    const panel=el('details','swb-vacuum-compression');
    const title=el('summary','','真空压缩');
    const enabled=input('checkbox',{name:'vacuumEnabled'});
    const target=input('number',{name:'vacuumTarget',step:'any',required:true,value:'5'});
    const row=el('div','swb-toolbar');
    const presets=[5,10].map(n=>{
        const preset=button(n+' Å',()=>{ target.value=String(n); commit(); });
        preset.dataset.vacuumPreset=String(n);
        return preset;
    });
    row.append(field('显示真空 (Å)',target),...presets);
    const status=el('p','swb-hint'),error=el('p','swb-hint swb-error');
    status.dataset.vacuumStatus='';
    status.id='swb-vacuum-'+(++nextPanelId);
    error.dataset.vacuumError='';
    error.id=status.id+'-error';
    status.setAttribute('role','status');
    error.setAttribute('role','status');
    for (const control of [enabled,target]) control.setAttribute('aria-describedby',status.id+' '+error.id);
    const note=el('p','swb-hint','仅改变视图和静态出图。虚线标记压缩区，不改变测量值或导出的结构。');
    help?.add(title,'沿识别出的真空层法向压缩留白。显示厚度必须小于实际真空厚度。');
    panel.append(title,status,field('启用真空压缩',enabled),row,error,note);

    let frame,detected,mapping=null,lastKey,assessed=false,preview=false;
    function update(current,previewing=false) {
        if (frame!==current || Boolean(previewing)!==preview) {
            frame=current;
            preview=Boolean(previewing);
            assessed=false;
            detected=lastKey=undefined;
            mapping=null;
        }
        // Don't inspect every trajectory frame while browsing unrelated tools.
        if (!enabled.checked && (!panel.open || panel.closest('.swb-inspector-shell:not([data-tab=display])'))) {
            mapping=null;
            lastKey=undefined;
            return;
        }
        if (!assessed) {
            assessed=true;
            detected=!preview && isAngstrom(frame) ? detectSlabVacuum(frame) : null;
        }
        const key=enabled.checked+':'+target.value;
        if (key===lastKey) return;
        lastKey=key;
        // An enabled view can move to an unsupported frame. Keep a way to
        // switch it off there (for instance before exporting an animation).
        enabled.disabled=!detected && !enabled.checked;
        target.disabled=!detected;
        for (const preset of presets) preset.disabled=!detected || Number(preset.dataset.vacuumPreset)>=detected.original-1e-9;
        const n=target.valueAsNumber;
        const valid=detected && Number.isFinite(n) && n>0 && n<detected.original-1e-9;
        mapping=valid && enabled.checked ? vacuumCompression(frame,n,detected) : null;
        const invalid=detected && (!valid || (enabled.checked && !mapping));
        if (invalid) target.setAttribute('aria-invalid','true');
        else target.removeAttribute('aria-invalid');
        error.hidden=Boolean(detected && !invalid);
        error.textContent=preview ? '正在预览结构修改，暂不压缩真空。'
            : !detected ? '未识别到可压缩的唯一真空层，或长度单位不是 Å。保留原图。'
            : invalid ? '显示真空须大于 0 且小于实际真空。保留原图。' : '';
        status.hidden=!detected;
        status.textContent=detected ? 'abc'[detected.axis]+' 轴 · 实际真空 '+lengthText(detected.original)+' Å'+
            (mapping ? ' → 显示真空 '+lengthText(mapping.target)+' Å' : ' · 未压缩') : '';
    }
    function commit(group) {
        update(frame,preview);
        onChange?.(group);
    }
    enabled.addEventListener('change',()=>commit());
    target.addEventListener('input',()=>commit(target));
    target.addEventListener('change',()=>{if (lastKey!==enabled.checked+':'+target.value) commit(target);});
    panel.addEventListener('toggle',()=>{if (panel.open) update(frame,preview);});
    const capture=()=>({enabled:enabled.checked,target:target.value});
    function restore(saved) {
        enabled.checked=saved?.enabled===true;
        target.value=typeof saved?.target==='string' ? saved.target : '5';
        update(frame,preview);
    }
    return {panel,update,get:()=>mapping,capture,restore};
}
