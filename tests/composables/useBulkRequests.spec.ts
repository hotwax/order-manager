import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@common';
import bulkActions from '@/config/bulkActions.json';
import { buildBulkActionCsv, bulkActionTargets, BULK_ACTION_CONFIG_IDS, hasActiveRun, toBulkActionRun, permittedBulkActions } from '@/utils/bulkActions';
import { fetchBulkActionConfigIds, fetchBulkActionTargets, cancelBulkActionRun, fetchBulkActionRuns, submitBulkActionMdmFile } from '@/composables/useBulkRequests';

vi.mock('@common/core/remoteApi', () => {
  const fn = vi.fn();
  return { default: fn, client: fn, axios: fn };
});

vi.mock('@common', async (importOriginal) => {
  const actual = await importOriginal<any>();
  const remoteApi = await import('@common/core/remoteApi');
  return { ...actual, api: (remoteApi as any).default };
});

const apiMock = api as unknown as ReturnType<typeof vi.fn>;

describe('bulk action MDM producer', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockResolvedValue({ data: { logId: '1001' } });
  });

  it('posts the CSV with its configured server id and the OMS multipart fields', async () => {
    const csv = buildBulkActionCsv(bulkActions.park.columns, [{ orderId: '001', shipGroupSeqId: '01' }, { orderId: '002', shipGroupSeqId: '02' }], { facilityId: 'PARKING' });
    await submitBulkActionMdmFile('park', csv);
    expect(apiMock).toHaveBeenCalledTimes(1);
    const request = apiMock.mock.calls[0][0];
    expect(request.url).toBe('admin/uploadDataManagerFile');
    expect(request.method).toBe('POST');
    expect(request.headers).toBeUndefined();
    expect(request.data.get('configId')).toBe('UPDATE_ORDER_PARKING');
    const file = request.data.get('contentFile') as File;
    expect(file.name).toMatch(/\.csv$/);
    expect(file.type).toBe('text/csv;charset=utf-8');
    const content = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsText(file);
    });
    expect(content).toBe('"orderId","shipGroupSeqId","facilityId"\r\n"001","01","PARKING"\r\n"002","02","PARKING"');
  });
});

describe('bulk action CSV schema', () => {
  it.each(Object.entries(bulkActions))('defines a usable CSV schema for %s', (_key, action) => {
    const names = action.columns.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(action.columns).toContainEqual({ name: 'orderId', type: 'string', required: true });
    for (const column of action.columns) {
      expect(column.name.trim()).toBeTruthy();
      expect(['string', 'decimal', 'timestamp']).toContain(column.type);
      expect(typeof column.required).toBe('boolean');
    }
  });

  it('uses schema order, ignores extra dialog fields and keeps the selected order id', () => {
    const [order] = bulkActions.shipDates.columns;
    const date = bulkActions.shipDates.columns.find(column => column.name === 'shipByDate')!;
    expect(buildBulkActionCsv([date, order], [{ orderId: '00001' }], {
      shipByDate: '2026-12-10', orderId: 'different', unrelated: 'ignore me'
    })).toBe('"shipByDate","orderId"\r\n"2026-12-10 00:00:00","00001"');
  });

  it('serializes all four ship-group dates for the OMS service', () => {
    const csv = buildBulkActionCsv(bulkActions.shipDates.columns, [{ orderId: 'A', shipGroupSeqId: '01' }], {
      shipAfterDate: '2026-12-10', shipByDate: '2026-12-12', estimatedShipDate: '2026-12-11', estimatedDeliveryDate: '2026-12-14'
    });
    expect(csv.split('\r\n')).toEqual([
      '"orderId","shipGroupSeqId","shipAfterDate","shipByDate","estimatedShipDate","estimatedDeliveryDate"',
      '"A","01","2026-12-10 00:00:00","2026-12-12 00:00:00","2026-12-11 00:00:00","2026-12-14 00:00:00"'
    ]);
  });

  it('preserves commas, quotes, backslashes, whitespace, newlines and leading comment markers for the OMS reader', () => {
    expect(buildBulkActionCsv(bulkActions.cancelItems.columns, [{ orderId: '#001', orderItemSeqId: '02', expectedItemStatusId: 'ITEM_APPROVED' }], {
      reason: 'NO_VARIANCE_LOG', comment: '  Café, "A"\\north\nline 2  '
    })).toBe('"orderId","orderItemSeqId","expectedItemStatusId","reason","comment"\r\n"#001","02","ITEM_APPROVED","NO_VARIANCE_LOG","  Café, ""A""\\\\north\nline 2  "');
  });

  it('leaves optional cells empty and rejects missing or invalid required values before upload', () => {
    const item = { orderId: '1', orderItemSeqId: '01', expectedItemStatusId: 'ITEM_APPROVED' };
    expect(buildBulkActionCsv(bulkActions.cancelItems.columns, [item], { reason: 'TEST' })).toContain('"TEST",""');
    expect(() => buildBulkActionCsv(bulkActions.park.columns, [], {})).toThrow('No eligible rows');
    expect(() => buildBulkActionCsv(bulkActions.park.columns, [{ orderId: '1', shipGroupSeqId: '01' }], {})).toThrow('facilityId');
    expect(() => buildBulkActionCsv(bulkActions.park.columns, [{ orderId: ' ', shipGroupSeqId: '01' }], { facilityId: 'WH' })).toThrow('orderId');
    expect(() => buildBulkActionCsv(bulkActions.shipDates.columns, [{ orderId: '1', shipGroupSeqId: '01' }], { shipByDate: '2026-02-30' })).toThrow('shipByDate');
  });
});

