"""Build and test the Windows x64 application and optionally compile its Inno installer."""
import argparse
import ctypes as ct
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / '.build'
DIST = ROOT / 'dist'
NAME = 'NCM PixelBar Lyrics'
EXE = NAME + '.exe'
CACHE = BUILD / 'cache'
PLUGINS = ROOT / 'plugins'
PINS = json.loads((ROOT / 'src/dependencies/pins.json').read_text())
NODE_URL = 'https://nodejs.org/dist/v22.24.0/'
MODULES = ROOT / 'node_modules'
HID = MODULES / 'node-hid/prebuilds/HID-win32-x64/node-napi-v4.node'


def app_version(tag):
    if not tag:
        return '0.0.0-dev'
    parts = tag.removeprefix('v').split('.')
    # Each Windows VERSIONINFO component occupies an unsigned 16-bit word.
    if not tag.startswith('v') or len(parts) != 3 or any(
            not re.fullmatch(r'0|[1-9][0-9]{0,4}', part) or int(part) > 65535 for part in parts):
        raise ValueError('Expected vX.Y.Z with decimal components 0..65535 and no leading zeros')
    return tag[1:]


def check_version(file, version, file_version):
    # Inno pads the string fields with spaces. Also verify the numeric PE fields.
    actual = subprocess.check_output([
        'powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
        '$v = (Get-Item -LiteralPath $env:VERSION_FILE).VersionInfo; '
        '$v.ProductVersion.Trim(); $v.FileVersion.Trim(); '
        '$v.ProductVersionRaw.ToString(); $v.FileVersionRaw.ToString()'
    ], env=dict(os.environ, VERSION_FILE=str(file)), text=True).splitlines()
    if actual != [version, file_version, file_version, file_version]:
        raise ValueError(f'Version mismatch: {file}, expected {version} / {file_version}, got {actual}')


def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest().upper()


def verify(file, expected):
    if sha(file) != expected:
        raise ValueError(f'SHA-256 mismatch: {file}')
    return file


def obtain(file, url, expected):
    if not file.exists():
        part = file.with_suffix(file.suffix + '.part')
        subprocess.run(['curl.exe', '-fLsS', '--proto', '=https', '--retry', '2',
                        '--max-time', '120', '-o', part, url], check=True)
        verify(part, expected).replace(file)
    return verify(file, expected)


