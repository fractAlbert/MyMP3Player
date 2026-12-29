# Skins

Two kinds of skin are supported: classic Winamp 2-format **`.wsz`** bitmap skins and small **JSON** colour skins.

## Classic Winamp skins (`.wsz`)

Load one from **◆ Options ▸ Skins ▸ Load skin (.wsz / .json)…**, drop a `.wsz` onto any player window, or (desktop app)
double-click / "Open with" a `.wsz` in Explorer. Skins are remembered between runs.

What is skinned from the bitmaps: the **main window** (`main`, `titlebar`, `cbuttons`, `numbers`/`nums_ex`, `playpaus`,
`posbar`, `volume`, `balance`, `shufrep`, `monoster`, `text`), the **equalizer** (`eqmain`) and the **playlist** frame
(`pledit` + `pledit.txt` colours). The visualizer uses `viscolor.txt`. The visualizer, waveform and options windows have no
bitmap art in Winamp skins, so they are recoloured from the skin's palette.

Not supported yet: shade-mode art, the EQ AUTO button and response graph, the playlist's mini transport buttons and scrollbar
art (drawn by the skin but not clickable), `region.txt` shaped windows, and the `gen`/`mb`/`video` sheets.

## JSON colour skins

A JSON skin is a file. Load it from **◆ Options ▸ Skins ▸ Load skin (.json)…**; it is remembered between visits.
To start a new skin, switch to the built-in one closest to what you want and click **Export current**.

```json
{
  "id": "my-skin",
  "name": "My Skin",
  "vars": { "--chrome": "#2d3040", "--lcd-on": "#1dff1d" },
  "css": "/* optional extra CSS */"
}
```

Any variable you leave out falls back to the Classic Dark value.

## Variables

| variable | used for |
|---|---|
| `--chrome` | window body colour |
| `--chrome-hi` / `--chrome-lo` | bevel highlight / shadow |
| `--title-a` / `--title-b` | the two stripe colours of title bars |
| `--title-text` | title-bar text |
| `--text` / `--text-dim` | normal / secondary text |
| `--lcd-bg` | background of LCD panels (time, info, visualizer, lists) |
| `--lcd-on` / `--lcd-off` | lit / unlit 7-segment digits |
| `--lcd-text` | text on LCD panels |
| `--btn-a` / `--btn-b` | button gradient (top / bottom) |
| `--btn-text` / `--btn-on` | button label / lit toggle label |
| `--accent` | slider accents, oscilloscope, active items, waveform viewport box |
| `--list-bg` `--list-text` `--list-cur` `--list-sel` | playlist background, text, current track, selection |
| `--wave-bg` `--wave-fg` `--wave-played` `--wave-cursor` | waveform background, unplayed, played, playhead |
| `--vis-a` `--vis-b` `--vis-c` | visualizer colour ramp (low → mid → high) |
| `--desktop-bg` | page background |
| `--win-image` | optional `url(data:image/png;base64,…)` stretched over every window body |

## Safety

Skins can't load remote resources: `@import` is stripped and only `url(data:image/…)` is allowed in
variable values and the `css` field.

## Going further

The `css` field is appended after the app stylesheet, so you can restyle anything (`.btn`, `#time-lcd`, `.titlebar`, …).
Classic `.wsz` bitmap skins are covered at the top of this page. They are not bundled with the app; bring your own and respect each skin author's licence.
