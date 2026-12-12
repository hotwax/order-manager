import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OrderQueueList from '@/components/OrderQueueList.vue';

const mocks = vi.hoisted(() => ({
  alerts: [] as any[],
  modalResults: [] as any[],
  bulkMoveOpenItems: vi.fn(),
  fetchOrderShipGroups: vi.fn(),
  brokerShipGroup: vi.fn(),
  queryOrders: vi.fn(),
  showToast: vi.fn(),
  canUpdateOrders: true,
}));

vi.mock('@common', () => ({
  translate: (key: string, params: Record<string, unknown> = {}) =>
    key.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match)),
  commonUtil: { getErrorMessage: () => '' },
  logger: { error: vi.fn() },
}));

vi.mock('@ionic/vue', () => {
  const component = { template: '<div><slot /></div>' };
  return {
    IonButton: component, IonButtons: component, IonCheckbox: component, IonContent: component,
    IonHeader: component, IonInfiniteScroll: component, IonInfiniteScrollContent: component,
    IonLabel: component, IonList: component, IonListHeader: component, IonMenuButton: component,
    IonPage: component, IonProgressBar: component, IonSelect: component, IonSelectOption: component,
    IonTitle: component, IonToolbar: component,
    alertController: {
      create: vi.fn(async (options: any) => {
        mocks.alerts.push(options);
        return { present: vi.fn() };
      }),
    },
    modalController: {
      create: vi.fn(async () => ({
        present: vi.fn(),
        onWillDismiss: vi.fn(async () => ({ data: mocks.modalResults.shift() })),
      })),
    },
    useIonRouter: () => ({ push: vi.fn() }),
  };
});

const { childStub } = vi.hoisted(() => ({
  childStub: (name: string, props: string[] = []) => ({ default: { name, props, template: '<div />' } }),
}));
vi.mock('@/components/tasks/AddOrderTaskModal.vue', () => childStub('AddOrderTaskModal'));
vi.mock('@/components/fulfillment/EditShippingMethodModal.vue', () => childStub('EditShippingMethodModal'));
vi.mock('@/components/fulfillment/RoutingGroupModal.vue', () => childStub('RoutingGroupModal'));
vi.mock('@/components/fulfillment/FacilityModal.vue', () => childStub('FacilityModal'));
vi.mock('@/components/common/EmptyState.vue', () => childStub('EmptyState'));
vi.mock('@/components/common/ErrorState.vue', () => childStub('ErrorState'));
vi.mock('@/components/common/DateFilterSelect.vue', () => childStub('DateFilterSelect'));
vi.mock('@/components/common/SearchFilterCard.vue', () => childStub('SearchFilterCard'));
vi.mock('@/components/common/UniformFilterLayout.vue', () => childStub('UniformFilterLayout'));
vi.mock('@/components/common/BulkSelectionFooter.vue', () => childStub('BulkSelectionFooter', ['count', 'disabled', 'buildCsv', 'filename', 'actions']));
vi.mock('@/components/orders/OrderRow.vue', () => childStub('OrderRow'));
vi.mock('@/components/orders/OrderSortPopover.vue', () => childStub('OrderSortPopover'));

vi.mock('@common/db', () => ({
  useSeedData: () => ({
    enumsByType: () => [],
    shipmentMethodOptions: () => [],
    getFacilityTypes: async () => [],
    getFacilities: async () => [
      { facilityId: 'PARKING_A', facilityTypeId: 'PARKING', facilityName: 'Backorder parking' },
      { facilityId: 'STORE_1', facilityTypeId: 'RETAIL_STORE', facilityName: 'Main street' },
    ],
    getFacilityParentTypeIds: async () => ({ PARKING: 'VIRTUAL_FACILITY', RETAIL_STORE: 'PHYSICAL_STORE' }),
    facility: (facilityId: string) => (facilityId === 'PARKING_A' ? { facilityName: 'Backorder parking' } : undefined),
  }),
}));

vi.mock('@/store/orderDetail', () => ({
  useOrderDetailStore: () => ({
    bulkMoveOpenItems: mocks.bulkMoveOpenItems,
    fetchOrderShipGroups: mocks.fetchOrderShipGroups,
  }),
}));
vi.mock('@/store/order', () => ({
  useOrderStore: () => ({ queryOrders: mocks.queryOrders, setNavCount: vi.fn() }),
}));
vi.mock('@/store/orderTask', () => ({
  useOrderTaskStore: () => ({ brokerShipGroup: mocks.brokerShipGroup }),
}));
vi.mock('@/store/productStore', () => ({
  useProductStore: () => ({ getCurrentProductStore: { productStoreId: 'STORE' } }),
}));
vi.mock('@/store/user', () => ({
  useUserStore: () => ({ hasPermission: (permission: string) => permission !== 'ORDER_UPDATE' || mocks.canUpdateOrders }),
}));
vi.mock('@/authorization/actions', () => ({
  default: { APP_ORDER_CANCEL: 'ORDER_CANCEL', APP_ORDER_UPDATE: 'ORDER_UPDATE', APP_ORDER_TASK_CREATE: 'ORDER_TASK_CREATE' },
}));
vi.mock('@/utils', () => ({ showToast: mocks.showToast }));