describe('CSV row selection', () => {
  const item = (id: string, status: string) => ({ orderItemSeqId: id, itemStatusId: status, quantity: 3 });
  const stock = item('01', 'ITEM_APPROVED');
  const order = { orderId: '01', orderStatusId: 'ORDER_APPROVED', shipGroups: [
    { shipGroupSeqId: '01', facilityId: 'PARK', parentFacilityTypeId: 'VIRTUAL_FACILITY', items: [stock, stock, item('02', 'ITEM_CANCELLED')] },
    { shipGroupSeqId: '02', facilityId: 'STORE', items: [item('03', 'ITEM_COMPLETED')] }
  ] };
  it('fetches selected orders by ID and counts only orders without applicable rows as skipped', async () => {
    apiMock.mockReset();
    apiMock.mockResolvedValueOnce({ data: { orderDetail: order } });
    apiMock.mockResolvedValueOnce({ data: { orderDetail: { orderId: '02', shipGroups: [] } } });
    const result = await fetchBulkActionTargets('shipDates', ['01', '02'], () => true);
    expect(apiMock.mock.calls.map(([request]) => request.url)).toEqual(['oms/orders/01', 'oms/orders/02']);
    expect(result).toEqual({ targets: [{ orderId: '01', shipGroupSeqId: '01' }, { orderId: '01', shipGroupSeqId: '02' }], emptyOrders: 1 });
    apiMock.mockResolvedValueOnce({ data: {} });
    await expect(fetchBulkActionTargets('shipDates', ['01'], () => true)).rejects.toThrow('resolve');
  });

  it('releases approved virtual lines once with their full quantity and original facility', () => {
    expect(bulkActionTargets('facility', order)).toEqual([{ orderId: '01', orderItemSeqId: '01', quantity: 3, expectedSourceFacilityId: 'PARK' }]);
    expect(bulkActionTargets('facility', { ...order, orderStatusId: 'ORDER_CANCELLED' })).toEqual([]);
  });
  it('excludes terminal items from cancellation and keeps separate groups for dates and tasks', () => {
    expect(bulkActionTargets('cancelItems', order)).toEqual([{ orderId: '01', orderItemSeqId: '01', expectedItemStatusId: 'ITEM_APPROVED' }]);
    expect(bulkActionTargets('park', order)).toEqual([{ orderId: '01', shipGroupSeqId: '01' }]);
    for (const action of ['shipDates', 'shipMethod', 'createTasks'] as const) {
      expect(bulkActionTargets(action, order)).toEqual([{ orderId: '01', shipGroupSeqId: '01' }, { orderId: '01', shipGroupSeqId: '02' }]);
    }
  });
});

describe('bulk action permissions and pages', () => {
  const allPermissions = { canUpdate: true, canCancel: true, canCreateTask: true };

  it('uses the configured route list, including on shared queue pages', () => {
    for (const page of ['/orders', '/unfillable', '/brokering', '/open', '/inflight', '/packed', '/returns']) {
      const expected = Object.entries(bulkActions).filter(([, action]) => action.pages.includes(page)).map(([key]) => key);
      expect(permittedBulkActions(page, allPermissions)).toEqual(expected);
      expect(permittedBulkActions(page + '/', allPermissions)).toEqual(expected);
    }
  });

  it('applies permissions in addition to page availability', () => {
    expect(permittedBulkActions('/orders', { canUpdate: true, canCancel: false, canCreateTask: false })).toEqual(['park', 'facility', 'shipMethod', 'shipDates']);
    expect(permittedBulkActions('/orders', { canUpdate: false, canCancel: true, canCreateTask: true })).toEqual(['cancelItems', 'createTasks']);
    expect(permittedBulkActions('/packed', { canUpdate: false, canCancel: true, canCreateTask: false })).toEqual([]);
  });
});

