/* The renderer keeps its source labels in Chinese. Translate displayed chrome
 * in place so open analyses, editors, and transfers survive a language change. */
(() => {
    const preferenceKey = 'rdt-language';
    const english = 'en';
    const chinese = 'zh-CN';
    const cjk = /[\u3400-\u9fff]/u;
    const attributes = ['aria-label', 'aria-description', 'title', 'placeholder', 'alt', 'data-help'];
    const rawContent = [
        '[data-rdt-verbatim]', '[translate=no]', 'pre', 'code',
        '[contenteditable]:not([contenteditable=false])', '.xterm', '#content',
        '.fileName', '.path', '.crumb', '.vout-path', '#readerFileHeading',
        '#diffPaths', '#editorText', 'script', 'style'
    ].join(',');
    const navIcons = /^(?:[⌂▤◷⇅☷☆★＋←→↑↓↻⇥⌨☀☾⬆◌▸]|>_)\s*/u;
    let language = chinese;
    try { if (localStorage.getItem(preferenceKey) === english) language = english; } catch {}
    let dictionary;
    let dictionaryRequest;
    let templates = [];
    let observer;
    let requestId = 0;
    const textSources = new WeakMap();
    const attributeSources = new WeakMap();
    const translationCache = new Map();

    const compact = text => text.trim().replace(/\s+/gu, ' ');
    const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    function prepare(data) {
        dictionary = data.strings;
        templates = data.templates.flatMap(([source, target]) => {
            const parts = source.split(/\s*QZ(\d+)ZQ\s*/u);
            if (parts.length < 3) return [];
            let pattern = '^';
            const indexes = [];
            for (let i = 0; i < parts.length; i++) {
                if (i % 2) { indexes.push(Number(parts[i])); pattern += '((?:(?! · ).)*?)'; }
                else {
                    // A value may end immediately before a separator. The
                    // negative lookahead above keeps the separator out of the
                    // captured value, so its leading space belongs here.
                    if (i && parts[i].startsWith('·')) pattern+=' ?';
                    pattern += escapeRegex(parts[i]);
                }
            }
            return [{pattern: new RegExp(pattern + '$', 'u'), indexes, target}];
        });
    }

    function translateKey(key) {
        if (!cjk.test(key)) return key;
        if (Object.hasOwn(dictionary, key)) return dictionary[key];
        // Match the whole scientific label so numbers, ranges and user names
        // never fall through a generic "steps", "row" or "atoms" template.
        const cell=key.match(/^(保持(?:笛卡尔|分数)坐标)：(\d+) \/ (\d+) 个原子的笛卡尔位置变化。周期边界：([^。]+)。(?:\s*(固定轴仍按新晶胞的 a\/b\/c 定义。))?$/u);
        if(cell){
            const axes=cell[4].split('，').map(s=>s.replace(/^([abc])=(.*)$/u,(_,axis,value)=>axis+'='+(dictionary[value]||value))).join(', ');
            return dictionary[cell[1]]+'. Sites with changed Cartesian positions · '+cell[2]+'/'+cell[3]+'. Boundaries · '+axes+'.'+(cell[5]?' '+dictionary[cell[5]]:'');
        }
        const interval=key.match(/^([+\-−.\deE]+) 至 ([+\-−.\deE]+)( eV)?$/u);
        if(interval)return interval[1]+' to '+interval[2]+(interval[3]||'');
        const focus=key.match(/^中心原子 #(\d+)\s*(\S+)?$/u);
        if(focus)return 'Central atom #'+focus[1]+(focus[2]?' '+focus[2]:'');
        if(/^\d+ 帧$/u.test(key))return 'Frames · '+key.split(' ')[0];
        if(/^\d+ 点$/u.test(key))return 'Points · '+key.split(' ')[0];
        const sites=key.match(/^已选 (\d+) 个原子、(\d+) 条键$/u);
        if(sites)return 'Selected · atoms '+sites[1]+' · bonds '+sites[2];
        const duration=key.match(/^(?:(\d+) 天 )?(?:(\d+) 时 )?(?:(\d+) 分 )?(\d+) 秒$/u);
        if(duration)return duration.slice(1).map((n,i)=>n ? n+['d','h','m','s'][i] : '').filter(Boolean).join(' ');
        // Only localize known metric names. Numeric values, units, and paths
        // in the same caption must survive every language switch unmodified.
        if(key.startsWith('此序列未读到 ') && !key.includes(' · ')){
            const items=key.slice('此序列未读到 '.length).split('、');
            return 'Unavailable in this series: '+items.map(cachedTranslation).join(', ');
        }
        const quantity=key.match(/^(.+?) ([-+−]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?(?: [^ ·]+)?)$/u);
        if(quantity && !cjk.test(quantity[2]) && Object.hasOwn(dictionary,quantity[1]))return dictionary[quantity[1]]+' '+quantity[2];
        const icon = key.match(navIcons)?.[0];
        if (icon) {
            const label = key.slice(icon.length);
            if (Object.hasOwn(dictionary, label)) return icon.trimEnd() + ' ' + dictionary[label];
        }
        for (const {pattern, indexes, target} of templates) {
            const match = pattern.exec(key);
            if (match) return target.replace(/\{(\d+)\}/g, (_, i) => {
                const position = indexes.indexOf(Number(i));
                return position < 0 ? '' : match[position + 1].trim();
            });
        }
        for (const [separator, joiner] of [[' · ', ' · '], ['、', ', ']]) {
            if (!key.includes(separator)) continue;
            const parts = key.split(separator);
            const localized = parts.map(cachedTranslation);
            if (parts.some((part, index) => part !== localized[index])) return localized.join(joiner);
            return key;
        }
        return key;
    }
    function cachedTranslation(key) {
        if (!translationCache.has(key)) {
            const result = translateKey(key);
            // Live captions can have an unbounded number of paths, steps and values.
            if (translationCache.size >= 512) translationCache.delete(translationCache.keys().next().value);
            translationCache.set(key, result);
        }
        return translationCache.get(key);
    }
    function translated(text) {
        if (language !== english || !dictionary || !cjk.test(text)) return text;
        const key = compact(text);
        const localized = cachedTranslation(key);
        if (localized === key) return text;
        return text.match(/^\s*/u)[0] + localized + text.match(/\s*$/u)[0];
    }
    function updateText(node) {
        const parent = node.parentElement;
        if (!parent || parent.localName==='textarea' || parent.closest(rawContent)) return;
        const previous = textSources.get(node);
        const current = node.nodeValue;
        if (language === english && previous?.rendered === current) return;
        const source = previous?.rendered === current ? previous.source : current;
        const rendered = translated(source);
        if (rendered !== current) {
            // An option without value normally takes its value from its label.
            // Preserve the original value before translating that label.
            if (parent instanceof HTMLOptionElement && !parent.hasAttribute('value')) {
                parent.value = source.trim();
            }
            node.nodeValue = rendered;
        }
        if (source !== rendered) textSources.set(node, {source, rendered});
        else textSources.delete(node);
    }
    function updateAttributes(element) {
        if (element.closest(rawContent)) return;
        let sources = attributeSources.get(element);
        for (const name of attributes) {
            const current = element.getAttribute(name);
            const previous = sources?.get(name);
            if (language === english && previous?.rendered === current) continue;
            const source = current === previous?.rendered ? previous.source : current;
            const rendered = source === null ? null : translated(source);
            if (source !== rendered) {
                if (!sources) attributeSources.set(element, sources = new Map());
                sources.set(name, {source, rendered});
            } else sources?.delete(name);
            if (rendered !== current) element.setAttribute(name, rendered);
        }
        if (element.matches('[data-rdt-language]')) element.value = language;
    }
    function update(root) {
        if (root.nodeType === Node.TEXT_NODE) { updateText(root); return; }
        if (root.nodeType !== Node.ELEMENT_NODE || root.closest(rawContent)) return;
        updateAttributes(root);
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
            acceptNode: node => {
                if (node.nodeType === Node.ELEMENT_NODE && node.matches(rawContent)) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.nodeType === Node.TEXT_NODE) updateText(node);
            else updateAttributes(node);
        }
    }
    function watch() {
        if (observer) return;
        observer = new MutationObserver(records => {
            for (const record of records) {
                if (record.type === 'characterData') updateText(record.target);
                else if (record.type === 'attributes') updateAttributes(record.target);
                else for (const node of record.addedNodes) update(node);
            }
        });
        observer.observe(document.documentElement, {
            subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributes
        });
    }
    function loadEnglish() {
        dictionaryRequest ??= fetch('/i18n/en.json').then(response => {
            if (!response.ok) throw Error('English translation catalog is unavailable.');
            return response.json();
        }).then(prepare).catch(error => {
            dictionaryRequest = null;
            throw error;
        });
        return dictionaryRequest;
    }
    async function apply(locale, persist) {
        const id = ++requestId;
        const choice = locale === english ? english : chinese;
        if (choice === english && !dictionary) await loadEnglish();
        if (id !== requestId) return;
        language = choice;
        document.documentElement.lang = language;
        if (persist) try { localStorage.setItem(preferenceKey, language); } catch {}
        if (language === english || observer) {
            watch();
            update(document.documentElement);
            if (language === chinese) {
                observer.disconnect();
                observer = undefined;
            }
        }
        window.rdtNative?.setLanguage?.(language)?.catch(() => {});
        window.dispatchEvent(new Event('rdt-language-change'));
    }
    const available = language;
    language = chinese;
    window.rdtLocale = Object.freeze({
        get language() { return language; },
        text: translated,
        async englishLookup() {
            if (!dictionary) await loadEnglish();
            return text => cachedTranslation(compact(text));
        },
        setLanguage: locale => apply(locale, true)
    });
    window.addEventListener('storage', event => {
        if (event.key === preferenceKey) apply(event.newValue, false).catch(console.error);
    });
    if (available === english) apply(available, false).catch(console.error);
})();
