<template>
  <ion-page>
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-menu-button />
        </ion-buttons>
        <ion-title>{{ translate(title) }}</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <SearchFilterCard
        v-model="searchQuery"
        :placeholder="translate(searchPlaceholder)"
        :show-clear="false"
        @clear="clearFilters"
      >
        <UniformFilterLayout @clear="clearFilters">
          <slot name="filters" />
          <ion-select
            v-model="searchFilters.channel"
            :label="translate('Sales channel')"
            label-placement="stacked"
            fill="outline"
            interface="popover"
            :interface-options="{ showBackdrop: false }"
          >
            <ion-select-option value="All">{{ translate('All sales channels') }}</ion-select-option>
            <ion-select-option v-for="option in salesChannels" :key="option.enumId" :value="option.enumId">
              {{ option.description || option.enumName || option.enumId }}
            </ion-select-option>
          </ion-select>
          <ion-select
            v-model="searchFilters.shipmentMethodTypeId"
            :label="translate('Shipping method')"
            label-placement="stacked"
            fill="outline"
            interface="popover"
            :interface-options="{ showBackdrop: false }"
          >
            <ion-select-option value="All">{{ translate('All methods') }}</ion-select-option>
            <ion-select-option v-for="option in shipmentMethodOptions" :key="option.id" :value="option.id">
              {{ option.label }}
            </ion-select-option>
          </ion-select>
          <DateFilterSelect
            v-model="searchFilters.dateFrom"
            :label="translate('Order date from')"
            :max="searchFilters.dateThru"
            outlined
          />
          <DateFilterSelect
            v-model="searchFilters.dateThru"
            :label="translate('Order date through')"
            :min="searchFilters.dateFrom"
            outlined
          />
        </UniformFilterLayout>
      </SearchFilterCard>

      <ion-progress-bar v-if="loading" type="indeterminate" />

      <ErrorState
        v-if="error"
        :title="translate('Could not load orders')"
        :message="error"
        retryable
        @retry="runSearch()"
      />

      <ion-list v-else>
        <!-- Hidden at zero, where the empty state says it better than "0 of 0". -->
        <ion-list-header v-if="searchResults.length" class="order-results-header">
          <span class="order-results-header-start">
            <ion-checkbox
              v-if="selectMode"
              :checked="allCurrentPageSelected"
              :indeterminate="someCurrentPageSelected && !allCurrentPageSelected"
              :aria-label="translate('Select all loaded orders')"
              @ionChange="toggleCurrentPageSelection($event.detail.checked)"
            />
          </span>
          <ion-label>{{ translate("{shown} of {count} matching orders", { shown: searchResults.length, count: searchTotal }) }}</ion-label>
          <OrderSortPopover v-model="searchSort" :trigger-id="sortTriggerId" />
          <ion-button fill="clear" size="small" @click="toggleSelectMode">
            {{ selectMode ? translate('Done') : translate('Select') }}
          </ion-button>
        </ion-list-header>
        <OrderRow
          v-for="order in searchResults"
          :key="order.id"
          :model="toSearchOrderRowViewModel(order)"
          :select-mode="selectMode"
          :selected="selectedOrderIds.includes(order.id)"
          @activate="handleOrderRowClick(order)"
          @selection-change="setOrderSelection(order.id, $event)"
        />
      </ion-list>

      <EmptyState
        v-if="!loading && !error && !searchResults.length"
        :title="translate(emptyTitle)"
        :message="translate(emptyMessage)"
      />

      <ion-infinite-scroll :disabled="!hasMore" @ionInfinite="loadMore">
        <ion-infinite-scroll-content loading-spinner="crescent" :loading-text="translate('Loading more orders')" />
      </ion-infinite-scroll>
    </ion-content>

    <BulkSelectionFooter
      v-if="selectMode"
      :count="selectedOrderIds.length"
      :disabled="loading || Boolean(error)"
      :build-csv="buildOrdersCsv"
      :filename="countKey ? `selected-${countKey}-orders.csv` : 'selected-orders.csv'"
      :actions="bulkActions"
    />
  </ion-page>
</template>

