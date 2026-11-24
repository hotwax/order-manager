import { api, logger } from '@common';
import { DateTime } from 'luxon';
import bulkActions from '@/config/bulkActions.json';
import { ACTIVE_STATUS_IDS, BULK_ACTION_CONFIG_IDS, bulkActionTargets, toBulkActionRun, type BulkActionValues, type BulkActionKey } from '@/utils/bulkActions';

/** Configurations installed on this OMS. A missing config cannot accept an upload. */
export async function fetchBulkActionConfigIds(): Promise<string[]> {
  const { data } = await api({
    url: 'admin/dataManager',
    method: 'GET',
    params: { configId: BULK_ACTION_CONFIG_IDS.join(','), configId_op: 'in', pageSize: BULK_ACTION_CONFIG_IDS.length }
  });
  if (!Array.isArray(data)) throw new Error('Missing bulk action configuration list');
  return Object.values(bulkActions)
    .filter(action => data.some(row => row.configId === action.configId && row.importServiceName === action.importServiceName))
    .map(action => action.configId);
}

/** Resolve the item and ship-group IDs from current OMS records before submitting one file. */
export async function fetchBulkActionTargets(action: BulkActionKey, orderIds: string[], isCurrent: () => boolean) {
  const targets: BulkActionValues[] = [];
  let emptyOrders = 0;
  const batchSize = 6;
  for (let start = 0; start < orderIds.length; start += batchSize) {
    if (!isCurrent()) return null;
    const batch = await Promise.all(orderIds.slice(start, start + batchSize).map(async orderId => {
      const { data } = await api({ url: `oms/orders/${encodeURIComponent(orderId)}`, method: 'GET' });
      if (data?.orderDetail?.orderId !== orderId) throw new Error('Could not resolve the selected order');
      return bulkActionTargets(action, data.orderDetail);
    }));
    for (const rows of batch) {
      if (!rows.length) emptyOrders++;
      targets.push(...rows);
    }
  }
  return { targets, emptyOrders };
}

/**
 * Uploads the CSV to the Data Manager configuration declared for this action.
 *
 * The field names are the ones `upload#DataManagerFile` actually declares: `configId` and
 * `contentFile`. Content-Type is deliberately not set — axios derives the multipart boundary from
 * the FormData, and naming the type without a boundary produces a request the backend cannot
 * parse.
 */
export async function submitBulkActionMdmFile(action: BulkActionKey, csv: string) {
  const { configId } = bulkActions[action];
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const fileName = `${action}_${configId}_${DateTime.now().toFormat('yyyyMMddHHmmss')}.csv`;

  const formData = new FormData();
  formData.append('configId', configId);
  formData.append('contentFile', blob, fileName);

  const response = await api({
    url: 'admin/uploadDataManagerFile',
    method: 'POST',
    data: formData
  });
  if (!response?.data?.logId) throw new Error('Missing bulk request id');
  return response.data.logId;
}

export async function fetchBulkActionRuns(options: { statusIds?: string[]; pageSize?: number; pageIndex?: number } = {}) {
  const params: Record<string, any> = {
    configId: BULK_ACTION_CONFIG_IDS.join(','),
    configId_op: 'in',
    pageSize: options.pageSize ?? 50,
    pageIndex: options.pageIndex ?? 0,
    orderByField: '-createdDate'
  };

  if (options.statusIds?.length) {
    params.statusId = options.statusIds.join(',');
    params.statusId_op = 'in';
  }

  const resp = await api({ url: 'admin/dataManager/details', method: 'GET', params });
  const logs = resp?.data?.dataManagerLogs;
  if (!Array.isArray(logs)) throw new Error('Missing bulk action history');
  return {
    runs: logs.filter((log) => BULK_ACTION_CONFIG_IDS.some((id) => id === log.configId)).map(toBulkActionRun),
    total: Number(resp?.data?.dataManagerLogsCount) || 0
  };
}

/** Count of runs still queued or processing — drives the menu badge. */
export async function fetchActiveBulkActionRunCount(): Promise<number> {
  try {
    const resp = await api({
      url: 'admin/dataManager/details',
      method: 'GET',
      params: {
        configId: BULK_ACTION_CONFIG_IDS.join(','),
        configId_op: 'in',
        statusId: ACTIVE_STATUS_IDS.join(','),
        statusId_op: 'in',
        pageSize: 1,
        pageIndex: 0
      }
    });
    return Number(resp?.data?.dataManagerLogsCount) || 0;
  } catch (error) {
    logger.error('Failed to fetch active bulk action run count', error);
    return 0;
  }
}

/** Returns the error file text, or null when the run stored no downloadable content. */
export async function fetchBulkActionErrorFile(configId: string, errorLogContentId: string): Promise<string | null> {
  const resp = await api({
    url: 'admin/dataManager/downloadDataManagerFile',
    method: 'GET',
    params: { configId, logContentId: errorLogContentId }
  });

  const content = resp?.data?.csvData ?? resp?.data;
  if (content && typeof content === 'object' && !Object.keys(content).length) return null;
  if (content == null) return null;
  const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  return text && text.replace(/\s/g, '') !== '{}' ? text : null;
}

export async function cancelBulkActionRun(logId: string) {
  return api({ url: `oms/orders/bulkRequests/${encodeURIComponent(logId)}/cancel`, method: 'POST' });
}
