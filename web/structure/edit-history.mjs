// Only the undo stack holds these summaries. No preview text, frame references,
// atom arrays or new persistent draft fields are needed to change language.
export function describeEdit(action, before, after) {
    if (!action) return;
    if (action.kind==='substitution') {
        // Each variant is generated from the original model, not necessarily the
        // last variant applied. Count actual element changes in stable site order.
        let changed=0, from, to, mixed=false;
        if (before.atoms.length!==after.atoms.length) return;
        for (let i=0;i<before.atoms.length;i++) {
            const old=before.atoms[i], next=after.atoms[i];
            if (old.id!==next.id) return;
            if (old.element===next.element) continue;
            if (!changed) {from=old.element;to=next.element;}
            else if (from!==old.element || to!==next.element) mixed=true;
            changed++;
        }
        return {kind:action.kind,changed,...(!mixed && changed && {from,to})};
    }
    return {...action,before:before.atoms.length,after:after.atoms.length};
}

export function editHistoryText(action, english, direction) {
    const undo=direction==='undo';
    const prefix=undo ? (english?'Undid ':'已撤销') : direction==='redo' ? (english?'Redid ':'已重做') : '';
    const heading=(en,zh)=>prefix+(english ? (prefix ? en.toLowerCase() : en) : zh);
    const atoms=n=>english ? n+(n===1?' atom':' atoms') : n+' 个原子';
    const {kind,from,to,changed,before,after}=action;
    if (kind==='substitution') {
        const pair=from && to ? ' · '+(undo ? to+' → '+from : from+' → '+to) : '';
        return heading('Substitution','替位')+pair+' · '+atoms(changed);
    }
    if (kind==='deletion') {
        const count=atoms(before-after)+(action.element?' · '+action.element:'');
        return heading('Deletion','删除原子')+' · '+(undo ? (english?'Restored ':'恢复 '):'')+count;
    }
    // These are actual atom totals, not a count inferred from a multiplier:
    // a resized supercell can retain deletions, or even shrink.
    const totals=undo ? after+' → '+atoms(before) : before+' → '+atoms(after);
    if (kind==='slab')
        return heading('Slab','构建表面')+' ('+action.hkl+') · '+action.planes+
            (english ? (action.planes===1?' plane':' planes') : ' 个原子平面')+' · '+totals;
    if (kind==='matrix')
        return heading('Matrix supercell','矩阵超胞')+' (det = '+action.determinant+') · '+totals;
    return heading('Supercell range','设定超胞范围')+' '+action.size+' · '+totals;
}
