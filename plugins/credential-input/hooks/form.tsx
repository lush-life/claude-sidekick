import type { ElementTable } from 'claude-code'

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
  onInput: (value: string) => void,
  onSubmit: () => void,
  onCancel?: () => void,
) {
  const { Box, Text, Input, Button } = els

  return (
    <Box flexDirection="column">
      <Text bold>Claude 需要一個 credential</Text>
      <Text>{view.nameLine}</Text>
      {view.destinationLines.map(line => (
        <Text dimColor>{line}</Text>
      ))}
      <Text>用途：{view.purpose}</Text>
      {view.warnings.map(warning => (
        <Text color="warning">{warning}</Text>
      ))}
      <Input
        key="value"
        label="值"
        placeholder="貼上後按 Enter"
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
      {onCancel !== undefined && <Button key="cancel" label="取消" onPress={() => onCancel()} />}
    </Box>
  )
}
