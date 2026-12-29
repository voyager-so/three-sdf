# Pattern tools

The [Infinite Cathedral](../examples/cathedral.js) scene uses a single sculpted pier to form both halves of a pointed arch. One longitudinal bay then generates the entire corridor. A six-second loop moves the field forward by four bays while the camera drifts sideways and upward. The visible extent ends at the scene's ray bound.

## Vaults and reflections

```js
import {box, cylinder, union, vault, mirror, lattice} from 'three-sdf'

const rib = union(
  box(.44, 8, .6).material('#35334b'),
  mirror(cylinder(.08, 8).translate(-.18, 0, .25), 'z')
    .material('#ebae49', .8)
)
const arch = vault(rib, 2, 3).translate(0, 4, 0)
const nave = lattice(arch, [0, 0, 4])
```

- `mirror(child, axis='x')` reflects the positive half-space into the negative half. Translate before the fold to separate the copies. A motif crossing the symmetry plane gets clipped to its positive part and reflected.
- `vault(profile, halfSpan, rise=halfSpan)` maps a vertical profile into a circular or pointed opening. Place the cross-section at local Y = 0 with depth along Z. Negative Y generates the jambs and the Y = 0 slice sweeps the top of the arch. Positive Y geometry is ignored. Rise equals the half-span for a semicircle. Larger values yield two circular arcs meeting at a point. Keep the profile's width small relative to the span.
- `lattice(child, spacing, counts?)` folds space on each active axis. Adjacent cells **alternate orientation** so the lookup is continuous at each boundary. A centered motif can be asymmetric and may intersect a cell edge. Use zero spacing to disable an axis. Supply positive integer counts like `[3,1,4]` for a centered finite set of cells, using one on disabled axes. Without counts the pattern repeats as far as the ray bounds allow. Displacing by two cell widths gives the same orientation. Each field query evaluates the motif once regardless of the number of cells.

The transformations operate on points before evaluating the child. They preserve conservative distance bounds without extra step reduction. Sharp creases can occur at symmetry planes. Limit the scene radius to useful viewing distances because very large coordinates lose precision relative to the cell size.

## Porous sheets and noise

```js
import {box, sphere, gyroid, fractalDisplace, wave} from 'three-sdf'

const screen = gyroid(2.85, wave(-.2, .2, 6))
  .shell(.055)
  .intersect(box(4, 6, .18))
  .material('#be8544', .73)

const basalt = fractalDisplace(sphere(1), {
  amplitude:.1, frequency:3, octaves:4, gain:.5, lacunarity:2
})
```

`gyroid(frequency, level=0)` generates a triply periodic implicit surface. Frequency is in radians per scene unit. Level shifts the threshold and may be animated. A full period measures 2π divided by frequency. Each partial derivative has magnitude at most twice the frequency. Dividing the signed field by 2√3 times the frequency bounds the gradient norm by one, making the result safe for marching. Because this is a conservative field, `.shell()` controls field-space width and the physical sheet thickness varies.

`fractalDisplace(child, options)` adds smooth value noise to the distance field, permuting coordinates between octaves. The first octave ranges from −0.5 to +0.5 before multiplication by amplitude. Frequency is in lattice cells per unit. Each octave multiplies frequency by lacunarity and amplitude by gain. Optional `phase` scrolls through the noise along local Z. Defaults are four octaves, gain 0.5, lacunarity 2 and phase zero. Each octave contributes a conservative gradient term of 1.5√3 times its absolute amplitude times its frequency. More octaves increase per-sample cost and can shorten march steps. Use small amplitudes and test silhouettes at the intended resolution.

## Infill

```js
import {sphere, gyroid, halfSpace} from 'three-sdf'

const ribs = gyroid(12).shell(.018).material('#da7022')
const part = sphere(1).material('#91b7ca').infill(ribs, .08)
const cutaway = part.intersect(halfSpace([0, 0, 1]).material('#ffeec2'))
```

`part.infill(pattern, wall)` keeps the original exterior and forms a wall **inward**. Both faces retain the part's finish. Exposed ribs use the pattern's finish. A later `.material()` overrides both. Cut after filling to see the interior.

For part field `d` and pattern field `p`, the result is `max(d, min(-d - wall, p))`. Use a positive wall thickness in local field units. Physical thickness can vary for approximate fields, and thin regions stay solid. The shader evaluates the part once and skips the pattern until halfway into the wall. To preserve inner distances it bypasses bounds within the part. Apply `.bounded()` around the filled result or the pattern instead.

## Validation

Run `npm test` to check graph composition, finite parameters, and constant motif evaluation count. After installing the optional native WebGPU tooling, `node tools/native/patterns-check.js` compiles the generated fields as compute kernels and checks signed distances at representative points, including both sides of folded cell boundaries.
