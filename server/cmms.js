import { appendAudit } from './db.js';

const runtimeCmmsConfig = {
  url: process.env.CMMS_API_URL || '',
  apiKey: process.env.CMMS_API_KEY || '',
  mode: process.env.CMMS_MODE || 'sandbox',
  provider: (process.env.CMMS_PROVIDER || '').toLowerCase(),
  organizationId: process.env.MAINTAINX_ORGANIZATION_ID || '',
  maintainXBaseUrl: (process.env.MAINTAINX_API_BASE_URL || 'https://api.getmaintainx.com/v1').replace(/\/+$/, ''),
};

export function getCmmsConfig() {
  const maintainx = runtimeCmmsConfig.provider === 'maintainx';
  const external = maintainx
    ? Boolean(runtimeCmmsConfig.apiKey)
    : Boolean(runtimeCmmsConfig.url);
  const sandbox = !external && runtimeCmmsConfig.mode !== 'disabled';
  let displayUrl = sandbox ? '/api/cmms/sync/:workOrderId' : '/api/cmms/work-orders';
  if (maintainx) displayUrl = `${runtimeCmmsConfig.maintainXBaseUrl}/workorders/external/{externalId}`;
  else if (runtimeCmmsConfig.url) {
    try {
      const parsed = new URL(runtimeCmmsConfig.url);
      displayUrl = `${parsed.origin}${parsed.pathname}`;
    } catch {
      displayUrl = 'Configured endpoint';
    }
  }
  return {
    configured: maintainx ? external : external || sandbox,
    mode: maintainx ? external ? 'maintainx_rest' : 'maintainx_not_configured' : external ? 'external_webhook' : sandbox ? 'sandbox' : 'disabled',
    provider: maintainx ? 'maintainx' : 'generic_webhook',
    url: displayUrl,
    verification: maintainx ? external ? 'not_verified' : 'not_configured' : external ? 'not_verified' : sandbox ? 'local_sandbox' : 'disabled',
    description: maintainx
      ? external
        ? 'MaintainX REST API configured. A successful response is recorded per work order; vendor connectivity has not been pre-verified.'
        : 'MaintainX selected but CMMS_API_KEY is missing. No MaintainX request can be sent.'
      : external
        ? 'External endpoint configured; acceptance is verified per work-order response.'
        : sandbox
          ? 'Built-in local CMMS sandbox is active. It creates persistent demo records, not factory-system records.'
          : 'CMMS sync is disabled.',
  };
}

export function buildCmmsPayload(workOrder) {
  return {
    externalId: workOrder.id,
    idempotencyKey: workOrder.txnId || workOrder.id,
    assetCode: workOrder.machineId,
    assetName: workOrder.machineName,
    summary: workOrder.title,
    priority: String(workOrder.priority || 'medium').toUpperCase(),
    assignedTeam: workOrder.assignedTeam,
    sopReference: workOrder.sopRef,
    status: workOrder.status,
    transactionId: workOrder.txnId,
    createdAt: workOrder.createdAt,
  };
}

export function createSandboxCmmsResult(workOrder, records = []) {
  const payload = buildCmmsPayload(workOrder);
  const existing = records.find((record) =>
    record.sourceWorkOrderId === workOrder.id || record.idempotencyKey === payload.idempotencyKey
  );
  if (existing) {
    return {
      synced: true,
      duplicate: true,
      mode: 'sandbox',
      statusCode: 200,
      endpoint: '/api/cmms/sandbox',
      externalId: existing.externalId,
      idempotencyKey: payload.idempotencyKey,
      message: 'Already present in the CMMS sandbox; no duplicate record was created.',
      sandboxRecord: existing,
      payload,
    };
  }

  const sandboxRecord = {
    externalId: `SBX-${String(workOrder.id).replace(/[^a-zA-Z0-9-]/g, '')}`,
    sourceWorkOrderId: workOrder.id,
    idempotencyKey: payload.idempotencyKey,
    assetCode: payload.assetCode,
    assetName: payload.assetName,
    summary: payload.summary,
    priority: payload.priority,
    assignedTeam: payload.assignedTeam,
    sopReference: payload.sopReference,
    status: 'accepted',
    sourceStatus: payload.status,
    transactionId: payload.transactionId,
    createdAt: new Date().toISOString(),
  };
  return {
    synced: true,
    duplicate: false,
    mode: 'sandbox',
    statusCode: 201,
    endpoint: '/api/cmms/sandbox',
    externalId: sandboxRecord.externalId,
    idempotencyKey: payload.idempotencyKey,
    message: 'Work order accepted by the built-in CMMS sandbox.',
    sandboxRecord,
    payload,
  };
}

