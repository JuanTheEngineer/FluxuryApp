# Timed lyrics: data model and classic/new compatibility

Status: draft for Juan's review. No app code written yet.
Related: `lyrics-on-the-timeline.md` (research notebook, decisions, prototype results).

## Goal

Let each lyric line carry a time in the beat, plus a small list of sections that describe the beat's tempo and structure. A new editor ("Try new") shows and edits that data. The classic editor keeps working on the same sessions. A user can switch between the two at any moment with no conversion and no data loss.

## What is stored

Everything lives in the session's existing `sessions/<id>/script.json`. It inherits autosave, `If-Match` conflict detection, S3 versioning, backups and cleanup on delete. No new tables, no backend change.

Current format: `{ delta, editTimestamp }`. New format adds one optional field:

```json
{
  "delta": { "ops": [
    { "insert": "Woke up with the beat on loop" },
    { "insert": "\n", "attributes": { "time": "8720" } },
    { "insert": "Notebook full but the hook still missin'\n" }
  ]},
  "editTimestamp": 1763541000000,
  "timing": {
    "v": 1,
    "beatId": "dietrying",
    "audioVersion": 1,
    "durationMs": 200000,
    "sections": [
      { "id": "s1", "name": "Intro", "startMs": 80, "endMs": 8720, "bpm": 111.1,
        "beatsPerBar": 4, "firstBeatMs": 80, "color": "#64748b", "source": "auto" }
    ]
  }
}
```

### Line time
- A Quill block attribute `time` on the line's trailing newline. Whole milliseconds, stored as a string (Quill reads attributes back from the page as strings).
- Optional. No `time` means the line is unplaced.
- This is the only stored fact about where a line sits. Bar, beat, line end and snapping are always computed from it and the sections.
- A suggested spot (the playhead when the user started typing) is not stored in the document. It lives in memory and in the local-only study log, if the user opts in.

### Sections (`timing.sections`)
- One merged list. Each section holds its own name, tempo, beats per bar, bar-grid anchor (`firstBeatMs`), colour and `source` (`auto` or `user`).
- Contiguous and non-overlapping, from 0 to `durationMs`. Adding a section splits an existing one.
- At most 12 sections. A warning shows above 4 tempo changes between neighbours.
- `bpm` 40 to 220, `beatsPerBar` 2 to 7.
- Beat length limit: 20 minutes.
- `audioVersion` records which audio file the times were made against. If the beat is re-encoded (the pending m4a decision), the encoder offset is applied once, and the version is bumped.

### Computed, never stored
Line end time, bar and beat number inside a section, the strip drawing, snapping, the training labels (bar, beat, fraction through the bar).

## Compatibility: classic and new editor

The rule: **one document, two views.** Neither editor converts anything. Both read and write the same `script.json`.

### The problem found while checking
I tested the current editor with a delta that carries a `time` attribute. It silently drops the attribute on load (the test returned a delta with no `time`). So today, opening a timed session in the classic editor and typing anything would erase every line's time on the next autosave. `encodeServerScript` also rebuilds only `{ delta, editTimestamp }`, so it would erase `timing`. Both have to be fixed before the new editor can exist.

### Rules
1. **Shared Quill setup.** One module registers the `time` attribute, the Enter fix (the time stays on one line), and the paste fix (pasted lines carry no time). Both editors use it. The classic editor shows nothing new, but now keeps the times.
2. **Preserve unknown fields.** Saving never rebuilds the file from known fields only. `timing` and any future field pass through unchanged. The classic editor never edits `timing`.
3. **No assumption about order.** Classic can reorder, split and join lines freely, so times may be out of order in the document. The new editor sorts placed lines for its computed values and never assumes document order. Its "pin moves a line into time order" rule only applies to its own actions.
4. **Joined lines.** Backspace joining two timed lines keeps the upper line's time. The lower line's time is lost. This is the prototype's observed behaviour and it applies in both editors.
5. **Switching.** The switch saves pending edits first (autosave flush), then loads the session in the other editor. It follows the usual `If-Match` chain, so a stale tab still gets the conflict banner.
6. **The switch is a per-device setting**, stored in the browser (`editorMode`: `classic` or `timeline`), default `classic`. A "Try new" button in a session turns it on and "Back to classic" turns it off. No backend change and no effect on other devices.
7. **Sessions without timing** open in the new editor with empty sections and no placed lines. The first section the user adds, or an auto-detect result later, fills it.
8. **If the session's beat changes**, line times are kept and sections are reset to one section covering the new beat. Juan's rule (2026-11-19): **before the switch is allowed, the user is told what will happen** (how many lines are placed, that their times now point into a different beat, that sections reset), with a clear cancel. Only shown when the session has placed lines or sections, so plain sessions switch as today.

