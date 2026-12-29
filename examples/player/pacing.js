import {createFramePacer} from '../../dist/realtime.js'

// One instance per playback and quality window. Older completion promises
// may settle later, but they can only feed the controller they came from.
export function playbackPacing(setting, initialWidth = 640, playing = true) {
  const pacer = setting.startsWith('auto')
    ? createFramePacer({fps:setting === 'auto30' ? 30 : 60, initialWidth})
    : undefined
  let start, frames = 0
  return {
    // A paused full-size refinement may occupy the queue for many ticks.
    // Preserve the live width for resume even if the preview was expensive.
    get width() { return playing ? pacer?.width ?? initialWidth : initialWidth },
    next(now, maxWidth, moving, dirty, busy = false) {
      if (!pacer) return busy ? undefined : Number(setting)
      const width = pacer.next(now, maxWidth, {force:dirty, busy})
      if (width !== undefined) return Math.round((moving ? width : maxWidth) / 16) * 16
    },
    completed(ms) { pacer?.completed(ms) },
    // Only count submitted frames in the live cadence readout.
    sample(now) {
      if (start === undefined) { start = now; return }
      frames++
      if (now - start < 650) return
      const ms = (now - start) / frames
      frames = 0
      start = now
      return ms
    }
  }
}
