/* The renderer keeps its source labels in Chinese. Translate displayed chrome
 * in place so open analyses, editors, and transfers survive a language change. */
(() => {
    const preferenceKey = 'rdt-language';
    const english = 'en';
    const chinese = 'zh-CN';
    const cjk = /[\u3400-\u9fff]/u;
    const attributes = ['aria-label', 'aria-description', 'title', 'placeholder', 'alt', 'data-help'];
    const rawContent = [
        '[data-rdt-verbatim]', '[translate=no]', 'textarea', 'pre', 'code',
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
                else pattern += escapeRegex(parts[i]);
            }
            return [{pattern: new RegExp(pattern + '$', 'u'), indexes, target}];
        });
    }

    function translated(text) {
        if (language !== english || !dictionary || !cjk.test(text)) return text;
        const key = compact(text);
        const lead = text.match(/^\s*/u)[0], trail = text.match(/\s*$/u)[0];
        if (Object.hasOwn(dictionary, key)) return lead + dictionary[key] + trail;
        const icon = key.match(navIcons)?.[0];
        if (icon) {
            const label = key.slice(icon.length);
            if (Object.hasOwn(dictionary, label)) return lead + icon.trimEnd() + ' ' + dictionary[label] + trail;
        }
        for (const {pattern, indexes, target} of templates) {
            const match = pattern.exec(key);
            if (match) return lead + target.replace(/\{(\d+)\}/g, (_, i) => {
                const position = indexes.indexOf(Number(i));
                return position < 0 ? '' : match[position + 1];
            }) + trail;
        }
        if (key.includes(' · ')) return lead + key.split(' · ').map(translated).join(' · ') + trail;
        if (key.includes('、')) return lead + key.split('、').map(translated).join(', ') + trail;
        return text;
    }
    function updateText(node) {
        const parent = node.parentElement;
        if (!parent || parent.closest(rawContent)) return;
        const previous = textSources.get(node);
        const current = node.nodeValue;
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
    async function apply(locale, persist) {
        const id = ++requestId;
        const choice = locale === english ? english : chinese;
        if (choice === english && !dictionary) {
            dictionaryRequest ??= fetch('/i18n/en.json').then(response => {
                if (!response.ok) throw Error('English translation catalog is unavailable.');
                return response.json();
            }).then(prepare).catch(error => {
                dictionaryRequest = null;
                throw error;
            });
            await dictionaryRequest;
        }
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
        setLanguage: locale => apply(locale, true)
    });
    window.addEventListener('storage', event => {
        if (event.key === preferenceKey) apply(event.newValue, false).catch(console.error);
    });
    if (available === english) apply(available, false).catch(console.error);
})();
