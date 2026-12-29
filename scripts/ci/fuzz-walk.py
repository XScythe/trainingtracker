"""Walks the app at random on the running emulator: presses what can be pressed, types, scrolls, goes back, leaves and returns.

Usage: python3 scripts/ci/fuzz-walk.py <seed> <minutes> <out dir>    (needs uiautomator2; the app is installed and set up)

Takes a screenshot of every state it has not seen, and puts them on sheets of 24 to look through. Each step also goes to
the device's log under the tag FuzzWalk, so scripts/ci/fuzz-issue.ts can say what was done before a fault.

Kea2 (Fastbot), the established tool for this, was tried on 29 December 2026 with its default settings: in 15 minutes it saw
36 to 73 states a walk, where this sees 230 to 316, and it met neither of the two crashes known then.
"""

import hashlib
import pathlib
import random
import re
import shlex
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

import uiautomator2
from PIL import Image, ImageDraw

APP = "app.trainingtracker"
# These leave the app for a browser, a file picker or Android's settings.
AVOID = re.compile(r"Open GitHub|Restore a Backup|Export|Choose Lyfta|Allow exact|Share", re.I)
TYPED = ["12", "62,5", "0", "999", "-3", "bench", "db curl", "x" * 40, "7.25", ""]
MAX_SHOTS = 160

seed, minutes, out = sys.argv[1], float(sys.argv[2]), pathlib.Path(sys.argv[3])
rnd = random.Random(int(seed))
out.mkdir(parents=True, exist_ok=True)


def adb(*args):
    return subprocess.run(["adb", *args], capture_output=True, text=True, timeout=30).stdout


def app_pid():
    return adb("shell", "pidof", APP).strip()


def open_app():
    """Brings the app to the front and waits for its process: one that is only slow to start has not ended."""
    device.app_start(APP)
    for _ in range(30):
        if pid := app_pid():
            time.sleep(1)
            return pid
        time.sleep(0.5)
    return ""


def box(node):
    return [int(edge) for edge in re.findall(r"-?\d+", node["bounds"])]


def name(node):
    return node.get("content-desc") or node.get("text") or node.get("resource-id") or node["class"]


def press(nodes):
    """Presses something, mostly what was pressed least so far."""
    nodes.sort(key=lambda node: (presses.get(name(node), 0), rnd.random()))
    node = nodes[0] if rnd.random() < 0.6 else rnd.choice(nodes)
    label = name(node)
    presses[label] = presses.get(label, 0) + 1
    left, top, right, bottom = box(node)
    x, y = (left + right) // 2, (top + bottom) // 2
    if "EditText" in node["class"]:
        device.click(x, y)
        time.sleep(0.3)
        text = rnd.choice(TYPED)
        if text:
            device.send_keys(text, clear=True)
        else:
            device.clear_text()
        if rnd.random() < 0.7:
            device.press("back")
        return f"type {text!r} into {label[:60]!r}"
    how = rnd.random()
    if how < 0.06:
        device.long_click(x, y, 0.7)
        return f"long press {label[:60]!r}"
    if how < 0.14:
        device.double_click(x, y, 0.05)
        return f"double press {label[:60]!r}"
    device.click(x, y)
    return f"press {label[:60]!r}"


def act(nodes):
    """One random step; says what it did."""
    global pid
    roll = rnd.random()
    if roll < 0.70 and nodes:
        return press(nodes)
    if roll < 0.82:
        down = rnd.random() < 1 / 3
        x = rnd.randrange(width // 4, 3 * width // 4)
        device.swipe(x, height // 2, x, height // 2 + (height // 3 if down else -height // 3), 0.15)
        return f"swipe {'down' if down else 'up'}"
    if roll < 0.90:
        left = rnd.random() < 0.6
        edges = (width * 3 // 4, width // 4) if left else (width // 4, width * 3 // 4)
        device.swipe(edges[0], height // 2, edges[1], height // 2, 0.12)
        return f"swipe {'left' if left else 'right'}"
    if roll < 0.96:
        device.press("back")
        return "back"
    if roll < 0.98:
        device.press("home")
        time.sleep(0.5)
        open_app()
        return "home and return"
    if roll < 0.99:
        device.open_notification()
        time.sleep(0.8)
        shoot(f"{seed}-{step:04d}-notifications")
        device.press("back")
        return "open the notifications"
    adb("shell", "am", "force-stop", APP)
    pid = open_app()
    return "kill and reopen"


def shoot(label):
    if len(shots) < MAX_SHOTS:
        path = out / f"{label}.jpg"
        device.screenshot().convert("RGB").save(path, quality=80)
        shots.append(path)


def write_sheets():
    columns, rows, cell = 6, 4, (270, 620)
    for start in range(0, len(shots), columns * rows):
        sheet = Image.new("RGB", (columns * cell[0], rows * cell[1]), "white")
        draw = ImageDraw.Draw(sheet)
        for at, path in enumerate(shots[start : start + columns * rows]):
            x, y = at % columns * cell[0], at // columns * cell[1]
            with Image.open(path) as shot:
                shot.thumbnail((cell[0] - 10, cell[1] - 20))
                sheet.paste(shot, (x, y + 16))
            draw.text((x, y + 2), path.stem, fill="black")
        sheet.save(out / f"sheet-{seed}-{start // (columns * rows) + 1}.jpg", quality=80)


log = open(out / f"walk-{seed}.log", "w")


def say(text):
    line = f"{step} {text}"
    print(line, file=log, flush=True)
    adb("shell", "log", "-t", "FuzzWalk", shlex.quote(line))


device = uiautomator2.connect()
device.settings["wait_timeout"] = 1
# The app's clocks never leave the screen idle.
device.jsonrpc.setConfigurator({"waitForIdleTimeout": 0})
width, height = device.window_size()
presses, seen, shots, step = {}, set(), [], 0
pid = open_app()
end = time.time() + minutes * 60
lost = False
while time.time() < end:
    step += 1
    try:
        now = app_pid()
        if now != pid:
            # The emulator may have gone, and the app with it.
            if adb("get-state").strip() != "device":
                lost = True
                break
            say("PROCESS GONE")
            pid = now or open_app()
            continue
        nodes = [node.attrib for node in ET.fromstring(device.dump_hierarchy()).iter("node")]
        mine = [node for node in nodes if node["package"] == APP]
        if not mine:
            say(f"outside the app: {nodes[0]['package'] if nodes else 'nothing'}")
            device.press("back")
            time.sleep(0.6)
            if device.app_current().get("package") != APP:
                open_app()
            continue
        texts = {re.sub(r"\d+", "#", text) for node in mine if (text := node["text"] or node["content-desc"])}
        state = hashlib.sha256("|".join(sorted(texts)[:25]).encode()).hexdigest()
        if state not in seen:
            seen.add(state)
            shoot(f"{seed}-{step:04d}")
        can_press = [
            node
            for node in mine
            if node["clickable"] == "true" and node["enabled"] == "true" and not AVOID.search(name(node)) and box(node)[2] > box(node)[0]
        ]
        say(act(can_press))
        time.sleep(rnd.choice([0.25, 0.5, 0.9]))
    except Exception as error:  # A dump or a press now and then fails on a screen that is changing.
        print(step, "failed:", repr(error)[:200], file=log, flush=True)
        try:
            lost = adb("get-state").strip() != "device"
        except subprocess.TimeoutExpired:
            lost = True
        if lost:
            break
write_sheets()
print(f"walk {seed}: {step} steps, {len(seen)} states{', then the emulator was lost' if lost else ''}")
