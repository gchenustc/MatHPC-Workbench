// Covers the new desktop behaviours: password prompting, upload conflict detection,
// desktop-only drag-out routing, and the editor/terminal/theme wiring in the page source.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
const mainSrc = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(ROOT, 'electron', 'preload.js'), 'utf8');
const ssh = fs.readFileSync(path.join(ROOT, 'src', 'cn', 'hpc', 'term', 'Ssh.java'), 'utf8');
const bridge = fs.readFileSync(path.join(ROOT, 'src', 'cn', 'hpc', 'term', 'Bridge.java'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, x) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (x !== undefined ? '  <- ' + x : '')); } };

console.log('== password login ==');
check('NEED_PASSWORD marker defined', /NEED_PASSWORD/.test(ssh));
check('promptPassword no longer hard-false', !/promptPassword\(String m\)\s*\{\s*return false;/.test(ssh));
check('getPassword returns the secret', /getPassword\(\)\s*\{\s*return secret\.isEmpty\(\)/.test(ssh));
check('secret comes from stored/temp password', /tempSecrets\.getOrDefault/.test(ssh));
check('missing password raises NEED_PASSWORD', /throw new Exception\(NEED_PASSWORD\)/.test(ssh));
check('setPassword RPC exists', /case "setPassword"/.test(bridge));
check('authStatus RPC exists', /case "authStatus"/.test(bridge));
check('UI asks for the password on demand', /function askPassword/.test(html));
check('rpc retries after collecting a password', /__authRetry/.test(html));
check('retry calls setPassword', /send\('setPassword'/.test(html));

console.log('== terminal copy / paste ==');
check('copy helper exists', /function termCopySelection/.test(html));
check('paste helper exists', /function termPaste/.test(html));
check('terminal does not install clipboard keyboard overrides', !/attachCustomKeyEventHandler/.test(html));
check('toolbar has a copy button', /id="termCopy"/.test(html));
check('toolbar has a paste button', /id="termPasteBtn"/.test(html));
check('right-click capture routes to the hit pane before opening the menu',
    /holder\.addEventListener\('contextmenu', ev => \{\s*const pane=terminalPaneFor\(ev\.target\);\s*if \(terminalPanes && !pane\) return;\s*if \(pane\) activateTerminalPane\(pane\);\s*termContextMenu\(ev,activeTerminal\.screen\);\s*\},true\)/.test(html));
check('right-click menu copies the captured selection only after choosing Copy', /copy\.onclick = \(\) => \{ menu\.hidden = true; termCopySelection\(text\); \}/.test(html));
check('native clipboard is wired', /ipcMain\.handle\('rdt-terminal-copy'/.test(mainSrc) && /clipboard\.writeText\(text\)/.test(mainSrc));

console.log('== editor follows the theme ==');
check('no hard-coded light gutter colour', !/#e8ede7/.test(html));
check('no hard-coded grey gutter text', !/color:#78877c/.test(html));
check('gutter uses theme variables', /\.lineno\{[^}]*var\(--soft\)/.test(html));
check('text area uses theme variables', /\.codeedit\{[^}]*var\(--card\)/.test(html));
check('editor markup uses the classes', /id="lineNumbers" class="lineno"/.test(html) && /id="editArea" class="codeedit"/.test(html));

console.log('== drag and drop ==');
check('preload exposes local saves and has no remote drag-out IPC', /saveStructureImage:/.test(preload) && !/Drag|desktopDrop/.test(preload));
check('preload is attached to the window', /preload: path\.join\(__dirname, 'preload\.js'\)/.test(mainSrc));
check('main process handles reveal', /ipcMain\.on\('rdt-reveal'/.test(mainSrc));
check('desktop drops take the regular downloader route, with no placeholder endpoint', /case "download"/.test(bridge) && /Json\.opt\(p, "desktopDir"\)/.test(bridge) && !/case "prepareDragOut"/.test(bridge));
check('remote file rows omit drag-out and preserve ordinary browser behavior', /r\.draggable = false/.test(html)
    && !/nativeFileDrag|wireDesktopDrag|native-drag\.js/.test(html));
check('drop zone wiring exists', /function wireFileDrop/.test(html));
check('drop uploads files', /dt && dt\.files && dt\.files\.length/.test(html));
check('drop highlight styled', /#fileList\.dropping/.test(html));

console.log('== upload conflicts are asked AFTER detection ==');
check('upload no longer opens a policy sheet up front',
    !/\$\('#upload'\)\.onclick = \(\) => \{sheet\('<' \+ 'p class="muted">覆盖前会逐个确认/.test(html));
check('upload asks the backend which names exist', /case "uploadPlan"/.test(bridge) && /rpc\('uploadPlan'/.test(html));
check('conflict sheet lists the real duplicates', /function askUploadConflicts/.test(html));
check('three choices offered', /upRename/.test(html) && /upOverwrite/.test(html) && /upSkip/.test(html));
check('only duplicates get the chosen policy', /const dup = existing\.indexOf\(f\.name\) >= 0/.test(html));
check('drag-in uses the same conflict flow', /uploadFiles\(dt\.files\)/.test(html));

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
