import type { Io, IoRunInit, IoRunResult, IoStat } from '../hooks/backends'

type RunHandler = (argv: readonly string[], init: IoRunInit | undefined) => Partial<IoRunResult> | undefined

export type FakeIo = Io & {
  files: Record<string, string>
  links: Set<string>
  runs: { argv: readonly string[]; init: IoRunInit | undefined }[]
}

/** An in-memory Io: `files` and `dirs` exist, `links` are symbolic links, `realPaths` say where a path lands. */
export function fakeIo(options: {
  files?: Record<string, string>
  dirs?: string[]
  links?: string[]
  realPaths?: Record<string, string>
  run?: RunHandler
}): FakeIo {
  const files = { ...(options.files ?? {}) }
  const dirs = new Set(options.dirs ?? [])
  const links = new Set(options.links ?? [])
  const realPaths = options.realPaths ?? {}
  const runs: FakeIo['runs'] = []

  const stat = async (path: string): Promise<IoStat | null> => {
    const realPath = realPaths[path] ?? path
    if (links.has(path)) {
      return { kind: 'file', isLink: true, realPath }
    }
    if (path in files) {
      return { kind: 'file', isLink: false, realPath }
    }
    if (dirs.has(path)) {
      return { kind: 'dir', isLink: false, realPath }
    }

    return null
  }

  return {
    files,
    links,
    runs,
    stat,
    read: async path => files[path] ?? null,
    run: async (argv, init) => {
      runs.push({ argv, init })
      const answer = options.run?.(argv, init) ?? {}

      return { exitCode: 0, stdout: '', stderr: '', ...answer }
    },
    redact: async text => text,
  }
}
