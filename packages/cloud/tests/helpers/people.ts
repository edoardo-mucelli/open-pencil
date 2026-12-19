import type { CloudActor, CloudDatabase } from '#cloud/server'
import type { Kysely } from 'kysely'

/** The three people a test's workspaces are made of; each run draws new IDs. */
export const people = {
  alice: { userId: crypto.randomUUID(), email: 'alice@example.com', name: 'Alice' },
  bob: { userId: crypto.randomUUID(), email: 'bob@example.com', name: 'Bob' },
  carol: { userId: crypto.randomUUID(), email: 'carol@example.com', name: 'Carol' }
} satisfies Record<string, CloudActor>

export type Person = keyof typeof people

/** Makes an account of each person, so what refers to them has someone to point at. */
export async function insertPeople(database: Kysely<CloudDatabase>): Promise<void> {
  await database
    .insertInto('user')
    .values(
      Object.values(people).map((person) => ({
        id: person.userId,
        name: person.name,
        email: person.email,
        emailVerified: true
      }))
    )
    .execute()
}
