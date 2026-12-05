<template>
  <ion-header>
    <ion-toolbar>
      <ion-buttons slot="start">
        <ion-button @click="dismiss()" :aria-label="translate('Close')" :title="translate('Close')">
          <ion-icon slot="icon-only" :icon="closeOutline" />
        </ion-button>
      </ion-buttons>
      <ion-title>{{ title || translate('Add task') }}</ion-title>
    </ion-toolbar>
  </ion-header>

  <ion-content>
    <p v-if="props.unavailable" role="status" class="ion-padding-horizontal">{{ props.unavailable }}</p>
    <div class="task-form ion-padding">
      <ion-input
        data-testid="add-task-name-input"
        :label="requiredLabel('Task name')"
        label-placement="stacked"
        fill="outline"
        :placeholder="translate('Enter task name')"
        :value="form.workEffortName"
        required
        @ionInput="handleTaskNameInput($event.detail.value)"
      />
      <ion-select
        v-if="props.shipGroups && props.shipGroups.length > 1"
        data-testid="add-task-ship-groups-select"
        :label="requiredLabel('Ship groups')"
        label-placement="stacked"
        fill="outline"
        interface="popover"
        multiple
        :placeholder="translate('Select ship groups')"
        v-model="selectedShipGroupSeqIds"
      >
        <ion-select-option v-for="group in props.shipGroups" :key="group.id" :value="group.id">
          {{ group.label || group.id }}
        </ion-select-option>
      </ion-select>

      <div v-if="props.defaultWorkEffortPurposeTypeId" class="picker-field">
        <ion-input inert aria-hidden="true" readonly fill="outline" label-placement="stacked"
          :label="requiredLabel('Task purpose')" :value="selectedPurposeLabel">
          <ion-icon slot="end" :icon="chevronDownOutline" aria-hidden="true" />
        </ion-input>
        <button type="button" :id="purposeTrigger" data-testid="add-task-purpose-btn"
          :aria-label="[translate('Task purpose'), selectedPurposeLabel].join(', ')" aria-haspopup="dialog" />
        <ion-popover :trigger="purposeTrigger" size="cover" dismiss-on-select>
          <ion-content>
            <ion-list>
              <ion-item v-for="option in taskPurposes" :key="option.enumId" button :detail="false"
                @click="form.workEffortPurposeTypeId = option.enumId">
                <ion-icon v-if="getTaskPurposeIcon(option.enumId)" slot="start" :icon="getTaskPurposeIcon(option.enumId)" />
                <ion-label>{{ option.description || option.enumName || option.enumId }}</ion-label>
              </ion-item>
            </ion-list>
          </ion-content>
        </ion-popover>
      </div>

      <div class="picker-field">
        <ion-input inert aria-hidden="true" readonly fill="outline" label-placement="stacked"
          :label="translate('Assign to')" :value="assignee?.name || translate('Unassigned')">
          <ion-icon slot="end" :icon="chevronDownOutline" aria-hidden="true" />
        </ion-input>
        <button type="button" :id="assigneeTrigger" data-testid="add-task-assignee-btn"
          :aria-label="[translate('Assign to'), assignee?.name || translate('Unassigned')].join(', ')" aria-haspopup="dialog" />
        <ion-popover ref="assigneePopover" :trigger="assigneeTrigger" size="cover" @willPresent="load" @didDismiss="query = ''">
          <ion-content>
            <div class="ion-padding">
              <ion-input v-model="query" type="search" fill="outline" label-placement="stacked"
                :label="translate('Search by name or login')" data-testid="add-task-assignee-search" />
            </div>
            <ion-list lines="none">
              <ion-item button :detail="false" @click="chooseAssignee(null)">{{ translate('Unassigned') }}</ion-item>
              <ion-item v-if="loading" role="status">
                <ion-spinner slot="start" name="crescent" />{{ translate('Loading users') }}
              </ion-item>
              <ion-item v-else-if="failed" role="status">
                <ion-label>{{ translate('Could not load assignees.') }}</ion-label>
                <ion-button slot="end" fill="clear" @click="load">{{ translate('Retry') }}</ion-button>
              </ion-item>
              <ion-item v-else-if="!matchingPeople.length" role="status">{{ translate('No matching users') }}</ion-item>
              <ion-item v-for="person in matchingPeople" :key="person.partyId" button :detail="false"
                :data-testid="`add-task-assignee-option-${person.partyId}`" @click="chooseAssignee(person)">
                <ion-label>{{ person.name }}<p v-if="person.login !== person.name">{{ person.login }}</p></ion-label>
                <ion-icon v-if="person.partyId === assignee?.partyId" slot="end" :icon="checkmarkOutline" color="primary" />
              </ion-item>
            </ion-list>
          </ion-content>
        </ion-popover>
      </div>
      <ion-note v-if="assignee && !supportsAssignment" color="warning" role="status">
        {{ translate('This OMS needs an update to save an assignee. Choose Unassigned to continue.') }}
      </ion-note>

      <ion-textarea v-model="form.description" fill="outline" label-placement="stacked"
        :label="requiredLabel('Description')" :placeholder="translate('Enter description')" :rows="4" required
        data-testid="add-task-description-input" />
    </div>

    <ion-fab vertical="bottom" horizontal="end" slot="fixed">
      <ion-fab-button data-testid="add-task-save-btn" :disabled="!isValid" :aria-label="translate('Save')" @click="confirm()">
        <ion-icon :icon="saveOutline" />
      </ion-fab-button>
    </ion-fab>
  </ion-content>
