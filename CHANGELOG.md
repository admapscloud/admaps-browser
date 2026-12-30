# Changelog

## 0.2.2
- **Scene map** — all the scenes of the world on one full-screen board: folders are panels, scenes are cards. Drag cards
  and folders around, swap, group, tidy up, search, keep favorites; hover over a card to see its map playing, double
  click to view the scene. The button is in the Scenes list; the setting **Button in the Navigation** adds one beside
  the scene tabs. Everything you move is moved in the scene directory too; Ctrl+Z takes it back.
- Its search finds the maps from admaps.cloud by their tags as well as by name.
- The scene map's search also offers up to three maps from the catalogue that suit it and that the world does not have
  yet: a click opens the map's page.
- Updating right from the world: the world starts again only when Foundry has really finished unpacking the new version,
  and an install that failed is tried again. On Foundry 12 the update window did not appear at all — now it does.

## 0.2.1
- VFX tab: the order is now new effects first, then the ones available earlier, and the SOON ones last — as on the
  site. Before, SOON stood right under the new ones.

## 0.2.0
- The ADMaps button is now in the Scenes list too by default, not only in the tools on the left (**Where to show the
  button** → **Both**). If you chose a place for it before, your choice stays.
- Animated tokens can now set the token's size and the image's anchor too (the kraken's head and tentacles);
  **Restore image** gives both back.

## 0.1.9
- Update right from the world: the update window now has an **Update** button. The world shuts down, the new version
  is installed and the world starts again (Foundry installs modules only while no world is open); then you log in again
  — about half a minute. Connected players are disconnected for it, the window says how many. The server's
  administrator password is asked only if the server has one. ADMaps Tools and ADMaps Pathfinder share the same window:
  one window and one restart for all of them. On The Forge modules are updated from its own panel. The window also says
  how to update by hand: the Update button in Setup, or the manifest URL — a click copies it («Copied»), for when
  Setup's Update button does not take.

## 0.1.8
- VFX that stay on a token (a swarm shield and the like) load with the world every time: the `adm` effects are now
  registered before Sequencer brings back the scene's lasting effects. Before, such an effect could fail to load
  («Invalid Asset» in the console) and stay invisible until the scene was opened again.
- Foundry 14: **Restore image** on an animated token no longer warns in the console that the «-=» form is no longer
  supported.

## 0.1.7
- Map file names: a version's mark now follows «__» instead of «~» (`…-Ship__Main_Move.webm`, was `…-Ship~Main_Move.webm`)
  — Foundry 14 on Windows does not open a file with «~» in its name. Download a map again and your scenes that used the
  old files move to the new ones: their tokens and variations stay, no scene is made twice. The module then says how
  many old «~» files are left in the map's folder and where — nothing uses them any more, you can delete them.
- On Foundry 13 a map downloaded before still counts as downloaded (its old files open there); on Foundry 14 for
  Windows it counts as not downloaded and comes anew under the new names.
- Version captions read both spellings.
- VFX on Foundry 14 (Sequencer 4): registering the effects again no longer leaves the `adm` namespace empty.

## 0.1.6
- **VFX** — a new shelf between Maps and Backdrops: animated effects for Sequencer and Automated Animations, open to
  everyone to browse. An effect opens in its own window with its demo, its Sequencer key and its preset. **Download**
  (a $10+ tier or Big Boss) puts it into Data and registers it in Sequencer under `adm` for everyone in the world — it
  plays at once, no reload; with Automated Animations active it also gets its preset «ADM <name>». An effect made of
  several parts brings each of them.
- **SOON** marks an effect that comes to patrons in the next few months: not downloadable yet, except for Big Boss.
- Animated tokens: **Apply to token** puts one on the selected tokens with its settings; **Restore image** gives them
  their own image back.
- The gear's new **VFX** column: **Notify about new VFX**, **Auto-download new VFX** (off by default), **Add presets to
  Automated Animations**.
- **Your exclusives** — a tab of its own, as on the site: the exclusive maps that are yours, released while you were a
  patron or opened with a purchase code. They stay yours after your membership ends. The code from a Patreon post is
  entered right there.
- Token and effect windows: arrows at the sides walk the shelf, and no scrollbar.
- The maps' switch under the gear now reads **Auto-download**.

## 0.1.5
- A release can now hold several scenes: every scene JSON that is no other's variation becomes a scene of its own in
  the **ADMaps** folder, with its variations. **Open** goes to the first one and makes any deleted scene again.
- Scenes already in your world keep their tokens: only the missing ones are added, and a scene whose version was renamed
  on the site stays yours.
- Changing a map's format also moves its variations and tiles to the new files, only to files that are there. In
  Foundry 14 the scene's background moves too.

## 0.1.4
- Download statistics: with each download (a map, a backdrop, tokens) the module tells admaps.cloud Foundry's version
  and its own — nothing else. The README says what the site learns.

## 0.1.3
- Update notice: the window now reads «A new version of ADMaps Browser is available: X (current: Y).» in every
  language.
- Map pages: Cairn in the list of systems the maps suit, as on the site.

## 0.1.2
- Open the scene after download (the gear, under the limits; on by default): off, a download ends on the shelf and
  the button reads **Open**.
- Auto-download: whatever the window has shown counts as offered, however it was closed. It comes back only when a
  release it has not shown yet is out — that one ticked, the earlier ones listed unticked.
- The gear no longer shows the line about concurrent downloads.
- Hardening: an archive's entries stay under their own folder whatever they are named; download links and files are
  taken from the site only; the sign-in page must be a web address; what the site says is shown as text in
  notifications.

## 0.1.1
- Update notice: when a newer release is out, the GM gets a window on load with the installed and the new version and
  how to update. «Don't show again» hides it until the next release; the module setting «Update notice» turns it off.
- Auto-download fresh releases (under the gear, next to the maps folder; off by default). On opening the browser it
  offers the maps released this month and the whole of the last one that you can download and do not have yet —
  exclusives only if they are yours: a checkbox for each, its name a link to its page, its size on the right. Ticked
  are as many as your limits allow; over them, **Download** turns off and says why until you untick enough. The ticked
  ones download one after another, their scenes imported into the **ADMaps** folder. What you untick yourself is not
  offered again.

## 0.1.0
First release.
- The admaps.cloud catalogue inside Foundry VTT v12–v14: maps, backdrops and NPC tokens in the site's own order, with
  search, the tag filter (themes first), the setting filter, release pages and «More like this».
- Sign-in with an ADMaps account by a short code confirmed on admaps.cloud.
- Downloads into Foundry: maps into `_ADMaps/<Theme>/<Name>/` with their scene imported into the **ADMaps** scene folder
  with its variations; backdrops into `_Backdrops`, tokens and whole token sets into `_Tokens`. Maps format — WEBM,
  WEBM lite or WEBP — and the folders are chosen under the gear, which also shows the download limits.
- A downloaded map's button reads **Open** and goes to its scene, making it again in **ADMaps** if it was deleted.
- The ADMaps icon opens the browser from the tools on the left, the Scenes list, or both (module setting).
- 12 languages: English, Chinese (Simplified), French, German, Italian, Japanese, Korean, Polish, Portuguese (Brazil),
  Russian, Spanish, Ukrainian.
