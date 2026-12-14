---
title: Presence in the page is not the same as visible on screen when auditing responsive swaps
author: Diwanprnm
date: 2026-12-12
branch: main
cost: { minutes: 19, tokens: 127318 }
id: l-61e61bfa
scope: repo
status: active
src: agent
touches:
  - src/lib/install.ts
  - scripts/qa-audit26.mjs
  - scripts/qa-audit27.mjs
  - src/components/CropEditor.tsx
  - src/components/Editor.tsx
  - scripts/qa-audit28.mjs
  - src/index.css
  - scripts/qa-audit3.mjs
---

## Decided
Audit claims about whether a control is on screen are measured with getBoundingClientRect() size plus getComputedStyle().display on the element that actually carries the hiding class, never with querySelector/DOM presence.

## Tried and ruled out
querySelector("...") returning an element, and asking a wrapper span instead of the button inside it. Both reported "present: true" for things a user cannot see: the page strip under the short-viewport variant kept display:block while its parent was hidden (0x0), and the header page-nav buttons sit inside a wrapper while the button itself carried the hidden class. Two audit findings were written from these and then retracted.

## Watch out
In this app the landscape rules come from a max-height media variant, so an element can exist, be display:block, and still be 0x0. Only a measured width/height proves visibility; only display:none on the effective element proves hiding.

In the code:
- src/index.css defines @custom-variant short (@media (max-height: 520px)); landscape hides the strip wrapper and shows header nav.
- Probe pattern: el.getBoundingClientRect() -> {h,w} and getComputedStyle(el).display, after scrollIntoViewIfNeeded for hit tests.
