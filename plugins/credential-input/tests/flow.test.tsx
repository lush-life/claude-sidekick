import { expect, mock, test, type TestBody } from 'claude-code/testing'

import { MESSAGES } from '../hooks/i18n'
import { cancelsOnClose } from '../hooks/lifecycle'
import { BUSY, CANCELLED, CANNOT_DISPLAY, TOOL_ID } from '../hooks/policy'

const PANE = {
  plugin: 'credential-input',
  component: 'Pane',
  requestId: 'credential-input',
  props: {
    title: 'Credential',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

type Recorded = {
  opened: unknown[]
  closed: { id: string; origin?: { kind: string } }[]
  toasts: string[]
  runs: { argv: readonly string[]; stdin?: string }[]
  /** The held child's life: 'open', 'read' (waiting), 'close'. */
  hold: string[]
  waitOpened: Promise<void>
  waitClosed: Promise<void>
}

type TestEngine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

function ran(stdout = '', exitCode = 0) {
  return {
    value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }
}

/** Stands in for the engine: a git repo at /p with no .env yet. */
function engine(on: On, options: { surfaces?: string[]; isPlaced?: boolean; infoFails?: boolean; language?: string; settingsFail?: boolean; env?: Record<string, string> } = {}): Recorded {
  let markOpened!: () => void
  let markClosed!: () => void
  const recorded: Recorded = {
    opened: [],
    closed: [],
    toasts: [],
    runs: [],
    hold: [],
    waitOpened: new Promise<void>(resolve => {
      markOpened = resolve
    }),
    waitClosed: new Promise<void>(resolve => {
      markClosed = resolve
    }),
  }
  on('tool.register', () => ({ value: { tool: TOOL_ID } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: (options.surfaces ?? ['terminal']) as never }))
  on('session.info', () =>
    options.infoFails ? { deny: 'info unavailable' } : { value: { transcriptPath: '', platform: 'macos' } as never },
  )
  on('settings.read', () => {
    if (options.settingsFail) throw new Error('settings unavailable')
    return { value: options.language === undefined ? {} : { language: options.language } }
  })
  mock.env(on, options.env ?? {})
  on('session.redact', (_, e) => ({ value: e.text }))
  on('ui.open', (_, e) => {
    recorded.opened.push(e)
    markOpened()
    return {
      value: options.isPlaced === false ? { isPlaced: false as const, reason: 'narrow' } : { isPlaced: true as const },
    }
  })
  on('ui.close', (_, e) => {
    recorded.closed.push(e as Recorded['closed'][number])
    markClosed()
    return { value: undefined }
  })
  on('ui.focus', () => ({}))
  on('ui.toast', (_, e) => {
    recorded.toasts.push(e.text)
    return { value: undefined }
  })
  on('fs.stat', (_, e) => {
    if (e.path === '/p') {
      return { value: { kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false, realPath: '/p' } }
    }
    return { deny: `stat ${e.path} failed: ENOENT` }
  })
  on('fs.read', (_, e) => ({ deny: `read ${e.path} failed: ENOENT` }))
  let release!: () => void
  const closed = new Promise<void>(resolve => {
    release = resolve
  })
  on('process.open', (_, e) => {
    recorded.hold.push(`open ${e.argv.join(' ')}`)
    return { value: { token: 'held-1' } as never }
  })
  on('process.read', async () => {
    recorded.hold.push('read')
    await closed
    return { deny: 'closed' }
  })
  on('process.close', () => {
    recorded.hold.push('close')
    release()
    return { value: undefined }
  })
  on('process.run', (_, e) => {
    recorded.runs.push({ argv: e.argv, stdin: e.init?.stdin })
    if (e.argv[0] === 'git' && e.argv[1] === 'rev-parse') return ran('/p\n')
    return ran()
  })
  return recorded
}

async function start($: TestEngine) {
  await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })
}

