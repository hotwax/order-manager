import { DateTime } from 'luxon';
import { commonUtil } from '@common';
import { OrderActionValidator } from '@/utils/OrderActionValidator';
import bulkActions from '@/config/bulkActions.json';

export type BulkActionKey = keyof typeof bulkActions;
export type BulkActionValues = Record<string, unknown>;
type CsvColumn = { name: string; type: string; required: boolean };

const actionKeys = Object.keys(bulkActions) as BulkActionKey[];
export const BULK_ACTION_CONFIG_IDS = Object.values(bulkActions).map((action) => action.configId);
const activityLabels = new Map(Object.values(bulkActions).map((action) => [action.configId, action.activityLabel]));

/** Which permission each action is gated on, so every page grants them the same way. */
const ACTION_PERMISSION: Record<BulkActionKey, 'update' | 'cancel' | 'createTask'> = {
  park: 'update',
  facility: 'update',
  shipMethod: 'update',
  shipDates: 'update',
  cancelItems: 'cancel',
  createTasks: 'createTask'
};

export type BulkActionPermissions = {
  canUpdate: boolean;
  canCancel: boolean;
  canCreateTask: boolean;
};

export function permittedBulkActions(page: string, permissions: BulkActionPermissions): BulkActionKey[] {
  const path = page.replace(/\/+$/, '');
  return actionKeys.filter((action) => {
    if (!bulkActions[action].pages.includes(path)) return false;
    if (ACTION_PERMISSION[action] === 'cancel') return permissions.canCancel;
    if (ACTION_PERMISSION[action] === 'createTask') return permissions.canCreateTask;
    return permissions.canUpdate;
  });
}

interface BulkItem {
  orderItemSeqId: string;
  itemStatusId: string;
  quantity: number | string;
}

interface BulkShipGroup {
  shipGroupSeqId: string;
  facilityId: string;
  facilityTypeId?: string;
  parentFacilityTypeId?: string;
  items: BulkItem[];
}

export interface BulkOrderDetail {
  orderId: string;
  orderStatusId: string;
  shipGroups?: BulkShipGroup[];
}

export function bulkActionTargets(action: BulkActionKey, order: BulkOrderDetail): BulkActionValues[] {
  const { rowSource } = bulkActions[action];
  const targets = new Map<string, BulkActionValues>();
  for (const group of order.shipGroups ?? []) {
    if (!group.shipGroupSeqId) throw new Error('Missing ship group ID');
    if (rowSource === 'shipGroup' || rowSource === 'approvedShipGroup') {
      if (rowSource === 'approvedShipGroup' && !group.items.some(item => item.itemStatusId === 'ITEM_APPROVED')) continue;
      targets.set(group.shipGroupSeqId, { orderId: order.orderId, shipGroupSeqId: group.shipGroupSeqId });
      continue;
    }

    const virtual = OrderActionValidator.isVirtualFacility({ ...group, facilityParentTypeId: group.parentFacilityTypeId });
    if (rowSource === 'approvedVirtualItem' && (order.orderStatusId !== 'ORDER_APPROVED' || !virtual)) continue;
    for (const item of group.items) {
      if (!item.orderItemSeqId || !item.itemStatusId) throw new Error('Missing order item identity or status');
      const identity = { orderId: order.orderId, orderItemSeqId: item.orderItemSeqId };
      if (rowSource === 'approvedVirtualItem') {
        if (item.itemStatusId === 'ITEM_APPROVED') {
          targets.set(item.orderItemSeqId, { ...identity, quantity: item.quantity, expectedSourceFacilityId: group.facilityId });
        }
      } else if (rowSource === 'openItem') {
        if (!OrderActionValidator.isItemTerminal({ statusId: item.itemStatusId })) {
          targets.set(item.orderItemSeqId, { ...identity, expectedItemStatusId: item.itemStatusId });
        }
      } else {
        throw new Error('Unknown row source: ' + rowSource);
      }
    }
  }
  return [...targets.values()];
}

