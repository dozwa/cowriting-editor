import { expect, test } from 'vitest'
import { pagePoint } from './api'

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0'
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'

test('the point of a drop is taken as the page measures it: as reported on macOS and Linux, divided by the display\'s scale on Windows', () => {
  // a scaled display: macOS and Linux report the page's own measure, and halving it put a picture elsewhere
  expect(pagePoint({ x: 640, y: 300 }, MAC, 2)).toEqual({ x: 640, y: 300 })
  expect(pagePoint({ x: 640, y: 300 }, LINUX, 2)).toEqual({ x: 640, y: 300 })
  // Windows reports the screen's pixels
  expect(pagePoint({ x: 640, y: 300 }, WINDOWS, 1.5)).toEqual({ x: 640 / 1.5, y: 200 })
  expect(pagePoint({ x: 640, y: 300 }, WINDOWS, 1)).toEqual({ x: 640, y: 300 })
})
