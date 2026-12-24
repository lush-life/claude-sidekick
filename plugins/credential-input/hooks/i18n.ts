/** The languages the panel has texts for; `en` is the fallback. */
export type Lang = 'en' | 'zh-TW'

/** Every text the person sees. What the model reads stays in English and is not here. */
export type Messages = {
  title: string
  purpose: (purpose: string) => string
  valueLabel: string
  valuePlaceholder: string
  footerPane: string
  footerBand: string
  cancel: string
  nothingPending: string
  focusHint: string
  bandHint: string
  emptySubmit: string
  multilineSubmit: string
  editRefused: string
  lineBreakRefused: string
  received: (length: number) => string
  receivedTail: (length: number, tail: string) => string
  receivedPem: (label: string) => string
  overwrite: string
  notIgnored: string
  ignoreUnknown: string
  repoCommand: (id: string) => string
  repoCommandWarning: (command: string) => string
}

const en: Messages = {
  title: 'Claude needs a credential',
  purpose: purpose => `Purpose: ${purpose}`,
  valueLabel: 'Value',
  valuePlaceholder: 'Paste, then press Enter',
  footerPane: 'Enter to save · Esc to cancel',
  footerBand: 'Enter to save',
  cancel: 'Cancel',
  nothingPending: 'No credential is being requested',
  focusHint: 'Press ctrl+x tab to move here and type',
  bandHint: 'A credential is waiting for you: press ctrl+x tab to move above the prompt',
  emptySubmit: 'Nothing pasted yet',
  multilineSubmit: 'A value that spans several lines cannot be stored: paste a single-line value or a whole PEM block',
  editRefused: 'Cannot tell where that edit was made; paste the value again',
  lineBreakRefused: 'The paste has a line break and is not a whole PEM block, so it cannot be stored; paste again',
  received: length => `Received ${length} ${length === 1 ? 'character' : 'characters'}`,
  receivedTail: (length, tail) => `Received ${length} characters, ending in …${tail}`,
  receivedPem: label => `Received a PEM block (${label}); its line breaks are stored as \\n`,
  overwrite: '⚠ Already exists and will be overwritten',
  notIgnored: '⚠ This file is not git-ignored',
  ignoreUnknown: '⚠ Cannot tell whether this file is git-ignored',
  repoCommand: id => `repository command "${id}"`,
  repoCommandWarning: command => `⚠ The value goes to a command this repository defines: ${command}`,
}

const zhTW: Messages = {
  title: 'Claude 需要一個 credential',
  purpose: purpose => `用途：${purpose}`,
  valueLabel: '值',
  valuePlaceholder: '貼上後按 Enter',
  footerPane: 'Enter 儲存 · Esc 取消',
  footerBand: 'Enter 儲存',
  cancel: '取消',
  nothingPending: '沒有待輸入的 credential',
  focusHint: '按 ctrl+x tab 移到這裡輸入',
  bandHint: '有一個 credential 等你輸入：按 ctrl+x tab 移到輸入框上方',
  emptySubmit: '還沒有貼上值',
  multilineSubmit: '有換行的值不能存：請貼上單行的值或完整的 PEM',
  editRefused: '無法判斷修改位置，請重新貼上',
  lineBreakRefused: '貼上的內容有換行，又不是完整的 PEM，不能存；請重新貼上',
  received: length => `已收到 ${length} 字元`,
  receivedTail: (length, tail) => `已收到 ${length} 字元，結尾 …${tail}`,
  receivedPem: label => `已收到 PEM（${label}），換行會存成 \\n`,
  overwrite: '⚠ 已存在，將覆寫',
  notIgnored: '⚠ 這個檔案沒被 .gitignore 排除',
  ignoreUnknown: '⚠ 無法確認這個檔案是否被 .gitignore 排除',
  repoCommand: id => `repo 指令「${id}」`,
  repoCommandWarning: command => `⚠ 值會交給這個 repo 自己定義的指令：${command}`,
}

export const MESSAGES: Record<Lang, Messages> = { en, 'zh-TW': zhTW }

/** What says which language the person reads, strongest first. */
export type LangSources = {
  /** The plugin's own `language` option; `auto` leaves it to the others. */
  option: unknown
  /** Claude Code's `language` setting: free text, such as `繁體中文` or `japanese`. */
  setting: unknown
  /** The POSIX locale, such as `zh_TW.UTF-8`. */
  locale: string | undefined
}

/** Any Chinese reads as zh-TW, the only Chinese there are texts for. */
const CHINESE = /^zh([-_.@\s]|$)|chinese|mandarin|cantonese|中文|繁體|繁体|繁中|正體|簡體|简体|漢語|汉语|華語|华语|國語|国语|普通話|普通话|粵語|粤语/i

export function pickLang({ option, setting, locale }: LangSources): Lang {
  if (option === 'en' || option === 'zh-TW') {
    return option
  }
  const wanted = typeof setting === 'string' && setting.trim() !== '' ? setting : (locale ?? '')

  return CHINESE.test(wanted.trim()) ? 'zh-TW' : 'en'
}
