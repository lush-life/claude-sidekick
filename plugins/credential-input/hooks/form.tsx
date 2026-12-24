import type { ElementTable } from 'claude-code'

import type { Messages } from './i18n'

/** What the panel shows; the value itself is never here, only its mask. */
export type FormView = {
  nameLine: string
  destinationLines: string[]
  purpose: string
  warnings: string[]
  shown: string
  summary: string
  /** Lines the person must see while the pane is shown (toasts wait until it closes). */
  notices: string[]
  /** The keys line under the field. */
  footer: string
}

/** The credential panel: what is asked, where it goes, and the masked field. */
export function renderForm(
  els: ElementTable,
  view: FormView,
  t: Messages,
  onInput: (value: string) => void,
  onSubmit: () => void,
  onCancel?: () => void,
) {
  const { Box, Text, Input, Button } = els

  return (
    <Box flexDirection="column">
      <Text bold>{t.title}</Text>
      <Text>{view.nameLine}</Text>
      {view.destinationLines.map(line => (
        <Text dimColor>{line}</Text>
      ))}
      <Text>{t.purpose(view.purpose)}</Text>
      {view.warnings.map(warning => (
        <Text color="warning">{warning}</Text>
      ))}
      <Input
        key="value"
        label={t.valueLabel}
        placeholder={t.valuePlaceholder}
        autoFocus
        value={view.shown}
        onInput={value => onInput(value)}
        onSubmit={() => onSubmit()}
      />
      {view.summary !== '' && <Text dimColor>{view.summary}</Text>}
      {view.notices.map(notice => (
        <Text color="warning">{notice}</Text>
      ))}
      <Text dimColor>{view.footer}</Text>
      {onCancel !== undefined && <Button key="cancel" label={t.cancel} onPress={() => onCancel()} />}
    </Box>
  )
}