## Release order

0. **Compatibility release (no visible change).** The shared Quill setup, field preservation, and tests. Shipped on its own, before the new editor exists. Anyone with an older cached copy of the app can still drop `timing` and times until they refresh, so Step 0 goes out first and early.
A. Time on each line, Pin, playing-line highlight (new editor, behind "Try new").
B. Song strip and section editing.
C. Zoomed-in view and dragging.
D. New player controls (2-bar jumps, volume slider, loop).

Auto-detection of tempo is not in these steps. The Beat This! spike is too heavy for a normal Lambda. Until it exists, the user sets each section's tempo by hand.

## Tests (in order of the steps)

Step 0:
- A delta with `time` attributes survives load and save in the classic editor, byte for byte.
- `timing` and an invented future field survive a save from the classic editor.
- The Enter, paste and join cases from the prototype, in the real editor component.
- Autosave, local draft and conflict-detection tests stay green.

Step A onward:
- Pin, re-pin, unpin and Undo.
- Switching classic to new and back, with edits in both, loses nothing.
- Two tabs, one in each editor, produce the conflict banner and not a silent overwrite.
- Beta test: add timed lines, reload, switch editors, reload.

## Decisions (2026-11-19)

Juan accepted the defaults: keep times and reset sections on a beat change (with the warning in rule 8), "Try new" remembered per device, and no hint in the classic editor.

## Step 0 status (2026-11-19)

Built, not deployed:
- `src/services/lineTime.ts` registers the `time` attribute and the Enter and paste guards. The classic editor uses it.
- `script.json` saves now send back every field the editor doesn't edit (`extras` in `services/resume.ts`, `scriptExtras` in the session store). "Use latest" on a conflict adopts the latest copy's extras, the "(my version)" copy keeps this copy's, and "keep mine" keeps all of this copy.
- 12 new tests. With the Enter guard switched off, the 3 Enter tests fail, so they test the real thing.

Known gap: a browser still running the old app until it refreshes can drop times. No session has times yet, so nothing can be lost before Step A.

**Deployed and verified (2026-11-19):** pushed as `037a638`, deploy guard and all 11 deployment checks passed, the live bundle `index-C3Zjg7RC.js` contains the line-time code, the live sign-in page loads with no script errors, and the beta test (save, reopen in a fresh browser) passed against www.fluxury.app.

Classic "keep mine" also overwrites the other copy's line times and sections, by the same rule as its lyrics. The overwritten version stays in S3 version history.

## Step A status (2026-11-20)

**Deployed and verified (2026-11-20):** pushed as `5e391ad`, all 11 deployment checks passed, the live bundle `index-Bwq1MBCk.js` contains the timeline view, the live site loads with no script errors, and the beta test (save, reopen in a fresh browser) passed against www.fluxury.app.

Built and tested locally before the deploy. Same editor and same document as classic; the timeline view only adds UI on top.
- **"✨ Try new" / "Back to classic"** pill next to the session title. Remembered per device (`services/editorMode.ts`).
- **Line times beside each placed line** (`components/LineTimeOverlay.vue`), drawn on top of Quill from each line's measured box, never inside Quill's DOM. Tapping a time jumps the beat there.
- **Playing-line highlight:** the latest line that has started, until the next placed line (or 8 s).
- **Pin** in the player row: places the outlined line at the playhead, moves it into time order among placed lines, and moves the outline to the next unplaced line below. A message names the lyric ("Pinned “Woke up with…” at 0:42") with Undo. One Undo reverts the pin and its move, never earlier typing. **Unpin** appears when the outlined line is pinned.
- The Pin target follows the cursor: the line you tap or are typing.
- No snapping yet: there are no sections until Step B.

