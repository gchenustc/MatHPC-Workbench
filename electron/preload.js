// Minimal, explicit bridge for the few things a web page cannot do itself.
// The page never receives Node, ipcRenderer, a drag cache path, or a download key.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

if (location.protocol!=='about:') contextBridge.exposeInMainWorld('rdtNative', {
    /** True when running inside the desktop shell (vs a plain browser). */
    available: true,
    runtimeEvidence: () => ipcRenderer.invoke('rdt-runtime-evidence'),
    programIdentity: () => ipcRenderer.invoke('rdt-program-identity'),
    checkRelease: () => ipcRenderer.invoke('rdt-release-check'),
    codRequest: payload => ipcRenderer.invoke('rdt-cod',payload),
    potentialRequest: payload => ipcRenderer.invoke('rdt-potential',payload),
    openRelease: tag => ipcRenderer.invoke('rdt-release-open',tag),
    applyRelease: tag => ipcRenderer.invoke('rdt-release-apply',tag),
    applyLocalRelease: tag => ipcRenderer.invoke('rdt-release-apply-local',tag),
    cancelRelease: () => ipcRenderer.invoke('rdt-release-cancel'),
    onReleaseProgress: callback => { ipcRenderer.on('rdt-release-progress',(_ev,value)=>callback(value)); },
    queueUpload: (file,server,folder,policy) => {
        // Only a genuine, user-selected File has a backing path. Pass that path
        // straight to the main process, never to the web page.
        const local=webUtils?.getPathForFile(file);
        if (!local) return null;
        return ipcRenderer.invoke('rdt-queue-upload',{local,server,folder,policy,name:file.name,size:file.size});
    },
    pickLocal: kind => ipcRenderer.invoke('rdt-local-pick',kind),
    readLocal: (action,args) => ipcRenderer.invoke('rdt-local-read',action,args),
    setLanguage: locale => ipcRenderer.invoke('rdt-set-language', locale),
    configureWatches: settings => ipcRenderer.invoke('rdt-watch-options',settings),
    announceJobs: alerts => ipcRenderer.invoke('rdt-job-notices',alerts),
    testJobNotice: () => ipcRenderer.invoke('rdt-job-test'),
    setUiScale: percent => ipcRenderer.invoke('rdt-set-ui-scale', percent),
    saveAs: name => ipcRenderer.invoke('rdt-save-as', name),
    saveStructure: (name, text, options) => ipcRenderer.invoke('rdt-save-structure', {name, text, allowReplace:options?.allowReplace===true}),
    restoreStructurePrevious: () => ipcRenderer.invoke('rdt-restore-structure-previous'),
    inspectStructurePrevious: () => ipcRenderer.invoke('rdt-inspect-structure-previous'),
    saveStructureBatch: files => ipcRenderer.invoke('rdt-save-structure-batch', files),
    beginStructureBatch: (names, options) => ipcRenderer.invoke('rdt-structure-batch-begin', names, options?.audit===true),
    auditStructureBatchFile: record => ipcRenderer.invoke('rdt-structure-batch-audit', record),
    writeStructureBatchFile: file => ipcRenderer.invoke('rdt-structure-batch-write', file),
    endStructureBatch: () => ipcRenderer.invoke('rdt-structure-batch-end'),
    saveStructureImage: (name, format, bytes) => ipcRenderer.invoke('rdt-save-structure-image', {name, format, bytes}),
    saveStructureMovie: (name, format, bytes) => ipcRenderer.invoke('rdt-save-structure-movie', {name, format, bytes}),
    saveAnalysisPdf: (name,svg,width,height) => ipcRenderer.invoke('rdt-save-analysis-pdf',{name,svg,width,height}),
    saveCp2kArchive: (name,bytes,kind) => ipcRenderer.invoke('rdt-save-cp2k-archive',{name,bytes,kind}),
    checkEngineWsl: payload => ipcRenderer.invoke('rdt-input-check-wsl',payload),
    checkCp2kWsl: payload => ipcRenderer.invoke('rdt-cp2k-check-wsl',payload),
    openStructureWindow: (server,path,mode,focus) => ipcRenderer.invoke('rdt-open-structure-window',{server,path,mode,focus}),
    onScientificFocus: callback => { ipcRenderer.on('rdt-scientific-focus',(_event,value)=>callback(value)); },
    structureWindowContext: () => ipcRenderer.invoke('rdt-structure-window-context'),
    desktopDirectory: () => ipcRenderer.invoke('rdt-desktop-directory'),
    copyTerminal: text => ipcRenderer.invoke('rdt-terminal-copy', text),
    /** Show a file or folder in Explorer. */
    reveal: (target) => ipcRenderer.send('rdt-reveal', target),
    /** Open a PDF (or any page) in its own window; embedded PDF frames render blank. */
    openWindow: (url, title) => ipcRenderer.send('rdt-open-window', { url, title })
});
