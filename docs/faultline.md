# Faultline · separating an implicit tower

After [setting up Three.js](three.md), open [Faultline](http://127.0.0.1:8000/tools/three/faultline.html). The six-second shot follows a laser through a hollow tower. The upper floors slide down the cut, tip over the quay and strike the water. The two solids keep their floor plates, columns, glass walls and severed edges as the camera moves.

## Pick a floor in the gallery

Run `npm run showcase` and open `dist/three-sdf-showcase.html#faultline`. Tap a middle floor of the central tower. The laser follows a plane through the point you picked. Tap outside the target or after separation to rewind and highlight the selectable band. The band keeps the falling corner clear of the quay and the opposite cut edge below the roof.

A successful pick during playback restarts the shot. When paused, including the initial reduced-motion view, it previews the cut at 2.02 seconds. **Replay** runs your chosen shot and **Clear** restores the original tower. Scrubbing keeps the selection. The standalone page above plays the scripted sequence.

## Cut once, move each piece independently

In [the scene](../tools/three/faultline.js), the dividing plane is `y = h - sx*x - sz*z`. Its normal is `[sx, 1, sz]`. The offset passed to `halfSpace` is the perpendicular distance from the origin, so divide the vertical intercept by the length of the normal.

```js
import {halfSpace, input} from 'three-sdf'

function splitTower(body) {
  const sx = .385, sz = .16, h = 1.05
  const below = halfSpace([sx, 1, sz], h / Math.hypot(sx, 1, sz))
  const sweep = halfSpace([1, 0, 1.2], input(0))
  const kerf = below.shell(.115).intersect(sweep).material('#ff460b')
  return [
    body.intersect(below).subtract(kerf),
    body.subtract(below).subtract(kerf)
  ]
}
```

Set both meshes’ `controls.x` to −1.42 before the first frame so the two pieces meet along the cut. The shell gives the laser a finite cutting width, and the moving half-space limits material removal to the area the beam has crossed. Advance both values together to +1.42. This tower spans less than 1.42 units in either direction along the sweep normal.

To vary the height interactively, replace the fixed offset with `input(1)`. The gallery uses a [ray query](raycast.md) against the intact district and the current laser cut. For a visible tower hit at `[x, y, z]`, set both meshes’ `controls.y` to `(y + sx*x + sz*z) / Math.hypot(sx, 1, sz)`. The hit moves the hinge, heat and debris together without changing the slope or recompiling the meshes.

Once the cut is complete, hold the sweep distance fixed. Move the upper mesh with its Three.js quaternion and position. The scene recenters its local coordinates before creating the mesh to keep the proxy small. It restores the same offset for the window shader, so the facade pattern still lines up at the start. Keep the camera outside both proxies for the entire shot.

## Reproduce the motion

The fall is scripted. The hinge, gravity and water drag are authored for this tower. [The effects](../tools/three/faultline-fx.js) sample the moving rim at emission time and inherit its velocity. Sparks, falling debris and spray use seeded starting conditions and absolute-time trajectories. Seeking directly to the impact produces the same shot as playing from the beginning.

The background skyline rotates with manual orbit to keep the camera clear of the distant buildings. The eclipse is a screen-space backdrop.

The water plane depth-tests against the actual implicit hits. Its reflection samples a copy of the visible scene, so objects outside the frame can disappear from the reflection. A second frame copy supplies the glow. Both passes scale with pixel count.

To inspect the moving cut, separation and splash, capture individual frames from the project root.

```sh
node tools/three/record.js faultline 640 24 6 1.4 3.75 4.74 5.31
```

After `npm run showcase`, run `node tools/three/faultline-test.js` for the Chromium selection, cancellation and replay checks.
