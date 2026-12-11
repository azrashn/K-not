import { beforeEach, describe, expect, test } from 'vitest'
import { canonicalHash, parseHash, pathFor, rememberCourse } from '../../src/app/store'

const course = (tab) => ({ section: 'courses', view: 'course', courseId: 'c1', tab })

beforeEach(() => localStorage.clear())

describe('ders kabuğu rotaları', () => {
  test('bare course address opens the Çalış tab', () => {
    expect(parseHash('#/dersler/c1')).toEqual(course('calis'))
  })
  test.each(['calis', 'materyaller', 'alistirma', 'sinav', 'kontrol', 'ilerleme'])('tab %s is its own sub-route', (tab) => {
    expect(parseHash(`#/dersler/c1/${tab}`)).toEqual(course(tab))
    expect(canonicalHash(`#/dersler/c1/${tab}`)).toBeNull()
  })
  test('the short-lived /test/<section> addresses go to the section\'s own tab', () => {
    expect(canonicalHash('#/dersler/c1/test/sinav')).toBe('#/dersler/c1/sinav')
    expect(canonicalHash('#/dersler/c1/test/kontrol')).toBe('#/dersler/c1/kontrol')
    expect(canonicalHash('#/dersler/c1/test/alistirma')).toBe('#/dersler/c1/alistirma')
    expect(canonicalHash('#/dersler/c1/test')).toBe('#/dersler/c1/alistirma')
  })
  test('the course list and videos keep their addresses', () => {
    expect(parseHash('#/dersler')).toEqual({ section: 'courses', view: 'list' })
    expect(parseHash('#/dersler/c1/videolar')).toEqual({ section: 'courses', view: 'videos', courseId: 'c1' })
  })
})

describe('eski rotalar yönlenir', () => {
  test.each([
    ['#/dersler/c1/ogrenme', '#/dersler/c1/calis'],
    ['#/dersler/c1/calisma', '#/dersler/c1/calis'],
    ['#/dersler/c1/quiz', '#/dersler/c1/alistirma'],
    ['#/dersler/c1/sinavlar', '#/dersler/c1/sinav'],
    ['#/analitik', '#/sonuclar'],
    ['#/analiz', '#/sonuclar'],
  ])('%s → %s', (old, next) => {
    expect(canonicalHash(old)).toBe(next)
    expect(parseHash(old)).toEqual(parseHash(next))
  })

  test('general #/quiz and #/sinav go to the last studied course, else to Dersler', () => {
    expect(canonicalHash('#/quiz')).toBe('#/dersler')
    expect(canonicalHash('#/sinav')).toBe('#/dersler')
    expect(parseHash('#/quiz')).toEqual({ section: 'courses', view: 'list' })
    rememberCourse('c9')
    expect(canonicalHash('#/quiz')).toBe('#/dersler/c9/alistirma')
    expect(canonicalHash('#/sinav')).toBe('#/dersler/c9/sinav')
    expect(parseHash('#/sinav')).toEqual({ section: 'courses', view: 'course', courseId: 'c9', tab: 'sinav' })
  })

  test('results page and unknown addresses', () => {
    expect(parseHash('#/sonuclar')).toEqual({ section: 'results', view: 'analytics' })
    expect(parseHash('#/analitik')).toEqual({ section: 'results', view: 'analytics' })
    expect(parseHash('#/')).toEqual({ section: 'home', view: 'home' })
    expect(parseHash('#/yok')).toEqual({ section: 'home', view: 'notfound' })
    expect(pathFor('home')).toBe('/')
    expect(pathFor('courses')).toBe('/dersler')
  })
})