<script setup lang="ts">
import {
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
  IonLabel,
  IonList,
  IonListHeader,
  IonMenuButton,
  IonPage,
  IonProgressBar,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
  alertController,
  modalController,
  useIonRouter,
} from '@ionic/vue';
import { commonUtil, logger, translate } from '@common';
import { computed, onMounted, ref, watch } from 'vue';
import { useOrderDetailStore } from '@/store/orderDetail';
import { useOrderStore } from '@/store/order';
import { useOrderTaskStore } from '@/store/orderTask';
import { useProductStore } from '@/store/productStore';
import { useSeedData } from '@common/db';
import type { Order } from '@/types/order';
import AddOrderTaskModal from '@/components/tasks/AddOrderTaskModal.vue';
import EditShippingMethodModal from '@/components/fulfillment/EditShippingMethodModal.vue';
import RoutingGroupModal from '@/components/fulfillment/RoutingGroupModal.vue';
import FacilityModal from '@/components/fulfillment/FacilityModal.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import ErrorState from '@/components/common/ErrorState.vue';

const seed = useSeedData();
import DateFilterSelect from '@/components/common/DateFilterSelect.vue';
import SearchFilterCard from '@/components/common/SearchFilterCard.vue';
import UniformFilterLayout from '@/components/common/UniformFilterLayout.vue';
import BulkSelectionFooter from '@/components/common/BulkSelectionFooter.vue';
import { buildSelectedOrdersCsv } from '@/utils/findExport';
import OrderRow from '@/components/orders/OrderRow.vue';
import OrderSortPopover from '@/components/orders/OrderSortPopover.vue';
import { toSearchOrderRowViewModel } from '@/utils/orderRows';
import { showToast } from '@/utils';
import { HIDE_SHOPIFY_UNSYNCED_ACTIONS } from '@/config/featureFlags';
import Actions from '@/authorization/actions';
import { useUserStore } from '@/store/user';
import { OrderActionValidator } from '@/utils/OrderActionValidator';

type QueueGlobalAction = 'brokerSelected' | 'moveOpenItems';

// Oldest first by default: these queues are worked down, so the operator should land on
// the orders that have been waiting longest rather than on the freshest arrivals.
const DEFAULT_QUEUE_SORT = 'orderDate asc';

// Every queue page renders this component, and Ionic keeps both the outgoing and incoming
// page in the DOM during a route transition. A per-instance trigger id keeps one queue's
// button from opening another queue's popover.
let sortTriggerSequence = 0;

const props = defineProps<{
  // Facility IDs that scope this queue. This preset is always applied and is not user-removable.
  facilityIds: string[];
  title: string;
  searchPlaceholder: string;
  emptyTitle: string;
  emptyMessage: string;
  globalActions?: QueueGlobalAction[];
  status?: string | string[];
  // Preset order-date bounds. They seed the same filter inputs the user can
  // edit, so a caller can deep-link into one day of the queue.
  dateFrom?: string;
  dateThru?: string;
  // When set, this queue's total is published to the shared nav-count map so the
  // side menu can show it as a rollup badge (updated as a byproduct of searching).
  countKey?: string;
}>();
const emit = defineEmits<{
  (e: 'clearFilters'): void;
}>();
const orderDetailStore = useOrderDetailStore();
const orderStore = useOrderStore();

/** Facility type rows for the order rows' virtual-location checks; none while they cannot be read. */
function facilityTypeRows() {
  return seed.getFacilityTypes().catch(() => []);
}
const orderTaskStore = useOrderTaskStore();
const productStore = useProductStore();
const userStore = useUserStore();
// The same permissions Find orders checks for each bulk action.
const canCancelOrders = computed(() => userStore.hasPermission(Actions.APP_ORDER_CANCEL));
const canUpdateOrders = computed(() => userStore.hasPermission(Actions.APP_ORDER_UPDATE));
const canCreateOrderTasks = computed(() => userStore.hasPermission(Actions.APP_ORDER_TASK_CREATE));
const ionRouter = useIonRouter();

const PAGE_SIZE = 50;

const searchQuery = ref('');
const searchFilters = ref({
  channel: 'All',
  shipmentMethodTypeId: 'All',
  dateFrom: props.dateFrom || '',
  dateThru: props.dateThru || '',
});
const searchSort = ref(DEFAULT_QUEUE_SORT);
const sortTriggerId = `order-queue-sort-trigger-${++sortTriggerSequence}`;
const searchResults = ref<Order[]>([]);
const searchTotal = ref(0);
const pageIndex = ref(0);
const loading = ref(false);
const error = ref('');
const debounceTimer = ref<ReturnType<typeof setTimeout>>();
const selectMode = ref(false);
const selectedOrderIds = ref<string[]>([]);

