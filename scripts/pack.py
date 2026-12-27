"""Stage the Windows x64 portable tree, smoke-test it and zip only staged files."""
import ctypes as ct
import os
import shutil
import struct
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from build import BUILD, HID, PINS, PLUGINS, ROOT, runtime, sha, verify

NAME = 'NCM PixelBar Lyrics'
EXE = NAME + '.exe'
DIST = ROOT / 'dist'


def brand_runtime(node, output):
    # The pinned upstream image has a trailing Authenticode certificate.
    data = bytearray(node.read_bytes())
    optional = struct.unpack_from('<I', data, 60)[0] + 24
    cert = optional + 112 + 4*8
    offset, length = struct.unpack_from('<II', data, cert)
    if not length or offset + length != len(data):
        raise ValueError('Unexpected Node PE layout')
    del data[offset:]
    struct.pack_into('<II', data, cert, 0, 0)
    struct.pack_into('<I', data, optional + 64, 0)
    output.write_bytes(data)

    kernel = ct.WinDLL('kernel32', use_last_error=True)
    kernel.BeginUpdateResourceW.restype = ct.c_void_p
    handle = ct.c_void_p(kernel.BeginUpdateResourceW(str(output), False))
    if not handle:
        raise ct.WinError(ct.get_last_error())
    try:
        # rc emits a null record then DWORD-aligned icon, version and manifest records.
        res = (BUILD / 'product.res').read_bytes()
        pos = 32
        dpi_manifest = False
        while pos < len(res):
            size, header, tag, kind, tag2, name, _, _, lang = struct.unpack_from('<II4HI2H', res, pos)
            if tag != 0xffff or tag2 != 0xffff or kind not in (3, 14, 16, 24):
                raise ValueError('Unexpected product resource')
            pos += header
            payload = res[pos:pos+size]
            if kind == 24:
                # Replace Node's existing RT_MANIFEST, including its language, to avoid a second variant.
                dpi_manifest = (name, lang) == (1, 0x0409) and b'PerMonitorV2' in payload
            if not kernel.UpdateResourceW(handle, kind, name, lang, payload, size):
                raise ct.WinError(ct.get_last_error())
            pos += (size + 3) & ~3
        if not dpi_manifest:
            raise ValueError('Missing PerMonitorV2 runtime manifest')
    except Exception:
        kernel.EndUpdateResourceW(handle, True)
        raise
    if not kernel.EndUpdateResourceW(handle, False):
        raise ct.WinError(ct.get_last_error())


def stage(folder):
    for subdir in ('runtime', 'native', 'plugins'):
        (folder / subdir).mkdir(parents=True)
    shutil.copyfile(BUILD / EXE, folder / EXE)
    brand_runtime(runtime(), folder / 'runtime' / EXE)
    for source in (ROOT / 'src').rglob('*'):
        if source.suffix in ('.ts', '.json'):
            rel = source.relative_to(ROOT / 'src')
            if source.suffix == '.ts':
                rel = rel.with_suffix('.js')
            target = folder / 'app' / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(BUILD / 'js/src' / rel, target)
    (folder / 'app/package.json').write_text('{"type":"commonjs"}\n')
    gsm = folder / 'native/gsm.node'
    shutil.copyfile(BUILD / 'gsm.node', gsm)
    (folder / 'native/gsm.node.sha256').write_text(sha(gsm))
    shutil.copyfile(HID, folder / 'native/hid.node')
    for name, key in [('BetterNCMII-1.3.3.dll', 'loader'), ('InfLink-rs.plugin', 'plugin')]:
        shutil.copyfile(verify(PLUGINS / name, PINS[key]), folder / 'plugins' / name)
    shutil.copytree(ROOT / 'licenses', folder / 'licenses')
    shutil.copyfile(ROOT / 'THIRD_PARTY.md', folder / 'THIRD_PARTY.md')
    usage = (ROOT / 'README.md').read_text(encoding='utf8').split('## 构建与诊断')[0]
    (folder / 'README.md').write_text(usage.rstrip() + '\n', encoding='utf8')


def check(folder):
    env = dict(os.environ, PATH='', NODE_OPTIONS='', NODE_PATH='')

    def run(args):
        return subprocess.run(args, cwd=ROOT, env=env, capture_output=True, timeout=10,
                              creationflags=subprocess.CREATE_NO_WINDOW)

    result = run([folder / EXE, '--help'])
    if result.returncode or EXE.encode() not in result.stdout:
        raise RuntimeError('Launcher check failed', result.returncode, result.stdout, result.stderr)
    cmd = [folder / 'runtime' / EXE, folder / 'app/app/main.js', 'recover']
    result = run(cmd)
    if result.returncode or (folder / '.state').exists():
        raise RuntimeError('Portable module check failed', result.stderr)
    hid = folder / 'native/hid.node'
    hid.write_bytes(b'invalid')
    result = run(cmd)
    if result.returncode != 1 or 'hid.node 校验失败' not in result.stderr.decode('utf8'):
        raise RuntimeError('Tampered module was not rejected')
    shutil.copyfile(HID, hid)


def installer(folder):
    iscc = os.getenv('ISCC') or shutil.which('ISCC.exe')
    if not iscc:
        for base in (Path(os.environ['LOCALAPPDATA']) / 'Programs', Path(os.environ['ProgramFiles(x86)'])):
            candidate = base / 'Inno Setup 6/ISCC.exe'
            if candidate.is_file():
                iscc = candidate
                break
    if not iscc:
        raise RuntimeError('Set ISCC to the path of Inno Setup 6 ISCC.exe')
    subprocess.run([iscc, '/Qp', f'/DPortable={folder}', f'/O{DIST}', ROOT / 'scripts/setup.iss'], check=True)
    setup = DIST / (NAME + ' Setup x64.exe')
    print(setup, setup.stat().st_size, 'bytes', sha(setup))


if __name__ == '__main__':
    DIST.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=BUILD, prefix='便携 测试 ') as tmp:
        folder = Path(tmp) / NAME
        stage(folder)
        check(folder)
        shutil.copytree(folder, DIST / NAME, dirs_exist_ok=True)
        archive = Path(shutil.make_archive(str(DIST / NAME), 'zip', tmp, NAME))
        print(DIST / NAME, sum(p.stat().st_size for p in folder.rglob('*') if p.is_file()), 'bytes')
        print(archive, archive.stat().st_size, 'bytes', sha(archive))
        if '--installer' in sys.argv:
            installer(folder)
