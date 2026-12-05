import { flushPromises, mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import FacilityModal from '@/components/fulfillment/FacilityModal.vue';

const fetchPhysicalFacilities = vi.hoisted(() => vi.fn());
vi.mock('@/composables/usePhysicalFacilityOptions', () => ({
  usePhysicalFacilityOptions: () => ({ fetchPhysicalFacilities }),
}));
vi.mock('@/store/order', () => ({ useOrderStore: vi.fn() }));
vi.mock('@common', () => ({ logger: console, translate: (key: string) => key }));

it('filters on input, including text entered before facilities finish loading', async () => {
  const facilities = [
    { facilityId: 'DC_WEST-01', facilityName: 'Distribution Center' },
    { facilityId: 'STORE', facilityName: 'Downtown' },
  ];
  let finishLoading!: (rows: typeof facilities) => void;
  fetchPhysicalFacilities.mockReturnValue(new Promise((resolve) => { finishLoading = resolve; }));
  const wrapper = mount(FacilityModal, { props: { scope: 'physical' } });
  const search = wrapper.get('ion-searchbar');
  async function type(value: string) {
    (search.element as HTMLIonSearchbarElement).value = value;
    await search.trigger('ionInput');
  }
  const options = () => wrapper.findAll('ion-radio').map((radio) => radio.text());

  await type('_wEsT-');
  finishLoading(facilities);
  await flushPromises();
  expect(options()).toHaveLength(1);
  expect(options()[0]).toContain('DC_WEST-01');

  await type('down');
  expect(options()).toHaveLength(1);
  expect(options()[0]).toContain('Downtown');
  await type('missing');
  expect(wrapper.text()).toContain('No facilities found');
  await type('');
  expect(options()).toHaveLength(2);
  expect(fetchPhysicalFacilities).toHaveBeenCalledTimes(1);
  wrapper.unmount();
});
