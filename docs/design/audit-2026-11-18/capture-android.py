import json
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

adb = [sys.argv[1], '-P', sys.argv[2], '-s', sys.argv[3]]
directory = Path(__file__).resolve().parent / 'android'
directory.mkdir(exist_ok=True)
evidence = []


def run(*args, timeout=18):
    return subprocess.check_output(adb + list(args), timeout=timeout)


def tree():
    run('shell', 'uiautomator', 'dump', '/sdcard/meridian-audit.xml')
    return ET.fromstring(run('exec-out', 'cat', '/sdcard/meridian-audit.xml'))


def label(node):
    return (node.get('content-desc') or node.get('text') or '').strip()


def bounds(node):
    return tuple(map(int, re.findall(r'\d+', node.get('bounds', '0 0 0 0'))))


def tap(pattern, prefer_bottom=False, editable=False):
    candidates = []
    for node in tree().iter('node'):
        x1, y1, x2, y2 = bounds(node)
        if y2 <= y1 or x2 <= x1:
            continue
        if (editable and node.get('class') == 'android.widget.EditText') or re.fullmatch(pattern, label(node), re.I):
            candidates.append((y2 if prefer_bottom else 0, node.get('clickable') == 'true', (x2 - x1) * (y2 - y1), (x1+x2)//2, (y1+y2)//2))
    if not candidates:
        raise ValueError(f'No visible UI node matching {pattern}')
    *_, x, y = max(candidates)
    run('shell', 'input', 'tap', str(x), str(y))
    time.sleep(0.6)


def capture(name):
    nodes = [{'label': label(node), 'bounds': bounds(node), 'class': node.get('class')} for node in tree().iter('node') if label(node)]
    png = run('exec-out','screencap','-p')
    if not png.startswith(b'\x89PNG'):
        raise ValueError('Unexpected screenshot output')
    file = f'{name}.png'
    (directory / file).write_bytes(png)
    evidence.append({'file': file, 'nodes': nodes})
    print(name, ' | '.join(item['label'] for item in nodes)[:300], flush=True)


def check(name, steps):
    try:
        for step in steps:
            step()
        capture(name)
    except (subprocess.SubprocessError, ValueError, ET.ParseError) as error:
        evidence.append({'state': name, 'error': str(error)})
        print(name, error, flush=True)


def select(pattern):
    return lambda: tap(pattern)


def nav(pattern):
    return lambda: tap(pattern, prefer_bottom=True)


def back():
    run('shell', 'input', 'keyevent', '4')
    time.sleep(0.6)


def reopen():
    run('shell', 'am', 'start', '-n', 'app.meridian.finance/.MainActivity')
    time.sleep(1)


def settings():
    nav('More')()
    tap('Settings')


def swipe(y1, y2):
    run('shell', 'input', 'swipe', '500', str(y1), '500', str(y2), '400')
    time.sleep(0.6)


def profiles(name, size):
    run('shell', 'wm', 'size', size)
    time.sleep(0.8)
    check(name, [nav('Home')])
    run('shell', 'wm', 'size', 'reset')


if __name__ == '__main__':
    metadata = {key: run('shell', *args).decode().strip() for key,args in {'size': ('wm','size'), 'density': ('wm','density'), 'webview': ('dumpsys','webviewupdate'), 'api': ('getprop','ro.build.version.sdk'), 'fontScale': ('settings','get','system','font_scale')}.items()}
    try:
        check('home-empty', [reopen, nav('Home')])
        check('month-picker', [select(r'Choose month,.+')])
        back()
        check('activity-empty', [reopen, nav('Activity')])
        check('ask', [nav('Ask')])
        check('more', [nav('More')])
        check('budget', [select('Budget')])
        for name in ['Goals','Plan','Reports','Investments','Settings']:
            check(name.lower(), [nav('More'), select(name)])
        check('accounts', [select('Accounts')])
        check('account-ime', [lambda: tap('Account name', editable=True)])
        back()
        check('account-setup', [nav('Home'), select('Add your first account')])
        for name in ['Categories', 'Rules', 'Data', 'Sync', 'AI providers', 'Appearance']:
            check('settings-'+name.lower().replace(' ','-'), [nav('Home'), settings, select(name)])
        profiles('home-smaller-window','1012x2140')
    finally:
        (directory / 'manifest.json').write_text(json.dumps({'device': metadata, 'states': evidence}, indent=2), encoding='utf-8')
