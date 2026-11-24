import { modalController, toastController, useIonRouter } from '@ionic/vue';
import { computed, ref, type Component } from 'vue';
import { commonUtil, logger, translate } from '@common';
import Actions from '@/authorization/actions';
import { useUserStore } from '@/store/user';
import { HIDE_SHOPIFY_UNSYNCED_ACTIONS } from '@/config/featureFlags';
import { fetchBulkActionConfigIds, submitBulkActionMdmFile } from '@/composables/useBulkRequests';
import AddOrderTaskModal from '@/components/tasks/AddOrderTaskModal.vue';
import CancelOpenItemsModal from '@/components/orders/CancelOpenItemsModal.vue';
import EditShipDatesModal from '@/components/orders/EditShipDatesModal.vue';
import EditShippingMethodModal from '@/components/fulfillment/EditShippingMethodModal.vue';
import FacilityModal from '@/components/fulfillment/FacilityModal.vue';
import {
  BULK_ACTION_CONFIGS,
  permittedBulkActions,
  cancelOpenItemsRecords,
  createOrderTaskRecords,
  parkOrderRecords,
  updateFacilityRecords,
  updateShipDatesRecords,
  updateShipMethodRecords,
  type BulkActionKey,
  type BulkActionRecord
} from '@/utils/bulkActions';
import { showToast } from '@/utils';

const ACTION_LABELS: Record<BulkActionKey, string> = {
  park: 'Park orders',
  facility: 'Change facility',
  shipMethod: 'Edit shipping method',
  shipDates: 'Edit ship dates',
  cancelItems: 'Cancel open items',
  createTasks: 'Add task'
};

type ExistingActions = Partial<Record<BulkActionKey, () => Promise<void>>>;
const allActions = Object.keys(ACTION_LABELS) as BulkActionKey[];
const packedActions: BulkActionKey[] = ['shipMethod', 'shipDates', 'createTasks'];

export function useOrderBulkActions(
  selectedIds: () => string[],
  onSubmitted: () => void,
  options: { packed?: boolean; existing?: ExistingActions } = {}
) {
  const user = useUserStore();
  const router = useIonRouter();
  const busy = ref(false);
  const permitted = computed(() => permittedBulkActions(options.packed ? packedActions : allActions, {
    canUpdate: user.hasPermission(Actions.APP_ORDER_UPDATE),
    canCancel: !HIDE_SHOPIFY_UNSYNCED_ACTIONS && user.hasPermission(Actions.APP_ORDER_CANCEL),
    canCreateTask: user.hasPermission(Actions.APP_ORDER_TASK_CREATE)
  }));
  const actions = computed(() => permitted.value.map((key) => ({
    id: key,
    label: translate(ACTION_LABELS[key]),
    destructive: key === 'cancelItems',
    disabled: busy.value,
    run: () => run(key)
  })));

  async function run(action: BulkActionKey) {
    const ids = [...new Set(selectedIds())];
    if (!ids.length || busy.value || !permitted.value.includes(action)) return;
    const instance = commonUtil.getOmsURL();
    busy.value = true;
    try {
      let unavailable = '';
      try {
        const configs = await fetchBulkActionConfigIds();
        if (!configs.includes(BULK_ACTION_CONFIGS[action])) unavailable = translate('This bulk action is not configured on this OMS.');
      } catch {
        unavailable = translate('Bulk action availability could not be verified on this OMS.');
      }
      if (instance !== commonUtil.getOmsURL() || !permitted.value.includes(action)) return;
      const existing = options.existing?.[action];
      if (unavailable && existing) {
        await existing();
        return;
      }
      const records = await collectRecords(action, ids, unavailable);
      if (!records || unavailable || instance !== commonUtil.getOmsURL() || !permitted.value.includes(action)) return;

      await submitBulkActionMdmFile(BULK_ACTION_CONFIGS[action], records, action);
      onSubmitted();
      const toast = await toastController.create({
        message: translate('Bulk request submitted for {count} order(s). View progress in Bulk actions.', { count: ids.length }),
        duration: 5000,
        buttons: [{ text: translate('View'), handler: () => { router.push('/bulk-actions'); } }]
      });
      await toast.present();
    } catch (error) {
      logger.error('Failed to submit bulk action', error);
      await showToast(translate('Could not confirm submission. Check Bulk actions before retrying.'));
    } finally {
      busy.value = false;
    }
  }
  return actions;
}

async function collectRecords(action: BulkActionKey, orderIds: string[], unavailable: string): Promise<BulkActionRecord[] | null> {
  if (action === 'park') {
    const facilityId = await pickFacility('virtual', translate('Park orders'), unavailable);
    return facilityId ? parkOrderRecords(orderIds, facilityId) : null;
  }

  if (action === 'facility') {
    const facilityId = await pickFacility('physical', translate('Change facility'), unavailable);
    return facilityId ? updateFacilityRecords(orderIds, facilityId) : null;
  }

  if (action === 'shipMethod') {
    const data = await promptModal(EditShippingMethodModal, { unavailable });
    return data ? updateShipMethodRecords(orderIds, data.carrierPartyId, data.shipmentMethodTypeId) : null;
  }

  if (action === 'shipDates') {
    const data = await promptModal(EditShipDatesModal, { orderCount: orderIds.length, unavailable });
    return data ? updateShipDatesRecords(orderIds, data.shipByDate) : null;
  }

  if (action === 'cancelItems') {
    const data = await promptModal(CancelOpenItemsModal, { orderCount: orderIds.length, unavailable });
    return data ? cancelOpenItemsRecords(orderIds, data.reason, data.comment) : null;
  }

  const task = await promptModal(AddOrderTaskModal, { unavailable });
  return task
    ? createOrderTaskRecords(orderIds, {
      workEffortTypeId: task.workEffortTypeId,
      workEffortPurposeTypeId: task.workEffortPurposeTypeId,
      workEffortName: task.workEffortName,
      description: task.description
    })
    : null;
}

// FacilityModal dismisses with the bare facility id and no role, so it cannot go through
// promptModal's role check.
async function pickFacility(scope: 'virtual' | 'physical', title: string, unavailable: string): Promise<string | null> {
  const modal = await modalController.create({
    component: FacilityModal,
    componentProps: { scope, title, unavailable }
  });
  await modal.present();
  const { data } = await modal.onWillDismiss();
  return data || null;
}

async function promptModal(component: Component, componentProps: Record<string, any> = {}): Promise<any | null> {
  const modal = await modalController.create({ component, componentProps });
  await modal.present();
  const { data, role } = await modal.onWillDismiss();
  return role === 'confirm' && data ? data : null;
}