def icon(size):
    # Five pixel bars on a dark rounded square, BGRA bottom up.
    data = bytearray()
    for y in reversed(range(size)):
        for x in range(size):
            u, v = x * 16 // size, y * 16 // size
            color = 0xff181d32 if min(u, 15-u) + min(v, 15-v) >= 2 else 0
            if u % 3 == 1 and 1 <= u <= 13 and abs(v - 7.5) < [2, 4, 6, 3, 2][u // 3]:
                color = 0xff42e4ca if v >= 6 else 0xffff746c
            data.extend(struct.pack('<I', color))
    mask = bytes(((size + 31) // 32) * 4 * size)
    return struct.pack('<IiiHH6I', 40, size, 2*size, 1, 32, 0, len(data), 0, 0, 0, 0) + data + mask


def write_icon():
    sizes = [16, 24, 32, 48, 64, 128]
    header = struct.pack('<HHH', 0, 1, len(sizes))
    data = bytearray()
    for size in sizes:
        image = icon(size)
        offset = 6 + 16 * len(sizes) + len(data)
        header += struct.pack('<BBBBHHII', size, size, 0, 0, 1, 32, len(image), offset)
        data.extend(image)
    (BUILD / 'icon.ico').write_bytes(header + data)


def compile_native(node, version, file_version):
    headers = obtain(CACHE / 'node-v22.24.0-headers.tar.gz', NODE_URL + 'node-v22.24.0-headers.tar.gz',
                     'F4A0E9F27DF462F6A72EADC685FC5088FE2824191CDC8A370E1C24C3144A8E12')
    obtain(CACHE / 'node.lib', NODE_URL + 'win-x64/node.lib',
           '0F707862BDB35D9ED7CC7F558470FA19EE4DAB3DEE4C029CF58487B988C41C0B')
    hook = obtain(CACHE / 'win_delay_load_hook.cc',
                  'https://raw.githubusercontent.com/nodejs/node-gyp/v11.5.0/src/win_delay_load_hook.cc',
                  'EC2357FFDF512151C21A52326AD3396AAA650B83E5C4A31153D216A155F68ECC')
    vswhere = Path(os.environ['ProgramFiles(x86)']) / 'Microsoft Visual Studio/Installer/vswhere.exe'
    vs = subprocess.check_output([vswhere, '-latest', '-products', '*', '-version', '[16.11,)',
                                  '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
                                  '-property', 'installationPath', '-utf8'], encoding='utf8').strip()
    if not vs:
        raise RuntimeError('Install Visual Studio 2019 16.11 or later with C++ x64 Build Tools and Windows SDK')
    (BUILD / 'app_version.h').write_text(
        f'#define APP_VERSION "{version}"\n#define APP_FILE_VERSION "{file_version}"\n'
        f'#define APP_VERSION_NUM {file_version.replace(".", ",")}\n', encoding='ascii')
    subprocess.run(['tar.exe', '-xf', headers], cwd=BUILD, check=True)
    subprocess.run([ROOT / 'scripts/native.cmd', vs, hook, node], cwd=BUILD, check=True)


def runtime():
    node = Path(subprocess.check_output(['node', '-p', 'process.execPath'], encoding='utf8').strip())
    verify(node, 'F691BE7921D1E32D13307F3ED4EF16958D2EA36B69586C5A51043CBD220CA825')
    verify(HID, 'F968F970B390DD00796D31B8631E730C54D8540CC45E53F6982692C3F9C8ABD0')
    return node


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


def check(folder, version, file_version):
    for file in (folder / EXE, folder / 'runtime' / EXE):
        check_version(file, version, file_version)
    if f'{NAME}  {version}\n'.encode('utf-16le') not in (folder / 'native/gsm.node').read_bytes():
        raise ValueError('Tray About version mismatch')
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
        raise RuntimeError('Packaged module check failed', result.stderr)
    hid = folder / 'native/hid.node'
    hid.write_bytes(b'invalid')
    result = run(cmd)
    if result.returncode != 1 or 'hid.node 校验失败' not in result.stderr.decode('utf8'):
        raise RuntimeError('Tampered module was not rejected')
    shutil.copyfile(HID, hid)


def installer(folder, version, file_version):
    iscc = os.getenv('ISCC') or shutil.which('ISCC.exe')
    if not iscc:
        scoop = Path(os.getenv('SCOOP', Path.home() / 'scoop'))
        for base in (Path(os.environ['LOCALAPPDATA']) / 'Programs/Inno Setup 6',
                     Path(os.environ['ProgramFiles(x86)']) / 'Inno Setup 6',
                     scoop / 'apps/innosetup-np/current'):
            candidate = base / 'ISCC.exe'
            if candidate.is_file():
                iscc = candidate
                break
    if not iscc:
        raise RuntimeError('Set ISCC to the path of Inno Setup 6 ISCC.exe')
    subprocess.run([iscc, '/Qp', f'/DStage={folder}', f'/O{folder.parent}', ROOT / 'scripts/setup.iss'], check=True)
    setup = folder.parent / f'ncm-pixelbar-lyrics-v{version}-x64.exe'
    check_version(setup, version, file_version)
    digest = sha(setup)
    setup = setup.replace(DIST / setup.name)
    setup.with_suffix('.exe.sha256').write_text(f'{digest}  {setup.name}\n', encoding='ascii', newline='\n')
    print(setup, setup.stat().st_size, 'bytes', digest)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    try:
        version = app_version(os.getenv('RELEASE_TAG'))
    except ValueError as error:
        parser.error(str(error))
    parser.add_argument('--version', action='version', version=version)
    parser.add_argument('--installer', action='store_true')
    args = parser.parse_args()
    file_version = version.partition('-')[0] + '.0'
    print(f'Building {NAME} {version} ({file_version})', flush=True)
    if sys.platform != 'win32':
        raise RuntimeError('Windows x64 required')
    CACHE.mkdir(parents=True, exist_ok=True)
    PLUGINS.mkdir(exist_ok=True)
    node = runtime()
    obtain(PLUGINS / 'BetterNCMII-1.3.3.dll',
           'https://github.com/std-microblock/chromatic/releases/download/1.3.3/BetterNCMII.dll',
           PINS['loader'])
    obtain(PLUGINS / 'InfLink-rs.plugin',
           'https://github.com/apoint123/inflink-rs/releases/download/v3.4.1/InfLink-rs.plugin',
           PINS['plugin'])
    subprocess.run([shutil.which('pnpm') or 'pnpm.cmd', 'test'], cwd=ROOT, check=True)
    write_icon()
    compile_native(node, version, file_version)
    with TemporaryDirectory(dir=BUILD, prefix='构建 自检 ') as tmp:
        folder = Path(tmp) / NAME
        stage(folder)
        check(folder, version, file_version)
        shutil.copytree(folder, DIST / NAME, dirs_exist_ok=True)
        print(DIST / NAME, sum(p.stat().st_size for p in folder.rglob('*') if p.is_file()), 'bytes')
        if args.installer:
            installer(folder, version, file_version)