const salesChannels = computed(() => seed.enumsByType('ORDER_SALES_CHANNEL'));
const shipmentMethodOptions = computed(() => seed.shipmentMethodOptions());
const selectedProductStoreId = computed(() => productStore.getCurrentProductStore?.productStoreId || 'All');
const hasMore = computed(() => searchResults.value.length < searchTotal.value);

const currentPageOrderIds = computed(() => searchResults.value.map((order) => order.id));
const allCurrentPageSelected = computed(() => {
  return currentPageOrderIds.value.length > 0 && currentPageOrderIds.value.every((orderId) => selectedOrderIds.value.includes(orderId));
});
const someCurrentPageSelected = computed(() => {
  return currentPageOrderIds.value.some((orderId) => selectedOrderIds.value.includes(orderId));
});

function hasGlobalAction(action: QueueGlobalAction): boolean {
  return props.globalActions?.includes(action) ?? false;
}

const bulkActions = computed(() => [
  ...(hasGlobalAction('brokerSelected')
    ? [{
        id: 'broker',
        label: translate('Broker selected'),
        fill: 'solid' as const,
        disabled: !canUpdateOrders.value,
        run: openBrokerSelectedModal
      }]
    : []),
  ...(hasGlobalAction('moveOpenItems')
    ? [{
        id: 'moveOpenItems',
        label: translate('Move open items'),
        disabled: !canUpdateOrders.value,
        run: openMoveOpenItemsModal
      }]
    : []),
  ...(!HIDE_SHOPIFY_UNSYNCED_ACTIONS
    ? [{
        id: 'cancelOrders',
        label: translate('Cancel open items'),
        destructive: true,
        disabled: !canCancelOrders.value,
        run: confirmCancelOrders
      }]
    : []),
  { id: 'shipping', label: translate('Edit shipping method'), disabled: !canUpdateOrders.value, run: openEditShippingMethodModal },
  { id: 'task', label: translate('Add task'), disabled: !canCreateOrderTasks.value, run: openAddTaskModal }
]);

function buildOrdersCsv() {
  return buildSelectedOrdersCsv(searchResults.value, selectedOrderIds.value);
}

onMounted(() => {
  runSearch();
});

watch(searchQuery, scheduleSearch);
watch(() => props.facilityIds, () => runSearch(), { deep: true });
watch(searchFilters, () => runSearch(), { deep: true });
watch(searchSort, () => runSearch());
watch(
  () => [props.dateFrom, props.dateThru],
  ([newDateFrom, newDateThru]) => {
    searchFilters.value.dateFrom = newDateFrom ? String(newDateFrom) : '';
    searchFilters.value.dateThru = newDateThru ? String(newDateThru) : '';
  }
);
watch(searchResults, (results) => {
  const currentOrderIds = new Set(results.map((order) => order.id));
  selectedOrderIds.value = selectedOrderIds.value.filter((orderId) => currentOrderIds.has(orderId));
}, { flush: 'sync' });

// The nav badge is a rollup of the whole queue, so only an unnarrowed search
// may publish it. Deep links from the funnel land here pre-filtered, and a
// filtered total would otherwise overwrite the badge with a smaller number.
const isWholeQueueSearch = computed(() =>
  !searchQuery.value.trim()
  && searchFilters.value.channel === 'All'
  && searchFilters.value.shipmentMethodTypeId === 'All'
  && !searchFilters.value.dateFrom
  && !searchFilters.value.dateThru
);

function toSearchParams(page: number) {
  return {
    queryString: searchQuery.value,
    channel: searchFilters.value.channel,
    shipmentMethodTypeId: searchFilters.value.shipmentMethodTypeId,
    productStoreId: selectedProductStoreId.value,
    facilityIds: props.facilityIds,
    dateFrom: searchFilters.value.dateFrom,
    dateThru: searchFilters.value.dateThru,
    sort: searchSort.value,
    pageSize: PAGE_SIZE,
    pageIndex: page,
    status: props.status,
    allocationSummary: {
      mode: 'queue-first' as const,
      queueFacilityIds: props.facilityIds
    }
  };
}

