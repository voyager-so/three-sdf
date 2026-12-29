# Deterministic browser captures

Build with `npm run build` and install Playwright Chromium or set `CHROME` to the Chromium executable. Use `SOFTWARE=1` for a SwiftShader compatibility run. The Three.js examples need the [optional Three installation](../docs/three.md). MP4 output requires FFmpeg with libx264.

Both commands use scene time in seconds. Standalone captures read duration from the module. Three.js takes duration after frame rate.

```sh
npm run capture -- slipstream 1152 24
node tools/three/record.js aftershock 1152 24 6
```

For stills, append one or more times. For a numbered PNG sequence, specify a zero-based start frame, a count or both.

```sh
npm run capture -- slipstream 1152 24 0 2.85 5.85
npm run capture -- slipstream 1152 24 --start-frame 60 --count 12
node tools/three/record.js aftershock 1152 24 6 --start-frame 60 --count 12
```

The first numbered Slipstream image here is `out/slipstream-1152w-24fps/000060.png` at 2.5 seconds. After interruption, restart at the first missing index. The frame time stays tied to the original sequence. Rerendering an index replaces it. Use a clean directory when changing scene code, time bases or render settings. A frame is staged before it replaces a PNG, and an MP4 replaces its predecessor only after the encoder finishes successfully.

For long Three captures, see the [sequence assembly example](../docs/three.md). The optional [native renderer](../docs/light.md) also supports subframe sampling. Use the [cadence probe](../docs/bench.md) to measure real-time playback separately.

## Lens samples in the browser

For standalone scenes with a lens, `--samples` accepts 1–64 samples. With two or more samples, `--shutter` accepts 0–360 degrees. The default angle of zero accumulates at one time. A positive angle samples motion around each requested time in linear light. Exposures stop at the scene boundaries. For a negative still time with a closed shutter, put a separator before the time, as in `--samples 2 -- -.25`. The sample count and angle become part of the name to keep partial sequences separate.

```sh
npm run capture -- slipstream 1152 24 --samples 8 --shutter 90 --start-frame 60 --count 12
npm run capture -- slipstream 1152 24 2.85 --samples 16
```

The first command writes `out/slipstream-8spp-90deg-1152w-24fps/000060.png` through `000071.png`. At 24 fps, a 90° shutter spans 1/96 second. The second command freezes the crest in `out/slipstream-16spp-0deg-2.85.png`. Multi-sample captures can take much longer than playback, especially on software adapters.

## Launch clips

After building and installing the optional Three dependency, run `python3 tools/media.py` with Pillow, FFmpeg and img2webp installed. Append scene names to rebuild a subset. The script uses full-length `out/<scene>.mp4` captures or records missing movies at 1920 × 1200 and 60 fps. Set `MASTERS` to read an existing directory of 60 fps captures instead. Use a fresh directory when changing scenes.

The script retimes each event, downsamples it and dissolves the tail into the start. It writes animated WebP files to `media/`, stills to `tools/site/posters/` and review frames to `out/launch/`. Run `npm run site` to refresh the hosted build. Serve it with `node tools/serve.js` and open [the home page](http://127.0.0.1:8080/dist/site/).
