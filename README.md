# aeolus-web

The organ's web application: a stop console, one on-screen keyboard per
division, and Web MIDI input.

There is **only interface** here. All the audio is carried by the
[aeolus-wasm](https://github.com/bonninr/aeolus-wasm) component, which in turn
wraps the [libaeolus](https://github.com/bonninr/libaeolus) engine. This
repository never talks to the AudioWorklet directly: it uses the `AeolusEngine`
class.

```
libaeolus  ──►  aeolus-wasm  ──►  aeolus-web
 C++ engine     AudioWorklet      this application
 + C API        component
```

## Building and running

```bash
git -c protocol.file.allow=always submodule update --init --recursive
scripts/build.sh --deps            # --deps builds the component too
python3 -m http.server 8000 --directory dist
```

Then open <http://localhost:8000/> and press **Start audio**: browsers allow no
sound until there is a user gesture, and that same click triggers the Web MIDI
permission prompt. It takes a few seconds to start because the engine generates
the wave for every pipe.

Without `--deps` it reuses whatever `dist/` the submodule already has, which is
the comfortable way to work while only touching the interface:
`scripts/build.sh` takes a second.

> Building the component needs the Emscripten SDK. If you do not have it,
> `scripts/build.sh` without `--deps` still works as long as
> `vendor/aeolus-wasm/dist/` exists.

## What is in the interface

- **Stops** per division, as drawknob buttons (lit = drawn).
- **One keyboard per division**, with each one's real compass: C2–C7 on the
  three manuals, C2–G4 on the pedal. Press to sound, drag for glissando, and it
  handles multi-touch. Keys also light up from whatever arrives over MIDI.
- **MIDI channel per division**, because out of the box they all listen omni
  and a single note would sound the whole organ. They are shared out at
  startup: Manual III on 1, II on 2, I on 3, Pedal on 4.
- Reverb (10 impulse responses) with a mix control, volume, limiter, panic and
  a live voice counter.
- The **computer keyboard** (<kbd>A</kbd>…<kbd>'</kbd>, sharps on the row
  above) plays whichever division is marked "keyboard".

## About caching

`scripts/build.sh` stamps a build id into `app.js` and passes it to the
component as `version`, which appends it as `?v=` to the processor and the
`.wasm`.

**Do not remove it.** Without it the browser will happily pair a cached
`aeolus-processor.js` with a fresh `app.js`, and the mismatch shows up not as
an error but as *missing engine functions* — the concrete symptom was keyboards
reporting they had no playable compass.

## Licence

GPL-3.0, inherited from libaeolus.
