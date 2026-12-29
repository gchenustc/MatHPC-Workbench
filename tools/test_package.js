// Verifies the packaged desktop layout is complete and that main.js resolves its paths.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PKG = path.resolve(process.env.RDT_PACKAGE_OUT || path.join(ROOT, 'build-desktop'));
let pass = 0, fail = 0;
const check = (n, c, x) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (x ? '  <- ' + x : '')); } };

check('published executable uses the MatHPC Workbench name', fs.existsSync(path.join(PKG, 'MatHPC-Workbench.exe')));
check('launcher opens the published executable', fs.readFileSync(path.join(PKG, 'Launch MatHPC Workbench.bat'), 'utf8').includes('start "" "MatHPC-Workbench.exe"'));

const APP_DIR = path.join(PKG, 'resources', 'app');
for (const name of ['nep89-weights.mjs','mattersim-weights.mjs']) {
    const packaged=path.join(APP_DIR,'runtime','web','structure',name);
    check('retired embedded weight is excluded '+name, !fs.existsSync(packaged));
}
check('app package.json present', fs.existsSync(path.join(APP_DIR, 'package.json')));
const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
check('desktop profile identity remains compatible', pkg.name === 'remotedrive-term' && !pkg.productName);
check('main entry points at electron/main.js', pkg.main === 'electron/main.js', pkg.main);
check('desktop release version matches source', pkg.version === fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim());
const quickStart = fs.readFileSync(path.join(PKG, 'README.txt'), 'utf8');
const published = fs.readFileSync(path.join(PKG, 'CHANGELOG.md'), 'utf8').match(/^## (\d+\.\d+\.\d+) · /m)?.[1];
check('portable quick start identifies the built version', quickStart.startsWith('MatHPC Workbench ' + pkg.version + ' —'));
const guideSite='https://gchenustc.github.io/MatHPC-Workbench/';
const offlineGuide='https://github.com/gchenustc/MatHPC-Workbench/releases/download/v'+published+
    '/MatHPC-Workbench-Guide-'+published+'.zip';
const guideSource=fs.readFileSync(path.join(ROOT,'docs','guide.html'),'utf8');
check('quick start opens both online editions and the offline download', ['en','zh'].every(lang =>
    quickStart.includes(guideSite+'#'+lang+'/workbench-256')) &&
    quickStart.includes(offlineGuide+'\r\n') && quickStart.includes(offlineGuide+'.sha256'));
check('portable quick start distinguishes local builds from published guides', !!published && (pkg.version === published
    ? ['en','zh'].every(lang => {
        const anchor='portable-262-to-'+published.replaceAll('.','');
        return quickStart.includes(guideSite+'#'+lang+'/'+anchor) &&
            guideSource.split('<template id="topics-'+lang+'">')[1].split('</template>')[0].includes('id="'+anchor+'"');
    })
    : quickStart.includes('public release ' + published) && quickStart.includes('公开版 ' + published) &&
        !quickStart.includes('portable-262-to-')));
check('published quick start preserves the manual 2.11.0 migration step',
    pkg.version !== published || ['first run 0.1.0 Setup', '先手动运行 0.1.0 Setup'].every(s => quickStart.includes(s)));
check('guide delivered separately for portable update compatibility',
    !fs.existsSync(path.join(PKG,'docs','guide.html')) &&
    !fs.existsSync(path.join(PKG,'docs','images','guide-crystal-coast.png')));
check('main.js present', fs.existsSync(path.join(APP_DIR, 'electron', 'main.js')));

const RT = path.join(APP_DIR, 'runtime');
check('runtime present', fs.existsSync(RT));
check('backend and desktop package agree on the version', fs.readFileSync(path.join(RT, 'VERSION'), 'utf8').trim() === pkg.version);
for (const p of ['build/cn/hpc/term/Main.class', 'build/cn/hpc/term/Bridge$RegularTransfer.class', 'build/cn/hpc/term/Bridge$StagedRemoteFile.class', 'build/cn/hpc/term/TextPreview.class', 'lib/jsch.jar', 'lib/bcprov.jar', 'web/index.html', 'web/desktop-refresh.css', 'web/vendor/xterm.js', 'web/vendor/pdf.mjs', 'web/vendor/pdf.worker.mjs','web/interface/runtime-evidence.js','web/interface/feature-catalog.mjs','web/structure/model-recipes.mjs','web/structure/model-recipes-panel.mjs','web/structure/water-layer.mjs','web/structure/water-layer-panel.mjs','web/structure/structure-preflight.mjs','web/structure/structure-preflight-panel.mjs','web/structure/structure-preflight-geometry.mjs', 'data']) {
    check('runtime/' + p, fs.existsSync(path.join(RT, p)));
}

// main.js must prefer runtime/ when present (that is the packaged layout).
const mainSrc = fs.readFileSync(path.join(APP_DIR, 'electron', 'main.js'), 'utf8');
check('main.js prefers runtime dir', /runtime/.test(mainSrc) && /existsSync/.test(mainSrc));
check('main.js clears ELECTRON_RUN_AS_NODE', /delete process\.env\.ELECTRON_RUN_AS_NODE/.test(mainSrc));
check('main.js starts java backend', /cn\.hpc\.term\.Main/.test(mainSrc));
check('main.js waits for the port', /waitForServer/.test(mainSrc));

for (const rel of ['electron/main.js', 'electron/preload.js', 'electron/structure-batch.js','electron/structure-recovery.js','electron/cp2k-check.js','electron/generated-archive.js','electron/local-workspace.js', 'electron/job-notices.js', 'electron/runtime-evidence.js', 'electron/update-release.js', 'electron/update-release-fallback.js', 'electron/update-apply.js', 'electron/update-windows.ps1', 'electron/update-installed.ps1', 'electron/cod-client.js']) {
    const packaged = path.join(APP_DIR, rel);
    check(rel + ' matches source', fs.existsSync(packaged) && fs.readFileSync(packaged).equals(fs.readFileSync(path.join(ROOT, rel))));
}
check('desktop handoff matches source',fs.readFileSync(path.join(PKG,'开发交接.md')).equals(fs.readFileSync(path.join(ROOT,'HANDOFF.md'))));
check('retired drag controllers and Windows executables are excluded',
    ['electron/native','electron/native-file-drag.js','electron/virtual-file-drag.js','runtime/web/native-drag.js']
        .every(rel => !fs.existsSync(path.join(APP_DIR, rel))));
function filesUnder(directory) {
    return fs.readdirSync(directory, {withFileTypes:true}).flatMap(entry => {
        const file = path.join(directory, entry.name);
        return entry.isDirectory() ? filesUnder(file) : [file];
    });
}
const interfaceAssets = ['structure','interface'].flatMap(dir=>filesUnder(path.join(ROOT,'web',dir))).map(file=>path.relative(ROOT,file));
for (const name of ['nep89','mattersim','orb','tuga','potential-gemm-code','potential-weights-index','potential-files','potential-runtime','potential-tape']) {
    const rel='web/structure/'+name+'.mjs';
    const source=path.join(ROOT,rel),packaged=path.join(RT,rel);
    check(rel+' matches source',fs.existsSync(source) && fs.readFileSync(packaged).equals(fs.readFileSync(source)));
}
for (const rel of ['web/index.html', 'web/i18n/locale.js', 'web/i18n/en.json', 'web/desktop-refresh.css', 'web/vendor/pdf.mjs', 'web/vendor/pdf.worker.mjs', ...interfaceAssets]) {
    const packaged = path.join(RT, rel);
    check(rel + ' matches source', fs.existsSync(packaged) && fs.readFileSync(packaged).equals(fs.readFileSync(path.join(ROOT, rel))));
}
for (const rel of ['README.md', 'README.zh-CN.md', 'CHANGELOG.md', 'HANDOFF.md', 'THIRD_PARTY_NOTICES.md']) {
    check(rel + ' is bundled', fs.readFileSync(path.join(PKG, rel)).equals(fs.readFileSync(path.join(ROOT, rel))));
}
// Follow links in both READMEs in the extracted package, where
// GitHub cannot resolve a missing file or a differently named copy.
for (const rel of ['README.md', 'README.zh-CN.md']) {
    const doc = path.join(PKG, rel);
    const missing = [];
    for (const [,url] of fs.readFileSync(doc,'utf8').matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^(?:[a-z]+:|#)/i.test(url)) continue;
        const file = path.resolve(path.dirname(doc),decodeURIComponent(url.split('#')[0]));
        const inside = path.relative(PKG,file);
        if (inside.startsWith('..') || path.isAbsolute(inside) ||
            !fs.existsSync(file) || !fs.statSync(file).isFile()) missing.push(url);
    }
    check(rel + ' local links resolve in the package', !missing.length, missing.join(', '));
}
const bridgeDir = path.join(RT, 'build', 'cn', 'hpc', 'term');
check('Java 11 bytecode', fs.readFileSync(path.join(bridgeDir, 'Main.class')).readUInt16BE(6) === 55);
const entries = fs.readdirSync(bridgeDir);
check('legacy staged-drag helper excluded', !entries.some(name => name.includes('StagedDrag')));
if (!process.env.RDT_DATA) check('package starts without private data', fs.readdirSync(path.join(RT, 'data')).length === 0);

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
