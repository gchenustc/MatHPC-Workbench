// Fixed WSL helper. Only the local quick generator's text files may be staged.
// LAMMPS -skiprun still processes other commands, so never treat it as a sandbox.
export const engineRunner=String.raw`
# WB_ENGINE_START
import os,sys,json,re,shutil,tempfile,subprocess,signal,mmap
from pathlib import Path

def ensure(ok,code):
    if not ok: raise ValueError(code)

def run(exe,args,cwd,env,timeout=12):
    with tempfile.TemporaryFile(dir=cwd) as output:
        proc=subprocess.Popen([exe]+args,cwd=cwd,env=env,stdin=subprocess.DEVNULL,
            stdout=output,stderr=subprocess.STDOUT,start_new_session=True)
        try:
            proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            try: os.killpg(proc.pid,signal.SIGKILL)
            except ProcessLookupError: pass
            proc.wait()
            raise ValueError('timeout')
        output.seek(0)
        log=output.read(512*1024+1)
        ensure(len(log)<=512*1024,'large')
        return proc.returncode,log.decode('utf8','replace')

def resolve(engine,name):
    allowed=r'lmp(?:-latest|_mpi|_serial)?' if engine=='lammps' else r'vasp_(?:std|ncl|gam)'
    if name=='auto':
        names=['lmp-latest','lmp'] if engine=='lammps' else ['vasp_std','~/soft/VASP/bin/vasp_std']
    else:
        ensure(isinstance(name,str) and len(name)<=1024 and re.fullmatch(r'(?:(?:/|~/)(?:[^/\x00-\x1f]+/)*)?'+allowed,name),'name')
        names=[name]
    for name in names:
        path=shutil.which(os.path.expanduser(name))
        if path and os.path.isabs(path):
            return str(Path(path).resolve(strict=True))
    raise ValueError('missing')

def lammps(text):
    # No variables, continuations, arbitrary paths, file readers, run every,
    # plugin styles, external pair files, shell commands or wildcard includes.
    commands=[]
    for raw in text.split('\n'):
        line=' '.join(raw.split('#',1)[0].split())
        if not line: continue
        ensure(re.fullmatch(r'[A-Za-z0-9_. +*/-]+',line),'scope')
        ensure(any(re.fullmatch(p,line) for p in [
            r'units (?:real|lj|metal)',r'boundary [pf] [pf] [pf]',r'atom_style atomic',
            r'read_data structure\.data',r'pair_style lj/cut [0-9eE.+-]+',
            r'pair_coeff \* \* [0-9eE.+ -]+',r'thermo \d+',r'thermo_style custom [a-z0-9_ ]+',
            r'min_style (?:cg|sd|fire|quickmin|hftn)',r'minimize [0-9eE.+ -]+',
            r'timestep [0-9eE.+-]+',r'velocity all create [0-9eE.+ -]+mom yes rot no dist (?:gaussian|uniform)',
            r'fix integrate all (?:nve|nvt|npt)(?: [a-z0-9E.+ -]+)?',
            r'dump traj all custom \d+ trajectory\.lammpstrj [a-z0-9 ]+',r'dump_modify traj sort id',
            r'run \d+', r'run \d+ post no'
        ]),'scope')
        commands.append(line.split()[0])
    ensure(commands.count('read_data')==1 and commands[-1] in ('minimize','run'),'scope')

def main(p):
    e=p['engine']
    ensure(e in ('lammps','vasp'),'scope')
    files=p['files']
    lmp=e=='lammps'
    names=['in.workbench','structure.data'] if lmp else ['INCAR','POSCAR','KPOINTS']
    ensure(type(files)==dict and sorted(files)==sorted(names),'files')
    for name in names:
        value=files[name]
        ensure(isinstance(value,str) and value.strip() and not re.search(r'[\x00-\x08\x0b-\x1f\x7f]',value),'files')
    if lmp:
        lammps(files['in.workbench'])
    else:
        for line in files['INCAR'].splitlines():
            ensure(re.fullmatch(r'\s*[A-Z][A-Z0-9_]*\s*=\s*[A-Za-z0-9_.* +\-]+',line) and not re.search(r'FILE|PATH|DIR|POTCAR|PLUGINS',line.split('=')[0]),'scope')
    exe=resolve(e,p['executable'])
    import resource
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    resource.setrlimit(resource.RLIMIT_FSIZE,(64*1024**2,64*1024**2))
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix='mathpc-check-',dir='/tmp') as tmp:
        root=Path(tmp)
        env=dict(os.environ,HOME=tmp,TMPDIR=tmp,LC_ALL='C',OMP_NUM_THREADS='1',OPENBLAS_NUM_THREADS='1',MKL_NUM_THREADS='1')
        probe=root/'capability'
        probe.mkdir()
        if lmp:
            rc,helptext=run(exe,['-help'],probe,env)
            v=re.search(r'Simulator - ([^\n\r]+)',helptext)
            ready=rc==0 and v and re.search(r'(?m)^\s*-skiprun\b',helptext)
        else:
            rc,info=run(exe,['--version'],probe,env)
            v=re.search(r'(?i)\bvasp[. ]+v?(\d+\.\d+\.\d+)',info)
            # Old versions may silently ignore the option and return zero on INCAR errors.
            # Probe the compiled flag without supplying a calculation directory.
            ready=False
            if rc==0 and v and int(v[1].split('.')[0])>=6:
                with open(exe,'rb') as source, mmap.mmap(source.fileno(),0,access=mmap.ACCESS_READ) as binary:
                    ready=binary.find(b'--dry-run')>=0
        version=v[1].strip() if v else ''
        if not ready: return dict(state='unsupported',version=version)
        if not lmp:
            pot=p.get('potcar','')
            if not pot: return dict(state='potential',version=version)
            ensure(isinstance(pot,str) and re.fullmatch(r'(?:/|~/)(?:[^/\x00-\x1f]+/)*POTCAR',pot),'potential')
            src=Path(pot).expanduser()
            ensure(src.is_file() and os.access(src,os.R_OK) and not src.is_symlink(),'potential')
            (root/'POTCAR').symlink_to(src)
        for name in names:
            (root/name).write_text(files[name],encoding='utf8')
        args=['-skiprun','-log','none','-nocite','-in','in.workbench'] if lmp else ['--dry-run']
        code,out=run(exe,args,root,env,22)
        bad=re.search(r'(?im)^\s*(?:ERROR|FATAL)\b|error reading|VERY BAD NEWS|I REFUSE TO CONTINUE|aborting loop|^\s*\|.*?\bE+\s+R+\s+R+\s+O+\s+R+',out)
        proof=re.search(r'(?m)^\s*Total wall time:',out) if lmp else all((root/name).is_file() and (root/name).stat().st_size>0 for name in ['OUTCAR','IBZKPT'])
        warnings=len(re.findall(r'(?im)\bwarning\b|W+\s+A+\s+R+\s+N+\s+I+\s+N+\s+G+',out))
        state='failed' if code or bad else 'unverified' if not proof else 'warning' if warnings else 'ok'
        # Do not return VASP output or any pseudopotential contents.
        detail=next((line[:240] for line in out.splitlines() if line.startswith(('ERROR','WARNING'))),'') if lmp else ''
        return dict(state=state,version=version,code=code,warnings=warnings,detail=detail)

try:
    raw=sys.stdin.buffer.read(6*1024**2+1)
    ensure(len(raw)<=6*1024**2,'large')
    print(json.dumps(main(json.loads(raw))))
except ValueError as exc:
    print(json.dumps(dict(state=str(exc) if str(exc) in ('name','scope','files','missing','timeout','potential','large') else 'invalid')))
except Exception:
    print(json.dumps(dict(state='unavailable')))
# WB_ENGINE_END
`;
