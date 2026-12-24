import { expect, test } from 'claude-code/testing'

import { MESSAGES, pickLang } from '../hooks/i18n'

const NONE = { option: undefined, setting: undefined, locale: undefined }

test('the plugin option wins over the language setting and the locale', () => {
  expect(pickLang({ option: 'en', setting: '繁體中文', locale: 'zh_TW.UTF-8' })).toBe('en')
  expect(pickLang({ option: 'zh-TW', setting: 'english', locale: 'en_US.UTF-8' })).toBe('zh-TW')
})

test('auto follows the language setting, then the locale, then English', () => {
  expect(pickLang({ option: 'auto', setting: '繁體中文', locale: 'en_US.UTF-8' })).toBe('zh-TW')
  expect(pickLang({ option: 'auto', setting: undefined, locale: 'zh_TW.UTF-8' })).toBe('zh-TW')
  expect(pickLang({ option: 'auto', setting: '  ', locale: 'zh_TW.UTF-8' })).toBe('zh-TW')
  expect(pickLang(NONE)).toBe('en')
})

test('a language setting without a translation means English, whatever the locale', () => {
  expect(pickLang({ ...NONE, setting: 'japanese', locale: 'zh_TW.UTF-8' })).toBe('en')
})

test('reads Chinese however it is spelled', () => {
  for (const setting of ['zh', 'zh-TW', 'zh_Hant', 'zh-CN', 'Traditional Chinese', 'chinese', '中文', '正體中文', '简体中文', '繁體', '繁中', '正體', '簡體', 'Mandarin', 'Cantonese', '粵語', '普通话', '普通話', 'zh tw']) {
    expect(`${setting}: ${pickLang({ ...NONE, setting })}`).toBe(`${setting}: zh-TW`)
  }
  for (const setting of ['en', 'english', 'C', 'zhuang', 42, null]) {
    expect(`${setting}: ${pickLang({ ...NONE, setting })}`).toBe(`${setting}: en`)
  }
})

test('every language has every text, and English has no Chinese in it', () => {
  const shape = (messages: object) => Object.entries(messages).map(([key, value]) => `${key}: ${typeof value}`)
  expect(shape(MESSAGES['zh-TW'])).toEqual(shape(MESSAGES.en))
  const english = Object.values(MESSAGES.en).map(value =>
    typeof value === 'function' ? (value as (...args: unknown[]) => string)('1', '2') : value,
  )
  expect(english.filter(text => /\p{sc=Han}|[：「」，]/u.test(text))).toEqual([])
})