/** What the model reads: a registered tool's answer must be one plain string. */
function textOf(result: unknown): string {
  const answer = (result as { result?: unknown }).result
  expect(typeof answer).toBe('string')
  return answer as string
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`stores the pasted value (${surface})`, async ($, on) => {
    const recorded = engine(on)
    await start($)
    const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
    await recorded.waitOpened

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'value', text: 'sk-test-123456789', kind: 'change' })
    expect((await ui.find({ key: 'value' }))?.props.value).toBe('*'.repeat(17))
    expect(await ui.find({ type: 'Text', text: /Received 17 characters, ending in …6789/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\/p\/\.env/ })).toBeDefined()
    await ui.input({ key: 'value', text: '*'.repeat(17) })
    const result = await call
    await ui.unmount()

    expect(textOf(result)).toContain('Stored API_KEY in /p/.env.')
    expect(JSON.stringify(result)).not.toContain('sk-test')
    const write = recorded.runs.find(one => one.argv[0] === '/bin/sh')
    expect(write?.stdin).toBe('API_KEY=sk-test-123456789\n')
    expect(recorded.runs.some(one => one.argv.join(' ').includes('sk-test'))).toBe(false)
  })
}

test("a close by the person or the engine cancels; the plugin's own close does not", async () => {
  expect(cancelsOnClose('person')).toBe(true)
  expect(cancelsOnClose('unload')).toBe(true)
  expect(cancelsOnClose('plugin')).toBe(false)
})

test('no surface: nothing opens', async ($, on) => {
  const recorded = engine(on, { surfaces: [] })
  await start($)
  const result = await $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  expect(textOf(result)).toContain(CANNOT_DISPLAY)
  expect(recorded.opened).toEqual([])
})

const BAND = {
  plugin: 'credential-input',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isFocused: true,
    isWorking: true,
    maxRows: 20,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 19 },
    view: {},
  },
} as const

test('pane not placed: the band above the prompt takes the value', async ($, on) => {
  const recorded = engine(on, { isPlaced: false })
  await start($)
  const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitClosed
  expect(recorded.closed.map(one => one.id)).toEqual(['credential-input'])

  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await band.find({ type: 'Text', text: /API_KEY/ })).toBeDefined()
  await band.input({ key: 'value', text: 'sk-band-12345', kind: 'change' })
  expect((await band.find({ key: 'value' }))?.props.value).toBe('*'.repeat(13))
  await band.input({ key: 'value', text: '*'.repeat(13) })
  const result = await call
  await band.unmount()
  expect(textOf(result)).toContain('Stored API_KEY in /p/.env.')
  expect(recorded.toasts).toContain(MESSAGES.en.bandHint)
  expect(recorded.runs.find(one => one.argv[0] === '/bin/sh')?.stdin).toBe('API_KEY=sk-band-12345\n')
})

test('the band has a cancel button', async ($, on) => {
  const recorded = engine(on, { isPlaced: false })
  await start($)
  const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitClosed

  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await band.press({ key: 'cancel' })
  expect(textOf(await call)).toBe(CANCELLED)
  await band.unmount()
  expect(recorded.runs.some(one => one.argv[0] === '/bin/sh')).toBe(false)
})

test('the band shows nothing while no request waits', async ($, on) => {
  engine(on)
  await start($)
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await band.find({ type: 'Text', text: /credential/ })).toBeUndefined()
  await band.unmount()
})

test('busy: a second request is refused while one waits', async ($, on) => {
  const recorded = engine(on)
  await start($)
  const first = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitOpened

  const second = await $.tool.call({ tool: TOOL_ID, name: 'OTHER', store: 'env', purpose: 'test' } as never)
  expect(second.deny).toBe(BUSY)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'value', text: 'sk-first-1', kind: 'change' })
  await ui.input({ key: 'value', text: '*'.repeat(10) })
  await ui.unmount()
  expect(textOf(await first)).toContain('Stored API_KEY')
})

test('busy: a request made while the first is still being checked is refused', async ($, on) => {
  const recorded = engine(on)
  await start($)
  const first = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  const second = $.tool.call({ tool: TOOL_ID, name: 'OTHER', store: 'env', purpose: 'test' } as never)
  await recorded.waitOpened

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'value', text: 'sk-first-1', kind: 'change' })
  await ui.input({ key: 'value', text: '*'.repeat(10) })
  await ui.unmount()
  const early = await Promise.race([second, first])
  expect(early.deny).toBe(BUSY)
  expect(textOf(await first)).toContain('Stored API_KEY')
})

