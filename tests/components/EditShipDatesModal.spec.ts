import { mount } from '@vue/test-utils';
import { modalController } from '@ionic/vue';
import { expect, it, vi } from 'vitest';
import EditShipDatesModal from '@/components/orders/EditShipDatesModal.vue';

it('allows a single estimated delivery date and requires at least one date', async () => {
  const dismiss = vi.spyOn(modalController, 'dismiss').mockResolvedValue(true);
  const wrapper = mount(EditShipDatesModal, { props: { orderCount: 2 } });
  try {
    const fields = wrapper.findAll('ion-input');
    expect(fields.map(field => field.element.label)).toEqual([
      'Ship after', 'Ship by', 'Estimated ship date', 'Estimated delivery date'
    ]);
    const save = wrapper.get('ion-fab-button');
    expect(save.element.disabled).toBe(true);
    const delivery = fields[3];
    delivery.element.value = '2026-12-14';
    await delivery.trigger('ionInput');
    expect(save.element.disabled).toBe(false);
    await save.trigger('click');
    expect(dismiss).toHaveBeenCalledWith({ estimatedDeliveryDate: '2026-12-14' }, 'confirm');
    delivery.element.value = '';
    await delivery.trigger('ionInput');
    expect(save.element.disabled).toBe(true);
  } finally {
    dismiss.mockRestore();
    wrapper.unmount();
  }
});
