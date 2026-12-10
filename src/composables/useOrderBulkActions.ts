import { modalController, toastController, useIonRouter } from '@ionic/vue';
import { computed, ref, type Component } from 'vue';
import { useRoute } from 'vue-router';
import bulkActions from '@/config/bulkActions.json';
import { commonUtil, logger, translate } from '@common';
import Actions from '@/authorization/actions';
import { useUserStore } from '@/store/user';
import { HIDE_SHOPIFY_UNSYNCED_ACTIONS } from '@/config/featureFlags';
import { fetchBulkActionConfigIds, fetchBulkActionTargets, submitBulkActionMdmFile } from '@/composables/useBulkRequests';
import AddOrderTaskModal from '@/components/tasks/AddOrderTaskModal.vue';
import CancelOpenItemsModal from '@/components/orders/CancelOpenItemsModal.vue';
import EditShipDatesModal from '@/components/orders/EditShipDatesModal.vue';
import EditShippingMethodModal from '@/components/fulfillment/EditShippingMethodModal.vue';
import FacilityModal from '@/components/fulfillment/FacilityModal.vue';
import { buildBulkActionCsv, permittedBulkActions, type BulkActionKey, type BulkActionValues } from '@/utils/bulkActions';
import { showToast } from '@/utils';

export type ExistingActions = Partial<Record<BulkActionKey, () => Promise<void>>>;

export function useOrderBulkActions(
  selectedIds: () => string[],
  onSubmitted: () => void,
  options: { existing?: ExistingActions } = {}
) {
  const user = useUserStore();
  const router = useIonRouter();
  const route = useRoute();
  const busy = ref(false);
  const permitted = computed(() => permittedBulkActions(route.path, {
    canUpdate: user.hasPermission(Actions.APP_ORDER_UPDATE),
    canCancel: !HIDE_SHOPIFY_UNSYNCED_ACTIONS && user.hasPermission(Actions.APP_ORDER_CANCEL),
    canCreateTask: user.hasPermission(Actions.APP_ORDER_TASK_CREATE)
  }));
  const actions = computed(() => permitted.value.map((key) => ({
    id: key,
    label: translate(bulkActions[key].label),
    destructive: key === 'cancelItems',
    disabled: busy.value,
    run: () => run(key)
  })));

  async function run(action: BulkActionKey) {
    const ids = [...new Set(selectedIds())];
    if (!ids.length || busy.value || !permitted.value.includes(action)) return;
    const instance = commonUtil.getOmsURL();
    const page = route.path;
    const isCurrent = () => page === route.path && instance === commonUtil.getOmsURL() && permitted.value.includes(action);
    busy.value = true;
    try {
      let unavailable = '';
      try {
        const configs = await fetchBulkActionConfigIds();
        if (!configs.includes(bulkActions[action].configId)) unavailable = translate('This bulk action is not configured on this OMS.');
      } catch {
        unavailable = translate('Bulk action availability could not be verified on this OMS.');
      }
      if (!isCurrent()) return;
      const existing = options.existing?.[action];
      if (unavailable && existing) {
        await existing();
        return;
      }
      const values = await collectValues(action, ids.length, unavailable);
      if (!values || unavailable || !isCurrent()) return;

      let resolved;
      try {
        resolved = await fetchBulkActionTargets(action, ids, isCurrent);
      } catch (error) {
        logger.error('Could not load selected order rows', error);
        if (isCurrent()) await showToast(translate('Could not load the selected orders. No file was submitted.'));
        return;
      }
      if (!resolved || !isCurrent()) return;
      const { targets, emptyOrders } = resolved;
      if (!targets.length) {
        await showToast(translate('No eligible rows for the selected orders.'));
        return;
      }

      let csv: Blob;
      try {
        csv = buildBulkActionCsv(bulkActions[action].columns, targets, values);
      } catch (error) {
        logger.error('Invalid bulk action CSV', error);
        await showToast(translate('Could not create the CSV. Check the required fields.'));
        return;
      }
      await submitBulkActionMdmFile(action, csv);
      onSubmitted();
      const toast = await toastController.create({
        message: emptyOrders
          ? translate('Submitted {count} row(s). {skipped} order(s) had no eligible rows.', { count: targets.length, skipped: emptyOrders })
          : translate('Submitted {count} row(s). View progress in Bulk actions.', { count: targets.length }),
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

async function collectValues(action: BulkActionKey, orderCount: number, unavailable: string): Promise<BulkActionValues | null> {
  switch (action) {
    case 'park':
    case 'facility': {
      const scope = action === 'park' ? 'virtual' : 'physical';
      const facilityId = await pickFacility(scope, translate(bulkActions[action].label), unavailable);
      return facilityId ? { facilityId } : null;
    }
    case 'shipMethod':
      return promptModal(EditShippingMethodModal, { unavailable });
    case 'shipDates':
      return promptModal(EditShipDatesModal, { orderCount, unavailable });
    case 'cancelItems':
      return promptModal(CancelOpenItemsModal, { orderCount, unavailable });
    case 'createTasks':
      return promptModal(AddOrderTaskModal, { unavailable });
  }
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

async function promptModal(component: Component, componentProps: Record<string, any> = {}): Promise<BulkActionValues | null> {
  const modal = await modalController.create({ component, componentProps });
  await modal.present();
  const { data, role } = await modal.onWillDismiss();
  return role === 'confirm' && data ? data : null;
}
