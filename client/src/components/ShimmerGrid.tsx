import { useEffect, useRef } from 'react'

const MOBILE_MAX = 640 // px; narrower screens get the smaller squares
const SIZE_DESKTOP = 72 // cell pitch in px
const SIZE_MOBILE = 36
const GAP_DESKTOP = 8
const GAP_MOBILE = 4
// The stripes of the app logo, ordered so neighboring colors blend cleanly (blue > purple > pink > red > yellow).
const GLOW_SCALE = 0.25
const COLORS = [
  [45, 128, 255],
  [168, 75, 255],
  [245, 48, 155],
  [255, 45, 58],
  [240, 176, 0],
]

/** Smoothly interpolates along the color ramp; p is in [0, 1]. */
function ramp(p: number) {
  const f = Math.min(0.9999, Math.max(0, p)) * (COLORS.length - 1)
  const i = Math.floor(f)
  const k = f - i
  const [r, g, b] = COLORS[i].map((v, j) => Math.round(v + (COLORS[i + 1][j] - v) * k))
  return `rgb(${r},${g},${b})`
}

/** Deterministic pseudo-random in [0, 1) for a cell, so the pattern is stable across frames. */
function rand(x: number, y: number, salt = 0) {
  const n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453
  return n - Math.floor(n)
}

/** A full-screen background of squares; some are filled with app colors, others outlined, shimmering in waves. */
export function ShimmerGrid() {
  const ref = useRef<HTMLCanvasElement>(null)
  const glowRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const glowCanvas = glowRef.current
    const ctx = canvas?.getContext('2d')
    const glow = glowCanvas?.getContext('2d')
    if (!canvas || !glowCanvas || !ctx || !glow) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let w = 0
    let h = 0
    let raf = 0

    function resize() {
      const dpr = window.devicePixelRatio || 1
      w = window.innerWidth
      h = window.innerHeight
      canvas!.width = w * dpr
      canvas!.height = h * dpr
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      // The glow layer is blurred anyway, so it's drawn at a quarter of the size.
      glowCanvas!.width = Math.ceil(w * GLOW_SCALE)
      glowCanvas!.height = Math.ceil(h * GLOW_SCALE)
      glow!.setTransform(GLOW_SCALE, 0, 0, GLOW_SCALE, 0, 0)
    }

    function draw(ms: number) {
      const t = ms / 1000
      const dark = document.documentElement.classList.contains('dark')
      const outline = dark ? '255,255,255' : '0,0,0'
      ctx!.clearRect(0, 0, w, h)
      glow!.clearRect(0, 0, w, h)
      const small = w < MOBILE_MAX
      const SIZE = small ? SIZE_MOBILE : SIZE_DESKTOP
      const GAP = small ? GAP_MOBILE : GAP_DESKTOP
      const radius = small ? 6 : 12
      const cols = Math.ceil(w / SIZE)
      const rows = Math.ceil(h / SIZE)
      const side = SIZE - GAP
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * SIZE + GAP / 2
          const y = r * SIZE + GAP / 2
          // A slowly drifting field decides which squares are lit, so colored patches roam and morph over time.
          const field =
            (Math.sin(c * 0.22 + t * 0.35) +
              Math.sin(r * 0.27 - t * 0.3) +
              Math.sin((c + r) * 0.15 + t * 0.25) +
              Math.sin(Math.hypot(c - cols / 2, r - rows / 2) * 0.25 - t * 0.6)) /
            4
          // Per-square jitter keeps the edges of the patches ragged rather than smooth.
          const lit = Math.min(1, Math.max(0, (field + (rand(c, r) - 0.5) * 0.35 - 0.05) / 0.5))
          if (lit > 0.02) {
            // A second, much slower and broader field picks the color, with no per-square noise, so
            // each region is one hue and hues blend gradually across the grid.
            const hue = 0.5 + 0.5 * Math.sin(c * 0.05 + r * 0.035 + t * 0.12)
            const color = ramp(hue)
            const alpha = lit * (dark ? 0.6 : 0.55)
            ctx!.globalAlpha = alpha
            ctx!.fillStyle = color
            ctx!.beginPath()
            ctx!.roundRect(x, y, side, side, radius)
            ctx!.fill()
            // The same square on the glow layer; blurring that whole layer once (in CSS) is far
            // cheaper than giving every square its own shadow.
            glow!.globalAlpha = Math.min(1, alpha * 1.4)
            glow!.fillStyle = color
            glow!.beginPath()
            glow!.roundRect(x, y, side, side, radius)
            glow!.fill()
          }
          ctx!.globalAlpha = 1
          ctx!.strokeStyle = `rgba(${outline},${(0.03 + (1 - lit) * 0.06).toFixed(3)})`
          ctx!.lineWidth = 1
          ctx!.beginPath()
          ctx!.roundRect(x + 0.5, y + 0.5, side - 1, side - 1, radius)
          ctx!.stroke()
        }
      }
      ctx!.globalAlpha = 1
      glow!.globalAlpha = 1
      if (!reduced) raf = requestAnimationFrame(draw)
    }

    resize()
    raf = requestAnimationFrame(draw)
    const onResize = () => {
      resize()
      if (reduced) raf = requestAnimationFrame(draw)
    }
    window.addEventListener('resize', onResize)
    // Redraw on theme change when animation is off.
    const observer = new MutationObserver(() => reduced && (raf = requestAnimationFrame(draw)))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      observer.disconnect()
    }
  }, [])

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10 [mask-image:radial-gradient(ellipse_at_center,transparent_10%,black_85%)]"
    >
      <canvas ref={glowRef} className="absolute inset-0 size-full blur-xl" />
      <canvas ref={ref} className="absolute inset-0 size-full" />
    </div>
  )
}
