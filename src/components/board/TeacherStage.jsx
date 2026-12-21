import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import Teacher from './Teacher'
import { IDLE_ACTIVITY } from '../../lib/board/activity'
import { cueFor } from '../../lib/teacher/director'
import { smoothMouth } from '../../lib/teacher/mouth'

const THINKING = { state: 'thinking', aim: null, speaking: false, mouthFromAudio: false }

// Öğretmeni tahtadan sürer: her karede tahtanın etkinliğini okur (source.current()), duruşa
// (director) çevirir; konuşurken ağız rastgele biçim değiştirir ve figüre yalnızca ve figüre yalnızca
// setState / aimAt / setMouthOpen ile iletir. thinking: cevap hazırlanıyor.
export default function TeacherStage({ source, thinking = false, className }) {
  const avatar = useRef(null)
  const reducedMotion = useReducedMotion() ?? false

  useEffect(() => {
    let raf = 0
    let last = performance.now()
    let mouth = 0
    let shape = { open: 0, wide: 0.5, until: 0 }
    let shownState = null

    const loop = (now) => {
      const dt = now - last
      last = now
      const activity = thinking ? IDLE_ACTIVITY : (source?.current?.() ?? IDLE_ACTIVITY)
      const cue = thinking ? THINKING : cueFor(activity)
      const figure = avatar.current
      if (figure) {
        if (cue.state !== shownState) {
          figure.setState(cue.state)
          shownState = cue.state
        }
        if (cue.aim) figure.aimAt(cue.aim.x, cue.aim.y)
        // Konuşurken 80–200 ms'de bir yeni ağız biçimi; arada bir kapanır.
        if (now >= shape.until) shape = { open: Math.random() < 0.2 ? 0.05 : 0.2 + Math.random() * 0.8, wide: Math.random(), until: now + 80 + Math.random() * 120 }
        mouth = smoothMouth(mouth, cue.speaking ? shape.open : 0, dt)
        figure.setMouthOpen(mouth < 0.02 ? 0 : mouth, shape.wide)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [source, thinking])

  return <Teacher ref={avatar} className={className} reducedMotion={reducedMotion} />
}