Tests: 301 unit and integration tests pass (15 new for Step A), and 2 new browser tests in `tests/e2e/timeline.spec.ts` (demo mode) cover Try new, Pin, Undo, switching back to classic, the remembered choice and a real Return key after a pinned line.

Bug found by the browser test and fixed: tapping a line where the cursor already was fires no selection event, so Pin placed the wrong line.

Open for Juan's review: the Pin message sits just above the player, over the bottom lines of lyrics, for 5 seconds. The old smoke test `Browse beats → start session` fails on its own; it looks for a "Write to this beat" button that moved into the player in `4d12835`.

## Step B status (2026-11-20)

Built and tested locally, not deployed.
- **Song strip** (`components/SongStrip.vue`) at the top of the timeline view. It shows the whole beat: section colours, a block for each placed line, and the playhead. Tap or drag to move the beat. It stays in view under the app header while you scroll. A "drag the strip to scrub" hint shows until the first drag, then never again on that device. Beside it: where the beat is ("Verse 1 · bar 6 · beat 1") and a **Sections ▾** button.
- **Sections panel** (`components/SectionPanel.vue`), hidden until Sections is tapped. Chips for each section (tap to select and jump to its start), **+ section here** (splits at the playhead), and for the selected section: name, tempo, **Tap** tempo, beats per bar, colour, **Use this tempo everywhere**, and **Remove**. It counts sections out of 12 and tempo changes, amber above 4.
- **Pin snaps** to the bar (within half a beat) or the nearest beat of the section's tempo. Without a tempo it doesn't snap.
- **Line labels** show the time and "bar N" in the section's colour.
- Undo messages for Pin, Unpin, adding a section, tempo to all and removing a section.
- Stored as `timing` in script.json through `sessionStore.setScriptExtra`, saved by autosave with the same conflict detection as the lyrics. Read back through `decodeTiming`, which doesn't trust the stored file.

Model change from the design: a section's `bpm` may be **null** (not set yet). Nobody knows the tempo before the writer sets it, and there is no auto-detection yet.

Deliberately left out:
- **Loudness shape on the strip.** It needs the whole beat decoded in the browser (tens of MB of memory on a phone), and iPhone Safari may not decode the WebM/Opus beats.
- **Section headings between lyric lines.** They would need extra space inside Quill's own elements. The section shows instead as the colour and "bar N" of each line's label.
- **The beat-change warning (rule 8).** The app has no way to change a session's beat yet. It gets built together with that.

Gap: section changes are saved to the server only, not to the local draft. If the browser closes within about 1.5 s of a section edit, while offline, that edit is lost. Lyrics and line times are not affected.

Layout fix found by the browser test: `<main>` had `overflow-y-auto` but never scrolls (the window does), which stops sticky elements inside it. Changed to `overflow-x-clip` in `layouts/DefaultLayout.vue`.

Tests: 317 unit and integration tests pass (16 new: the section model, snapping, tap tempo, untrusted data, the store). 3 browser tests pass, including a Step B test that scrubs, adds a section at 120 BPM, pins a line that lands at Verse 1 bar 6 (1:00), checks the strip stays in view, and removes a section with Undo.

### Step B, after Juan's first look (2026-11-20)

Juan's notes: the strip didn't look like mockup v6, tapping it did nothing visible except move the playhead, a section couldn't be moved after it was made, the tempo row was too big and seemed not to work, and the lyrics didn't follow the playhead. He likes Tap tempo, and tempo should be optional.

