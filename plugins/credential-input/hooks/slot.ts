export type Outcome =
  | { kind: 'stored'; message: string }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }

const STORE_FAILED = 'credential-input: storing the value failed unexpectedly; it may not have been stored.'

/** One request, from the moment it takes the slot until it is answered. */
export type Ticket = {
  /** The answer: the first of a cancel or a finished store. */
  readonly outcome: Promise<Outcome>
  isSettled(): boolean
  /** Answers "cancelled" unless it is answered already or its value is being stored. Returns whether it cancelled. */
  cancel(): boolean
  /** Runs the store once; from then on a cancel waits for the store's own answer. */
  store(run: () => Promise<Outcome>): Promise<void>
  /** Cancels when the signal aborts (the person stopped the turn), or at once if it has. */
  cancelOn(signal: AbortSignal): void
}

export type Slot = {
  /** Takes the slot at once, before anything awaits; null while another request holds it. */
  take(): Ticket | null
  holder(): Ticket | null
  /** Frees the slot, if this ticket still holds it. */
  release(ticket: Ticket): void
}

function createTicket(): Ticket {
  let state: 'open' | 'storing' | 'settled' = 'open'
  let resolve!: (outcome: Outcome) => void
  const outcome = new Promise<Outcome>(done => {
    resolve = done
  })
  const settle = (answer: Outcome) => {
    state = 'settled'
    resolve(answer)
  }

  const cancel = () => {
    if (state !== 'open') {
      return false
    }
    settle({ kind: 'cancelled' })

    return true
  }

  return {
    outcome,
    isSettled: () => state === 'settled',
    cancel,
    cancelOn(signal) {
      if (signal.aborted) {
        cancel()
        return
      }
      signal.addEventListener('abort', () => void cancel(), { once: true })
    },
    async store(run) {
      if (state !== 'open') {
        return
      }
      state = 'storing'
      // A thrown error may quote what the store was given, so none of it is kept.
      settle(await run().catch((): Outcome => ({ kind: 'error', message: STORE_FAILED })))
    },
  }
}

export function createSlot(): Slot {
  let held: Ticket | null = null

  return {
    take() {
      if (held !== null) {
        return null
      }
      held = createTicket()

      return held
    },
    holder: () => held,
    release(ticket) {
      if (held === ticket) {
        held = null
      }
    },
  }
}
