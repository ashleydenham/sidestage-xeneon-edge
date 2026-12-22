"""Tells Sidestage what your Apple TV is playing. Only this computer can reach it.

  pip install pyatv
  python appletv.py --scan                list the Apple TVs on your network
  python appletv.py --pair 192.168.1.20   pair once, with the code shown on the TV
  python appletv.py 192.168.1.20          run it

pyatv keeps the pairing in its own file in your user folder (.pyatv.conf).
"""
import argparse
import asyncio
import hashlib
import json
import time
import urllib.parse
from http import HTTPStatus

import pyatv
from pyatv.const import DeviceState, FeatureName, FeatureState, MediaType, Protocol
from pyatv.storage.file_storage import FileStorage

FEATURES = {"next": FeatureName.Next, "prev": FeatureName.Previous,
            "toggle": FeatureName.PlayPause, "seek": FeatureName.SetPosition}


class Bridge:
    def __init__(self):
        self.atv = None
        self.playing = None
        self.read_at = 0.0
        self.art = None
        self.art_key = None

    def now(self):
        p = self.playing
        if not self.atv or not p:
            return {"connected": bool(self.atv), "title": None}
        # Films and shows have titles too, but there is nothing to sing.
        song = p.media_type in (MediaType.Music, MediaType.Unknown)
        playing = p.device_state == DeviceState.Playing
        position = float(p.position or 0) + (time.monotonic() - self.read_at if playing else 0)
        return {
            "connected": True, "title": p.title if song else None, "artist": p.artist, "album": p.album,
            "duration": p.total_time, "position": position, "playing": playing,
            "art_id": self.art_key if self.art else None,
            "features": {k: self.atv.features.in_state(FeatureState.Available, f) for k, f in FEATURES.items()},
        }

    async def command(self, name, value):
        if not self.atv:
            return False
        rc = self.atv.remote_control
        if name == "seek":
            await rc.set_position(max(0, int(float(value))))
        else:
            buttons = {"toggle": rc.play_pause, "next": rc.next, "prev": rc.previous, "up": rc.up, "down": rc.down,
                       "left": rc.left, "right": rc.right, "select": rc.select, "menu": rc.menu, "home": rc.home,
                       "volup": self.atv.audio.volume_up, "voldown": self.atv.audio.volume_down}
            if name not in buttons:
                return False
            await buttons[name]()
        await self.read()
        return True

    async def read(self):
        self.playing = await self.atv.metadata.playing()
        self.read_at = time.monotonic()
        p = self.playing
        key = hashlib.sha1(f"{p.title}|{p.artist}|{p.album}".encode()).hexdigest()[:12] if p.title else None
        if key != self.art_key:
            self.art_key, self.art = key, None
            if key:
                try:
                    self.art = await self.atv.metadata.artwork(width=400)
                except Exception:  # artwork is a nice extra, never a reason to stop
                    self.art = None

    async def follow(self, host, storage):
        loop = asyncio.get_running_loop()
        while True:
            try:
                found = await pyatv.scan(loop, hosts=[host], storage=storage, timeout=5)
                if not found:
                    raise ConnectionError(f"no Apple TV answered at {host}")
                self.atv = await pyatv.connect(found[0], loop, storage=storage)
                print(f"Connected to {found[0].name}")
                while True:
                    await self.read()
                    await asyncio.sleep(1.5)
            except Exception as e:
                print(f"Not connected: {e}. Trying again in 10 seconds.")
            finally:
                if self.atv:
                    self.atv.close()
                self.atv = self.playing = None
            await asyncio.sleep(10)

    async def answer(self, reader, writer):
        try:
            request = (await asyncio.wait_for(reader.readline(), 5)).decode("latin-1").split(" ")
            headers = {}
            while (line := (await asyncio.wait_for(reader.readline(), 5)).decode("latin-1").strip()):
                k, _, v = line.partition(":")
                headers[k.lower()] = v.strip()
            url = urllib.parse.urlsplit(request[1])
            status, kind, body = 200, "application/json", b"{}"
            # Sidestage never sends an Origin. A web page would, so this keeps other sites out.
            local = headers.get("host", "").split(":")[0] in ("127.0.0.1", "localhost")
            if not local or "origin" in headers or headers.get("sec-fetch-site", "none") != "none":
                status = 403
            elif url.path == "/now":
                body = json.dumps(self.now()).encode()
            elif url.path == "/art" and self.art and self.art.bytes:
                kind, body = self.art.mimetype, self.art.bytes
            elif url.path == "/cmd":
                q = dict(urllib.parse.parse_qsl(url.query))
                try:
                    ok = await asyncio.wait_for(self.command(q.get("c"), q.get("v")), 6)
                except Exception:
                    ok = False
                body = json.dumps({"ok": ok}).encode()
            else:
                status = 404
            writer.write(f"HTTP/1.1 {status} {HTTPStatus(status).phrase}\r\nContent-Type: {kind}\r\n"
                         f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode() + body)
            await writer.drain()
        except (asyncio.TimeoutError, ConnectionError, IndexError):
            pass
        finally:
            writer.close()


async def pair(host, storage):
    loop = asyncio.get_running_loop()
    found = await pyatv.scan(loop, hosts=[host], storage=storage, timeout=5)
    if not found:
        raise SystemExit(f"No Apple TV answered at {host}. Try --scan.")
    pairing = await pyatv.pair(found[0], Protocol.AirPlay, loop, storage=storage, name="Sidestage")
    try:
        await pairing.begin()
        pairing.pin(int(input("Code shown on the TV: ")))
        await pairing.finish()
        await storage.save()
        print("Paired." if pairing.has_paired else "That code did not work. Run --pair again.")
    finally:
        await pairing.close()


async def main():
    ap = argparse.ArgumentParser(description="Apple TV bridge for Sidestage")
    ap.add_argument("host", nargs="?", help="IP address of the Apple TV")
    ap.add_argument("--scan", action="store_true", help="list the Apple TVs on your network")
    ap.add_argument("--pair", action="store_true", help="pair with the Apple TV")
    ap.add_argument("--port", type=int, default=8790)
    args = ap.parse_args()
    if args.scan:
        for c in await pyatv.scan(asyncio.get_running_loop(), timeout=5):
            print(f"{c.address}  {c.name}")
        return
    if not args.host:
        ap.error("give the Apple TV's IP address, or use --scan to find it")
    storage = FileStorage.default_storage(asyncio.get_running_loop())
    await storage.load()
    if args.pair:
        await pair(args.host, storage)
        return
    bridge = Bridge()
    server = await asyncio.start_server(bridge.answer, "127.0.0.1", args.port)
    async with server:
        await bridge.follow(args.host, storage)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
