// Server-side CMMS REST/webhook connector. Configure credentials through server environment variables.
const runtimeCmmsConfig = {
  url: process.env.CMMS_API_URL || '',
  apiKey: process.env.CMMS_API_KEY || '',
};

export function getCmmsConfig() {
  const configured = Boolean(runtimeCmmsConfig.url);
  let displayUrl = '/api/cmms/work-orders';
  if (configured) {
    try {
      const parsed = new URL(runtimeCmmsConfig.url);
      displayUrl = `${parsed.origin}${parsed.pathname}`;
    } catch {
      displayUrl = 'Configured endpoint';
    }
  }
  return {
    configured,
    mode: configured ? 'external_webhook' : 'local_mirror',
    url: displayUrl,
    verification: configured ? 'not_verified' : 'local_only',
  };
}

export async function syncWorkOrderToCmms(workOrder) {
  const payload = {
    externalId: workOrder.id,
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

  if (!runtimeCmmsConfig.url) {
    return {
      synced: false,
      mode: 'local_cmms_mirror',
      statusCode: null,
      endpoint: '/api/cmms/work-orders',
      message: 'No external CMMS configured. Work order remains in the local demo store.',
      payload,
    };
  }

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (runtimeCmmsConfig.apiKey) {
      headers.Authorization = `Bearer ${runtimeCmmsConfig.apiKey}`;
    }
    const response = await fetch(runtimeCmmsConfig.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    return {
      synced: response.ok,
      mode: 'external_webhook',
      statusCode: response.status,
      endpoint: runtimeCmmsConfig.url,
      message: response.ok ? 'External CMMS accepted the work-order request.' : 'External CMMS rejected the work-order request.',
      payload,
    };
  } catch (error) {
    return {
      synced: false,
      mode: 'external_webhook',
      statusCode: 0,
      error: error.name === 'TimeoutError' ? 'CMMS request timed out after 10 seconds.' : error.message,
      endpoint: runtimeCmmsConfig.url,
      payload,
    };
  }
}
