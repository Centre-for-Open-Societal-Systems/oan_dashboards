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
Every service is read with the dashboards' one service account (`server/system-login.ts`), never
with the viewer's token. Who may see the dashboards is decided by the viewer's one role,
`DASHBOARD_VIEWER_ROLES`.

The registries are read through their own dashboard APIs, which the registry
teams deploy and which hold the database credentials. The registries'
filters (region, zone, woreda, kebele) come from Master Data, through
`/api/locations/<level>?parent=<code>`. The registry APIs send monthly totals in
Gregorian months only.

Do not add SQL or database credentials here. Unknown chart IDs return 404.
