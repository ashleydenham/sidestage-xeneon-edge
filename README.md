# Sidestage

Seven full-screen touch apps for the Corsair Xeneon Edge: karaoke, games, Claude, Home Assistant, an Apple TV remote, a timer and a clock.

![Sing: yellow crossing the stage behind a lyric line as it is sung, with the next line and a map of the song below](docs/sing.png)

Sidestage runs on your own PC. It has no account, and Node.js is the only thing you need to install.

## The apps

**Sing** shows the words to whatever is playing, as large as they will fit. Colour crosses the whole stage as you sing, and each letter turns dark as it passes. The bars along the bottom are a map of the song: each bar is a line, and taller bars are faster. Three dots count you in after a break. If the words run early or late, tap Timing. Duet splits the song between two singers. Songs in Japanese, Korean, Chinese, Russian, Greek and Hindi are spelled in English letters so anyone can join in: tap Phonetics to see the original. When a song has words in more than one language, tap the language to change it.

![Songs: playlist covers in a grid, with favourites, recent songs and search along the top](docs/songs.png)

With [Music Assistant](https://www.music-assistant.io) in Home Assistant, Sing also has your playlists, favourites and recent songs from services such as Apple Music and Spotify. Tap a playlist to see its songs, play it or shuffle it, search for anything else, and choose which speaker or TV it plays on. Shuffle, repeat and volume sit beside the song map. Without Music Assistant, search for the words of any song and sing it without a player.

![Game: graphics card load above a centre line and processor load below](docs/game.png)

**Game** opens when a game starts. It shows how long you have been playing and how hard the PC is working.

![Claude: whose turn it is, a timeline of today's sessions and a strip showing 30 days of use](docs/claude.png)

**Claude** tells you whose turn it is. It names the Claude Code session that is waiting for you, then shows today's sessions and what you have used Claude for over the last 30 days.

![Home: a tile with an icon for each light, door and speaker, beside a large colour picker](docs/home.png)

**Home** has a tile for each thing. Tap a light to switch it, or drag sideways to dim it. Beside the tiles is a colour picker for one light or all of them: drag over the colours, tap a ready-made one, or slide from warm to cool white. Garage doors, TVs and speakers can sit alongside: a door asks for a second tap before it moves, and dragging a speaker sets its volume. A door shows how long it has been open, and Sidestage reminds you, whichever app is open, if one is left open for 15 minutes. Below are your Home Assistant scenes, or a few ready-made moods if you have none.

![TV: a large pad to press or swipe, with buttons and apps beside it](docs/tv.png)

**TV** is a remote for your Apple TV. Press the edges of the pad to move, press the middle to select, or swipe anywhere on it. Hold an edge to keep moving. With Home Assistant connected it also opens apps and wakes the TV.

![Clock: the time, with the weather, song, game and Claude session beside it](docs/clock.png)

**Clock** shows the time and what is going on in the other apps. Its colour follows the time of day, and the strip along the bottom is the whole day with a mark at now.

![Timer: large digits beside a grid of lengths, with the colour crossing the screen as time goes](docs/timer.png)

**Timer** starts with one tap, from a minute to an hour. The time left shows on its tab while you use the other apps. When it runs out, it opens by itself and chimes for up to a minute.

![Settings: a card for every tab, with buttons to move or hide it](docs/settings.png)

**Settings** changes most things from the screen itself, with its own keyboard. Reorder or hide tabs, choose what Home shows, with your own names and icons, pick the TV app buttons, set the weather by place name, turn on the phone remote, and install updates. Changes are saved straight away.

The bar on the left slides up and down when there are more tabs than fit.

**Sidestage keeps the Edge to itself.** While it is open there, it stays on top, and any other window that lands on the Edge is moved to your main screen. To use the Edge for something else, close Sidestage or turn off Keep this screen for Sidestage in Settings, under Left bar. A program that keeps going back is left underneath.

With **Auto on**, Sidestage switches to Sing when a song with timed lyrics starts, and to Game when a game starts.

## Install

You need Windows 10 or 11 and [Node.js](https://nodejs.org) 20 or newer.

1. Download this repository (Code, then Download ZIP) and unzip it.
2. Double-click `Start Sidestage.cmd`.

Sidestage finds the Edge and opens on it full screen. To close it, tap it and press Alt+F4. To get an icon for it, right-click `add-to-start-menu.ps1`, choose Run with PowerShell, then find Sidestage in the Start menu, right-click it and choose Pin to taskbar. To start it with Windows, press Win+R, enter `shell:startup`, and put a shortcut to `Start Sidestage.cmd` in the folder that opens.

To look around with made-up data, open `http://127.0.0.1:4747/?demo` while Sidestage is running.

### Updates

Open Settings, then Updates. If there is a new version, tap Update: Sidestage downloads it from this page, restarts, and keeps your settings. If the new version won't start, the old one is put back. Copies made with Git are left alone, so use `git pull` for those.

### Use it inside iCUE

Run `Start Sidestage.cmd -ServerOnly`, then add an iFrame widget to the Edge in iCUE with one of these addresses:

| Address | Shows |
| --- | --- |
| `http://127.0.0.1:4747/` | All the apps |
| `http://127.0.0.1:4747/sing` | Only Sing (or `clock`, `game`, `claude`, `home`, `tv`, `timer`) |

The layouts adapt to smaller slots. This route has been checked at those sizes in a browser, but not yet inside iCUE.

## Set it up

Most choices are in Settings on the screen. The Home Assistant address and token, and extra games, are set in a file: copy `config.example.json` to `config.json`, keep the parts you want, and restart Sidestage. Everything is optional. Settings saves to the same file.

### Music

Apps that show up in the Windows media controls, such as Spotify, work straight away.

For an **Apple TV**, use the bridge in `bridges`. It needs Python 3.10 or newer.

```powershell
pip install pyatv
python bridges/appletv.py --scan
python bridges/appletv.py --pair 192.168.1.20
python bridges/appletv.py 192.168.1.20
```

Replace the address with the one `--scan` shows. The bridge is new and has had little testing. Anything that answers the same three requests (`/now`, `/art` and `/cmd`) at `appleTv.url` works too.

Lyrics come from [LRCLIB](https://lrclib.net), a free community library. Most songs there have a time for each line but not for each word, so Sidestage estimates the pace inside a line from its syllables. If a whole song runs early or late, tap Later or Sooner.

The phonetics are worked out on your PC. Japanese uses the [kuromoji](https://github.com/takuyaa/kuromoji.js) dictionary and Chinese uses [pinyin-pro](https://github.com/zh-lx/pinyin-pro); both are downloaded from npm the first time Sidestage starts. A dictionary can't always tell which way a singer reads a word, so expect the odd slip.

### Remote for a Mac or phone

Turn it on in Settings, under Phone remote. It shows an address and a six-digit code. Open the address on any device on your network to search, queue songs, pause, and switch apps. Windows may ask whether to allow Node.js through the firewall: allow it on private networks only.

### Home Assistant

In Home Assistant, open your profile, then Security, and create a long-lived access token. Put it in `homeAssistant.token` with your address in `homeAssistant.url`. Sidestage picks some lights and scenes by itself. It never picks switches, because one may be the plug your PC or router runs on. To choose your own, use Settings, or list them in `homeAssistant.entities`, for example `["light.kitchen", "scene.karaoke"]`. To show a different name, use `{ "id": "light.kitchen", "name": "Kitchen", "icon": "lamp" }`; the icon is optional. Garage doors (`cover`), TVs and speakers (`media_player`) only appear if you list them. To make Home about one room, set `homeAssistant.name`, for example `"Workshop"`.

### Apple TV remote

If Home Assistant has the Apple TV integration, the remote finds your Apple TV by itself. If you have more than one, put the one you want in `appleTv.entity`, for example `"remote.lounge"`. Choose the app buttons with `appleTv.apps`, using the names shown on the TV. Without Home Assistant, the pad and buttons go through the Apple TV bridge described above.

### Claude

Session times come from the history Claude Code keeps on your PC, from both the desktop app and the terminal. Topics are sorted by keywords, so they are a rough guide. Set `claude.showTitles` to `false` to show folder names in place of session titles.

To add your plan limits, set `bridges/claude-statusline.mjs` as the status line in `~/.claude/settings.json`. The limits only update while you use Claude Code in a terminal, on a Pro or Max plan.

```json
{ "statusLine": { "type": "command", "command": "node C:/path/to/sidestage/bridges/claude-statusline.mjs" } }
```

### Games and weather

Steam games are recognised by themselves. For others, add the program to `games`, for example `{ "MyGame.exe": "My Game" }`. For weather, choose a place in Settings, under Clock and weather.

Graphics card readings need an NVIDIA card. Frame rate and processor temperature are not shown, because Windows only gives them to programs with extra drivers or administrator rights.

## Privacy

- The apps answer only to this PC. The remote is off until you turn it on, and it cannot reach Home, your playlists or Claude.
- Song titles and artists go to LRCLIB to find lyrics. If you turn on weather, the place you search for and its coordinates go to [Open-Meteo](https://open-meteo.com).
- With Music Assistant, playlist and album covers load from your music services, and searches go to them.
- Opening Updates in Settings asks GitHub for the newest version. Nothing else leaves your network.
- Your Home Assistant token stays in `config.json`, which Git ignores. It is never sent to the screen.

## Make changes

There is no build step. The screens are in `public`, the server is in `server`, and `npm test` runs the tests. `http://127.0.0.1:4747/?demo&app=sing` is the quickest way to work on a screen without a song playing.

[MIT licence](LICENSE). Sidestage is a community project and is not made or endorsed by Corsair, Anthropic, Apple or Home Assistant.
