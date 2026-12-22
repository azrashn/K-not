// "Kaldığın yer": ileri sarınca kaybolmaması için sarmadan önce izlenen nokta tutulur.
const JUMP_MS = 3000 // bundan kısa ileri sarma atlama sayılmaz
const STEP_MS = 5000 // oynatmada iki örnek arasındaki en büyük doğal fark

/** state: { played, resume } · event: 'load' | 'play' | 'seek' */
export function nextResume(state, ms, event) {
  const { played, resume } = state
  if (event === 'load') return { played: ms, resume }
  if (event === 'seek') {
    if (resume !== null && Math.abs(ms - resume) <= JUMP_MS) return { played: ms, resume: null }
    const jumped = played !== null && played > 1000 && ms > played + JUMP_MS
    return { played: ms, resume: resume ?? (jumped ? played : null) }
  }
  // Sarma sırasında 'seeked' olayından önce gelen örnek, izlenen yeri ezmesin.
  if (played !== null && Math.abs(ms - played) > STEP_MS) return state
  const reached = resume !== null && played !== null && played <= resume && ms >= resume
  return { played: ms, resume: reached ? null : resume }
}
