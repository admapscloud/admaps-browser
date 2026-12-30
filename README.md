# ADMaps Browser

To install the **ADMaps Browser** module:
1. Go to the **Add-on Modules** tab in Foundry VTT.
2. Click **Install**.
3. Paste the manifest link below into the **Manifest URL** field at the bottom.

The module will be automatically downloaded and installed. Once complete, enable it in your world settings like any other module.

**Manifest URL:**

```
https://github.com/admapscloud/admaps-browser/releases/latest/download/module.json
```

---

The [Animated Dungeon Maps](https://admaps.cloud/) catalogue inside Foundry VTT: maps, VFX, NPC tokens and backdrops
from admaps.cloud, with the site's own search, filters and release pages — and a download button that puts a map
straight into your world, scene and all, and an effect straight into Sequencer.

## Requirements

- Foundry VTT v12, v13 or v14
- An ADMaps account to download. Browsing works without signing in.
- For VFX: [Sequencer](https://foundryvtt.com/packages/sequencer). [Automated Animations](https://foundryvtt.com/packages/autoanimations)
  is optional — the effects come with its presets.

## Opening the browser

The GM opens it with the ADMaps icon:

- in the tools on the left, with the token tools;
- in the Scenes list, between **Create Scene** and **Create Folder**;
- or both (the default) — the module setting **Where to show the button**.

It also opens from the module settings (**ADMaps Browser → Open**).

## Browsing

- Four shelves — **Maps**, **VFX**, **Backdrops** and **Tokens** — in the same order as on the site, and
  **Your exclusives**: the exclusive maps that are yours — released while you were a patron, or opened with a purchase
  code. They stay yours after your membership ends. Bought an exclusive on Patreon? Enter the code from the post there.
- Search by names and tags that forgives typos and a wrong keyboard layout; **Filter by tag** with the map themes first;
  the setting filter from a map's page («Great for adventures in…»).
- Map cards cycle through the release's versions. A card opens the release page: the preview with every version, the
  video, the description, the details and «More like this».
- A token opens in its own window with its portrait and the rest of its set; an effect — with its demo. The arrows at
  the sides (and ← →) walk the shelf.

## Scene map

All the scenes of the world on one full-screen board: folders are panels, scenes are cards with their thumbnails. It is
the scene directory itself, only spread out — what you move here moves there. The GM opens it with **Scene map** at the
top of the Scenes list; the module setting **Button in the Navigation** adds a button beside the scene tabs.

- Wheel — zoom, drag on an empty place or with the right button — move around. Double click a card to view the scene.
- Drag a card to another folder, or onto another card to swap them; drag a folder by its tab — into another one, beside
  or under it. A folder's corner resizes it, its contents rearrange.
- **Shift**: a click adds a card to the selection, a drag selects with a rectangle.
- Right click — the scene's or the folder's own menu, with **Add to Subfolder**, **Create Subfolder**, **Create Scene**
  and **Tidy Up** added; on an empty place — a new folder or scene right there.
- **Ctrl+Z** takes back the last change made on the board, **Ctrl+Y** or **Ctrl+Shift+Z** makes it again.
- The search leaves only the matching cards and brings them all into view; it forgives typos and a wrong keyboard layout.
  Maps from admaps.cloud are found by their tags too: «boss», «snow night».
- Under the scenes found, the search offers up to three maps from admaps.cloud that suit it and that the world does not
  have yet; a click opens the map's page in the browser. The search runs in Foundry: what you type is not sent anywhere.
- The star on a card keeps it in the favorites on the left; drag them to change the order.
- Hover over a card to see its map playing in the corner.

## Downloading into Foundry

Sign in with your ADMaps account: the module shows a short code, you confirm it on admaps.cloud. No password is ever
typed into Foundry.

What the site learns: signing in, the module names this Foundry — its version and address — and the confirmation page
shows it, so you can tell the code is yours. With each download it tells the site Foundry's version and its own, for
the site's download statistics. Nothing else about your world goes to the site.

- **Maps** land in Data exactly as the site's archive lays them out — `_ADMaps/<Theme>/<Name>/`. Every scene JSON that
  is no other's variation becomes a scene of its own in the **ADMaps** scene folder, with all its variations; the first
  opens right away.
- A downloaded map's button turns into **Open**: it takes you to the map's first scene, and makes any scene you deleted
  again in **ADMaps** — no new download.
- **Maps format** (the gear next to your account): **WEBM** — animated maps, **WEBM lite** — animated, lighter files,
  **WEBP** — still images. A map downloaded in another format offers to update it; its scenes keep their tokens.
- **Backdrops** go into `_Backdrops`, **tokens** — one with its portrait, or a whole set — into `_Tokens`. Both folders
  can be changed under the gear.
- The gear also shows your download limits: what is left this month and this hour.
- **Open the scene after download** (under the limits, on by default): off, a download ends on the shelf — the
  button reads **Open** and takes you to the scene whenever you want.
- **Auto-download** (under the gear, next to the maps folder; off by default): when you open the browser, it lists the maps
  released this month and the whole of the last one that you can download and do not have yet — exclusives only if
  they are yours. Each comes with a checkbox, a link to its page and its size; ticked are as many as your limits allow.
  **Download** takes the ticked ones one after another. Whatever the window has shown counts as offered, however you
  closed it: it comes back only when a release it has not shown yet is out, with the earlier ones listed unticked.

## VFX

Animated effects for Sequencer and Automated Animations: weapon throws, area spells, swarms, shields, animated tokens.
Browsing them is open to everyone; downloading takes a $10+ tier or Big Boss.

- **Download** puts the effect into Data (`admaps/vfx/<id>/`) and registers it in Sequencer under `adm` for everyone in
  the world: it plays at once, no reload. The window shows its Sequencer key. With Automated Animations active the
  effect also gets its preset «ADM <name>».
- **SOON** marks an effect that comes to patrons in the next few months; Big Boss can download it right now.
- An **animated token**: **Apply to token** puts it on the selected tokens with its settings (image scale, ring, no
  rotation); **Restore image** gives them their own image back.
- The gear's **VFX** column: **Notify about new VFX** (on), **Auto-download new VFX** (off) and **Add presets to
  Automated Animations** (on; it needs Automated Animations active).

## Updates

When a newer ADMaps Browser release is out, the GM gets a window on load: the installed and the new version and an
**Update** button that installs it right from the world — the world shuts down, the new version is installed and the
world starts again (Foundry installs modules only while no world is open), then you log in again; about half a minute,
connected players are disconnected for it. The server's administrator password is asked only if it has one. The window
is shared with ADMaps Tools and ADMaps Pathfinder: one window, one restart for all of them. On The Forge modules are
updated from its own panel. **Don't show these versions again** hides it until the next release; the module setting
**Update notice** turns it off.

## Languages

English, Chinese (Simplified), French, German, Italian, Japanese, Korean, Polish, Portuguese (Brazil), Russian, Spanish,
Ukrainian.

## License

[MIT](LICENSE) © ADMaps
