import type { CloudAPIClient } from '@open-pencil/cloud/client'

import { findCloudServer } from '../servers/store'
import { cloudAPIClient, cloudConnection } from '../sessions/connection'

/** The signed-in client of a server, or null while the app cannot reach it as someone. */
export function serverClient(serverId: string): CloudAPIClient | null {
  const server = findCloudServer(serverId)
  const discovery = server ? cloudConnection(serverId).discovery : null
  return server && discovery ? cloudAPIClient(server, discovery) : null
}
