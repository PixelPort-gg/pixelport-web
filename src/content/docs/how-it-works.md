---
title: "How Pixel Port works"
description: "Game copies, runtime choices, graphics, and the limits of compatibility evidence."
order: 2
---

Pixel Port prepares supported Windows Steam games for Apple Silicon Macs.
Start with [installation and setup](/docs/getting-started/), then check your
[game's catalogue page](/games/) for its current availability and caveats.

## Prism and game preparation

Prism supplies the components that run Windows games on macOS. Pixel Port's
Synthesis Engine uses a game's recipe to prepare dependencies, graphics, and
launch settings. Preparation can fail, and a completed installation does not
prove that a game reaches playable gameplay.

App updates, runtime updates, and game preparation are separate. Updating the
app does not mean every runtime or game configuration has changed.

## Runtime, graphics, and installed copy

These choices describe different parts of a launch:

- **Runtime:** **Automatic**, the default, follows the game's recipe. **Prism**
  always uses Prism and its Windows Steam route. **Apple D3DMetal
  (Experimental)** is an optional route for compatible games. **Prism Next**
  cannot be selected yet.
- **Graphics backend:** controls graphics translation. DXMT and D3DMetal are
  different choices; selecting a runtime does not make every graphics backend
  available for every game.
- **Installed copy:** identifies which installation Pixel Port starts. A Steam,
  Depot, or native Mac copy can have different files, saves, and launch requirements.

Each game has one **Launch settings** sheet for Runtime, Graphics backend,
Start file, Launch Options, Display, Frame rate limit, and Performance overlay.
Open it with the **Launch settings** button in the play bar or **Launch
Settings…** in the **…** menu. Changes apply the next time the game launches.
Follow the app's
readiness messages rather than copying another game's settings. Optional
[D3DMetal setup](/docs/getting-started/#optional-apple-d3dmetal-setup) checks the
runtime; **Ready** does not guarantee that a particular game works.

## Steam and optional routes

The normal Windows Steam route uses Pixel Port's Windows Steam client. Start
the game from Pixel Port so its preparation and launch settings are applied.
If Pixel Port asks you to close your Mac Steam app, finish any running game
and follow that prompt.

Native Mac Steam games and the experimental D3DMetal hosting route use your
own Mac Steam app instead. Leave it available for those routes. D3DMetal
hosting has game-specific limits.

Under **Settings → Prism Runtime → Labs**, you can opt in to launching
installed native Mac Steam games and discovering supported Mac games already
installed by Epic, Battle.net, GOG, or the Mac App Store. This does not import
every uninstalled purchase or provide general Windows-game installation from
those stores. A listed native Mac build can still have limits on your macOS version.

Depot is another Windows-game installation route. It downloads game files
without starting Windows Steam, but Steam credentials and download rights can
still be required. Depot copies are not automatically synchronized with Steam Cloud.

## Reading compatibility information

The website uses five compatibility labels:

| Label | Meaning |
| --- | --- |
| Untested | No substantiated gameplay claim for this game. |
| Player-tested | An accepted first-hand report confirms gameplay through PixelPort, with conditions and date. |
| PixelPort verified | PixelPort's gameplay qualification checks passed on a recorded configuration. |
| Issues reported | An accepted relevant problem, with the affected configuration or mode. Earlier test history is kept. |
| Blocked | An established limitation prevents the stated use. |

PixelPort verified always needs PixelPort's own gameplay checks. Player-tested
can rest on players' reports, and a game's page says when it rests on launch reports only.

Availability is separate. An unlocked Untested game is available to try; an unlock, recipe, template match, launch or menu result does not establish gameplay compatibility. Read the game's notes and test conditions. Anti-cheat is named as a cause only when established.

A catalogue label is not a guarantee for every Mac, game update, runtime, or mode.
If your result differs, [report the conditions and what happened](/docs/support/).
Optional diagnostics and telemetry can help investigate a failure; they do not
replace a gameplay report.
