// Who may see the dashboards: a viewer holding the deployment's one viewer role
// (DASHBOARD_VIEWER_ROLES, e.g. "oan-dashboards:Dashboard Viewer"). The services are read
// with the dashboards' service account, never with the viewer's token, so this role is the
// only check. The token's signature is verified against the staff realm before its roles
// are trusted. Unset, nobody is let in.
import { viewerHasRole } from './system-login'

export type Access = 'allowed' | 'denied'

export async function viewerAccess(token: string): Promise<Access> {
  const allowed = (process.env.DASHBOARD_VIEWER_ROLES ?? '').split(',').map(role => role.trim()).filter(Boolean)
  return (await viewerHasRole(token, allowed)) ? 'allowed' : 'denied'
}
