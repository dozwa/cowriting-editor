import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Confirmed } from './parts'

afterEach(() => vi.useRealTimers())

test('a short confirmation is said to a screen reader and goes by itself, unless it has something to read', () => {
  vi.useFakeTimers()
  const gone = vi.fn()
  render(
    <>
      <Confirmed onGone={gone}>Copied.</Confirmed>
      <Confirmed stays onGone={gone}>Saved to /work/report.txt.</Confirmed>
    </>,
  )
  expect(screen.getAllByRole('status').map(said => said.textContent)).toEqual(['Copied.', 'Saved to /work/report.txt.'])
  act(() => void vi.advanceTimersByTime(3000))
  expect(gone).not.toHaveBeenCalled()
  act(() => void vi.advanceTimersByTime(1500))
  // the one that stays never asks to be taken away
  expect(gone).toHaveBeenCalledTimes(1)
})