const queueOrders = [
  { id: 'M1', statusId: 'ORDER_APPROVED' },
  { id: 'M2', statusId: 'ORDER_CREATED' },
  { id: 'M3', statusId: 'ORDER_APPROVED' },
];

async function mountQueue(globalActions?: string[]) {
  const wrapper = mount(OrderQueueList, {
    props: {
      facilityIds: ['_NA_'],
      title: 'Brokering queue',
      searchPlaceholder: 'Search',
      emptyTitle: 'Empty',
      emptyMessage: 'Empty',
      globalActions: globalActions as any,
    },
  });
  await flushPromises();
  return wrapper;
}

async function select(wrapper: any, orderIds: string[]) {
  wrapper.vm.toggleSelectMode();
  orderIds.forEach((orderId) => wrapper.vm.setOrderSelection(orderId, true));
  await flushPromises();
}

function footerAction(wrapper: any, id: string) {
  const actions = wrapper.findComponent({ name: 'BulkSelectionFooter' }).props('actions') as any[];
  return actions.find((action) => action.id === id);
}

const toasts = () => mocks.showToast.mock.calls.map(([message]) => message);

describe('OrderQueueList queue bulk actions', () => {
  beforeEach(() => {
    mocks.alerts.length = 0;
    mocks.modalResults.length = 0;
    mocks.canUpdateOrders = true;
    mocks.bulkMoveOpenItems.mockReset();
    mocks.fetchOrderShipGroups.mockReset();
    mocks.brokerShipGroup.mockReset().mockResolvedValue(undefined);
    mocks.queryOrders.mockReset().mockResolvedValue({ orders: queueOrders, total: queueOrders.length });
    mocks.showToast.mockReset();
  });

  it('adds Broker selected and Move open items only for a queue that asks for them', async () => {
    const plain = await mountQueue();
    await select(plain, ['M1']);
    const plainIds = (plain.findComponent({ name: 'BulkSelectionFooter' }).props('actions') as any[]).map((action) => action.id);
    expect(plainIds).toEqual(['shipping', 'task']);

    const brokering = await mountQueue(['brokerSelected', 'moveOpenItems']);
    await select(brokering, ['M1']);
    const ids = (brokering.findComponent({ name: 'BulkSelectionFooter' }).props('actions') as any[]).map((action) => action.id);
    expect(ids).toEqual(['broker', 'moveOpenItems', 'shipping', 'task']);
  });

  it('disables both actions without the order update permission', async () => {
    mocks.canUpdateOrders = false;
    const wrapper = await mountQueue(['brokerSelected', 'moveOpenItems']);
    await select(wrapper, ['M1']);

    expect(footerAction(wrapper, 'broker').disabled).toBe(true);
    expect(footerAction(wrapper, 'moveOpenItems').disabled).toBe(true);
  });

  it('confirms the destination, moves the selected orders, and clears the selection when every order succeeds', async () => {
    mocks.bulkMoveOpenItems.mockResolvedValue({ movedItemCount: 3, skippedItemCount: 1, failedOrderIds: [] });
    const wrapper: any = await mountQueue(['moveOpenItems']);
    await select(wrapper, ['M1', 'M3']);
    mocks.modalResults.push('PARKING_A');

    await footerAction(wrapper, 'moveOpenItems').run();
    await flushPromises();
    expect(mocks.alerts[0].message).toBe('Move the open items of the 2 selected orders to Backorder parking? Items already brokered to a facility, cancelled or completed are left unchanged.');
    expect(mocks.bulkMoveOpenItems).not.toHaveBeenCalled();

    mocks.alerts[0].buttons.find((button: any) => button.role === 'confirm').handler();
    await flushPromises();

    expect(mocks.bulkMoveOpenItems).toHaveBeenCalledWith(['M1', 'M3'], 'PARKING_A', expect.any(Function));
    const isQueue = mocks.bulkMoveOpenItems.mock.calls[0][2];
    expect([isQueue('PARKING_A'), isQueue('_NA_'), isQueue('STORE_1'), isQueue('')]).toEqual([true, true, false, true]);
    expect(toasts()).toEqual(['3 items moved to Backorder parking, 1 skipped (not open in a queue).']);
    expect(wrapper.vm.selectMode).toBe(false);
    expect(wrapper.vm.selectedOrderIds).toEqual([]);
    expect(mocks.queryOrders).toHaveBeenCalledTimes(2);
  });

  it('keeps only the orders that failed selected after a partial move', async () => {
    mocks.bulkMoveOpenItems.mockResolvedValue({ movedItemCount: 2, skippedItemCount: 0, failedOrderIds: ['M3'] });
    const wrapper: any = await mountQueue(['moveOpenItems']);
    await select(wrapper, ['M1', 'M3']);
    mocks.modalResults.push('PARKING_A');

    await footerAction(wrapper, 'moveOpenItems').run();
    await flushPromises();
    mocks.alerts[0].buttons.find((button: any) => button.role === 'confirm').handler();
    await flushPromises();

    expect(toasts()).toEqual([
      '2 items moved to Backorder parking.',
      'Items on 1 orders could not be moved. Those orders are still selected so you can retry.',
    ]);
    expect(wrapper.vm.selectMode).toBe(true);
    expect(wrapper.vm.selectedOrderIds).toEqual(['M3']);
    expect(mocks.queryOrders).toHaveBeenCalledTimes(2);
  });

  it('says so when nothing on the selection could be moved', async () => {
    mocks.bulkMoveOpenItems.mockResolvedValue({ movedItemCount: 0, skippedItemCount: 4, failedOrderIds: [] });
    const wrapper: any = await mountQueue(['moveOpenItems']);
    await select(wrapper, ['M1']);
    mocks.modalResults.push('PARKING_A');

    await footerAction(wrapper, 'moveOpenItems').run();
    await flushPromises();
    mocks.alerts[0].buttons.find((button: any) => button.role === 'confirm').handler();
    await flushPromises();

    expect(toasts()).toEqual(['The selected orders have no open items in a queue to move.']);
    expect(mocks.queryOrders).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the destination picker is closed without a queue', async () => {
    const wrapper: any = await mountQueue(['moveOpenItems']);
    await select(wrapper, ['M1']);

    await footerAction(wrapper, 'moveOpenItems').run();
    await flushPromises();

    expect(mocks.alerts).toEqual([]);
    expect(mocks.bulkMoveOpenItems).not.toHaveBeenCalled();
    expect(wrapper.vm.selectedOrderIds).toEqual(['M1']);
  });

  it('skips selected orders that are not approved instead of brokering them', async () => {
    mocks.fetchOrderShipGroups.mockResolvedValue([{ shipGroupSeqId: '00001', facilityId: '_NA_' }]);
    const wrapper: any = await mountQueue(['brokerSelected']);
    await select(wrapper, ['M1', 'M2']);
    mocks.modalResults.push('ROUTING_GROUP');

    await footerAction(wrapper, 'broker').run();
    await flushPromises();

    expect(mocks.fetchOrderShipGroups.mock.calls.map(([orderId]) => orderId)).toEqual(['M1']);
    expect(mocks.brokerShipGroup).toHaveBeenCalledOnce();
    expect(mocks.brokerShipGroup).toHaveBeenCalledWith({ routingGroupId: 'ROUTING_GROUP', orderId: 'M1', shipGroupSeqId: '00001', productStoreId: 'STORE' });
    expect(toasts()).toEqual([
      '1 selected orders are not approved yet and were not brokered.',
      '1 ship groups brokered successfully.',
    ]);
  });

  it('keeps only the orders whose ship groups failed to broker selected', async () => {
    mocks.fetchOrderShipGroups.mockResolvedValue([{ shipGroupSeqId: '00001', facilityId: '_NA_' }]);
    mocks.brokerShipGroup.mockImplementation(async ({ orderId }: any) => {
      if (orderId === 'M3') throw new Error('boom');
    });
    const wrapper: any = await mountQueue(['brokerSelected']);
    await select(wrapper, ['M1', 'M3']);
    mocks.modalResults.push('ROUTING_GROUP');

    await footerAction(wrapper, 'broker').run();
    await flushPromises();

    expect(toasts()).toEqual([
      '1 ship groups brokered successfully.',
      '1 ship groups could not be brokered. Please try again.',
    ]);
    expect(wrapper.vm.selectMode).toBe(true);
    expect(wrapper.vm.selectedOrderIds).toEqual(['M3']);
  });
});
