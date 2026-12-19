import type { KyselyPlugin, RootOperationNode } from 'kysely'

/** What one statement does, as far as the order of locks and writes in a transaction cares. */
export type QueryEvent =
  | { kind: 'lock'; key: string }
  | { kind: 'hold' }
  | { kind: 'write' }
  | { kind: 'read' }

const ADVISORY_LOCK = 'pg_advisory_xact_lock'
const RATE_LIMIT_TABLE = 'api_rate_limit'

function classify(node: RootOperationNode): QueryEvent {
  switch (node.kind) {
    case 'RawNode': {
      if (!node.sqlFragments.join('').includes(ADVISORY_LOCK)) return { kind: 'write' }
      const [key] = node.parameters
      return { kind: 'lock', key: key && 'value' in key ? String(key.value) : '' }
    }
    case 'SelectQueryNode':
      // `for update` and `for share` are the end modifiers of a select.
      return node.endModifiers?.length ? { kind: 'hold' } : { kind: 'read' }
    case 'InsertQueryNode':
      // Every request counts itself against its rate budget, before any service runs.
      return node.into?.table.identifier.name === RATE_LIMIT_TABLE
        ? { kind: 'read' }
        : { kind: 'write' }
    default:
      return { kind: 'write' }
  }
}

/** Records, in order, what each statement of a database does, locks a transaction takes included. */
export function createQueryRecorder() {
  const events: QueryEvent[] = []
  const plugin: KyselyPlugin = {
    transformQuery({ node }) {
      events.push(classify(node))
      return node
    },
    transformResult: async ({ result }) => result
  }
  return {
    plugin,
    events,
    clear() {
      events.length = 0
    }
  }
}