export function buildBulkActionCsv(columns: readonly CsvColumn[], targets: readonly BulkActionValues[], values: BulkActionValues): Blob {
  if (!targets.length) throw new Error('No eligible rows');
  const data = targets.map(target => columns.map((column) => {
    const value = column.name in target ? target[column.name] : values[column.name];
    if (value == null || (typeof value === 'string' && !value.trim())) {
      if (column.required) throw new Error('Missing required CSV field: ' + column.name);
      return '';
    }
    if (column.type === 'decimal') {
      const decimal = String(value);
      if (!/^\d+(?:\.\d+)?$/.test(decimal) || Number(decimal) <= 0) throw new Error('Invalid quantity');
      return decimal;
    }
    if (typeof value !== 'string') throw new Error('Expected text for CSV field: ' + column.name);
    if (column.type === 'timestamp') {
      const date = DateTime.fromISO(value);
      if (!date.isValid) throw new Error('Invalid timestamp for CSV field: ' + column.name);
      return date.toFormat('yyyy-MM-dd HH:mm:ss');
    }
    if (column.type !== 'string') throw new Error('Unknown CSV field type: ' + column.type);
    // The OMS CSV reader treats backslash as an escape character even inside quoted cells.
    return value.replaceAll('\\', '\\\\');
  }));
  // Quote every cell so the OMS preserves surrounding whitespace and leading comment markers.
  return commonUtil.jsonToCsv({ fields: columns.map(({ name }) => name), data }, { parse: { quotes: true, newline: '\r\n' } });
}

export type BulkActionRunState = 'pending' | 'processing' | 'completed' | 'completedWithIssues' | 'failed' | 'cancelled' | 'unknown';

export type BulkActionRun = {
  logId: string;
  configId: string;
  actionName: string;
  statusId: string;
  state: BulkActionRunState;
  stateLabel: string;
  stateColor: string;
  submittedBy: string;
  submittedAt: string;
  totalRecordCount: number | null;
  failedRecordCount: number;
  successRecordCount: number | null;
  errorLogContentId: string | null;
  errorFileFormat: 'csv' | 'json';
  canCancel: boolean;
};

const STATE_PRESENTATION: Record<BulkActionRunState, { label: string; color: string }> = {
  unknown: { label: 'Unknown status', color: 'medium' },
  pending: { label: 'Queued', color: 'medium' },
  processing: { label: 'Processing', color: 'primary' },
  completed: { label: 'Completed', color: 'success' },
  completedWithIssues: { label: 'Completed with issues', color: 'warning' },
  failed: { label: 'Failed', color: 'danger' },
  cancelled: { label: 'Cancelled', color: 'medium' }
};

/** Statuses that are still moving, so the page keeps polling while any run is in one of them. */
export const ACTIVE_STATUS_IDS = ['DmlsPending', 'DmlsQueued', 'DmlsRunning', 'DmlsCancelRequested'];

/**
 * `DmlsFinished` only means the run reached the end — records may still have failed. The verdict is
 * the failed-record count, which is why "Completed" and "Completed with issues" share a status id.
 */
function runState(statusId: string, failedRecordCount: number): BulkActionRunState {
  if (statusId === 'DmlsPending' || statusId === 'DmlsQueued') return 'pending';
  if (statusId === 'DmlsRunning' || statusId === 'DmlsCancelRequested') return 'processing';
  if (statusId === 'DmlsCancelled') return 'cancelled';
  if (statusId === 'DmlsFailed' || statusId === 'DmlsCrashed') return 'failed';
  if (statusId !== 'DmlsFinished') return 'unknown';
  return failedRecordCount > 0 ? 'completedWithIssues' : 'completed';
}

export function toBulkActionRun(log: any): BulkActionRun {
  const statusId = String(log.statusId || '');
  const failedRecordCount = Number(log.failedRecordCount) || 0;
  const totalRecordCount = log.totalRecordCount == null ? null : Number(log.totalRecordCount);
  const state = runState(statusId, failedRecordCount);

  return {
    logId: String(log.logId || ''),
    configId: String(log.configId || ''),
    actionName: activityLabels.get(log.configId) || log.description || log.configId || '',
    statusId,
    state,
    stateLabel: STATE_PRESENTATION[state].label,
    stateColor: STATE_PRESENTATION[state].color,
    submittedBy: log.createdByUserLogin || '',
    submittedAt: log.createdDate || '',
    totalRecordCount,
    failedRecordCount,
    successRecordCount: totalRecordCount == null ? null : totalRecordCount - failedRecordCount,
    // Only a finished run has an error file worth offering.
    errorLogContentId: log.errorLogContentId ? String(log.errorLogContentId) : null,
    // Older uploads produced JSON error reports. Use the log's file metadata for both formats.
    errorFileFormat: /\.csv$/i.test(log.errorFileName || log.fileName || '') ? 'csv' : 'json',
    // MDM can only cancel a run the scheduled loader has not picked up yet.
    canCancel: statusId === 'DmlsPending'
  };
}

export function hasActiveRun(runs: BulkActionRun[]): boolean {
  return runs.some((run) => ACTIVE_STATUS_IDS.includes(run.statusId));
}
