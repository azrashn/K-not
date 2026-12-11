import { beforeEach, describe, expect, test } from 'vitest'
import { canonicalHash, parseHash, pathFor, rememberCourse } from '../../src/app/store'

const course = (tab) => ({ section: 'courses', view: 'course', courseId: 'c1', tab })

beforeEach(() => localStorage.clear())

describe('ders kabuğu rotaları', () => {
  test('bare course address opens the Çalış tab', () => {
    expect(parseHash('#/dersler/c1')).toEqual(course('calis'))
  })
  test.each(['calis', 'materyaller', 'ilerleme'])('tab %s is its own sub-route', (tab) => {
    expect(parseHash(`#/dersler/c1/${tab}`)).toEqual(course(tab))
    expect(canonicalHash(`#/dersler/c1/${tab}`)).toBeNull()
  })
  test.each(['alistirma', 'sinav', 'kontrol'])('Test et has the %s section', (sub) => {
    expect(parseHash(`#/dersler/c1/test/${sub}`)).toEqual({ ...course('test'), sub })
    expect(canonicalHash(`#/dersler/c1/test/${sub}`)).toBeNull()
  })
  test('Test et without or with an unknown section opens Alıştırma', () => {
    expect(parseHash('#/dersler/c1/test')).toEqual({ ...course('test'), sub: 'alistirma' })
    expect(parseHash('#/dersler/c1/test/yok')).toEqual({ ...course('test'), sub: 'alistirma' })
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
    ['#/dersler/c1/quiz', '#/dersler/c1/test/alistirma'],
    ['#/dersler/c1/alistirma', '#/dersler/c1/test/alistirma'],
    ['#/dersler/c1/sinav', '#/dersler/c1/test/sinav'],
    ['#/dersler/c1/sinavlar', '#/dersler/c1/test/sinav'],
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
    expect(canonicalHash('#/quiz')).toBe('#/dersler/c9/test/alistirma')
    expect(canonicalHash('#/sinav')).toBe('#/dersler/c9/test/sinav')
    expect(parseHash('#/sinav')).toEqual({ section: 'courses', view: 'course', courseId: 'c9', tab: 'test', sub: 'sinav' })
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
