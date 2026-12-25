# Dashboard services

Only A2C, Grievance, DA field visits and the registries' dashboard APIs are supported. Their chart IDs, accepted
filters and gateway header options are declared in `server/dashboard-services.ts`.

Each call returns aggregate JSON rows, optionally inside a `data` envelope.
The BFF retains the chart keys the existing components expect. A2C uses its
adapter for provider/location filtering and map name-to-code translation;
Grievance uses region/category filters directly.

DA field visits come from one DA services chart, `visits`. Its adapter
(`server/da-service.ts`) asks it for the last twelve months, grouped by visit
type, month or woreda, and rolls woredas up to zones and regions for the map.
The DA charts accept only a service account, so the BFF signs in with Keycloak
client credentials (`server/system-login.ts`) and never sends the viewer's
token there. Who may open the DA dashboard is decided by the viewer's own IAM
roles, listed in `DA_DASHBOARD_VIEWER_ROLES`; the viewer's token is checked
against the keys of the staff realm in `DA_DASHBOARD_TOKEN_URL` first.

The registries are read through their own dashboard APIs, which the registry
teams deploy and which hold the database credentials. They accept only a service
account, so they are read like DA: the BFF signs in with the Keycloak client of
the registry's own dashboard (`<registry>-registry-dashboard`, role `charts:read`
on the dashboard API), and the viewer's IAM roles decide who may open each one
(by default the role that opens the registry's own dashboard). The registries'
filters (region, zone, woreda, kebele) come from Master Data, through
`/api/locations/<level>?parent=<code>`. The registry APIs send monthly totals in
Gregorian months only.

Do not add SQL or database credentials here. Unknown chart IDs return 404.