Changes:
- **The strip responds.** The section under the playhead is drawn brighter. Section names sit on the bands. Tapping a pinned line's block jumps there, outlines that line and scrolls the lyrics to it. With Sections open, tapping a section opens it.
- **Tempo is visible:** faint bar ticks on the strip wherever a tempo is set, thinned to every 2, 4 or 8 bars on a narrow strip (`barLines`).
- **Move a section:** drag the line between two sections on the strip (or arrow keys on it), with Undo. It stays at least 1 s inside both neighbours (`moveBoundary`).
- **One tempo for the song:** setting or tapping a tempo fills every section that has none; a section with its own tempo (a beat switch) keeps it (`setTempo`). The message says how many other sections took it, with Undo.
- **Smaller panel:** name, then a compact "♩ 100 | Tap" control, then "More" for beats per bar, colour, "Use this tempo everywhere" and Remove.
- **Lyrics follow the beat:** while the beat moves, the latest placed line that has started is kept readable below the strip (`followLine`). It stays on the last placed line once the song passes it, does nothing if the line is already in view, and pauses for 3 s after the writer scrolls or types.

Testing note: `playwright.local.config.ts` runs the demo-mode browser tests on port 5196, because the default config reuses any server on 5173 (Juan's beta-mode server has no demo data). A browser test also caught that "in the viewport" isn't enough (a line can be hidden under the sticky strip); it now checks the line sits between the strip and the player.

Tests: 327 unit and integration tests, and 4 timeline browser tests pass.

### Step B, second look (2026-11-20)

- Section boundaries are draggable only for the section selected in the Sections panel, with a coloured grip so they can't be confused with the white playhead.
- Blank lines can't be pinned (Pin is disabled on them), so they never show on the strip.
- Decision: the strip stays as it is now; precise work belongs in the zoomed-in view.
- Why tempo (Juan asked): optional. It snaps Pin to the beat, gives bar numbers, and is needed for the zoomed-in view's grid and for the training labels. Whether snapping improves accuracy is research question H2, untested.

## Step C status (2026-11-20)

Built and tested locally, not deployed. Juan chose to deploy B and C together.
- **Zoomed-in view** (`components/ZoomView.vue`) under the strip: 4 bars, starting one bar before the playhead's bar, so it steps a bar at a time instead of sliding every frame (`zoomWindow`). Without a tempo it shows 8 seconds, stepping every 2.
- Beat ticks, bar lines labelled "bar 3", the section's name at its bar 1, and each section's own tempo across a beat switch (`gridTicks`). The section colour runs along the top.
- Placed lines are blocks with their words. **Drag a block** to move the line in time. It snaps to the beat, moves into time order, and the message has Undo (one edit per drag, not per pixel). **Tap a block** to pick that line and scroll the lyrics to it. **Tap empty space** to move the beat there.
- **Hide ▴** collapses it to a slim "Show zoomed-in view ▾" bar with a small grid icon. Remembered per device (`fluxury.zoomOpen`), shown by default.
- A white box on the strip marks the part shown in the zoomed-in view.

Not included: dragging a block's edge to change how long a line lasts. A line still lasts until the next placed line, or 8 s at most.

Tests: 333 unit and integration tests pass (6 new for the window and grid), and 5 timeline browser tests. The Step C test pins a line, drags it one bar, checks it moved exactly 2000 ms at 120 BPM, undoes it, and hides and shows the view across a reload.

### After Juan tried Step C (2026-11-20)

Decisions:
- **Sections keep covering the whole song.** No gaps: every time needs a beat grid for snapping, the zoomed-in view, bar numbers and the training labels. Dragging the start of the first section later makes a grey **Intro** before it (`withIntro`); dragging the end of the last section earlier makes an **Outro** (`withOutro`). Same tempo as the section they came from, Undo in the message. Juan: keep section controls to a minimum after this.
- **No instruction text** on the strip or the zoomed-in view (the cleaner of the two). The "drag the strip to scrub" hint and "ZOOMED IN · drag a line to move it" are gone; hiding the zoomed-in view is a small ▴ in its own column, so it never covers a line.
- **"Back to classic" moved into the ⋯ menu** ("Switch to classic editor"). The "✨ Try new" pill stays in the classic view, where people find the new one.
- **Tapping a block centres it:** the zoomed-in view now starts two bars before the playhead's bar, so a line on a bar start sits exactly in the middle, and tapping a block moves the beat to it.
- **Changing a session's beat** doesn't exist in the app; added to `BACKLOG.md` (Release 1.1) with the warning from rule 8.

Fixed:
- The ⋯ menu opened behind the sticky timeline (both had z-index 30); the menu is above it now.
- With a section selected, its grip at the song's very start covered the first 28 px of the strip and swallowed taps meant to jump near the start. Grips at the song's two ends are 16 px wide now.

Tests: 337 unit and integration tests, 6 timeline browser tests (one new: the Intro drag with Undo, the menu above the timeline, and a tapped block landing within 45-55% of the zoomed-in view).

- **No dragging lines in the zoomed-in view** (Juan, 2026-11-20): moving lines by hand mixes them up too easily. To change a line's time, pick it and Pin it again. Instead, **dragging the zoomed-in view slides it along the song** without moving the playhead. It follows the playhead again when the beat is moved (strip, a tap, a line's time), or 3 s after the last drag while the beat plays. Tap a block to pick its line; tap empty space to move the beat there. Reordering lines by dragging in the text editor is a backlog idea, not planned.

