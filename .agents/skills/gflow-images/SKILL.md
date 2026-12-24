---
name: gflow-images
description: Generate or edit images for Lunax with Google Flow through the gflow CLI, using Nano Banana 3. Use when a screen, lesson, doc or release needs a picture. Do not use for icons, logos, diagrams or anything with readable labels; draw those as SVG.
---

# Generate images with gflow

`gflow` is an unofficial command line for Google Flow. It uses the Google account
signed in on the machine it runs on, so it works only there, and each image counts
against that account's Flow allowance.

## Before you generate

1. Run `gflow models`. The list changes between releases, so do not trust a model
   name from memory.
2. Use the newest Nano Banana model it lists. Today that is `nano3`. Always pass
   `--model`: the default is the older `nano2`.
3. If `nano3` is missing, the CLI is out of date. Ask the user before you run
   `gflow update`, and before `gflow auth login`, which opens a browser.

An image that fails with `UiSelectorDriftError` means Flow's page changed and this `gflow` is too
old for it. Trying again does not help; it needs a newer version, so ask the same way.

## Generate

```bash
gflow image t2i "<prompt>" --model nano3 --aspect 16:9 --out-file <path>.png --json
```

- Aspects: `16:9`, `9:16`, `1:1`, `4:3`, `3:4`. The default is `9:16`.
- Make one image, look at it, then change the prompt. `-n 4` costs four images.
- To keep a set consistent, make the first image, then pass it as a reference with
  `gflow image i2i`. `nano3` takes up to 14 references.
- For several images, use `--prompts-file` and leave the pause between prompts on.
- A timeout may still have made the image. Check the output folder before you retry.

## Match Lunax

- Near-black background with a warm crimson and coral light, one subject, calm
  composition, real materials. No neon clutter, robots, brains or floating holograms.
- Ask for no text, letters, numbers or logos in the picture. Put labels, pins and
  wires on top in SVG so they stay correct, translatable and themed.
- Never let a generated picture carry wiring instructions. A wrong wire can damage
  a board. The schematic is the source of truth.

## Before you commit an image

- Open it and check it for false details, stray text and broken edges.
- Convert it to WebP at the size it is shown, at twice the pixel density.
- Give it alternative text in the user's language, and an SVG fallback if the
  screen makes no sense without it.
