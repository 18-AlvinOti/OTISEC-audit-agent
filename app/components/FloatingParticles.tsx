import { useEffect, useRef } from 'react'
import { useDark } from './ThemeTransition'

/** Seconds for the whole field to turn once around its vertical axis. */
const ROTATION_PERIOD = 90
/** One particle per this many CSS pixels, up to MAX_PARTICLES. */
const AREA_PER_PARTICLE = 7000
const MAX_PARTICLES = 160

interface Particle {
  angle: number    // position around the vertical axis
  distance: number // from the axis, 0–1
  height: number   // 0 (top) – 1 (bottom)
  rise: number     // fraction of the height climbed per second
  sway: number     // phase of the sideways wobble
  size: number
}

const createParticle = (): Particle => ({
  angle: Math.random() * Math.PI * 2,
  distance: Math.sqrt(Math.random()),
  height: Math.random(),
  rise: 0.008 + Math.random() * 0.014,
  sway: Math.random() * Math.PI * 2,
  size: 1 + Math.random() * 1.6,
})

/**
 * Decorative pseudo-3D particles: a slowly turning field that drifts upward. Fills its nearest
 * positioned ancestor, so place it before the content and give that content `relative`.
 * Stops drawing off screen and shows a still frame under reduced motion.
 */
export function FloatingParticles({ color, className = 'inset-0 h-full' }: {
  /** Defaults to navy on the light theme and white on the dark one. */
  color?: string
  /** Position and height of the canvas. */
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dark = useDark()
  const fill = color ?? (dark ? '#FFFFFF' : '#0B1F3A')
  const fillRef = useRef(fill)
  const redrawRef = useRef<() => void>()

  useEffect(() => {
    fillRef.current = fill
    redrawRef.current?.()
  }, [fill])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const particles: Particle[] = []
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let width = 0
    let height = 0
    let time = 0
    let last = 0
    let frame = 0
    let visible = false

    const draw = () => {
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = fillRef.current
      const turn = (time / ROTATION_PERIOD) * Math.PI * 2
      for (const p of particles) {
        const x = Math.cos(p.angle + turn) * p.distance
        const z = Math.sin(p.angle + turn) * p.distance // -1 near … 1 far
        const scale = 2.2 / (2.2 + z)
        const nearness = (1 - z) / 2
        // Fade at the top and bottom so particles don't pop as they wrap around.
        const edge = Math.min(1, p.height / 0.12, (1 - p.height) / 0.12)
        ctx.globalAlpha = (0.12 + nearness * 0.43) * Math.max(0, edge)
        ctx.beginPath()
        ctx.arc(
          width / 2 + x * scale * width * 0.6 + Math.sin(time * 0.4 + p.sway) * 8,
          height / 2 + (p.height - 0.5) * scale * height,
          p.size * scale, 0, Math.PI * 2,
        )
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    const tick = (now: number) => {
      const elapsed = last ? Math.min((now - last) / 1000, 0.05) : 0
      last = now
      time += elapsed
      for (const p of particles) p.height = (p.height - p.rise * elapsed + 1) % 1
      draw()
      frame = requestAnimationFrame(tick)
    }

    const update = () => {
      cancelAnimationFrame(frame)
      last = 0
      if (visible && !reducedMotion.matches) frame = requestAnimationFrame(tick)
      else draw()
    }

    const resize = new ResizeObserver(() => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      const count = Math.min(MAX_PARTICLES, Math.round((width * height) / AREA_PER_PARTICLE))
      while (particles.length < count) particles.push(createParticle())
      particles.length = count
      draw()
    })
    const intersection = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting
      update()
    })

    redrawRef.current = draw
    resize.observe(canvas)
    intersection.observe(canvas)
    reducedMotion.addEventListener('change', update)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      intersection.disconnect()
      reducedMotion.removeEventListener('change', update)
      redrawRef.current = undefined
    }
  }, [])

  return <canvas ref={canvasRef} aria-hidden="true" className={`absolute w-full pointer-events-none ${className}`} />
}