### Zoom level, momentum, bar labels (2026-11-20)

- **Zoom level:** + and − beside the zoomed-in view (in one column with ▴ hide), a two-finger pinch on a phone, and a trackpad pinch (ctrl + wheel). Levels 1, 2, 4, 8, 16 bars (`ZOOM_LEVELS`); without a tempo 2 s stand in for a bar. Remembered per device (`fluxury.zoomLevel`), 4 bars by default. "2 bars" shows for about a second after a change, as feedback, then goes. The playhead's bar stays in the middle at every level; at 1 bar the view steps by beats.
- **Momentum:** a flick keeps the view gliding and slowing down (velocity from the last 100 ms of the drag, decay time constant 325 ms, like iPhone scrolling). Stops at the song's ends, on the next touch, when zooming, and when the beat is moved. Off under reduced motion.
- **Bar labels without "bar"** in the zoomed-in view: plain numbers, with the section's name at its first bar, like a music app's bar ruler (Logic Pro's ruler is called the "Bar Ruler" and shows numbers only). Zoomed out, labels thin to every 2, 4, 8 bars and beat ticks go. "bar 6" stays beside lyric lines and in the position text, where no ruler explains the number.
- The Sections button overlapped the top of the strip by a few pixels; its row has a fixed height and a gap now.

Tests: 339 unit and integration tests; 6 timeline browser tests, now including zoom in/out, the remembered level, labels thinning at 16 bars, and a flick that keeps gliding after release.

### More room to write, and the toolbar (2026-11-20)

- **The timeline shrinks while writing:** scrolling down into the lyrics (wheel or finger, past 120 px) leaves only the song strip; scrolling up, or back to the top, brings the rest back. The direction comes from the writer's own wheel and finger movement, not the scroll position, because the header changing height moves the page by itself (it would flip back and forth), and the lyrics following the beat scroll the page too.
- **The editor toolbar stays in view** right under the timeline (sticky, following its height). The editor box clips with `overflow: clip` instead of `hidden`, which would stop sticky.
- **Hide button** for the zoomed-in view: a bold drawn chevron instead of a small ▴ character.
- **Toolbar assessment** (background agent, 15 browser tests): Bold, Italic, Underline are safe with line times. Lists are safe for data, but Pin's time ordering splits or renumbers them. **Clean (Quill's removeFormat) deleted line times** of the selected line, with a partial selection also of the next line, and with everything selected of every line. Undo restored them. Decisions (Juan): the timeline toolbar keeps **Bold and Italic only** (underline, lists and Clean hidden, Ctrl/Cmd+U blocked; lists and underlines already in a session still show). The classic toolbar keeps every button, with **Clean replaced by `cleanKeepingTimes`**, which clears inline formats and lists but never `time`. A browser test fails with Quill's own Clean (the pin went from 10005 ms to none) and passes with the fix.
- Known, not handled: typing "1. " or "- " at the start of a line still starts a list (Quill's shortcut) in both views.
- Noted for the demo or onboarding: Tap tempo is only found by opening Sections and selecting a section.

Tests: 342 unit and integration tests; 8 timeline browser tests.

### Intro and Outro are special, and Undo (2026-11-20)

Juan made two Intros by accident and couldn't delete one, and found Undo odd around sections.

Causes found:
- Dragging the start of the first section always made a new Intro, even when that section already was the Intro.
- New sections took names from a list that included "Intro" and "Outro" (the 7th new section was called "Outro").
- Every section message's Undo restored the sections as they were before *that* change, so after a later edit (a rename, a colour, a tempo) the old Undo also wiped the later edit. The Pin message's Undo is the editor's undo, so after typing it undid the typing instead of the pin.

Changes:
- **Intro and Outro are special** (`kind` on the section): at most one of each, the Intro always first and the Outro always last. The Intro has no grip at the song's start and the Outro none at its end, so neither can be doubled. "+ section here" inside them makes an ordinary section, and the Intro stays at the start, the Outro at the end. New sections are never named Intro or Outro.
- Both can be removed (Remove, under More). The Intro's time goes to the next section. Removing a verse next to the Intro gives its time to the ordinary neighbour, not the Intro.
- Files saved earlier: the first section named "Intro" becomes the Intro and the last named "Outro" the Outro; a doubled Intro or Outro right next to it is merged into it.
- **Undo is withdrawn when it would revert the wrong thing:** any later section change removes an older section Undo, and typing removes the Pin Undo. Each message's Undo reverts exactly the change it names.

Known: Cmd/Ctrl+Z undoes lyrics only, never sections. Tapping a selected section chip again closes its settings (also after an Undo re-selects it).

Tests: 353 unit and integration tests (6 new for Intro/Outro, including stored files with two Intros), 9 timeline browser tests (one new: one Intro only, splitting inside it, removing it with Undo, Undo withdrawn after a rename and after typing). With the Intro check switched off, the unit test fails.

### Deployed and verified (2026-11-20)

Steps B and C with every change above, plus the loading-flash fixes (dark loading screen, placeholders on the beat list and for the timeline), pushed as `a03ac1e`. Deploy guard and all 11 deployment checks passed, the live bundle `index-nXjG2EkJ.js` contains the new code, the live site loads with no script errors, and the beta test (save, reopen in a fresh browser) passed against www.fluxury.app.

Next: Step D, the v6 player (artwork behind it, big round Play, 2-bar jumps, volume popover, loop icon, Pin in the player).

## Step D status (2026-11-21)

Built and tested locally, not deployed. The timeline view's player follows mockup v6. It is a second layout inside `components/BeatPlayer.vue` (`variant="timeline"`), so the audio code is shared and the classic editor keeps the classic player.
- The beat's thumbnail behind it with a dark blur (a gradient when there is none), the beat's name and producer.
- Big round Play / Pause in the middle (64 px, the most used control), ⏮ / ⏭ either side, LOOP on the left, PIN (56 px) on the right; all controls in the bottom third, all at least 44 px.
- ⏮ / ⏭ jump 2 bars to a bar start in each section's own tempo, across beat switches (`jumpBars`); back from more than half a beat into a bar lands on that bar's start first, like a music player's "previous". Without a tempo they jump 5 s, and the label says so.
- Dashes for the beats of the current bar.
- LOOP repeats the section you're in (the one under the playhead when tapped). Moving the beat outside that section (strip, jumps, a line's time) turns it off with a message. Without sections, LOOP is the whole-song loop, as before.
- The speaker icon opens a vertical volume slider with mute / unmute; it closes 1.5 s after a drag or on a tap elsewhere, and sits above messages while open.
- Unpin moved next to the time.

Not changed: the classic player; the session header (artwork, producer link); the timeline header keeps the position text.

Tests: 359 unit and integration tests (6 new for `jumpBars`); 10 timeline browser tests (one new: 2-bar jumps from bar 1 to 3 to 5 and back at 120 BPM, section loop on and off, volume popover with mute and closing, Pin from the new player, classic player kept).

### One player across the app: deployed and verified (2026-12-13)

Pushed as `12cf920`; all 11 deployment checks passed, the live bundle `index-BehYadsh.js` contains the shared player (seek bar, WRITE, empty state), the live site loads with no script errors, and the beta test passed against www.fluxury.app. The `beta` test account password was reset first (the old one no longer matched; the account itself was confirmed and unchanged). Note: a failed Playwright run writes typed form values, the test password included, into `test-results/` (gitignored); delete it after failures.