async function runSearch() {
  loading.value = true;
  error.value = '';
  try {
    const result = await orderStore.queryOrders(toSearchParams(0), await facilityTypeRows());
    pageIndex.value = 0;
    searchResults.value = result.orders;
    searchTotal.value = result.total;
    if (props.countKey && isWholeQueueSearch.value) orderStore.setNavCount(props.countKey, result.total);
  } catch (err: any) {
    error.value = err?.message || translate('Failed to load orders');
  } finally {
    loading.value = false;
  }
}

function scheduleSearch() {
  if (debounceTimer.value) clearTimeout(debounceTimer.value);
  debounceTimer.value = setTimeout(runSearch, 300);
}

async function loadMore(event: CustomEvent) {
  if (!loading.value && hasMore.value) {
    try {
      const nextPageIndex = pageIndex.value + 1;
      const result = await orderStore.queryOrders(toSearchParams(nextPageIndex), await facilityTypeRows());
      pageIndex.value = nextPageIndex;
      searchResults.value = [...searchResults.value, ...result.orders];
      searchTotal.value = result.total;
    } catch (err: any) {
      error.value = err?.message || translate('Failed to load orders');
    }
  }
  (event.target as HTMLIonInfiniteScrollElement).complete();
}

async function confirmCancelOrders() {
  const orderIds = [...selectedOrderIds.value];
  const alert = await alertController.create({
    header: translate('Cancel open items'),
    message: translate('This will cancel all open items for the {count} selected orders. This action cannot be undone.', { count: orderIds.length }),
    buttons: [
      { text: translate('Keep items'), role: 'cancel' },
      {
        text: translate('Cancel open items'),
        role: 'confirm',
        handler: async () => {
          try {
            await orderDetailStore.bulkCancelOrders(orderIds);
            await showToast(translate('Orders cancelled successfully.'));
            exitSelectMode();
            await runSearch();
          } catch(err) {
            const serverError = commonUtil.getErrorMessage(err);
            logger.error(err);
            await showToast(`${translate('Failed to cancel orders. Please try again.')} ${serverError}`);
          }
        },
      },
    ],
  });
  await alert.present();
}

async function openAddTaskModal() {
  const orderIds = [...selectedOrderIds.value];
  const modal = await modalController.create({ component: AddOrderTaskModal });
  await modal.present();
  const { data, role } = await modal.onWillDismiss();
  if (role !== 'confirm' || !data) return;
  try {
    await orderDetailStore.bulkCreateOrderTasks(orderIds, data);
    await showToast(translate('Tasks created successfully.'));
    exitSelectMode();
  } catch(err) {
    const serverError = commonUtil.getErrorMessage(err);
    logger.error(err);
    await showToast(`${translate('Failed to create tasks. Please try again.')} ${serverError}`);
  }
}

async function openEditShippingMethodModal() {
  const orderIds = [...selectedOrderIds.value];
  const modal = await modalController.create({ component: EditShippingMethodModal });
  await modal.present();
  const { data, role } = await modal.onWillDismiss();
  if (role !== 'confirm' || !data) return;
  try {
    await orderDetailStore.bulkUpdateShippingMethods(orderIds, data.carrierPartyId, data.shipmentMethodTypeId);
    await showToast(translate('Shipping method updated successfully.'));
    exitSelectMode();
    await runSearch();
  } catch(err) {
    const serverError = commonUtil.getErrorMessage(err);
    logger.error(err);
    await showToast(`${translate('Failed to update shipping method. Please try again.')} ${serverError}`);
  }
}

async function openBrokerSelectedModal() {
  const orderIds = [...selectedOrderIds.value];
  const productStoreId = productStore.getCurrentProductStore?.productStoreId;

  if (!productStoreId || productStoreId === 'All') {
    await showToast(translate('Select a product store before brokering orders.'));
    return;
  }

  const modal = await modalController.create({ component: RoutingGroupModal, componentProps: { productStoreId } });
  await modal.present();
  const { data: routingGroupId } = await modal.onWillDismiss();
  if (!routingGroupId) return;

  await brokerSelectedOrderShipGroups(orderIds, routingGroupId, productStoreId);
}

/**
 * Selected orders Order Detail would refuse to broker because they are not approved (#232). An
 * order whose row carries no status is left to the OMS to decide.
 */
function unapprovedOrderIds(orderIds: string[]) {
  const statusById = new Map(searchResults.value.map((order) => [order.id, order.statusId]));
  return orderIds.filter((orderId) => {
    const statusId = statusById.get(orderId);
    return !!statusId && !OrderActionValidator.isOrderApproved({ statusId });
  });
}

