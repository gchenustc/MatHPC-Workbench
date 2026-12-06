let nextTip=0;

export function mountContextHelp(root) {
    const doc = root.ownerDocument, win = doc.defaultView;
    const tip = doc.createElement('div');
    tip.className = 'swb-context-help';
    tip.id = 'rdt-context-help-'+(++nextTip);
    tip.setAttribute('role','tooltip');
    tip.hidden = true;
    root.append(tip);
    let timer, active;
    function hide() {
        win.clearTimeout(timer);
        if (active) active.removeAttribute('aria-describedby');
        active = null; tip.hidden = true;
        if (tip.parentNode !== root) root.append(tip);
    }
    function show(anchor,text) {
        hide();
        active = anchor;
        const dialog = anchor.closest('dialog[open]');
        if (dialog) dialog.append(tip);
        anchor.setAttribute('aria-describedby',tip.id);
        tip.textContent = text;
        tip.hidden = false;
        const box = anchor.getBoundingClientRect();
        const left = Math.max(8,Math.min(box.left,win.innerWidth-tip.offsetWidth-8));
        const top = box.bottom+8+tip.offsetHeight <= win.innerHeight ? box.bottom+8 : Math.max(8,box.top-tip.offsetHeight-8);
        tip.style.left = `${left}px`; tip.style.top = `${top}px`;
    }
    const escape = event => {if (event.key === 'Escape') hide();};
    win.addEventListener('scroll',hide,true);
    win.addEventListener('resize',hide);
    win.addEventListener('keydown',escape);
    return {
        add(anchor,text) {
            if (!anchor || !text) return;
            const summary = anchor.tagName === 'SUMMARY';
            anchor.classList.add('swb-help-anchor');
            if (!summary) anchor.tabIndex = 0;
            anchor.addEventListener('pointerenter',() => {hide(); timer = win.setTimeout(() => show(anchor,text),300);});
            anchor.addEventListener('pointerleave',hide);
            anchor.addEventListener('focus',() => {if (anchor.matches(':focus-visible')) show(anchor,text);});
            anchor.addEventListener('blur',hide);
            if (!summary) anchor.addEventListener('click',event => {
                event.preventDefault();
                if (active === anchor) hide(); else show(anchor,text);
            });
        },
        dispose() {
            hide();
            win.removeEventListener('scroll',hide,true);
            win.removeEventListener('resize',hide);
            win.removeEventListener('keydown',escape);
        }
    };
}