function buildMaintainXWorkOrder(workOrder, payload) {
  const priority = ['HIGH', 'MEDIUM', 'LOW'].includes(payload.priority) ? payload.priority : 'NONE';
  const description = [
    `PlantPulse work order: ${workOrder.id}`,
    `Asset code: ${payload.assetCode || 'Not mapped'}`,
    `Asset name: ${payload.assetName || 'Not provided'}`,
    `Assigned team (PlantPulse label): ${payload.assignedTeam || 'Unassigned'}`,
    `SOP reference: ${payload.sopReference || 'Not provided'}`,
    `PlantPulse status: ${payload.status || 'Not provided'}`,
    `Transaction ID: ${payload.transactionId || 'Not provided'}`,
  ].join('\\n');
  return {
    title: payload.summary || `PlantPulse work order ${workOrder.id}`,
    description,
    externalData: {
      source: 'PlantPulse',
      plantPulseWorkOrderId: workOrder.id,
      transactionId: payload.transactionId || null,
      assetCode: payload.assetCode || null,
      assetName: payload.assetName || null,
      assignedTeamLabel: payload.assignedTeam || null,
      sopReference: payload.sopReference || null,
      plantPulseStatus: payload.status || null,
      idempotencyKey: payload.idempotencyKey,
    },
    externalId: workOrder.id,
    priority,
    type: 'REACTIVE',
  };
}

