# MaintainX integration

PlantPulse includes a native MaintainX REST adapter. This is the recommended first vendor integration for the prototype because MaintainX exposes a documented REST API with bearer-token authentication and an idempotent work-order upsert keyed by an external ID. This is a vendor-specific integration, not proof of a connected customer account.

## Access prerequisite

MaintainX documents REST API access for Premium and Enterprise plans. An organisation administrator must generate an API key under **Settings → Integrations → API Keys**. If the organisation uses a multi-organisation API key, obtain the relevant organisation ID as well. Do not put the token in Vite/frontend variables, source control, screenshots, or browser requests.

## Backend configuration

Set these variables in the Cloud Run service or local backend environment:

```bash
CMMS_PROVIDER=maintainx
CMMS_API_KEY=<server-side MaintainX API key>
MAINTAINX_API_BASE_URL=https://api.getmaintainx.com/v1
# Optional; required for a multi-organization token
MAINTAINX_ORGANIZATION_ID=<organization id>
```

Do not set `CMMS_API_URL` for native MaintainX mode. The provider selection takes precedence over the generic webhook connector.

## Work-order mapping

PlantPulse calls:

```http
PATCH /workorders/external/{PlantPulseWorkOrderId}
Authorization: Bearer <token>
Content-Type: application/json
x-organization-id: <optional organization id>
```

MaintainX documents this endpoint as an idempotent create-or-update operation keyed by the external ID. Repeating the same PlantPulse work-order ID therefore targets the same MaintainX record rather than creating a second record.

Mapped fields:
- PlantPulse title → MaintainX `title`
- PlantPulse priority → MaintainX `priority` (HIGH / MEDIUM / LOW / NONE)
- Work order type → `REACTIVE`
- PlantPulse work-order ID → MaintainX `externalId`
- Machine ID/name, PlantPulse transaction ID, assigned-team label, SOP reference and PlantPulse status → `description` / `externalData`

**Important mapping boundary:** PlantPulse's machine IDs and assigned-team labels are not automatically MaintainX asset/team IDs. The adapter deliberately does not send them as numeric `assetId` or team assignment IDs. A follow-up mapping step must resolve PlantPulse machine IDs to MaintainX asset IDs and configured team/user identifiers before claiming asset/assignee synchronization.

The existing operator confirmation gate remains in force. Only a confirmed PlantPulse work order is sent through the existing CMMS sync action. An HTTP error or timeout is recorded as a failed sync; it is not marked successful. The adapter deliberately does not fall back to ordinary `POST /workorders` if the external-ID upsert endpoint rejects a request: an ordinary create request cannot guarantee duplicate prevention after a timeout or retry. Resolve the MaintainX plan, organization, permissions or API-contract issue instead of risking duplicate work orders.

## Validation sequence

1. Confirm the MaintainX plan has REST API access.
2. Generate a least-privilege API key and store it as a Cloud Run secret/environment variable.
3. Configure `CMMS_PROVIDER=maintainx` and, if needed, `MAINTAINX_ORGANIZATION_ID`.
4. Deploy the backend and verify `GET /api/cmms/config` reports `maintainx_rest`. This only verifies configuration, not remote authentication.
5. Approve one non-critical test work order and manually trigger sync.
6. Verify the PlantPulse external ID in the MaintainX work order, then repeat the sync and verify the same external record is reused.
7. Test an invalid token / revoked key and confirm PlantPulse records failure without claiming success.
8. Capture the PlantPulse audit event and MaintainX record ID as integration evidence.

Do not use a production maintenance organisation for initial tests. Use a test organisation or an explicitly approved non-critical test work order.

## Known limitations

- A real MaintainX API key and an eligible subscription are required; neither is provisioned by this code change.
- Vendor sandbox connectivity has not been exercised by CI. Automated tests use mocked HTTP responses.
- Asset and assignee ID resolution is not implemented yet.
- This first adapter synchronizes work-order creation/upsert; status reconciliation and inbound MaintainX webhooks are future work.
- Cloud Run's current local JSON persistence is ephemeral. Use durable managed storage before operational deployment.
- MaintainX may enforce API permissions, rate limits and organisation-specific requirements. Validate against the target organisation before any production use.

## Official references

- [MaintainX REST API reference](https://maintainx.dev/)
- [MaintainX API getting started](https://help.getmaintainx.com/build/getting-started)
- [Build with MaintainX](https://help.getmaintainx.com/build/build-with-maintainx)
