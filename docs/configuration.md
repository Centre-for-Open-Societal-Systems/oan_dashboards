# Configuration

All values are server-side environment variables, supplied by Helm or an
uncommitted local environment file. Never use NEXT_PUBLIC_ for URLs or keys.

| Variable | Purpose |
| --- | --- |
| A2C_DASHBOARD_API_URL | A2C base URL; unset hides A2C |
| A2C_DASHBOARD_API_CHARTS_PATH | Chart prefix, default /api/v1/charts; Kong may use /v1/charts |
| A2C_DASHBOARD_API_KEY | Optional gateway key, from a Secret |
| GRIEVANCE_DASHBOARD_API_URL | Grievance base URL; unset hides Grievance |
| GRIEVANCE_DASHBOARD_API_KEY | Optional gateway key, from a Secret |
| DASHBOARD_CACHE_TTL_SECONDS | Shared row refresh TTL, default 900, minimum 60 |

The `helm/oan-dashboards` chart supplies service URLs through dashboardServices
and API keys through serviceKeysSecret. Old registry service variables and
DATABASE_URL/FARMER_DATABASE_URL have no application consumer and cannot enable
registry data access. Remove obsolete variables and Secret references during
the reviewed deployment; never print their values.

## Map boundaries and service authentication

| Variable | Meaning |
| --- | --- |
| `MASTER_DATA_URL` | Master Data base URL; `/api/maps/{regions,zones,woredas}` serve GeoJSON from its `/public/geography/levels/<level>/boundaries.geojson` (`MASTER_DATA_CACHE_SECONDS`, default 3600). A level without polygons, or Master Data being unreachable, gives an empty FeatureCollection |
| `DASHBOARD_API_AUTH` | `client-credentials` also sends a Keycloak Bearer token on every service call (cached, one refresh in flight, one retry on 401); unset or `none` sends none |
| `OIDC_TOKEN_URL` | Token endpoint (required with `client-credentials`) |
| `DASHBOARD_CLIENT_ID` / `DASHBOARD_CLIENT_SECRET` | The gateway's Keycloak client; create it with `iam/keycloak-setup.mjs` |