async function brokerSelectedOrderShipGroups(selectedIds: string[], routingGroupId: string, productStoreId: string) {
  const skippedOrderIds = unapprovedOrderIds(selectedIds);
  const orderIds = selectedIds.filter((orderId) => !skippedOrderIds.includes(orderId));
  if (skippedOrderIds.length) {
    await showToast(translate('{count} selected orders are not approved yet and were not brokered.', { count: skippedOrderIds.length }));
  }
  if (!orderIds.length) return;

  loading.value = true;
  try {
    const brokerableShipGroups = await brokerableShipGroupsForOrders(orderIds);
    if (!brokerableShipGroups.length) {
      await showToast(translate('No brokerable ship groups found for the selected orders.'));
      return;
    }

    const results = await Promise.allSettled(
      brokerableShipGroups.map((shipGroup) =>
        orderTaskStore.brokerShipGroup({
          routingGroupId,
          orderId: shipGroup.orderId,
          shipGroupSeqId: shipGroup.shipGroupSeqId,
          productStoreId,
        })
      )
    );
    const failedOrderIds = [...new Set(brokerableShipGroups
      .filter((_, index) => results[index].status === 'rejected')
      .map((shipGroup) => shipGroup.orderId))];
    const failureCount = results.filter((result) => result.status === 'rejected').length;
    const successCount = results.length - failureCount;

    if (successCount) {
      await showToast(translate('{count} ship groups brokered successfully.', { count: successCount }));
    }
    if (failureCount) {
      await showToast(translate('{count} ship groups could not be brokered. Please try again.', { count: failureCount }));
    }
    keepOnlyFailedSelected(failedOrderIds);
    if (successCount) await runSearch();
  } catch(err) {
    const serverError = commonUtil.getErrorMessage(err);
    logger.error(err);
    await showToast(`${translate('Failed to broker selected orders. Please try again.')} ${serverError}`);
  } finally {
    loading.value = false;
  }
}

/** Whether a facility is a queue or parking location, read from the facility rows once per sweep. */
async function virtualShipGroupCheck() {
  const facilityRows = await seed.getFacilities();
  const facilityById = new Map(facilityRows.map((row: any) => [row.facilityId, row]));
  const parentTypeByFacilityType = await seed.getFacilityParentTypeIds(
    facilityRows.map((row: any) => row.facilityTypeId),
  );
  return (shipGroup: any) => isVirtualShipGroup(shipGroup, facilityById, parentTypeByFacilityType);
}

async function brokerableShipGroupsForOrders(orderIds: string[]) {
  const isVirtual = await virtualShipGroupCheck();

  const shipGroupsByOrder = await Promise.all(
    orderIds.map(async (orderId) => ({
      orderId,
      shipGroups: await orderDetailStore.fetchOrderShipGroups(orderId),
    }))
  );

  return shipGroupsByOrder.flatMap(({ orderId, shipGroups }) =>
    shipGroups
      .filter((shipGroup: any) => isVirtual(shipGroup))
      .map((shipGroup) => ({ orderId, shipGroupSeqId: shipGroupSeqId(shipGroup) }))
      .filter((shipGroup) => shipGroup.shipGroupSeqId)
  );
}

async function openMoveOpenItemsModal() {
  const orderIds = [...selectedOrderIds.value];
  const modal = await modalController.create({ component: FacilityModal });
  await modal.present();
  const { data: toFacilityId } = await modal.onWillDismiss();
  if (!toFacilityId) return;

  const facilityName = seed.facility(toFacilityId)?.facilityName || toFacilityId;
  const alert = await alertController.create({
    header: translate('Move open items'),
    message: translate('Move the open items of the {count} selected orders to {facility}? Items already brokered to a facility, cancelled or completed are left unchanged.', { count: orderIds.length, facility: facilityName }),
    buttons: [
      { text: translate('Cancel'), role: 'cancel' },
      { text: translate('Move items'), role: 'confirm', handler: () => { void moveOpenItems(orderIds, toFacilityId, facilityName); } },
    ],
  });
  await alert.present();
}