</template>

<script setup lang="ts">
import {
  IonButton,
  IonButtons,
  IonContent,
  IonFab,
  IonFabButton,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonList,
  IonLabel,
  IonNote,
  IonSpinner,
  IonPopover,
  IonSelect,
  IonSelectOption,
  IonTextarea,
  IonTitle,
  IonToolbar,
  modalController,
} from '@ionic/vue';
import { checkmarkOutline, chevronDownOutline, closeOutline, saveOutline } from 'ionicons/icons';
import { computed, reactive, ref, useId, watch } from 'vue';
import { translate } from '@common';
import { useSeedData } from '@common/db';
import { requiredLabel } from '@/utils';
import { getTaskPurposeIcon } from '@/utils/taskPurposeIcons';
import { useTaskAssignees, type TaskAssignee } from '@/composables/useTaskAssignees';

const seed = useSeedData();
const { people, loading, failed, load, supportsAssignment } = useTaskAssignees();
const assignee = ref<TaskAssignee | null>(null);
const assigneeTrigger = useId();
const purposeTrigger = useId();
const assigneePopover = ref();
const query = ref('');
const matchingPeople = computed(() => {
  const term = query.value.trim().toLowerCase();
  return term ? people.value.filter(person => [person.name, person.login].some(value => value.toLowerCase().includes(term))) : people.value;
});

function chooseAssignee(person: TaskAssignee | null) {
  assignee.value = person;
  assigneePopover.value?.$el.dismiss();
}

const props = defineProps<{
  unavailable?: string;
  // Optional modal title (already localized by the caller); defaults to "Add task".
  title?: string;
  // When provided, the user can scope the task to one or more ship groups of an
  // order. Omitted for the generic bulk "Add task" flow, which keeps its old shape.
  shipGroups?: Array<{ id: string; label?: string }>;
  autoGenerateTaskName?: boolean;
  defaultOrderName?: string;
  defaultWorkEffortPurposeTypeId?: string;
}>();

const WORK_EFFORT_TYPE_ID = 'RESOLVE_ONHOLD_ORDER';
const OPERATOR_HOLD_PURPOSE_IDS = new Set(['ORD_HOLD_MANUAL', 'ORD_HOLD_CUST_REQ']);

const form = reactive({
  workEffortName: '',
  workEffortTypeId: WORK_EFFORT_TYPE_ID,
  workEffortPurposeTypeId: props.defaultWorkEffortPurposeTypeId || 'ORD_HOLD_MANUAL',
  description: '',
});

// Default to every ship group selected; only surfaced as a control when there
// is more than one to choose from.
const selectedShipGroupSeqIds = ref<string[]>(props.shipGroups?.map((shipGroup) => shipGroup.id) ?? []);
const taskNameEdited = ref(false);

// Address, reservation, and fraud purposes are created by their owning backend flows. In
// particular, fraud is order-scoped and must never be fanned out through this ship-group modal.
const taskPurposes = computed(() => seed.enumsByType(WORK_EFFORT_TYPE_ID)
  .filter((purpose: any) => OPERATOR_HOLD_PURPOSE_IDS.has(purpose.enumId)));

const selectedPurpose = computed(() => taskPurposes.value.find((option) => option.enumId === form.workEffortPurposeTypeId));
const selectedPurposeLabel = computed(() =>
  selectedPurpose.value
    ? (selectedPurpose.value.description || selectedPurpose.value.enumName || selectedPurpose.value.enumId)
    : translate('Select task purpose')
);
const generatedTaskName = computed(() => {
  if (!props.autoGenerateTaskName) return '';

  const orderName = props.defaultOrderName?.trim();
  const purpose = taskPurposes.value.find((option) => option.enumId === form.workEffortPurposeTypeId);
  const purposeName = purpose?.description || purpose?.enumName || purpose?.enumId;
  return [orderName, purposeName].filter(Boolean).join(' - ');
});

const isValid = computed(() => {
  if (props.unavailable || (assignee.value && !supportsAssignment.value)) return false;
  const detailsValid = !!(form.workEffortName.trim() && form.workEffortTypeId && form.workEffortPurposeTypeId && form.description.trim());
  if (props.shipGroups && props.shipGroups.length) {
    return detailsValid && selectedShipGroupSeqIds.value.length > 0;
  }
  return detailsValid;
});

watch(generatedTaskName, (taskName) => {
  if (!taskNameEdited.value) form.workEffortName = taskName;
}, { immediate: true });

function dismiss() {
  modalController.dismiss(null, 'cancel');
}

function handleTaskNameInput(value: string | null | undefined) {
  taskNameEdited.value = true;
  form.workEffortName = value ?? '';
}

function confirm() {
  if (!isValid.value) return;
  const payload: Record<string, any> = { ...form };
  if (assignee.value) payload.assigneePartyId = assignee.value.partyId;
  if (props.shipGroups) payload.shipGroupSeqIds = [...selectedShipGroupSeqIds.value];
  modalController.dismiss(payload, 'confirm');
}
</script>

<style scoped>
.task-form {
  display: grid;
  gap: var(--spacer-base);
  padding-bottom: 5rem;
}

.picker-field {
  position: relative;
}

.picker-field > button {
  position: absolute;
  inset: 0;
  width: 100%;
  background: transparent;
  cursor: pointer;
  border-radius: var(--ion-border-radius, 4px);
}

.picker-field > button:focus-visible {
  outline: 2px solid var(--ion-color-primary);
}
</style>