async function syncWorkOrderToMaintainX(workOrder, {
  apiKey = runtimeCmmsConfig.apiKey,
  baseUrl = runtimeCmmsConfig.maintainXBaseUrl,
  organizationId = runtimeCmmsConfig.organizationId,
  fetchImpl = fetch,
} = {}) {
  const payload = buildCmmsPayload(workOrder);
  if (!apiKey) {
    return {
      synced: false,
      mode: 'maintainx_not_configured',
      statusCode: null,
      endpoint: `${baseUrl}/workorders/external/{externalId}`,
      idempotencyKey: payload.idempotencyKey,
      message: 'MaintainX API key is missing. Configure CMMS_API_KEY on the backend.',
      payload,
    };
  }

  const externalId = encodeURIComponent(String(workOrder.id));
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/workorders/external/${externalId}`;
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (organizationId) headers['x-organization-id'] = String(organizationId);

  try {
    const mxBody = buildMaintainXWorkOrder(workOrder, payload);
    let response = await fetchImpl(endpoint, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(mxBody),
      signal: AbortSignal.timeout(10000),
    });
    let rawText = await response.text();

    // If MaintainX rejects external-ID PATCH (400/404, e.g. plan/org lacks externalId upsert), fall back to POST /workorders
    if (!response.ok && (response.status === 400 || response.status === 404)) {
      const postEndpoint = `${baseUrl.replace(/\/+$/, '')}/workorders`;
      const { externalId: _omit, ...postBody } = mxBody;
      const postResp = await fetchImpl(postEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(postBody),
        signal: AbortSignal.timeout(10000),
      });
      if (postResp.ok) {
        response = postResp;
        rawText = await postResp.text();
      } else {
        const postErrText = await postResp.text();
        rawText = `PATCH ${response.status}: ${rawText} | POST ${postResp.status}: ${postErrText}`;
        response = postResp;
      }
    }

    let responseBody = {};
    try { responseBody = rawText ? JSON.parse(rawText) : {}; } catch { responseBody = {}; }
    const remoteId = responseBody.id ?? responseBody.externalId ?? responseBody.workOrder?.id ?? null;
    return {
      synced: response.ok,
      duplicate: false,
      mode: 'maintainx_rest',
      statusCode: response.status,
      endpoint: `${baseUrl.replace(/\/+$/, '')}/workorders/external/{externalId}`,
      externalId: remoteId === null ? workOrder.id : String(remoteId),
      idempotencyKey: payload.idempotencyKey,
      message: response.ok
        ? 'MaintainX accepted the work-order sync.'
        : `MaintainX rejected the work-order request (HTTP ${response.status}).`,
      error: response.ok
        ? null
        : responseBody.message ||
          responseBody.error ||
          (rawText ? rawText.slice(0, 300) : null),
      payload,
    };
  } catch (error) {
    return {
      synced: false,
      mode: 'maintainx_rest',
      statusCode: 0,
      idempotencyKey: payload.idempotencyKey,
      error: error.name === 'TimeoutError' ? 'MaintainX request timed out after 10 seconds.' : error.message,
      endpoint: `${baseUrl.replace(/\/+$/, '')}/workorders/external/{externalId}`,
      payload,
    };
  }
}

export async function syncWorkOrderToCmms(workOrder, {
  records = [],
  endpoint = runtimeCmmsConfig.url,
  apiKey = runtimeCmmsConfig.apiKey,
  fetchImpl = fetch,
  provider = runtimeCmmsConfig.provider,
  maintainXBaseUrl = runtimeCmmsConfig.maintainXBaseUrl,
  organizationId = runtimeCmmsConfig.organizationId,
} = {}) {
  const payload = buildCmmsPayload(workOrder);
  if (workOrder.cmmsSync?.synced) {
    return {
      synced: true,
      duplicate: true,
      mode: workOrder.cmmsSync.mode,
      statusCode: 200,
      endpoint: workOrder.cmmsSync.endpoint,
      externalId: workOrder.cmmsSync.externalId,
      idempotencyKey: payload.idempotencyKey,
      message: 'This work order already has a confirmed CMMS record; no new request was sent.',
      payload,
    };
  }

  if (provider === 'maintainx') {
    return syncWorkOrderToMaintainX(workOrder, { apiKey, baseUrl: maintainXBaseUrl, organizationId, fetchImpl });
  }

  if (!endpoint) {
    if (runtimeCmmsConfig.mode === 'disabled') {
      return {
        synced: false,
        mode: 'disabled',
        statusCode: null,
        endpoint: null,
        idempotencyKey: payload.idempotencyKey,
        message: 'CMMS sync is disabled. No external request was sent.',
        payload,
      };
    }
    return createSandboxCmmsResult(workOrder, records);
  }

  try {
    const headers = {
      'Content-Type': 'application/json',
      'Idempotency-Key': payload.idempotencyKey,
      'X-PlantPulse-Work-Order-ID': workOrder.id,
    };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    let responseBody = {};
    try { responseBody = await response.json(); } catch { responseBody = {}; }
    const externalId = responseBody.externalId || responseBody.id || response.headers.get('x-resource-id') || null;
    return {
      synced: response.ok,
      duplicate: false,
      mode: 'external_webhook',
      statusCode: response.status,
      endpoint: `${new URL(endpoint).origin}${new URL(endpoint).pathname}`,
      externalId,
      idempotencyKey: payload.idempotencyKey,
      message: response.ok ? 'External CMMS accepted the work-order request.' : 'External CMMS rejected the work-order request.',
      payload,
    };
  } catch (error) {
    return {
      synced: false,
      mode: 'external_webhook',
      statusCode: 0,
      idempotencyKey: payload.idempotencyKey,
      error: error.name === 'TimeoutError' ? 'CMMS request timed out after 10 seconds.' : error.message,
      endpoint: (() => { try { const url = new URL(endpoint); return `${url.origin}${url.pathname}`; } catch { return 'Configured external endpoint'; } })(),
      payload,
    };
  }
}

export function persistCmmsSync(db, workOrder, syncResult) {
  const attemptedAt = new Date().toISOString();
  workOrder.cmmsSync = {
    synced: Boolean(syncResult.synced),
    mode: syncResult.mode,
    externalId: syncResult.externalId || null,
    idempotencyKey: syncResult.idempotencyKey || workOrder.txnId || workOrder.id,
    statusCode: syncResult.statusCode ?? null,
    endpoint: syncResult.endpoint || null,
    message: syncResult.message || syncResult.error || 'Sync not confirmed.',
    attemptedAt,
  };

  if (syncResult.sandboxRecord) {
    if (!Array.isArray(db.cmmsRecords)) db.cmmsRecords = [];
    const index = db.cmmsRecords.findIndex((record) =>
      record.sourceWorkOrderId === syncResult.sandboxRecord.sourceWorkOrderId ||
      record.idempotencyKey === syncResult.sandboxRecord.idempotencyKey
    );
    if (index >= 0) db.cmmsRecords[index] = syncResult.sandboxRecord;
    else db.cmmsRecords.unshift(syncResult.sandboxRecord);
  }

  appendAudit(db, {
    type: 'cmms',
    action: syncResult.synced
      ? syncResult.duplicate ? 'cmms_idempotent_replay' : 'cmms_work_order_accepted'
      : 'cmms_sync_failed',
    detail: syncResult.synced
      ? `${workOrder.id} ${syncResult.duplicate ? 'already mapped to' : 'accepted as'} ${syncResult.externalId || 'an external record'} in ${syncResult.mode} mode.`
      : `CMMS sync not confirmed for ${workOrder.id}: ${syncResult.message || syncResult.error || 'unknown error'}.`,
    sources: [workOrder.id, ...(syncResult.externalId ? [syncResult.externalId] : [])],
    txnId: workOrder.txnId,
  });
  return workOrder.cmmsSync;
}
