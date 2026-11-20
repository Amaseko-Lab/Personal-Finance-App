import argparse
import os
import pathlib
import re
import subprocess
import time
import xml.etree.ElementTree as ET

ADB = [os.environ.get("MERIDIAN_AUDIT_ADB", "adb"), "-s", os.environ["MERIDIAN_AUDIT_SERIAL"]]
OUT = pathlib.Path(__file__).parent / "android"
OUT.mkdir(exist_ok=True)

def adb(*args):
    return subprocess.check_output([*ADB, *args], timeout=18)

def tree():
    adb("shell", "uiautomator", "dump", "/sdcard/meridian-audit.xml")
    return adb("exec-out", "cat", "/sdcard/meridian-audit.xml")

def nodes(xml):
    return list(ET.fromstring(xml).iter("node"))

def touch(name, *, index=0):
    matching = [n for n in nodes(tree())
                if name.casefold() in {n.get("text", "").casefold(), n.get("content-desc", "").casefold()}
                and n.get("clickable") == "true"]
    if len(matching) <= index:
        raise ValueError(f"No clickable node for {name!r}")
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", matching[index].get("bounds")))
    adb("shell", "input", "tap", str((x1+x2)//2), str((y1+y2)//2))
    time.sleep(.45)

def key(value):
    adb("shell", "input", "keyevent", value)
    time.sleep(.35)

def capture(name):
    xml = tree()
    (OUT / (name + ".xml")).write_bytes(xml)
    (OUT / (name + ".png")).write_bytes(adb("exec-out", "screencap", "-p"))
    print(name, flush=True)
    for n in nodes(xml):
        text = n.get("content-desc") or n.get("text")
        if text:
            print(f"  {text!r} {n.get('bounds')} {'tap' if n.get('clickable') == 'true' else ''}", flush=True)

def scroll():
    adb("shell", "input", "swipe", "600", "1800", "600", "800", "450")
    time.sleep(.35)

def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("actions", nargs="+")
    for action in parser.parse_args().actions:
        kind, _, value = action.partition(":")
        if kind == "capture": capture(value)
        elif kind == "tap": touch(value)
        elif kind == "key": key(value)
        elif kind == "scroll": scroll()
        elif kind == "text": adb("shell", "input", "text", value.replace(" ", "%s"))
        elif kind == "xy":
            adb("shell", "input", "tap", *value.split(","))
            time.sleep(.45)
        else: raise ValueError(kind)

if __name__ == "__main__":
    run()
