import { describe, expect, test } from 'vitest'
import { nextResume } from '../../src/lib/resume-point'

const run = (steps, start = { played: null, resume: null }) => steps.reduce((s, [ms, event]) => nextResume(s, ms, event), start)

describe('kaldığın yer', () => {
  test('ileri sarınca sarmadan önceki yer tutulur; sarma sırasındaki örnek onu ezmez', () => {
    expect(run([[0, 'load'], [1000, 'play'], [4000, 'play'], [90000, 'play'], [90000, 'seek']]).resume).toBe(4000)
  })
  test('art arda ileri sarmada ilk nokta kalır', () => {
    expect(run([[20000, 'load'], [60000, 'seek'], [62000, 'play'], [200000, 'seek']]).resume).toBe(20000)
  })
  test('oraya dönünce ya da izleyerek geçince silinir', () => {
    expect(run([[20000, 'load'], [60000, 'seek'], [20000, 'seek']]).resume).toBeNull()
    expect(run([[20000, 'load'], [60000, 'seek'], [18000, 'seek'], [19000, 'play'], [21000, 'play']]).resume).toBeNull()
  })
  test('geri sarma ve kısa ileri sarma nokta bırakmaz', () => {
    expect(run([[50000, 'load'], [10000, 'seek'], [12000, 'seek']]).resume).toBeNull()
  })
})
