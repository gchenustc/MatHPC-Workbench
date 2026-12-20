// Opt-in local smoke tests. All calls use synthetic inputs and a fresh WSL folder.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {processText} from '../electron/cp2k-check.js';
const helper=String.raw`
import os,sys,subprocess,tempfile,json,resource,re,shutil
from pathlib import Path
j=json.load(sys.stdin)
installed=sorted(Path.home().glob('soft/cp2k-*/cp2k.ssmp'),key=lambda f:tuple(map(int,re.findall(r'\d+',f.parent.name))))
cp=Path(j.get('executable') or (installed[-1] if installed else shutil.which('cp2k.ssmp') or 'cp2k.ssmp')).expanduser().resolve(strict=True)
data=Path(j['data']).expanduser().resolve(strict=True) if j.get('data') else cp.parent/'data'
with tempfile.TemporaryDirectory(prefix="mathpc-synthetic-") as d:
 env=dict(os.environ,HOME=d,TMPDIR=d,OMP_NUM_THREADS="1",OPENBLAS_NUM_THREADS="1",MKL_NUM_THREADS="1",CP2K_DATA_DIR=str(data))
 for name,data in j['files']:
  if '/' in name or not name or name.startswith('.'):raise ValueError(name)
  (Path(d)/name).write_text(data,encoding='utf8')
 resource.setrlimit(resource.RLIMIT_CORE,(0,0))
 resource.setrlimit(resource.RLIMIT_FSIZE,(64*1024**2,64*1024**2))
 args=[str(cp)]+(['--check'] if j['check'] else [])+['-i',j['main']]
 r=subprocess.run(args,cwd=d,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=160)
 payload={p.name:p.read_text(errors='replace') for p in Path(d).iterdir() if not p.is_symlink() and p.is_file() and p.stat().st_size<2000000 and p.name.endswith(('.xyz','.ener','.cell','.restart','.stress','.mol','.log','.out','.dat','.molden'))}
 print(json.dumps(dict(code=r.returncode,text=r.stdout.decode(errors='replace'),files=payload)))
`;
export async function engine(files,main='demo.inp',check=false){
  const run=promisify(execFile)('wsl.exe',['--exec','/usr/bin/python3','-I','-c',helper],{encoding:'buffer',timeout:190000,maxBuffer:20*1024*1024,windowsHide:true});
  run.child.stdin.on('error',()=>{});
  run.child.stdin.end(JSON.stringify({files:[...files],main,check,executable:process.env.RDT_CP2K_LAB_EXE,data:process.env.RDT_CP2K_LAB_DATA}));
  const {stdout}=await run;return JSON.parse(processText(stdout));
}
