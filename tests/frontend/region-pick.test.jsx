import { createRef } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import VideoRegionPicker from '../../src/components/VideoRegionPicker'
import { framePoint } from '../../src/lib/region'

test('the point is measured inside the frame, not on the black side bars', () => {
  const box = { left: 0, top: 0, width: 400, height: 100 }
  expect(framePoint(100, 50, box, 200, 100)).toEqual({ x: 0, y: 0.5 })
  expect(framePoint(300, 100, box, 200, 100)).toEqual({ x: 1, y: 1 })
})

test('picking pauses the video, and a drawn rectangle is reported as fractions', () => {
  const player = createRef()
  player.current = Object.assign(document.createElement('video'), { pause: vi.fn() })
  const onRegion = vi.fn()
  const done = vi.fn()
  render(<VideoRegionPicker player={player} picking onPickDone={done} region={undefined} onRegion={onRegion}><span /></VideoRegionPicker>)
  expect(player.current.pause).toHaveBeenCalled()
  expect(done).toHaveBeenCalled()
  const layer = screen.getByTestId('video-region-layer')
  layer.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 })
  // jsdom'da PointerEvent yok: koordinat taşıyan fare olayı aynı adla gönderilir.
  const send = (type, clientX, clientY) => fireEvent(layer, new MouseEvent(type, { bubbles: true, clientX, clientY }))
  send('pointerdown', 20, 10)
  send('pointermove', 100, 60)
  send('pointerup', 120, 60)
  expect(onRegion).toHaveBeenCalledWith({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 })
})
