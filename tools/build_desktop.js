// Builds the portable Electron desktop app layout under build-desktop/.
// Layout:
//   MatHPC-Workbench.exe      (electron.exe renamed)
//   resources/app/            (electron main + package.json)
//   resources/app/runtime/    (build/, lib/, web/, data/)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ELRUN = process.env.ELRUN || path.join(process.env.TEMP, 'elrun');
const OUT = path.resolve(process.env.RDT_PACKAGE_OUT || path.join(ROOT, 'build-desktop'));
if (OUT === ROOT || path.relative(ROOT, OUT).startsWith('..') || path.isAbsolute(path.relative(ROOT, OUT)) || !/^build-desktop(?:-[\w-]+)?$/.test(path.basename(OUT))) {
    throw new Error('Package output must be a build-desktop[-suffix] directory in the project');
}
const APP = path.join(OUT, 'resources', 'app');
const version = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid desktop version');
// A local build may be ahead of the published manuals and downloads.
const published = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')
    .match(/^## (\d+\.\d+\.\d+) · /m)?.[1];
if (!published) throw Error('Missing published version in CHANGELOG.md');
const migration = 'portable-262-to-' + published.replaceAll('.', '');
const guideSite = 'https://gchenustc.github.io/MatHPC-Workbench/';
const offlineGuide = 'https://github.com/gchenustc/MatHPC-Workbench/releases/download/v'+published+
    '/MatHPC-Workbench-Guide-'+published+'.zip';

function rm(p) { fs.rmSync(p, { recursive: true, force: true }); }
function copyDir(src, dst, exclude) {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
        if (e.name === exclude) continue;
        const s = path.join(src, e.name), d = path.join(dst, e.name);
        if (e.isDirectory()) copyDir(s, d);
        else fs.copyFileSync(s, d);
    }
}

const electronExe = process.env.RDT_ELECTRON_EXE || 'electron.exe';
const desktopExe = 'MatHPC-Workbench.exe';
if (!['electron.exe', 'RemoteDrive-Term.exe', desktopExe].includes(electronExe)) throw Error('Invalid runtime executable name');
if (!fs.existsSync(path.join(ELRUN, electronExe))) {
    console.error('Electron runtime not found at ' + ELRUN);
    process.exit(1);
}

function javaSources(dir) {
    return fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
        const p = path.join(dir, entry.name);
        return entry.isDirectory() ? javaSources(p) : entry.name.endsWith('.java') ? [p] : [];
    });
}
const javac = process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin', 'javac.exe'))
    ? path.join(process.env.JAVA_HOME, 'bin', 'javac.exe') : 'javac';
for (const file of ['web/index.html','web/desktop-refresh.css','web/interface/shell.js','web/interface/runtime-evidence.js','web/interface/mathpc.ico',
    'web/interface/mathpc.png','web/interface/tray.png','web/vendor/pdf.mjs','web/vendor/pdf.worker.mjs','electron/preload.js']) {
    if (!fs.statSync(path.join(ROOT, file)).isFile()) throw new Error('Missing app asset: ' + file);
}
// A developer may have run the package and saved connections there. Do
// not treat such a directory as disposable build output, even with RDT_DATA.
const priorData=path.join(APP,'runtime','data');
if(fs.existsSync(priorData)&&(fs.lstatSync(priorData).isSymbolicLink()||fs.readdirSync(priorData).length))
    throw new Error('Package output contains user data. Choose a fresh RDT_PACKAGE_OUT.');
console.log('cleaning ' + OUT);
rm(OUT);
fs.mkdirSync(APP, { recursive: true });

console.log('copying electron runtime…');
for (const e of fs.readdirSync(ELRUN, { withFileTypes: true })) {
    const s = path.join(ELRUN, e.name);
    const d = path.join(OUT, e.name);
    if (e.isDirectory()) {
        if (['locales', 'resources'].includes(e.name)) {
            if (e.name === 'resources') {
                const defaultApp = path.join(s, 'default_app.asar');
                if (fs.existsSync(defaultApp)) fs.copyFileSync(defaultApp, path.join(d, 'default_app.asar'));
            } else copyDir(s, d);
        }
    } else if (e.isFile() && (e.name === electronExe || /\.(?:dll|pak|bin|dat|json|html)$/.test(e.name) && e.name !== 'package.json' || ['version','LICENSE'].includes(e.name))) fs.copyFileSync(s, d);
}

console.log('selecting launcher…');
if (electronExe !== desktopExe) fs.renameSync(path.join(OUT, electronExe), path.join(OUT, desktopExe));

