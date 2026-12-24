import { expect, test } from 'claude-code/testing'

import { createSlot, type Outcome } from '../hooks/slot'

const STORED: Outcome = { kind: 'stored', message: 'Stored K.' }

test('take is refused while another request holds the slot', async () => {
  const slot = createSlot()
  const first = slot.take()
  expect(first).not.toBe(null)
  expect(slot.take()).toBe(null)
  expect(slot.holder()).toBe(first)
})

test('release frees the slot only for the ticket that holds it', async () => {
  const slot = createSlot()
  const first = slot.take()!
  slot.release(first)
  const second = slot.take()!
  slot.release(first)
  expect(slot.holder()).toBe(second)
  expect(slot.take()).toBe(null)
})

test('cancel answers cancelled while nothing is being stored', async () => {
  const ticket = createSlot().take()!
  expect(ticket.isSettled()).toBe(false)
  expect(ticket.cancel()).toBe(true)
  expect(ticket.isSettled()).toBe(true)
  expect(await ticket.outcome).toEqual({ kind: 'cancelled' })
})

test('a cancel while the value is being stored waits for the store answer', async () => {
  const ticket = createSlot().take()!
  let finish!: (outcome: Outcome) => void
  const storing = ticket.store(() => new Promise<Outcome>(done => (finish = done)))
  expect(ticket.cancel()).toBe(false)
  finish(STORED)
  await storing
  expect(await ticket.outcome).toEqual(STORED)
})

test('a store after a cancel does not run', async () => {
  const ticket = createSlot().take()!
  ticket.cancel()
  let ran = false
  await ticket.store(async () => {
    ran = true
    return STORED
  })
  expect(ran).toBe(false)
  expect(await ticket.outcome).toEqual({ kind: 'cancelled' })
})

test('a second store does not run', async () => {
  const ticket = createSlot().take()!
  let runs = 0
  const run = async () => {
    runs += 1
    return STORED
  }
  await Promise.all([ticket.store(run), ticket.store(run)])
  expect(runs).toBe(1)
})

test('a store that throws answers with an error that carries none of its message', async () => {
  const ticket = createSlot().take()!
  await ticket.store(async () => {
    throw new Error('stdin was sk-secret-1')
  })
  const outcome = await ticket.outcome
  expect(outcome.kind).toBe('error')
  expect(JSON.stringify(outcome)).not.toContain('sk-secret')
})

test('the call being stopped cancels the request', async () => {
  const ticket = createSlot().take()!
  const stop = new AbortController()
  ticket.cancelOn(stop.signal)
  expect(ticket.isSettled()).toBe(false)
  stop.abort()
  expect(await ticket.outcome).toEqual({ kind: 'cancelled' })
})

test('a call stopped before it was watched cancels at once', async () => {
  const ticket = createSlot().take()!
  const stop = new AbortController()
  stop.abort()
  ticket.cancelOn(stop.signal)
  expect(ticket.isSettled()).toBe(true)
})