test('while it waits for the person, a call stays in flight so the hook is not timed out', async ($, on) => {
  const recorded = engine(on)
  await start($)
  const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitOpened

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'value', text: 'sk-test-1', kind: 'change' })
  expect(recorded.hold).toEqual(['open cat', 'read'])
  await ui.input({ key: 'value', text: '*'.repeat(9) })
  await call
  await ui.unmount()
  expect(recorded.hold).toEqual(['open cat', 'read', 'close'])
})

test('the pane closes once the request is answered', async ($, on) => {
  const recorded = engine(on)
  await start($)
  const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitOpened

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'value', text: 'sk-test-1', kind: 'change' })
  await ui.input({ key: 'value', text: '*'.repeat(9) })
  await call
  await ui.unmount()
  expect(recorded.closed.map(one => one.id)).toEqual(['credential-input'])
})

test('Enter on a refused multi-line paste clears the stars and says why', async ($, on) => {
  const recorded = engine(on)
  await start($)
  const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitOpened

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'value', text: 'one\ntwo', kind: 'change' })
  expect((await ui.find({ key: 'value' }))?.props.value).toBe('******')
  await ui.input({ key: 'value', text: '******' })
  expect((await ui.find({ key: 'value' }))?.props.value).toBe('')
  expect(await ui.find({ type: 'Text', text: /spans several lines/ })).toBeDefined()
  expect(recorded.runs.some(one => one.argv[0] === '/bin/sh')).toBe(false)

  await ui.input({ key: 'value', text: 'sk-single-1', kind: 'change' })
  await ui.input({ key: 'value', text: '*'.repeat(11) })
  await ui.unmount()
  expect(textOf(await call)).toContain('Stored API_KEY')
})

test('an unfocused pane says how to reach it, inside the pane', async ($, on) => {
  const recorded = engine(on)
  await start($)
  const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitOpened

  const away = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, isFocused: false } })
  expect(await away.find({ type: 'Text', text: /ctrl\+x tab/ })).toBeDefined()
  await away.unmount()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /ctrl\+x tab/ })).toBeUndefined()
  expect(recorded.toasts).toEqual([])

  await ui.input({ key: 'value', text: 'sk-test-1', kind: 'change' })
  await ui.input({ key: 'value', text: '*'.repeat(9) })
  await call
  await ui.unmount()
})

test('invalid input is refused before anything opens', async ($, on) => {
  const recorded = engine(on)
  await start($)
  const result = await $.tool.call({ tool: TOOL_ID, name: 'bad-key', store: 'env', purpose: 'test' } as never)
  expect(result.deny).toContain('A-Z')
  expect(recorded.opened).toEqual([])
})

test('an empty submit keeps the pane open and says so inside it', async ($, on) => {
  const recorded = engine(on)
  await start($)
  const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitOpened

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'value', text: '' })
  expect(await ui.find({ type: 'Text', text: /Nothing pasted yet/ })).toBeDefined()
  expect(recorded.toasts).toEqual([])
  expect(recorded.closed).toEqual([])

  await ui.input({ key: 'value', text: 'sk-later-1', kind: 'change' })
  expect(await ui.find({ type: 'Text', text: /Nothing pasted yet/ })).toBeUndefined()
  await ui.input({ key: 'value', text: '*'.repeat(10) })
  await ui.unmount()
  expect(textOf(await call)).toContain('Stored API_KEY')
})

test('an unexpected failure is refused, not left hanging', async ($, on) => {
  const recorded = engine(on, { infoFails: true })
  await start($)
  const result = await $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  expect(result.deny).toContain('credential-input')
  expect(recorded.opened).toEqual([])
})

/** The panel's title, for a request made in the engine `on` stands for. */
async function titleIn($: TestEngine, recorded: Recorded): Promise<string> {
  await start($)
  const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitOpened
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const isChinese = (await ui.find({ type: 'Text', text: MESSAGES['zh-TW'].title })) !== undefined
  const isEnglish = (await ui.find({ type: 'Text', text: MESSAGES.en.title })) !== undefined
  await ui.input({ key: 'value', text: 'sk-test-1', kind: 'change' })
  await ui.input({ key: 'value', text: '*'.repeat(9) })
  await call
  await ui.unmount()
  return `${isChinese ? 'zh-TW' : ''}${isEnglish ? 'en' : ''}`
}

