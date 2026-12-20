# Dashboard services

Only A2C, Grievance and DA field visits are supported. Their chart IDs, accepted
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

Do not add registry services, SQL or database credentials here. The per-registry
dashboards and APIs are deployed by the owning registry CI/Helm. Unknown chart
IDs return 404 even if old registry service URL variables are still present.
