import { mount } from '@vue/test-utils';
import { modalController } from '@ionic/vue';
import { afterEach, expect, it, vi } from 'vitest';
import CancelOpenItemsModal from '@/components/orders/CancelOpenItemsModal.vue';

afterEach(() => vi.restoreAllMocks());

it('cancels without inventory variance and preserves the optional operator note', async () => {
  const dismiss = vi.spyOn(modalController, 'dismiss').mockResolvedValue(true);
  const wrapper = mount(CancelOpenItemsModal, { props: { orderCount: 2 } });
  expect(wrapper.find('ion-radio-group').exists()).toBe(false);
  const note = wrapper.get('ion-textarea');
  note.element.value = '  Requested by customer  ';
  await note.trigger('ionInput');
  await wrapper.get('ion-fab-button').trigger('click');
  expect(dismiss).toHaveBeenCalledWith({ reason: 'NO_VARIANCE_LOG', comment: 'Requested by customer' }, 'confirm');
  await wrapper.setProps({ unavailable: 'Not configured' });
  await wrapper.get('ion-fab-button').trigger('click');
  expect(dismiss).toHaveBeenCalledOnce();
  wrapper.unmount();
});
