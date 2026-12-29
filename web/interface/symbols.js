// Shared application identity and true-size line icons. All geometry is local.
// The command labels remain text nodes so scaling and language changes still work.
(() => {
    'use strict';
    const mark='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">'+
        '<defs><linearGradient id="base" x1="0" y1="0" x2="0.94" y2="1">'+
        '<stop stop-color="#567bff"/><stop offset="1" stop-color="#2542ca"/></linearGradient>'+
        '<linearGradient id="ice" x1="0" y1="0" x2="1" y2=".75"><stop stop-color="#fff"/><stop offset="1" stop-color="#cfedff"/></linearGradient></defs>'+
        '<rect x="1" y="1" width="62" height="62" rx="16" fill="url(#base)"/>'+
        '<path fill="url(#ice)" d="M32 9 52.2 20.5 32 32 11.8 20.5Z"/>'+
        '<path fill="#a6ccff" d="M11.8 25.2 21 30.5 21 41.2 30 46.5 30 56 11.8 45.5Z"/>'+
        '<path fill="#68f1d8" d="M52.2 25.2 43 30.5 43 41.2 34 46.5 34 56 52.2 45.5Z"/>'+
        '<circle cx="32" cy="38.8" r="4.2" fill="#fff"/></svg>';
    const paths={
        home:'M3 4h7v7H3z M14 4h7v4h-7z M3 15h7v5H3z M14 12h7v8h-7z',
        folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z M3 10h18',
        folderOpen:'M3 17V6a2 2 0 0 1 2-2h5l2 3h6a2 2 0 0 1 2 2 M3 18l2-7h17l-2 7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
        files:'M2 6a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z M9 15h6m-3-3 3 3-3 3',
        local:'M4 4h16a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2Z M8 21h8m-4-4v4',
        jobs:'M5 5h1m3 0h11 M5 12h1m3 0h5 M5 19h1m3 0h3 M21 16.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0M16.5 14v2.5l1.5 1',
        terminal:'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM6 9l3 3-3 3m6 0h5',
        transfers:'M7 20V4m-4 4 4-4 4 4 M17 4v16m-4-4 4 4 4-4',
        settings:'M10 2h4l.7 2.5 2.1 1.2 2.5-.6 2 3.6-1.8 1.9v2.7l1.8 2-2 3.6-2.6-.6-2 1.2L14 22h-4l-.7-2.5-2.1-1.2-2.5.6-2-3.6 1.8-2v-2.7l-1.8-1.9 2-3.6 2.5.6 2.1-1.2Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
        sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
        moon:'M20.8 14.2A9 9 0 0 1 9.8 3.1a9.1 9.1 0 1 0 11 11.1Z',
        language:'M3 4h12m-6 0V2m4 2c-1.2 6.5-5.1 10-10 12m2-9c1 3 3 5.1 6 6.8 M12 21l4.5-12L21 21m-7.5-4h6',
        panel:'M4 4h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V5q0-1 1-1ZM9 4v16m7-11-3 3 3 3',
        expandRail:'M4 4h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V5q0-1 1-1ZM9 4v16m4-11 3 3-3 3',
        server:'M4 3h16a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM4 14h16a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1ZM7 6.5h.1M7 17.5h.1m6-11h4m-4 11h4',
        shield:'M12 2 4 5v6c0 5 3.2 8.8 8 11 4.8-2.2 8-6 8-11V5ZM9 12l2.2 2.2L16 9.4',
        clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
        history:'M3.1 10a9 9 0 1 1 1.4 7.2M3 4v6h6M12 7v5l3 2',
        undo:'M8 5L3 10L8 15M4 10H14Q21 10 21 19',
        redo:'M16 5L21 10L16 15M20 10H10Q3 10 3 19',
        cube:'M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
        molecule:'M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM7 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm14-2a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm0 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM7 20a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM6.6 7.4l3.2 2.7m4.1-.4 3.8-4.2m-3.3 8.4 3 2.7m-7.5-2.4-3.5 4.2',
        chart:'M3 3v17h18M6 15l4-6 4 3 6-8',
        sliders:'M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M8 4h4v4H8zM14 10h4v4h-4zM6 16h4v4H6z',
        plus:'M12 5v14M5 12h14',minus:'M5 12h14',close:'M6 6l12 12M6 18 18 6',
        right:'M4 12h16m-6-6 6 6-6 6',left:'M20 12H4m6 6-6-6 6-6',up:'M12 20V4m-6 6 6-6 6 6',
        next:'M9 6l6 6-6 6',down:'M6 9l6 6 6-6',back:'M15 6l-6 6 6 6',
        external:'M6 18 18 6M7 6h11v11',jump:'M3 12h13m-5-5 5 5-5 5M20 5v14',
        download:'M12 3v12m-5-5 5 5 5-5 M4 15v4q0 2 2 2h12q2 0 2-2v-4',
        upload:'M12 16V3m-5 5 5-5 5 5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
        refresh:'M20.6 10A9 9 0 0 0 4 7.6M4 3v5h5M3.4 14A9 9 0 0 0 20 16.4M20 21v-5h-5',
        star:'M12 2.5 15 9l7 .8-5.2 4.9 1.4 6.8L12 18l-6.2 3.5 1.4-6.8L2 9.8 9 9Z',
        pin:'m14 3 7 7-2 1-1.5-.4-4 4.1.1 3.7L6 10.8l3.6.1 4.1-4.2L13 5ZM9.5 14.5 3 21',
        target:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM12 2v4m0 12v4M2 12h4m12 0h4',
        folderAdd:'M12 7 9 4H4Q2 4 2 6v12q0 2 2 2h16q2 0 2-2V9q0-2-2-2Zm0 4v5m-2.5-2.5h5',
        fileAdd:'M14 3H5v18h14V8ZM14 3v6h5M9 15h6m-3-3v6',
        file:'M14 3H5v18h14V8ZM14 3v6h5M9 13h6m-6 4h4',
        fileCode:'M14 3H5v18h14V8ZM14 3v6h5M10.5 12 8 14.5l2.5 2.5m3-5 2.5 2.5-2.5 2.5',
        table:'M3 4h18v16H3ZM3 9h18M3 14.5h18M10 9v11',
        image:'M3 4h18v16H3ZM3 18l6-6 4 4 3-3 5 5M15 9a1.5 1.5 0 1 1 3 0 1.5 1.5 0 1 1-3 0',
        archive:'M3 4h18v5H3ZM5 9v11h14V9m-9 4h4',
        house:'M2 11 12 3l10 8m-17-2v12h5v-7h4v7h5V9',
        switch:'M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4',
        trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
        check:'M4 13l5 5L20 6',select:'M19 11v9H4V5h12M8 11l4 4 9-11',
        dots:'M5 12a.7.7 0 1 1-1.4 0 .7.7 0 1 1 1.4 0ZM12.7 12a.7.7 0 1 1-1.4 0 .7.7 0 1 1 1.4 0ZM20.4 12a.7.7 0 1 1-1.4 0 .7.7 0 1 1 1.4 0Z',
        sort:'M4 6h11M4 12h8M4 18h5M18 7v12m-3-3 3 3 3-3',
        eye:'M2 12c4-9 16-9 20 0-4 9-16 9-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
        eyeOff:'M3 3l18 18M9 6c6-2 11 3 13 6a17 17 0 0 1-3 4M6 7a16 16 0 0 0-4 5c3 6 9 8 14 6m-6-8a3 3 0 0 0 4 4',
        search:'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5',
        edit:'M4 16 16.7 3.3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1ZM14.5 5.5l4 4',
        copy:'M9 9h12v12H9ZM15 6V3H3v12h3',
        paste:'M9 4H5v17h14V4h-4M9 2h6v5H9ZM9 12h6m-6 4h4',
        save:'M4 3h12l5 5v13H3V3ZM8 3v6h8V3M8 21v-8h8v8',
        full:'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
        exitFull:'M9 3v6H3M21 9h-6V3M15 21v-6h6M3 15h6v6',
        play:'M6 4v16l14-8Z',stop:'M5 5h14v14H5Z',pause:'M8 5v14m8-14v14',
        key:'M21 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM11 12l-8 8v2m3-5 2 2m1-5 2 2M16 7h.2',
        link:'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 1 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 1 0 6 6l2-2',
        info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.2',
        alert:'M12 3 2 20h20ZM12 9v5m0 3v.1',
        rotate:'M18 8c5 2 5 6-2 8M7 8c-7 2-7 6 0 8 2 .6 4 .8 6 .7m-3-3.2 3.4 3.2-3.4 3.1M12 3v8',
        compare:'M12 3v18M3 6h6v12H3zM15 6h6v12h-6z',
        pulse:'M2 12h5l3-8 4 16 3-8h5',
        user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2c0-6 16-6 16 0v2',
        gear:'M7 4v16m10-16v16M4 9h6v4H4zm10 3h6v4h-6z',
        layers:'M3 7l9-5 9 5-9 5ZM3 12l9 5 9-5M3 17l9 5 9-5',
        disk:'M3 12 6 4h12l3 8v7H3ZM3 12h18M7 16h1m3 0h1',
        filter:'M3 4h18l-7 9v6l-4 2v-8Z'
    };
    paths.saved=paths.star;
    const style=document.createElement('style');
    style.id='rdt-symbols';
    style.textContent=Object.entries(paths).map(([id,d])=>{
        const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="'+(id==='saved'?'black':'none')+
            '" stroke="black" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>';
        return '[data-glyph="'+id+'"]{--rdt-glyph:url("data:image/svg+xml,'+encodeURIComponent(svg)+'")}';
    }).join('\n');
    document.head.append(style);
    const logo='data:image/svg+xml,'+encodeURIComponent(mark);
    const favicon=document.createElement('link');
    favicon.rel='icon';favicon.type='image/svg+xml';favicon.href=logo;document.head.append(favicon);
    const glyph=name=>Object.hasOwn(paths,name) ? '<i class="rdt-symbol" data-glyph="'+name+'" aria-hidden="true"></i>' : '';
    window.rdtSymbols=Object.freeze({glyph,logo,names:Object.freeze(Object.keys(paths))});
})();
