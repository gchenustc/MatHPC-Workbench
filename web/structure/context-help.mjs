let nextTip=0;

export function mountContextHelp(root) {
    const doc = root.ownerDocument, win = doc.defaultView;
    const tip = doc.createElement('div');
    tip.className = 'swb-context-help';
    tip.id = 'rdt-context-help-'+(++nextTip);
    tip.setAttribute('role','tooltip');
    tip.hidden = true;
    root.append(tip);
    const bindings = new Map();
    let timer, pending, active;
    function description(anchor) {
        const value=bindings.get(anchor)?.text;
        const text=typeof value==='function'?value():value;
        return typeof text==='string'?text.trim():'';
    }
    const ids=anchor=>(anchor.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);
    function hide() {
        win.clearTimeout(timer);pending=null;
        if (active) {
            const remaining=ids(active).filter(id=>id!==tip.id);
            if (remaining.length) active.setAttribute('aria-describedby',remaining.join(' '));
            else active.removeAttribute('aria-describedby');
        }
        active = null; tip.hidden = true;
        if (tip.parentNode !== root) root.append(tip);
    }
    function show(anchor) {
        hide();
        const text=description(anchor);
        if(!text||anchor.isConnected===false)return;
        active = anchor;
        const dialog = anchor.closest('dialog[open]');
        if (dialog) dialog.append(tip);
        anchor.setAttribute('aria-describedby',[...new Set([...ids(anchor),tip.id])].join(' '));
        tip.textContent = text;
        tip.hidden = false;
        const box = anchor.getBoundingClientRect();
        const left = Math.max(8,Math.min(box.left,win.innerWidth-tip.offsetWidth-8));
        const top = box.bottom+8+tip.offsetHeight <= win.innerHeight ? box.bottom+8 : Math.max(8,box.top-tip.offsetHeight-8);
        tip.style.left = left+'px'; tip.style.top = top+'px';
    }
    const escape = event => {if (event.key === 'Escape') hide();};
    win.addEventListener('scroll',hide,true);
    win.addEventListener('resize',hide);
    win.addEventListener('keydown',escape);
    return {
        description,hide,
        add(anchor,text) {
            if (!anchor || (typeof text!=='function' && !text)) return;
            const previous=bindings.get(anchor);
            if(previous){previous.text=text;return;}
            const passive=/^(?:SUMMARY|BUTTON|A|INPUT|SELECT|TEXTAREA|LABEL)$/.test(anchor.tagName);
            anchor.classList.add('swb-help-anchor');
            if (!passive || anchor.tagName==='SUMMARY') anchor.tabIndex = 0;
            const leave=()=>{if(active===anchor||pending===anchor)hide();};
            const listeners={
                pointerenter:()=>{
                    hide();pending=anchor;
                    timer=win.setTimeout(()=>{if(pending===anchor)show(anchor);},300);
                },
                pointerleave:leave,
                focus:()=>{if(anchor.matches(':focus-visible'))show(anchor);},
                blur:leave
            };
            if (!passive) {
                listeners.click=event=>{
                    event.preventDefault();
                    if(active===anchor)hide();else show(anchor);
                };
                listeners.keydown=event=>{
                    if((event.key==='Enter'||event.key===' ')&&!event.isComposing){
                        event.preventDefault();
                        if(active===anchor)hide();else show(anchor);
                    }
                };
            }
            for(const [event,callback] of Object.entries(listeners))anchor.addEventListener(event,callback);
            bindings.set(anchor,{text,listeners});
        },
        dispose() {
            hide();
            for(const [anchor,{listeners}] of bindings) {
                for(const [event,callback] of Object.entries(listeners))anchor.removeEventListener(event,callback);
            }
            bindings.clear();
            win.removeEventListener('scroll',hide,true);
            win.removeEventListener('resize',hide);
            win.removeEventListener('keydown',escape);
            tip.remove();
        }
    };
}
