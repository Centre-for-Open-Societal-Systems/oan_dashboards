# Configuration

All values are server-side environment variables, supplied by Helm or an
uncommitted local environment file. Never use NEXT_PUBLIC_ for URLs or keys.

| Variable | Purpose |
| --- | --- |
| A2C_DASHBOARD_API_URL | A2C base URL; unset hides A2C |
| A2C_DASHBOARD_API_CHARTS_PATH | Chart prefix, default /api/v1/charts; APISIX may use /v1/charts |
| A2C_DASHBOARD_API_KEY | Optional gateway key, from a Secret |
| A2C_DASHBOARD_TOKEN_URL, _CLIENT_ID, _CLIENT_SECRET, _VIEWER_ROLES | Optional service account for A2C. With the first three all set, A2C is read with that account and a viewer needs a role in `_VIEWER_ROLES`; otherwise the viewer's own token is forwarded |
| GRIEVANCE_DASHBOARD_API_URL | Grievance base URL; unset hides Grievance |
| GRIEVANCE_DASHBOARD_API_KEY | Optional gateway key, from a Secret |
| GRIEVANCE_DASHBOARD_TOKEN_URL, _CLIENT_ID, _CLIENT_SECRET, _VIEWER_ROLES | Optional service account for Grievance, the same way as for A2C |
| DA_DASHBOARD_API_URL | DA services base URL; unset hides DA field visits |
| DA_DASHBOARD_API_CHARTS_PATH | Chart prefix, default /api/v1/da-services/charts |
| DA_DASHBOARD_TOKEN_URL | Keycloak token endpoint of the DA service account |
| DA_DASHBOARD_CLIENT_ID | Keycloak client of the DA service account (role charts:read) |
| DA_DASHBOARD_CLIENT_SECRET | Its secret, from a Secret |
| DASHBOARD_TOKEN_URL, _CLIENT_ID, _CLIENT_SECRET | One service account for every dashboard, used by each that does not set its own client id and secret. It needs `charts:read` on the DA and registry APIs, `A2C Dashboard Viewer` in A2C and `Grievance Admin` in Grievance. With no account for A2C or Grievance, the viewer's own token is forwarded |
| DASHBOARD_VIEWER_ROLES | Viewer roles shared by every service read with a service account that has no `*_VIEWER_ROLES` of its own (same format); a service's own list wins |
| DA_DASHBOARD_VIEWER_ROLES | Viewer roles that may open DA field visits, comma-separated (`role` = realm role, `client:role` = client role); unset hides it |
| FARMER_REGISTRY_DASHBOARD_API_URL | Farmer registry dashboard API base URL; unset hides Farmer Registry |
| FARMER_REGISTRY_DASHBOARD_TOKEN_URL | Keycloak token endpoint (staff realm) of its service account |
| FARMER_REGISTRY_DASHBOARD_CLIENT_ID | Keycloak client of its service account, farmer-registry-dashboard (role charts:read on farmer-registry-dashboard-api) |
| FARMER_REGISTRY_DASHBOARD_CLIENT_SECRET | Its secret, from a Secret |
| FARMER_REGISTRY_DASHBOARD_VIEWER_ROLES | Viewer roles that may open Farmer Registry; unset falls back to `DASHBOARD_VIEWER_ROLES` |
| CROPSOWN_REGISTRY_DASHBOARD_API_URL, _TOKEN_URL, _CLIENT_ID, _CLIENT_SECRET, _VIEWER_ROLES | The same for Crop Sown Registry (client cropsown-registry-dashboard, role charts:read on cropsown-registry-dashboard-api) |
| LIVESTOCK_REGISTRY_DASHBOARD_API_URL, _TOKEN_URL, _CLIENT_ID, _CLIENT_SECRET, _VIEWER_ROLES | The same for Livestock Registry (client livestock-registry-dashboard, role charts:read on livestock-registry-dashboard-api) |
| DASHBOARD_CACHE_TTL_SECONDS | Shared row refresh TTL, default 900, minimum 60 |

The `helm/oan-dashboards` chart supplies service URLs through dashboardServices
and API keys through serviceKeysSecret. DATABASE_URL/FARMER_DATABASE_URL have no
application consumer: remove them during the reviewed deployment; never print
their values.

## Staff sign-in (IAM)

Every page and API route needs a valid IAM session (`proxy.ts`). Which dashboards a
user sees is decided by the services: the BFF asks each one, with the viewer's own
bearer token, whether they may open it (a cheap chart: A2C `a2cFilterProviders`, Grievance
`GET /charts`). A 200 shows the dashboard; a 401/403 hides it and refuses its charts.
No role names or client ids are configured here; roles are managed in IAM.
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

## Service account or the viewer's token

Each service is read one of two ways:

- **Service account.** If its `*_TOKEN_URL`, `*_CLIENT_ID` and `*_CLIENT_SECRET` are all set, the
  server reads it with that Keycloak client-credentials token. The service cannot tell viewers
  apart, so a viewer is let in only with a role listed in `*_VIEWER_ROLES` (`role` = realm role,
  `client:role` = client role; empty lets nobody in). The viewer's token is checked against the
  staff realm's signing keys first.
- **The viewer's token.** Otherwise, for A2C and Grievance, the viewer's own IAM token is forwarded
  and the service decides who may open its dashboard.

DA and the three registries accept only a service account, so they are not offered until theirs is set.

## Switching dashboards on and off

| Variable | Purpose |
| --- | --- |
| DASHBOARDS_ENABLED | Comma-separated ids of the only dashboards to offer (`a2c`, `grievance`, `da`, `farmer-registry`, `crop-sown-registry`, `livestock-registry`). Unset or empty: all |
| DASHBOARDS_DISABLED | Comma-separated ids to leave out. Wins over `DASHBOARDS_ENABLED` |

A dashboard that is switched off, or whose service is not configured, is missing from the menu and
its chart API answers 404. In Helm, set both under `dashboardServices`.
