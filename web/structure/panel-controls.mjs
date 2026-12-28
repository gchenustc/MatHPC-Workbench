// A worker can finish after navigation. Keep the saved result accessible
// through its button, but never open a modal from a hidden or blocked panel.
export function canPresentResult(button) {
    if (!button.isConnected || !button.getClientRects().length || button.closest('[inert]')) return false;
    return !Array.from(button.ownerDocument.querySelectorAll('dialog:modal')).some(dialog=>!dialog.contains(button));
}

export function cardStatus(title,el) {
    const badge = el('span','swb-card-status');
    badge.setAttribute('aria-hidden','true');
    title.dataset.panelTitle = title.textContent;
    title.append(badge);
    return text => { badge.textContent = text || ''; };
}

export function advancedControls(el, ...controls) {
    const group = el('details','swb-advanced-controls');
    group.append(el('summary','','高级设置'),...controls);
    return group;
}

export function resultContext(node, controls, hasResult, identity = () => undefined, staleLabel) {
    const signature = () => JSON.stringify(controls.map(control =>
        control.type === 'checkbox' ? control.checked : control.value));
    let successful, sourceRevision = 0, sourceNote;
    function update() {
        const text = !hasResult() ? '' : successful?.sourceRevision !== sourceRevision
            ? sourceNote || '以下结果使用此前的源文件设置。请重新计算以应用当前设置。'
            : successful?.signature !== signature() || successful?.identity !== identity() ? '以下结果使用上一次计算的参数。' : '';
        for (const target of Array.isArray(node) ? node : [node]) {
            target.textContent = text && staleLabel ? staleLabel(text,sourceNote) : text; target.hidden = !text;
        }
    }
    return {start:() => ({signature:signature(),sourceRevision,identity:identity()}), update,
        complete(current) { successful = current; update(); },
        sourceChanged(note) { sourceRevision++; sourceNote = note; update(); }};
}