test('the panel is English by default', async ($, on) => {
  expect(await titleIn($, engine(on))).toBe('en')
})

test('the panel follows the language setting', async ($, on) => {
  expect(await titleIn($, engine(on, { language: '繁體中文', env: { LANG: 'en_US.UTF-8' } }))).toBe('zh-TW')
})

test('the panel follows the locale', async ($, on) => {
  expect(await titleIn($, engine(on, { env: { LANG: 'zh_TW.UTF-8' } }))).toBe('zh-TW')
})

test('the plugin option decides the language', { options: { language: 'zh-TW' } }, async ($, on) => {
  expect(await titleIn($, engine(on, { language: 'english', env: { LANG: 'en_US.UTF-8' } }))).toBe('zh-TW')
})

test('LC_ALL wins over LC_MESSAGES, and both over LANG', async ($, on) => {
  expect(await titleIn($, engine(on, { env: { LC_ALL: 'zh_TW.UTF-8', LC_MESSAGES: 'en_US.UTF-8', LANG: 'en_US.UTF-8' } }))).toBe('zh-TW')
})

test('LC_MESSAGES wins over LANG, and an empty LC_ALL counts as unset', async ($, on) => {
  expect(await titleIn($, engine(on, { env: { LC_ALL: '', LC_MESSAGES: 'zh_TW.UTF-8', LANG: 'en_US.UTF-8' } }))).toBe('zh-TW')
})

test('settings that cannot be read leave it to the locale', async ($, on) => {
  expect(await titleIn($, engine(on, { settingsFail: true, env: { LANG: 'zh_TW.UTF-8' } }))).toBe('zh-TW')
})

test('a PEM block pasted into the panel is stored on one line', async ($, on) => {
  const recorded = engine(on)
  await start($)
  const call = $.tool.call({ tool: TOOL_ID, name: 'APP_KEY', store: 'env', purpose: 'test' } as never)
  await recorded.waitOpened

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'value', text: '-----BEGIN PRIVATE KEY-----\nMIIEfake\n-----END PRIVATE KEY-----\n', kind: 'change' })
  expect(await ui.find({ type: 'Text', text: /PEM block \(PRIVATE KEY\)/ })).toBeDefined()
  await ui.input({ key: 'value', text: '*'.repeat(64) })
  const result = await call
  await ui.unmount()

  expect(textOf(result)).toContain('PEM block stored on one line')
  expect(textOf(result)).not.toContain('MIIE')
  expect(recorded.runs.find(one => one.argv[0] === '/bin/sh')?.stdin).toBe(
    "APP_KEY='-----BEGIN PRIVATE KEY-----\\nMIIEfake\\n-----END PRIVATE KEY-----\\n'\n",
  )
})

for (const [what, fields, stored] of [
  ['typing into an empty field', ['s', 'sk', 'sk-'], 'sk-'],
  ['typing after a long value', [`${'*'.repeat(64)}a`, `${'*'.repeat(64)}ab`, `${'*'.repeat(64)}abc`], `${'x'.repeat(100)}abc`],
  ['typing, then deleting', [`${'*'.repeat(64)}a`, '*'.repeat(64), '*'.repeat(63)], 'x'.repeat(99)],
] as const) {
  test(`edits that come before a redraw are placed against what is drawn: ${what}`, async ($, on) => {
    const recorded = engine(on)
    await start($)
    const call = $.tool.call({ tool: TOOL_ID, name: 'API_KEY', store: 'env', purpose: 'test' } as never)
    await recorded.waitOpened

    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    if (fields[0].startsWith('*')) {
      await ui.input({ key: 'value', text: 'x'.repeat(100), kind: 'change' })
    }
    await Promise.all(fields.map(text => ui.input({ key: 'value', text, kind: 'change' })))
    await ui.input({ key: 'value', text: '*' })
    await ui.unmount()

    expect(textOf(await call)).toContain('Stored API_KEY')
    expect(recorded.runs.find(one => one.argv[0] === '/bin/sh')?.stdin).toBe(`API_KEY=${stored}\n`)
  })
}