console.log('writing app entry…');
fs.copyFileSync(path.join(ROOT, 'HANDOFF.md'), path.join(OUT, '开发交接.md'));
for (const name of ['AGENTS.md', 'HANDOFF.md', 'CHANGELOG.md', 'README.md', 'README.zh-CN.md', 'THIRD_PARTY_NOTICES.md']) {
    fs.copyFileSync(path.join(ROOT, name), path.join(OUT, name));
}
// The 0.1.0 portable updater rejects HTML in docs. The entire illustrated
// guide ships separately. Keep the examples, notices and README images here.
const docs=path.join(ROOT,'docs');
const bookImages=new Set();
for (const file of ['README.md','README.zh-CN.md']) {
    const text=fs.readFileSync(path.join(ROOT,file),'utf8');
    for (const [,name] of text.matchAll(/\]\(docs\/images\/([\w.-]+\.png)\)/gu)) bookImages.add(name);
}
fs.mkdirSync(path.join(OUT,'docs','images'),{recursive:true});
for (const entry of fs.readdirSync(docs,{withFileTypes:true})) {
    if (entry.name==='guide.html'||entry.name==='images') continue;
    const source=path.join(docs,entry.name), dest=path.join(OUT,'docs',entry.name);
    if (entry.isDirectory()) copyDir(source,dest);
    else fs.copyFileSync(source,dest);
}
for (const name of bookImages) {
    fs.copyFileSync(path.join(docs,'images',name),path.join(OUT,'docs','images',name));
}
fs.mkdirSync(path.join(APP, 'electron'), { recursive: true });
for (const name of ['main.js', 'preload.js', 'structure-batch.js', 'structure-recovery.js', 'cp2k-check.js', 'generated-archive.js', 'local-workspace.js', 'job-notices.js', 'runtime-evidence.js', 'update-release.js', 'update-release-fallback.js', 'update-apply.js', 'update-windows.ps1', 'update-installed.ps1', 'cod-client.js']) {
    fs.copyFileSync(path.join(ROOT, 'electron', name), path.join(APP, 'electron', name));
}
fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify({
    name: 'remotedrive-term',
    version,
    description: 'MatHPC Workbench for materials simulation',
    main: 'electron/main.js'
}, null, 2));

// Launcher that clears the ELECTRON_RUN_AS_NODE variable some shells export; without
// that, Electron starts as plain Node and no window ever appears.
const launcherName = 'Launch MatHPC Workbench.bat';
fs.copyFileSync(path.join(ROOT, 'electron', launcherName), path.join(OUT, launcherName));

console.log('copying runtime (build/lib/web)…');
const RT = path.join(APP, 'runtime');
fs.mkdirSync(RT, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'VERSION'), path.join(RT, 'VERSION'));
const classes = path.join(RT, 'build');
fs.mkdirSync(classes);
execFileSync(javac, ['--release', '11', '-encoding', 'UTF-8', '-cp',
    ['jsch.jar', 'bcprov.jar'].map(f => path.join(ROOT, 'lib', f)).join(path.delimiter),
    '-d', classes, ...javaSources(path.join(ROOT, 'src'))], {stdio: 'inherit'});
copyDir(path.join(ROOT, 'lib'), path.join(RT, 'lib'));
copyDir(path.join(ROOT, 'web'), path.join(RT, 'web'), 'native-drag.js');

// Never package private connection data unless an explicit seed directory is provided.
const dataCandidates = [process.env.RDT_DATA].filter(Boolean);
const RT_DATA = path.join(RT, 'data');
fs.mkdirSync(RT_DATA, { recursive: true });
let seededFrom = null;
for (const c of dataCandidates) {
    if (fs.existsSync(c) && fs.readdirSync(c).length > 0) {
        copyDir(c, RT_DATA);
        seededFrom = c;
        break;
    }
}
if (seededFrom) console.log('seeded data from ' + seededFrom + ' (' + fs.readdirSync(RT_DATA).length + ' files)');
else console.log('no existing data found; starting with an empty configuration');

console.log('writing README…');
fs.writeFileSync(path.join(OUT, 'README.txt'), [
    'MatHPC Workbench ' + version + ' — Windows desktop',
    'Launch MatHPC-Workbench.exe. The portable ZIP requires Java 11 or newer.',
    'The Windows installer includes its own Java 21 runtime. Uninstalling keeps runtime data.',
    'SSH access, structure editing, job management and results analysis.',
    'Choose English or Simplified Chinese in Settings → Appearance & language → Display language.',
    version !== published
        ? `Local build. The illustrated guide and downloads cover the public release ${published}. Keep the existing data directory. Keep your original portable folder intact.`
        : `Switching from 2.x to ${version}? Back up your data and fully quit. For an installed 2.11.0 copy, first run 0.1.0 Setup in its existing location, then check for updates. For a portable copy, keep the original folder and extract the ZIP to a new empty folder. See ${guideSite}#en/${migration}.`,

    'English README: README.md',
    'Illustrated guide  '+guideSite+'#en/workbench-256',
    'Offline guide  '+offlineGuide,
    'SHA-256  '+offlineGuide+'.sha256',
    '',
    '双击 MatHPC-Workbench.exe 启动。材料计算工作台集成 SSH 连接、结构编辑、作业管理和结果分析。',
    '程序启动本机 Java 服务并打开窗口。可在「设置 → 外观与语言 → 界面语言」切换中英文。',
    version !== published
        ? `本地构建。图鉴与下载链接对应公开版 ${published}。请保留原数据目录，请保留原便携版目录。`
        : `从 2.x 切换到 ${version} 前，请备份数据并完全退出。2.11.0 安装版先手动运行 0.1.0 Setup，沿用原安装位置，再检查更新。便携版保留原目录，将 ZIP 解压到新空目录，见 ${guideSite}#zh/${migration}。`,

    '中文 README：README.zh-CN.md',
    '在线操作图鉴  '+guideSite+'#zh/workbench-256',
    '双语离线图鉴  '+offlineGuide,
    'SHA-256  '+offlineGuide+'.sha256',
    '',
    '便携版需要本机安装 Java 11 或更高版本。安装版自带 Java 21，卸载时保留运行数据。',
    '数据保存在 resources/app/runtime/data 下。',
    ''
].join('\r\n'), 'utf8');

const size = (function sum(p) {
    let t = 0;
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
        const q = path.join(p, e.name);
        t += e.isDirectory() ? sum(q) : fs.statSync(q).size;
    }
    return t;
})(OUT);

console.log('done: ' + OUT + '  (' + (size / 1048576).toFixed(1) + ' MB)');
