"""Check the deployment target of every shipped Mach-O, including helper apps."""
import pathlib
import plistlib
import subprocess
import sys
import re

app = pathlib.Path(sys.argv[1])
arch = sys.argv[2]
checked = set()
for path in app.rglob('*'):
    if path.is_symlink() or not path.is_file():
        continue
    if path.name == 'Info.plist':
        info = plistlib.loads(path.read_bytes())
        version = info.get('LSMinimumSystemVersion', '0')
        if tuple(map(int, version.split('.'))) > (12, 0, 0):
            raise SystemExit(f'{path} requires macOS {version}')
        if path == app / 'Contents/Info.plist' and version != '12.0':
            raise SystemExit(f'Unexpected app deployment target {version}')
    with path.open('rb') as binary:
        if binary.read(4).hex() not in ('cffaedfe', 'cafebabe', 'cafebabf'):
            continue
    data = subprocess.check_output(['vtool', '-arch', arch, '-show-build', path], text=True)
    match = re.search(r'cmd LC_(?:BUILD_VERSION|VERSION_MIN_MACOSX)\s+cmdsize \d+\s+(?:platform \w+\s+)?(?:minos|version) ([\d.]+)',data)
    if not match or tuple(map(int,match[1].split('.'))) > (12,0,0):
        raise SystemExit(f'Incompatible Mach-O {path} ({match[1] if match else arch})')
    print(arch, match[1], path.name)
    checked.add(path.name)

missing = {'МД Связь', 'Electron Framework', 'livekit-server', 'sodium-native.node', 'udx-native.node'} - checked
if missing:
    raise SystemExit(f'Missing binaries {missing}')
