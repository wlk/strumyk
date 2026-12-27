# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=11.3", "playwright>=1.50"]
# ///
"""Take the pictures of the loading screen: one place in the game, seen in all five seasons.

Run:  npm run dev                       (in another terminal; PORT=5190 if 5180 belongs to another checkout)
      uv run tools/build_seasons.py
Out:  public/seasons/<season>-wide.avif for computers and phones held sideways
      public/seasons/<season>-tall.avif for phones held upright

Uses the installed Google Chrome and needs a graphics card, like the browser tests.
"""
import asyncio
import io
import os
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "seasons"
ADDRESS = f"http://localhost:{os.environ.get('PORT', '5180')}"

# In the water below the footbridge, looking up the stream.
X = -104
DISTANCE = 0
# Window, radians to the left of +x and up from the horizon, and width of the finished picture. The game draws twice as
# many pixels as the window has: made smaller, the leaves are calm and the files light.
SHAPES = {
    "wide": {"window": (1600, 900), "yaw": 1.57, "pitch": 0.0, "width": 1600},
    "tall": {"window": (800, 1600), "yaw": 1.66, "pitch": 0.0, "width": 800},
}
# The weather that shows each season best.
WEATHERS = {"spring": "clear", "summer": "clear", "autumn": "clear", "lateAutumn": "fog", "winter": "clear"}
# 0 to 100. The pictures move and fade all the time, so nobody looks for traces of compression.
QUALITY = 52
# 0 to 10. Slower steps save a few KB and take minutes.
SPEED = 6

HIDE_PLAYER = """() => {
  document.querySelector('#ui').style.display = 'none'
  const { body, scene } = window.__strumyk.view()
  scene.remove(body.group)
}"""
STAND = """([x, distance, yaw, pitch]) => {
  const game = window.__strumyk
  game.teleport(x, distance)
  game.look(yaw, pitch)
}"""
TURN_TO = """([season, weather]) => {
  const game = window.__strumyk
  game.set({ season, weather, wind: 0 })
  game.settle()
  game.advance(2)
}"""
# The eyes get used to the light, and the mirror in the water is drawn anew.
LOOK_AROUND = 2500  # ms


def keep(png, width, path):
    shot = Image.open(io.BytesIO(png)).convert("RGB")
    size = (width, round(width * shot.height / shot.width))
    shot.resize(size, Image.Resampling.LANCZOS).save(path, quality=QUALITY, speed=SPEED)
    print("wrote", path.relative_to(ROOT), f"{path.stat().st_size / 1024:.0f} KB", flush=True)


async def take(play, shape, spec):
    width, height = spec["window"]
    browser = await play.chromium.launch(channel="chrome", args=["--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"])
    page = await browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=2)
    await page.goto(f"{ADDRESS}/?test=1&quality=high&mapOn=false&shovel=2")
    await page.wait_for_function("window.__strumyk?.ready && window.__strumyk.state().playing", timeout=120_000)
    await page.evaluate(HIDE_PLAYER)
    await page.evaluate(STAND, [X, DISTANCE, spec["yaw"], spec["pitch"]])
    kept = []
    for season, weather in WEATHERS.items():
        await page.evaluate(TURN_TO, [season, weather])
        await page.wait_for_timeout(LOOK_AROUND)
        # In a thread: compressing takes longer than drawing, and the next season need not wait for it.
        kept.append(asyncio.create_task(asyncio.to_thread(keep, await page.screenshot(), spec["width"], OUT / f"{season}-{shape}.avif")))
    await browser.close()
    await asyncio.gather(*kept)


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as play:
        await asyncio.gather(*(take(play, shape, spec) for shape, spec in SHAPES.items()))


asyncio.run(main())