async function moveOpenItems(orderIds: string[], toFacilityId: string, facilityName: string) {
  loading.value = true;
  try {
    const isVirtual = await virtualShipGroupCheck();
    const result = await orderDetailStore.bulkMoveOpenItems(orderIds, toFacilityId, (facilityId) => isVirtual({ facilityId }));

    if (result.movedItemCount) {
      await showToast(result.skippedItemCount
        ? translate('{count} items moved to {facility}, {skipped} skipped (not open in a queue).', { count: result.movedItemCount, skipped: result.skippedItemCount, facility: facilityName })
        : translate('{count} items moved to {facility}.', { count: result.movedItemCount, facility: facilityName }));
    } else if (!result.failedOrderIds.length) {
      await showToast(translate('The selected orders have no open items in a queue to move.'));
    }
    if (result.failedOrderIds.length) {
      await showToast(translate('Items on {count} orders could not be moved. Those orders are still selected so you can retry.', { count: result.failedOrderIds.length }));
    }
    keepOnlyFailedSelected(result.failedOrderIds);
    if (result.movedItemCount) await runSearch();
  } catch (err) {
    const serverError = commonUtil.getErrorMessage(err);
    logger.error(err);
    await showToast(`${translate('Failed to move open items. Please try again.')} ${serverError}`);
  } finally {
    loading.value = false;
  }
}

function shipGroupSeqId(shipGroup: any) {
  return shipGroup.shipGroupSeqId || shipGroup.id || '';
}

function isVirtualShipGroup(
  shipGroup: any,
  facilityById: Map<string, any>,
  parentTypeByFacilityType: Record<string, string>,
) {
  const facilityId = shipGroup.facilityId || shipGroup.facility?.facilityId || '';
  // `_NA_` is the brokering queue itself: virtual whatever its facility row says, as
  // isVirtualFacilityId in the order detail store already treats it.
  if (!facilityId || facilityId === '_NA_') return true;

  const facilityRow = facilityById.get(facilityId);
  const facilityTypeId = shipGroup.facilityTypeId || shipGroup.facility?.facilityTypeId || facilityRow?.facilityTypeId;
  // The parent type of the facility TYPE, not of the facility — the two are different fields.
  const parentTypeId = shipGroup.facilityParentTypeId
    || shipGroup.parentFacilityTypeId
    || parentTypeByFacilityType[facilityTypeId];

  return facilityTypeId === 'VIRTUAL_FACILITY' || parentTypeId === 'VIRTUAL_FACILITY';
}
function clearFilters() {
  searchQuery.value = '';
  selectedOrderIds.value = [];
  searchSort.value = DEFAULT_QUEUE_SORT;
  searchFilters.value = {
    channel: 'All',
    shipmentMethodTypeId: 'All',
    dateFrom: '',
    dateThru: '',
  };
  emit('clearFilters');
}

function exitSelectMode() {
  selectMode.value = false;
  selectedOrderIds.value = [];
}

// After a partial failure only the orders that need another try stay selected, so a retry
// never repeats work that already went through.
function keepOnlyFailedSelected(failedOrderIds: string[]) {
  if (failedOrderIds.length) selectedOrderIds.value = failedOrderIds;
  else exitSelectMode();
}

function toggleSelectMode() {
  if (selectMode.value) {
    exitSelectMode();
    return;
  }

  selectMode.value = true;
}

function toggleCurrentPageSelection(checked: boolean) {
  selectedOrderIds.value = checked ? [...currentPageOrderIds.value] : [];
}

function toggleOrderSelection(orderId: string) {
  if (!selectMode.value) return;
  setOrderSelection(orderId, !selectedOrderIds.value.includes(orderId));
}

function handleOrderRowClick(order: Order) {
  if (selectMode.value) {
    toggleOrderSelection(order.id);
    return;
  }

  ionRouter.push(orderDetailLink(order));
}

function setOrderSelection(orderId: string, checked: boolean) {
  if (checked) {
    if (!selectedOrderIds.value.includes(orderId)) selectedOrderIds.value = [...selectedOrderIds.value, orderId];
    return;
  }

  selectedOrderIds.value = selectedOrderIds.value.filter((selectedOrderId) => selectedOrderId !== orderId);
}

function orderDetailLink(order: Order) {
  return `/orders/${order.id}`;
}

</script>

<style scoped>
.order-results-header {
  align-items: center;
  display: flex;
  gap: var(--spacer-xs);
}

.order-results-header-start {
  display: flex;
  min-width: 24px;
}

</style>
