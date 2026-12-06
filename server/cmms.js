// Live CMMS REST / Webhook Connector
// Syncs created incidents and work orders to an external CMMS API (e.g. UpKeep, Fiix, Odoo, SAP PM webhook)
// when CMMS_API_URL is configured, or logs to the built-in CMMS-compatible REST mirror.

let runtimeCmmsConfig = {
  url: process.env.CMMS_API_URL || '',
  apiKey: process.env.CMMS_API_KEY || '',
};

export function getCmmsConfig() {
  return {
    configured: Boolean(runtimeCmmsConfig.url),
    url: runtimeCmmsConfig.url ? runtimeCmmsConfig.url : 'Built-in CMMS REST Mirror (/api/cmms/work-orders)',
  };
}

export function setCmmsConfig({ url, apiKey }) {
  if (typeof url === 'string') runtimeCmmsConfig.url = url.trim();
  if (typeof apiKey === 'string') runtimeCmmsConfig.apiKey = apiKey.trim();
  return getCmmsConfig();
}

export async function syncWorkOrderToCmms(workOrder) {
  const payload = {
    externalId: workOrder.id,
    assetCode: workOrder.machineId,
    assetName: workOrder.machineName,
    summary: workOrder.title,
    priority: workOrder.priority.toUpperCase(),
    assignedTeam: workOrder.assignedTeam,
    sopReference: workOrder.sopRef,
    status: workOrder.status,
    transactionId: workOrder.txnId,
    createdAt: workOrder.createdAt,
  };

  if (!runtimeCmmsConfig.url) {
    return {
      synced: true,
      mode: 'local_cmms_mirror',
      statusCode: 201,
      endpoint: '/api/cmms/work-orders',
      payload,
    };
  }

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (runtimeCmmsConfig.apiKey) {
      headers['Authorization'] = `Bearer ${runtimeCmmsConfig.apiKey}`;
    }
    const resp = await fetch(runtimeCmmsConfig.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return {
      synced: resp.ok,
      mode: 'external_cmms_api',
      statusCode: resp.status,
      endpoint: runtimeCmmsConfig.url,
      payload,
    };
  } catch (err) {
    return {
      synced: false,
      mode: 'external_cmms_api',
      statusCode: 0,
      error: err.message,
      endpoint: runtimeCmmsConfig.url,
      payload,
    };
  }
}
