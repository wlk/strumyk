import { describe, expect, it } from 'vitest'
import { Trackball } from '../src/player/trackball'

const FRAME = 1 / 60
/** Moves the finger evenly over the pad and returns how far the ball has rolled meanwhile. */
const swipe = (ball: Trackball, from: number, to: number, frames: number): number => {
  let rolled = 0
  for (let n = 0; n <= frames; n++) {
    ball.touch(from + (to - from) * n / frames, 0)
    rolled += ball.take(FRAME).x
  }
  return rolled
}
const glide = (ball: Trackball, seconds: number): number => {
  let rolled = 0
  for (let t = 0; t < seconds; t += FRAME) rolled += ball.take(FRAME).x
  return rolled
}

describe('a touch pad that rolls like a ball', () => {
  it('follows the finger, wherever it comes down', () => {
    const ball = new Trackball()
    ball.touch(0.8, -0.5)
    expect(ball.take(FRAME)).toEqual({ x: 0, y: 0 })
    expect(swipe(new Trackball(), -0.4, 0.4, 20)).toBeCloseTo(0.8, 1)
  })

  it('does not jump when the finger is put down somewhere else', () => {
    const ball = new Trackball()
    swipe(ball, 0, 0.01, 30)
    ball.lift()
    glide(ball, 1)
    ball.touch(-0.9, 0.9)
    expect(ball.take(FRAME)).toEqual({ x: 0, y: 0 })
  })

  it('lies still below a finger that rests, which is never quite still', () => {
    const ball = new Trackball()
    ball.touch(0.3, 0.3)
    ball.take(FRAME)
    for (let n = 0; n < 60; n++) {
      ball.touch(0.3 + (n % 2 ? 0.003 : -0.003), 0.3)
      expect(ball.take(FRAME)).toEqual({ x: 0, y: 0 })
    }
  })

  it('rolls on after a flick and comes to rest by itself', () => {
    const ball = new Trackball()
    swipe(ball, -0.5, 0.5, 8)
    ball.lift()
    const on = glide(ball, 0.5)
    expect(on).toBeGreaterThan(0.3)
    glide(ball, 3)
    expect(ball.take(FRAME)).toEqual({ x: 0, y: 0 })
  })

  it('stops at once when a finger comes down on it', () => {
    const ball = new Trackball()
    swipe(ball, -0.5, 0.5, 8)
    ball.lift()
    ball.take(FRAME)
    ball.touch(0, 0)
    expect(ball.take(FRAME)).toEqual({ x: 0, y: 0 })
    ball.lift()
    expect(glide(ball, 0.2)).toBeLessThan(0.05)
  })

  it('does not roll on when the finger stopped before it left', () => {
    const ball = new Trackball()
    swipe(ball, -0.5, 0.5, 8)
    for (let n = 0; n < 20; n++) { ball.touch(0.5, 0); ball.take(FRAME) }
    ball.lift()
    expect(glide(ball, 1)).toBeLessThan(0.02)
  })
})
