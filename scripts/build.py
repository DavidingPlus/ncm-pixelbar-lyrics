"""Build and verify the local Windows x64 Node-API modules and plugin resources."""
import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / '.build'
CACHE = BUILD / 'cache'
PLUGINS = ROOT / 'plugins'
PINS = json.loads((ROOT / 'src/dependencies/pins.json').read_text())
NODE_URL = 'https://nodejs.org/dist/v22.24.0/'
MODULES = ROOT / 'node_modules'
HID = MODULES / 'node-hid/prebuilds/HID-win32-x64/node-napi-v4.node'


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


def compile_native(node):
    headers = obtain(CACHE / 'node-v22.24.0-headers.tar.gz', NODE_URL + 'node-v22.24.0-headers.tar.gz',
                     'F4A0E9F27DF462F6A72EADC685FC5088FE2824191CDC8A370E1C24C3144A8E12')
    obtain(CACHE / 'node.lib', NODE_URL + 'win-x64/node.lib',
           '0F707862BDB35D9ED7CC7F558470FA19EE4DAB3DEE4C029CF58487B988C41C0B')
    hook = obtain(CACHE / 'win_delay_load_hook.cc',
                  'https://raw.githubusercontent.com/nodejs/node-gyp/v11.5.0/src/win_delay_load_hook.cc',
                  'EC2357FFDF512151C21A52326AD3396AAA650B83E5C4A31153D216A155F68ECC')
    vswhere = Path(os.environ['ProgramFiles(x86)']) / 'Microsoft Visual Studio/Installer/vswhere.exe'
    vs = subprocess.check_output([vswhere, '-latest', '-products', '*', '-version', '[16,)',
                                  '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
                                  '-property', 'installationPath', '-utf8'], encoding='utf8').strip()
    if not vs:
        raise RuntimeError('Install Visual Studio 2019 or later with C++ x64 Build Tools and Windows SDK')
    subprocess.run(['tar.exe', '-xf', headers], cwd=BUILD, check=True)
    subprocess.run([ROOT / 'scripts/native.cmd', vs, hook, node], cwd=BUILD, check=True)


def runtime():
    node = Path(subprocess.check_output(['node', '-p', 'process.execPath'], encoding='utf8').strip())
    verify(node, 'F691BE7921D1E32D13307F3ED4EF16958D2EA36B69586C5A51043CBD220CA825')
    verify(HID, 'F968F970B390DD00796D31B8631E730C54D8540CC45E53F6982692C3F9C8ABD0')
    return node


if __name__ == '__main__':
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
    write_icon()
    compile_native(node)
