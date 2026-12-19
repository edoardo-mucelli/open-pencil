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

/**
 * The most values any list of a statement names, such as the IDs of an `in`, leaving out the
 * list of a `not in`, which a statement cannot split into batches.
 */
function widestList(node: unknown): number {
  if (Array.isArray(node)) return widestOf(node, 0)
  if (typeof node !== 'object' || node === null) return 0
  if (
    'kind' in node &&
    node.kind === 'BinaryOperationNode' &&
    'operator' in node &&
    typeof node.operator === 'object' &&
    node.operator !== null &&
    'operator' in node.operator &&
    node.operator.operator === 'not in'
  ) {
    return 'leftOperand' in node ? widestList(node.leftOperand) : 0
  }
  const own =
    'values' in node &&
    Array.isArray(node.values) &&
    'kind' in node &&
    (node.kind === 'ValueListNode' || node.kind === 'PrimitiveValueListNode')
      ? node.values.length
      : 0
  return widestOf(Object.values(node), own)
}

/** The widest list in any of `nodes`, or `least` when none is. */
function widestOf(nodes: readonly unknown[], least: number): number {
  let widest = least
  for (const node of nodes) widest = Math.max(widest, widestList(node))
  return widest
}

/**
 * Records, in order, what each statement of a database does, locks a transaction takes included,
 * and the longest list of values any statement names.
 */
export function createQueryRecorder() {
  const events: QueryEvent[] = []
  let widest = 0
  const plugin: KyselyPlugin = {
    transformQuery({ node }) {
      events.push(classify(node))
      widest = Math.max(widest, widestList(node))
      return node
    },
    transformResult: async ({ result }) => result
  }
  return {
    plugin,
    events,
    get widest() {
      return widest
    },
    clear() {
      events.length = 0
      widest = 0
    }
  }
}
