import { readBlob } from '../utils/readBlob';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { modalController, toastController } from '@ionic/vue';
import { fetchBulkActionConfigIds, fetchBulkActionTargets, submitBulkActionMdmFile } from '@/composables/useBulkRequests';
import { useOrderBulkActions } from '@/composables/useOrderBulkActions';

const route = vi.hoisted(() => ({ path: '/orders' }));
vi.mock('vue-router', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-router')>(), useRoute: () => route
}));
vi.mock('@/store/user', () => ({ useUserStore: () => ({ hasPermission: () => true }) }));
vi.mock('@/composables/useBulkRequests', () => ({
  fetchBulkActionConfigIds: vi.fn(),
  fetchBulkActionTargets: vi.fn(),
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
    route.path = '/orders';
    vi.mocked(fetchBulkActionTargets).mockResolvedValue({ targets: [
      { orderId: 'A', shipGroupSeqId: '01' }, { orderId: 'A', shipGroupSeqId: '02' }
    ], emptyOrders: 1 });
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
    expect(fetchBulkActionTargets).toHaveBeenCalledWith('shipDates', ['A', 'B'], expect.any(Function));
    expect(submitBulkActionMdmFile).toHaveBeenCalledOnce();
    const [action, csv] = vi.mocked(submitBulkActionMdmFile).mock.calls[0];
    expect(action).toBe('shipDates');
    expect(await readBlob(csv)).toBe(
      '"orderId","shipGroupSeqId","shipAfterDate","shipByDate","estimatedShipDate","estimatedDeliveryDate"\r\n"A","01","","2026-12-10 00:00:00","",""\r\n"A","02","","2026-12-10 00:00:00","",""'
    );
    expect(submitted).toHaveBeenCalledOnce();
  });

  it('does not submit the selection after the operator leaves its page', async () => {
    vi.mocked(fetchBulkActionConfigIds).mockResolvedValue(['UPDATE_ORDER_SHIP_DATES']);
    vi.mocked(modalController.create).mockResolvedValue({
      present: vi.fn(),
      onWillDismiss: async () => {
        route.path = '/packed';
        return { data: { shipByDate: '2026-12-10' }, role: 'confirm' };
      }
    } as any);
    const actions = useOrderBulkActions(() => ['A'], vi.fn());
    await actions.value.find((action) => action.id === 'shipDates')!.run();
    expect(submitBulkActionMdmFile).not.toHaveBeenCalled();
  });

  it('keeps the current cancellation flag and packed-order restrictions', () => {
    const all = useOrderBulkActions(() => ['A'], vi.fn());
    expect(all.value.map(({ id }) => id)).not.toContain('cancelItems');
    route.path = '/packed';
    const packed = useOrderBulkActions(() => ['A'], vi.fn());
    expect(packed.value.map(({ id }) => id)).toEqual(['shipMethod', 'shipDates', 'createTasks']);
  });
});
