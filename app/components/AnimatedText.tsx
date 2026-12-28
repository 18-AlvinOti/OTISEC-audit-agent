import { Fragment, useEffect, useRef, useState } from 'react'

/**
 * Word-by-word reveal for page titles and section headings (styles: `.reveal-word` in app.css).
 * Plays on load, or on first scroll into view when the heading starts off screen.
 * The server renders the playing state, so the text still shows without JavaScript.
 */
export function AnimatedText({ children, startIndex = 0 }: {
  children: string
  /** Words already revealed before this text, when one heading is split into several parts. */
  startIndex?: number
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [waiting, setWaiting] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(([entry]) => {
      setWaiting(!entry.isIntersecting)
      if (entry.isIntersecting) observer.disconnect()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <span ref={ref} data-reveal={waiting ? 'waiting' : 'play'}>
      {children.trim().split(/\s+/).map((word, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span className="reveal-word" style={{ animationDelay: `${(startIndex + i) * 60}ms` }}>{word}</span>
        </Fragment>
      ))}
    </span>
  )
}
