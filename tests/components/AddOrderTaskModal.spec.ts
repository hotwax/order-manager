import { readBlob } from '../utils/readBlob';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { mount } from '@vue/test-utils';
import { modalController } from '@ionic/vue';
import Papa from 'papaparse';
import { ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import AddOrderTaskModal from '@/components/tasks/AddOrderTaskModal.vue';
import { useTaskAssignees } from '@/composables/useTaskAssignees';
import bulkActions from '@/config/bulkActions.json';
import { buildBulkActionCsv } from '@/utils/bulkActions';

vi.mock('@common/db', () => ({ useSeedData: () => ({ enumsByType: () => [] }) }));
vi.mock('@/composables/useTaskAssignees');

it('sends the selected party on each task row and allows clearing the assignment', async () => {
  const person = { partyId: 'OP_1', name: 'Order Operator', login: 'operator' };
  const supportsAssignment = ref<boolean>();
  vi.mocked(useTaskAssignees).mockReturnValue({
    people: ref([person]), supportsAssignment, loading: ref(false), failed: ref(false), load: vi.fn()
  });
  const dismiss = vi.spyOn(modalController, 'dismiss').mockResolvedValue(true);
  const wrapper = mount(AddOrderTaskModal, {
    global: { stubs: { IonPopover: {
      template: '<div><slot /></div>',
      mounted() { this.$el.dismiss = vi.fn(); }
    } } }
  });
  try {
    expect(wrapper.find('[data-testid="add-task-purpose-btn"]').exists()).toBe(false);
    const name = wrapper.get('[data-testid="add-task-name-input"]');
    await name.trigger('ionInput', { detail: { value: 'Review' } });
    const description = wrapper.get('ion-textarea');
    description.element.value = 'Check order';
    await description.trigger('ionInput');
    await wrapper.get('[data-testid="add-task-assignee-option-OP_1"]').trigger('click');
    const save = wrapper.get('ion-fab-button');
    expect(save.element.disabled).toBe(true);
    await save.trigger('click');
    expect(dismiss).not.toHaveBeenCalled();

    supportsAssignment.value = true;
    await wrapper.vm.$nextTick();
    expect(save.element.disabled).toBe(false);
    await save.trigger('click');
    const [task, role] = dismiss.mock.calls[0];
    expect(role).toBe('confirm');
    expect(task).toMatchObject({ workEffortName: 'Review', workEffortPurposeTypeId: 'ORD_HOLD_MANUAL', assigneePartyId: person.partyId });
    const groups = ['01', '02'].map(shipGroupSeqId => ({ orderId: 'ORDER_1', shipGroupSeqId }));
    const csv = buildBulkActionCsv(bulkActions.createTasks.columns, groups, task);
    expect(Papa.parse(await readBlob(csv), { header: true }).data).toMatchObject([
      { shipGroupSeqId: '01', assigneePartyId: 'OP_1' },
      { shipGroupSeqId: '02', assigneePartyId: 'OP_1' }
    ]);

    await wrapper.findAll('ion-item').find(option => option.text() === 'Unassigned')!.trigger('click');
    await save.trigger('click');
    expect(dismiss.mock.calls[1][0]).not.toHaveProperty('assigneePartyId');
  } finally {
    wrapper.unmount();
    dismiss.mockRestore();
  }
});

describe('AddOrderTaskModal canonical hold WorkEffort model (#345)', () => {
  const modal = readFileSync(resolve(process.cwd(), 'src/components/tasks/AddOrderTaskModal.vue'), 'utf8');
  const seed = readFileSync(resolve(process.cwd(), '../../common/db/composables/useSeedData.ts'), 'utf8');

  it('fixes the task type to RESOLVE_ONHOLD_ORDER', () => {
    // Poorti only excludes open hold tasks from ready-to-pick when the WorkEffort
    // type is RESOLVE_ONHOLD_ORDER, so tasks must always be created with it.
    expect(modal).toContain("const WORK_EFFORT_TYPE_ID = 'RESOLVE_ONHOLD_ORDER'");
    expect(modal).toContain('workEffortTypeId: WORK_EFFORT_TYPE_ID');
  });

  it('never exposes a task-type picker (no obsolete ORDER_HOLD leak)', () => {
    expect(modal).not.toContain("getEnumsByType('WorkEffortType')");
    expect(modal).not.toContain("loadEnumType('WorkEffortType')");
    expect(modal).not.toContain("translate('Select Task Type')");
    expect(modal).not.toContain('taskTypes');
  });

  it('scopes the purpose picker to the canonical hold purpose bucket', () => {
    expect(modal).toContain('seed.enumsByType(WORK_EFFORT_TYPE_ID)');
    // Enums are synced by the worker; there is no per-type fetch to trigger.
    expect(modal).not.toContain('loadEnumType(');
    expect(modal).not.toContain("getEnumsByParentType('WorkEffortPurposeType')");
  });

  it('supports the canonical manual purpose as the selected modal default', () => {
    expect(modal).toContain('defaultWorkEffortPurposeTypeId?: string');
    expect(modal).toContain("workEffortPurposeTypeId: props.defaultWorkEffortPurposeTypeId || 'ORD_HOLD_MANUAL'");
    // #399 renders the purpose picker as an icon popover (ion-select-option can't show
    // icons), so each option sets the canonical purpose id on click instead of via :value.
    expect(modal).toContain('@click="form.workEffortPurposeTypeId = option.enumId"');
  });

  it('only offers operator-created purposes in the ship-group modal', () => {
    expect(modal).toContain("new Set(['ORD_HOLD_MANUAL', 'ORD_HOLD_CUST_REQ'])");
    expect(modal).toContain('OPERATOR_HOLD_PURPOSE_IDS.has(purpose.enumId)');
    expect(modal).toContain('fraud is order-scoped');
  });

  it('stops loading the obsolete ORDER_HOLD task seed buckets', () => {
    // The seed layer no longer enumerates status/enum types at all — the worker syncs
    // every status and enum — so these buckets cannot leak back in.
    expect(seed).not.toContain('ORDER_HOLD_STATUS');
    expect(seed).not.toContain('ORDER_HOLD_PURPOSE');
  });
});