describe('bulk action run mapping', () => {
  const baseLog = {
    logId: '5001',
    configId: 'UPDATE_ORDER_SHIP_DATES',
    statusId: 'DmlsFinished',
    createdDate: '2026-08-17T09:00:00Z',
    totalRecordCount: 20,
    failedRecordCount: 0
  };

  it('names the run from the config rather than showing a raw config id', () => {
    expect(toBulkActionRun(baseLog).actionName).toBe('Update ship dates');
  });

  it('treats a finished run with no failures as completed', () => {
    const run = toBulkActionRun(baseLog);
    expect(run.state).toBe('completed');
    expect(run.stateLabel).toBe('Completed');
    expect(run.successRecordCount).toBe(20);
  });

  // DmlsFinished only means the run reached the end; failed records still land in the error file.
  it('splits a finished run with failures into completed-with-issues', () => {
    const run = toBulkActionRun({ ...baseLog, failedRecordCount: 2 });
    expect(run.state).toBe('completedWithIssues');
    expect(run.stateLabel).toBe('Completed with issues');
    expect(run.successRecordCount).toBe(18);
  });

  it('maps the queued, running, failed and cancelled statuses', () => {
    expect(toBulkActionRun({ ...baseLog, statusId: 'DmlsPending' }).state).toBe('pending');
    expect(toBulkActionRun({ ...baseLog, statusId: 'DmlsQueued' }).state).toBe('pending');
    expect(toBulkActionRun({ ...baseLog, statusId: 'DmlsRunning' }).state).toBe('processing');
    expect(toBulkActionRun({ ...baseLog, statusId: 'DmlsFailed' }).state).toBe('failed');
    expect(toBulkActionRun({ ...baseLog, statusId: 'DmlsCrashed' }).state).toBe('failed');
    expect(toBulkActionRun({ ...baseLog, statusId: 'DmlsCancelled' }).state).toBe('cancelled');
  });

  it('downloads errors in their original format for CSV and historical JSON runs', () => {
    expect(toBulkActionRun({ ...baseLog, errorFileName: 'Error_batch.CSV' }).errorFileFormat).toBe('csv');
    expect(toBulkActionRun({ ...baseLog, fileName: 'batch.csv' }).errorFileFormat).toBe('csv');
    expect(toBulkActionRun({ ...baseLog, errorFileName: 'Error_batch.json' }).errorFileFormat).toBe('json');
  });

  it('only offers cancel while the run is still pending', () => {
    expect(toBulkActionRun({ ...baseLog, statusId: 'DmlsPending' }).canCancel).toBe(true);
    expect(toBulkActionRun({ ...baseLog, statusId: 'DmlsRunning' }).canCancel).toBe(false);
    expect(toBulkActionRun(baseLog).canCancel).toBe(false);
  });

  it('reports an active run only while something is queued or processing', () => {
    expect(hasActiveRun([toBulkActionRun(baseLog)])).toBe(false);
    expect(hasActiveRun([toBulkActionRun({ ...baseLog, statusId: 'DmlsRunning' })])).toBe(true);
    expect(hasActiveRun([toBulkActionRun({ ...baseLog, statusId: 'DmlsPending' })])).toBe(true);
  });

  it('survives a log that has no record counts yet', () => {
    const run = toBulkActionRun({ ...baseLog, statusId: 'DmlsPending', totalRecordCount: null, failedRecordCount: null });
    expect(run.totalRecordCount).toBeNull();
    expect(run.successRecordCount).toBeNull();
    expect(run.failedRecordCount).toBe(0);
  });
});

describe('bulk action run queries', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockResolvedValue({ data: { dataManagerLogs: [], dataManagerLogsCount: 0 } });
  });

  it('asks only for the six order bulk-action configs, newest first', async () => {
    await fetchBulkActionRuns();

    const params = apiMock.mock.calls[0][0].params;
    expect(apiMock.mock.calls[0][0].url).toBe('admin/dataManager/details');
    expect(params.configId.split(',').sort()).toEqual([...BULK_ACTION_CONFIG_IDS].sort());
    expect(params.configId_op).toBe('in');
    expect(params.orderByField).toBe('-createdDate');
  });

  it('reads installed configs before offering a background upload', async () => {
    apiMock.mockResolvedValueOnce({ data: [bulkActions.park, { configId: bulkActions.shipDates.configId, importServiceName: 'stale.service' }] });
    expect(await fetchBulkActionConfigIds()).toEqual(['UPDATE_ORDER_PARKING']);
    expect(apiMock.mock.calls[0][0].params.configId_op).toBe('in');
  });

  it('asks the OMS to cancel a still-pending request', async () => {
    await cancelBulkActionRun('5001');

    const request = apiMock.mock.calls[0][0];
    expect(request.url).toBe('oms/orders/bulkRequests/5001/cancel');
    expect(request.method).toBe('POST');
  });
});
