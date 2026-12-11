---
title: "How Pixel Port works"
description: "The infrastructure that turns a Windows game into one click on your Mac."
order: 1
---

## The problem

Apple Silicon Macs are fast, but games are built for Windows and DirectX, not macOS
and Metal. Bridging that gap has always meant manual, fragile setup: compatibility
layers, hand-built Wine bottles, virtual machines, partitions. It
works sometimes, if you are willing to spend an evening on it.

Pixel Port does that work for you, automatically, and proves the result.

## Prism, the runtime

Prism is our runtime. It pairs a modern Wine build with DXMT, which translates
a game's DirectX calls straight to Metal on Apple Silicon. Most games never notice
they left Windows. There is no bottle to maintain.

## The Synthesis Engine

Every game is different. The Synthesis Engine inspects a game and works out how it
should run on your Mac: which graphics path to take, which dependencies it needs,
and how to launch it. It produces a launch plan automatically, so installing a game
is a single click rather than an afternoon of configuration.

## The Distributed Validation Network

Pixel Port gets more reliable the more people use it. Every install and launch
produces a signal about what worked and what did not. The Distributed Validation
Network aggregates those signals across the whole community to find and fix
failures. PixelPort verified always needs PixelPort's own gameplay checks. Player-tested
can rest on players' reports, and a game's page says when it rests on launch reports only.

## Reading compatibility information

The website uses five compatibility labels:

| Label | Meaning |
| --- | --- |
| Untested | No substantiated gameplay claim for this game. |
| Player-tested | An accepted first-hand report confirms gameplay through PixelPort, with conditions and date. |
| PixelPort verified | PixelPort's gameplay qualification checks passed on a recorded configuration. |
| Issues reported | An accepted relevant problem, with the affected configuration or mode. Earlier test history is kept. |
| Blocked | An established limitation prevents the stated use. |

Availability is separate. An unlocked Untested game is available to try; an unlock, recipe, template match, launch or menu result does not establish gameplay compatibility. Read the game's notes and test conditions. Anti-cheat is named as a cause only when established.
