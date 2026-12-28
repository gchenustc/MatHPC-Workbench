/* Shared help for the shell and scientific workspaces. Only explicit reading
   controls participate. File contents, statuses and generated data are never
   scanned for text to hide. */
(() => {
    'use strict';
    const doc = document;
    const specs = new WeakMap();
    const target = node => node?.closest?.('[data-rd-help]');
    const english = () => doc.documentElement.lang.startsWith('en');
    const text = value => {
        if (typeof value === 'function') return text(value());
        if (Array.isArray(value)) return value[english() ? 1 : 0] ?? value[0];
        return String(value ?? '');
    };
    const node = (tag,cls,label) => {
        const part = doc.createElement(tag);
        if (cls) part.className = cls;
        if (label != null) part.textContent = text(label);
        return part;
    };
    function info(control) {
        const spec = specs.get(control);
        if (spec) return spec;
        const content = control.querySelector(':scope > [data-rd-content]');
        return {title:control.querySelector(':scope > span')?.textContent,body:content?.textContent};
    }
    let tooltip, active, timer, pending, exitTimer, detail, counter = 0;
    const ids = control => (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    // A file change can replace an entire panel without a blur event.
    // Observe only the active trigger's ancestor chain and only while open.
    const watcher = new MutationObserver(() => {
        if (active && (!active.isConnected || !active.getClientRects().length)) hide();
    });
    function hide() {
        watcher.disconnect();
        clearTimeout(timer);
        clearTimeout(exitTimer);
        pending = null;
        if (active) {
            const remaining = ids(active).filter(id => id !== tooltip.id);
            if (remaining.length) active.setAttribute('aria-describedby',remaining.join(' '));
            else active.removeAttribute('aria-describedby');
            active = null;
        }
        tooltip?.remove();
        tooltip = null;
    }
    function show(control) {
        hide();
        // An expanded control already exposes its content. A delayed hover
        // must not cover the new panel or take its Escape key.
        if (control.dataset.rdHelp === 'label' && control.getAttribute('aria-expanded') === 'true') return;
        const message = text(info(control).body).trim();
        if (!message || !control.isConnected || !control.getClientRects().length) return;
        const tip = tooltip = node('div','rd-reading-tip',message);
        tip.id = 'rd-reading-tip-' + (++counter);
        tip.setAttribute('role','tooltip');
        if (tip.showPopover) tip.popover = 'manual';
        (control.closest('dialog[open]') || doc.body).append(tip);
        tip.showPopover?.();
        const box = control.getBoundingClientRect();
        // Classic desktop scrollbars occupy part of innerWidth/innerHeight.
        const {clientWidth,clientHeight} = doc.documentElement;
        const space = clientHeight-box.bottom-14;
        const below = space >= tip.offsetHeight || space > box.top-14;
        tip.style.maxHeight = Math.max(38,below ? space : box.top-14)+'px';
        tip.style.left = Math.max(8,Math.min(box.left,clientWidth-tip.offsetWidth-8))+'px';
        tip.style.top = (below ? box.bottom+6 : Math.max(8,box.top-tip.offsetHeight-6))+'px';
        active = control;
        for (let p = control; p; p = p.parentElement) {
            watcher.observe(p,{childList:true,attributes:true,attributeFilter:['hidden','open','class','style']});
        }
        control.setAttribute('aria-describedby',[...ids(control),tip.id].join(' '));
        tip.onpointerenter = () => clearTimeout(exitTimer);
        tip.onpointerleave = () => { if (doc.activeElement !== control) hide(); };
    }
    function open(control,title,sections) {
        hide();
        if (detail?.open) return;
        const panel = detail = node('dialog','rd-reading-dialog');
        const header = node('header'),heading = node('h2','',title);
        const close = node('button','rd-reading-close',['关闭','Close']);
        heading.id = 'rd-reading-title-' + (++counter);
        panel.setAttribute('aria-labelledby',heading.id);
        close.type = 'button';
        close.autofocus = true;
        close.onclick = () => panel.close();
        header.append(heading,close);
        const box = node('div','rd-reading-body');
        const items = typeof sections === 'function' ? sections() : sections;
        for (const input of Array.isArray(items) ? items : [items]) {
            const item = typeof input === 'object' && !Array.isArray(input) && input ? input : {text:input};
            if (!text(item.text).trim()) continue;
            const section = node('section');
            if (['risk','value','ok'].includes(item.tone)) section.dataset.tone = item.tone;
            if (item.label) section.append(node('h3','',item.label));
            for (const part of text(item.text).split(/\r?\n/).filter(Boolean)) section.append(node('p','',part));
            if (typeof item.figure === 'function') section.append(item.figure());
            box.append(section);
        }
        panel.append(header,box);
        doc.body.append(panel);
        control?.setAttribute('aria-expanded','true');
        panel.addEventListener('close',() => {
            panel.remove();
            if (detail === panel) detail = null;
            if (control?.isConnected) {
                control.setAttribute('aria-expanded','false');
                if (!detail?.open) control.focus({preventScroll:true});
            }
        },{once:true});
        panel.addEventListener('click',event => {
            if (event.target !== panel) return;
            const rect = panel.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right ||
                event.clientY < rect.top || event.clientY > rect.bottom) panel.close();
        });
        panel.showModal();
        if (box.scrollHeight > box.clientHeight) box.tabIndex = 0;
        close.focus({preventScroll:true});
        return panel;
    }
    function button(label,long) {
        const control = node('button','rd-reading-link');
        control.type = 'button';
        control.dataset.rdHelp = long ? 'details' : 'tip';
        control.append(node('span','',label));
        if (long) {
            control.setAttribute('aria-haspopup','dialog');
            control.setAttribute('aria-expanded','false');
        }
        return control;
    }
    function hint(label,body) {
        const control = button(label,false);
        specs.set(control,{body});
        return control;
    }
    function details(label,title,sections) {
        const control = button(label,true);
        specs.set(control,{title,sections});
        return control;
    }
    // Use only on short, existing labels or fields. Field activation, selection
    // and primary actions stay with their original controls.
    function bind(control,body) {
        if (!control || !body) return control;
        control.dataset.rdHelp = 'label';
        specs.set(control,{body});
        if (!control.matches('button,a,input,select,textarea,summary,[tabindex]')) control.tabIndex = 0;
        return control;
    }
    // Static shell templates are translated in place, including the original
    // explanatory text. Build both as text nodes, never as interpolated HTML.
    function markup(label,body,long=false) {
        const control = button(label,long),content = node('span','',body);
        content.hidden = true;
        content.dataset.rdContent = '';
        control.append(content);
        return control.outerHTML;
    }
    doc.addEventListener('pointerover',event => {
        const control = target(event.target);
        if (!control || control.dataset.rdHelp === 'details' || event.pointerType === 'touch') return;
        if (control.contains(event.relatedTarget)) return;
        if (control === active) {clearTimeout(exitTimer);return;}
        hide();
        pending = control;
        timer = setTimeout(() => {if (pending === control) show(control);},260);
    });
    doc.addEventListener('pointerout',event => {
        const control = target(event.target);
        if (!control || control.contains(event.relatedTarget)) return;
        if (pending === control) hide();
        if (control === active && !control.matches(':focus-visible')) exitTimer = setTimeout(hide,180);
    });
    doc.addEventListener('focusin',event => {
        const control = target(event.target);
        if ((pending && pending !== control) || (active && active !== control)) hide();
        if (control && control.dataset.rdHelp !== 'details' && control.matches(':focus-visible')) show(control);
    });
    doc.addEventListener('focusout',event => {
        if (active && active.contains(event.target)) hide();
    });
    doc.addEventListener('pointerdown',event => {
        if (pending || (active && !tooltip.contains(event.target) &&
            (active.dataset.rdHelp === 'label' || !active.contains(event.target)))) hide();
    },true);
    doc.addEventListener('click',event => {
        const control = target(event.target);
        if (!control || control.matches(':disabled')) return;
        if (control.dataset.rdHelp === 'label' && control.matches('button,input,select,textarea,summary,a')) {
            // Keyboard activation also ends the previous hover, just like pointerdown.
            if (active === control || pending === control) hide();
        } else if (control.dataset.rdHelp === 'details') {
            const spec = info(control);
            open(control,spec.title,spec.sections ?? spec.body);
        } else if (control.dataset.rdHelp === 'tip' || !control.matches('button,input,select,textarea,summary,a')) {
            if (control === active && event.detail !== 0) hide();
            else show(control);
        }
    });
    doc.addEventListener('keydown',event => {
        if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
        if (active || detail?.open) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (active) hide();
            else detail.close();
        }
    },true);
    doc.addEventListener('scroll',event => {if (tooltip && event.target !== tooltip) hide();},true);
    doc.addEventListener('close',event => {if (active && event.target.contains(active)) hide();},true);
    window.addEventListener('resize',hide);
    window.addEventListener('blur',hide);
    window.addEventListener('rdt-language-change',() => {hide();detail?.close();});
    window.rdtReading = Object.freeze({hint,details,bind,open,markup,hide});
})();
