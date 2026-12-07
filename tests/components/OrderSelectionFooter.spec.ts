import { shallowMount } from '@vue/test-utils';
import { computed } from 'vue';
import { expect, it, vi } from 'vitest';
import BulkSelectionFooter from '@/components/common/BulkSelectionFooter.vue';
import OrderSelectionFooter from '@/components/orders/OrderSelectionFooter.vue';
import { useOrderBulkActions } from '@/composables/useOrderBulkActions';

vi.mock('@/composables/useOrderBulkActions', () => ({ useOrderBulkActions: vi.fn() }));

it('combines local and configured actions and passes the current selection to the bulk workflow', async () => {
  const submittedIds: string[][] = [];
  vi.mocked(useOrderBulkActions).mockImplementation((selected, done) => computed(() => [{
    id: 'shipDates', label: 'Edit ship dates', disabled: false, destructive: false,
    run: async () => { submittedIds.push([...selected()]); done(); }
  }]));
  const broker = { id: 'broker', label: 'Broker selected', run: vi.fn() };
  const wrapper = shallowMount(OrderSelectionFooter, { props: {
    selectedOrderIds: ['A'], actions: [broker], filename: 'orders.csv', buildCsv: () => 'Orders'
  } });
  await wrapper.setProps({ selectedOrderIds: ['B', 'C'] });
  const footer = wrapper.getComponent(BulkSelectionFooter);
  expect(footer.props('count')).toBe(2);
  const actions = footer.props('actions')!;
  expect(actions.map(a => a.id)).toEqual(['broker', 'shipDates']);
  await actions[1].run();
  expect(submittedIds).toEqual([['B', 'C']]);
  expect(wrapper.emitted('submitted')).toHaveLength(1);
  wrapper.unmount();
});
