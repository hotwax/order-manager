import { beforeEach, describe, expect, it, vi } from 'vitest';
import { modalController, toastController } from '@ionic/vue';
import { fetchBulkActionConfigIds, submitBulkActionMdmFile } from '@/composables/useBulkRequests';
import { useOrderBulkActions } from '@/composables/useOrderBulkActions';

vi.mock('@/store/user', () => ({ useUserStore: () => ({ hasPermission: () => true }) }));
vi.mock('@/composables/useBulkRequests', () => ({
  fetchBulkActionConfigIds: vi.fn(),
  submitBulkActionMdmFile: vi.fn()
}));
vi.mock('@ionic/vue', async (importOriginal) => ({
  ...await importOriginal<typeof import('@ionic/vue')>(),
  modalController: { create: vi.fn() },
  toastController: { create: vi.fn() },
  useIonRouter: () => ({ push: vi.fn() })
}));

describe('bulk actions on order selections', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(modalController.create).mockResolvedValue({
      present: vi.fn(), onWillDismiss: async () => ({ data: { shipByDate: '2026-12-10' }, role: 'confirm' })
    } as any);
    vi.mocked(toastController.create).mockResolvedValue({ present: vi.fn() } as any);
  });

  it('keeps the existing action available on an instance without the matching config', async () => {
    vi.mocked(fetchBulkActionConfigIds).mockResolvedValue([]);
    const existing = { createTasks: vi.fn() };
    const actions = useOrderBulkActions(() => ['A'], vi.fn(), { existing });
    await actions.value.find((action) => action.id === 'createTasks')!.run();
    expect(existing.createTasks).toHaveBeenCalledOnce();
    expect(submitBulkActionMdmFile).not.toHaveBeenCalled();
  });

  it('previews a missing configuration without uploading, even if the dialog returns data', async () => {
    vi.mocked(fetchBulkActionConfigIds).mockResolvedValue([]);
    const submitted = vi.fn();
    const actions = useOrderBulkActions(() => ['A'], submitted);
    await actions.value.find((action) => action.id === 'shipDates')!.run();
    expect(modalController.create).toHaveBeenCalledWith(expect.objectContaining({
      componentProps: expect.objectContaining({ orderCount: 1, unavailable: expect.any(String) })
    }));
    expect(submitBulkActionMdmFile).not.toHaveBeenCalled();
    expect(submitted).not.toHaveBeenCalled();
  });

  it('queues one file with the distinct selected orders on a configured instance', async () => {
    vi.mocked(fetchBulkActionConfigIds).mockResolvedValue(['UPDATE_ORDER_SHIP_DATES']);
    const submitted = vi.fn();
    const actions = useOrderBulkActions(() => ['A', 'B', 'A'], submitted);
    await actions.value.find((action) => action.id === 'shipDates')!.run();
    expect(submitBulkActionMdmFile).toHaveBeenCalledOnce();
    expect(submitBulkActionMdmFile).toHaveBeenCalledWith('UPDATE_ORDER_SHIP_DATES', [
      { orderId: 'A', shipByDate: '2026-12-10 00:00:00' },
      { orderId: 'B', shipByDate: '2026-12-10 00:00:00' }
    ], 'shipDates');
    expect(submitted).toHaveBeenCalledOnce();
  });

  it('keeps the current cancellation flag and packed-order restrictions', () => {
    const all = useOrderBulkActions(() => ['A'], vi.fn());
    const packed = useOrderBulkActions(() => ['A'], vi.fn(), { packed: true });
    expect(all.value.map(({ id }) => id)).not.toContain('cancelItems');
    expect(packed.value.map(({ id }) => id)).toEqual(['shipMethod', 'shipDates', 'createTasks']);
  });
});
