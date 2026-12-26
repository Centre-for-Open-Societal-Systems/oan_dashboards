# Configuration

All values are server-side environment variables, supplied by Helm or an
uncommitted local environment file. Never use NEXT_PUBLIC_ for URLs or keys.

| Variable | Purpose |
| --- | --- |
| A2C_DASHBOARD_API_URL | A2C base URL; unset hides A2C |
| A2C_DASHBOARD_API_CHARTS_PATH | Chart prefix, default /api/v1/charts; APISIX may use /v1/charts |
| A2C_DASHBOARD_API_KEY | Optional gateway key, from a Secret |
| GRIEVANCE_DASHBOARD_API_URL | Grievance base URL; unset hides Grievance |
| GRIEVANCE_DASHBOARD_API_KEY | Optional gateway key, from a Secret |
| DA_DASHBOARD_API_URL | DA services base URL; unset hides DA field visits |
| DA_DASHBOARD_API_CHARTS_PATH | Chart prefix, default /api/v1/da-services/charts |
| DASHBOARD_TOKEN_URL, _CLIENT_ID, _CLIENT_SECRET | The one service account every dashboard is read with. It needs `charts:read` on the DA and registry APIs, `A2C Dashboard Viewer` in A2C and `Grievance Admin` in Grievance. Without it no dashboard is offered |
| DASHBOARD_VIEWER_ROLES | The one role that lets a signed-in user see the dashboards (`client:role`, e.g. `oan-dashboards:Dashboard Viewer`); unset lets nobody in |
| FARMER_REGISTRY_DASHBOARD_API_URL | Farmer registry dashboard API base URL; unset hides Farmer Registry |
| DASHBOARD_CACHE_TTL_SECONDS | Shared row refresh TTL, default 900, minimum 60 |

The `helm/oan-dashboards` chart supplies service URLs through dashboardServices
and API keys through serviceKeysSecret. DATABASE_URL/FARMER_DATABASE_URL have no
application consumer: remove them during the reviewed deployment; never print
their values.

## Staff sign-in (IAM)

Every page and API route needs a valid IAM session (`proxy.ts`), and the dashboards need the one
viewer role described under "Who sees what".
Set these through the chart's `env` map. The app must be served under IAM's
cookie domain, or the browser never sends it the session cookies.

| Variable | Purpose |
| --- | --- |
| IAM_URL | Staff IAM API base URL, as the pod reaches it |
| IAM_PROVIDER_ID | Staff login provider id in IAM |
| DASHBOARD_PUBLIC_URL | Public URL of this app, where IAM returns the browser after login |
| IAM_KEYCLOAK_ORIGIN | Optional. Login redirects are refused unless they go to this origin |
| IAM_COOKIE_DOMAIN | Optional. IAM's cookie domain, used to clear the session cookies on sign-out when IAM cannot be reached |

## Map boundaries

| Variable | Meaning |
| --- | --- |
| `MASTER_DATA_URL` | Master Data base URL; `/api/maps/{regions,zones,woredas}` serve GeoJSON from its `/public/geography/levels/<level>/boundaries.geojson` (`MASTER_DATA_CACHE_SECONDS`, default 3600). A level without polygons, or Master Data being unreachable, gives an empty FeatureCollection |

## Who sees what

Every dashboard is read with the one service account (`DASHBOARD_TOKEN_URL`, `DASHBOARD_CLIENT_ID`,
`DASHBOARD_CLIENT_SECRET`); the viewer's token is never sent to a service. A signed-in user sees all
dashboards if their token carries `DASHBOARD_VIEWER_ROLES`, and none otherwise. The token is checked
against the staff realm's signing keys first.

## Switching dashboards on and off

| Variable | Purpose |
| --- | --- |
| DASHBOARDS_ENABLED | Comma-separated ids of the only dashboards to offer (`a2c`, `grievance`, `da`, `farmer-registry`, `crop-sown-registry`, `livestock-registry`). Unset or empty: all |
| DASHBOARDS_DISABLED | Comma-separated ids to leave out. Wins over `DASHBOARDS_ENABLED` |

A dashboard that is switched off, or whose service is not configured, is missing from the menu and
its chart API answers 404. In Helm, set both under `dashboardServices`.
