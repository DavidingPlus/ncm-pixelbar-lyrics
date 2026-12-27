"""Bundle the compiled CommonJS entry and inject a Windows x64 Node SEA."""
import ctypes as ct
import json
import re
import struct
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from build import BUILD, HID, PINS, PLUGINS, ROOT, runtime, sha, verify


def bundle():
    # tsc emits static relative requires. Leave only Node built-ins to SEA.
    modules = {}
    output = []

    def visit(file):
        if file in modules:
            return modules[file]

        def dependency(match):
            path = (file.parent / match[1]).resolve()
            if path.is_dir():
                path = path / 'index.js'
            if not path.suffix:
                path = path.with_suffix('.js')
            return visit(path)

        source = file.read_text(encoding='utf8')
        if file.suffix == '.json':
            source = 'return ' + source
        else:
            source = re.sub(r'require\("(\.[^"]+)"\)', dependency, source)
            source += '\nreturn exports'
        name = modules[file] = f'm{len(modules)}'
        output.append(f'const {name} = (function(exports) {{\n{source}\n}})({{}});')
        return name

    visit(BUILD / 'js/src/app/main.js')
    (BUILD / 'main.cjs').write_text('\n'.join(output), encoding='utf8')


def check(exe, assets):
    # An empty directory makes recover a no-op after both native modules load.
    result = subprocess.run([exe, '--help'], cwd=ROOT, capture_output=True, check=True, timeout=10)
    if b'NCM PixelBar Lyrics' not in result.stdout:
        raise RuntimeError('SEA entry check failed')
    subprocess.run([exe, 'recover'], cwd=ROOT, capture_output=True, check=True, timeout=10)
    for name in ('gsm.node', 'hid.node'):
        digest = sha(assets[name])
        verify(exe.parent / '.state' / (digest + '-' + name), digest)
    cached = next((exe.parent / '.state').glob('*-hid.node'))
    cached.write_bytes(b'invalid')
    result = subprocess.run([exe, 'recover'], cwd=ROOT, capture_output=True, timeout=10)
    if result.returncode != 1 or 'hid.node 校验失败' not in result.stderr.decode('utf8'):
        raise RuntimeError('Tampered module was not rejected')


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


def inject(node, exe):
    data = bytearray(node.read_bytes())
    optional = struct.unpack_from('<I', data, 60)[0] + 24
    cert = optional + 112 + 4*8
    offset, length = struct.unpack_from('<II', data, cert)
    fuse = b'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2:0'
    if offset + length != len(data) or data.count(fuse) != 1:
        raise ValueError('Unexpected Node PE layout')
    del data[offset:]  # Remove the upstream signature from the copy.
    struct.pack_into('<II', data, cert, 0, 0)
    struct.pack_into('<IH', data, optional + 64, 0, 2)  # checksum, WINDOWS_GUI
    data[data.index(fuse) + len(fuse) - 1] = ord('1')
    exe.write_bytes(data)

    kernel = ct.WinDLL('kernel32', use_last_error=True)
    kernel.BeginUpdateResourceW.restype = ct.c_void_p
    handle = ct.c_void_p(kernel.BeginUpdateResourceW(str(exe), False))
    if not handle:
        raise ct.WinError(ct.get_last_error())

    def put(kind, name, contents):
        if not kernel.UpdateResourceW(handle, kind, name, 1033, contents, len(contents)):
            raise ct.WinError(ct.get_last_error())

    try:
        put(10, 'NODE_SEA_BLOB', (BUILD / 'sea.blob').read_bytes())
        # rc writes a 32-byte null header followed by our single VERSIONINFO.
        res = (BUILD / 'product.res').read_bytes()
        size, header = struct.unpack_from('<II', res, 32)
        put(16, 1, res[32 + header:32 + header + size])
        sizes = [16, 24, 32, 48, 64, 128]
        group = struct.pack('<HHH', 0, 1, len(sizes))
        for index, pixels in enumerate(sizes, 1):
            image = icon(pixels)
            put(3, index, image)
            group += struct.pack('<BBBBHHIH', pixels, pixels, 0, 0, 1, 32, len(image), index)
        put(14, 1, group)
    except Exception:
        kernel.EndUpdateResourceW(handle, True)
        raise
    if not kernel.EndUpdateResourceW(handle, False):
        raise ct.WinError(ct.get_last_error())


if __name__ == '__main__':
    node = runtime()
    bundle()
    assets = {'gsm.node': BUILD / 'gsm.node', 'hid.node': HID}
    for name, key in [('BetterNCMII-1.3.3.dll', 'loader'), ('InfLink-rs.plugin', 'plugin')]:
        assets[name] = verify(PLUGINS / name, PINS[key])
    for path in (ROOT / 'licenses').iterdir():
        assets['licenses/' + path.name] = path
    assets['THIRD_PARTY.md'] = ROOT / 'THIRD_PARTY.md'
    config = dict(main='main.cjs', output='sea.blob', disableExperimentalSEAWarning=True,
                  useSnapshot=False, useCodeCache=False, execArgvExtension='none',
                  assets={name: str(path) for name, path in assets.items()})
    (BUILD / 'sea.json').write_text(json.dumps(config), encoding='utf8')
    subprocess.run([node, '--experimental-sea-config', 'sea.json'], cwd=BUILD, check=True)
    dist = ROOT / 'dist'
    dist.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=BUILD) as tmp:
        exe = Path(tmp) / 'NcmPixelBarLyrics.exe'
        inject(node, exe)
        check(exe, assets)
        exe = exe.replace(dist / exe.name)
    print(exe, exe.stat().st_size, 'bytes', sha(exe))
