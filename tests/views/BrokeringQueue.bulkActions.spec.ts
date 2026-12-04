import { flushPromises, shallowMount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import BrokeringQueue from '@/views/BrokeringQueue.vue';

vi.mock('@common', () => ({
  translate: (value: string) => value,
}));

vi.mock('@ionic/vue', () => {
  const component = { template: '<div><slot /></div>' };
  return { IonSelect: component, IonSelectOption: component };
});

vi.mock('@/router', () => ({
  default: { currentRoute: { value: { query: {} } } },
}));

vi.mock('@/store/order', () => ({
  useOrderStore: () => ({ fetchBrokeringFacilities: vi.fn().mockResolvedValue([]) }),
}));

describe('BrokeringQueue bulk actions', () => {
  it('offers bulk brokering and moving open items from select mode', async () => {
    const wrapper = shallowMount(BrokeringQueue);
    await flushPromises();

    const queue = wrapper.findComponent({ name: 'OrderQueueList' });
    expect(queue.exists()).toBe(true);
    expect(queue.props('globalActions')).toEqual(['brokerSelected', 'moveOpenItems']);
    wrapper.unmount();
  });
});
