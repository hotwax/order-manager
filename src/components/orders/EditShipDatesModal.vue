<template>
  <ion-header>
    <ion-toolbar>
      <ion-buttons slot="start">
        <ion-button data-testid="bulk-ship-dates-close-btn" @click="dismiss()" :aria-label="translate('Close')">
          <ion-icon slot="icon-only" :icon="closeOutline" />
        </ion-button>
      </ion-buttons>
      <ion-title>{{ translate('Ship group dates') }}</ion-title>
    </ion-toolbar>
  </ion-header>

  <ion-content>
    <p v-if="props.unavailable" role="status" class="ion-padding-horizontal">{{ props.unavailable }}</p>
    <ion-list lines="none">
      <ion-item>
        <ion-label>
          {{ translate('Choose the dates to update on every ship group of the selected orders ({count}). Blank fields keep their current dates.', { count: props.orderCount }) }}
        </ion-label>
      </ion-item>
      <ion-item v-for="column in dateColumns" :key="column.name">
        <ion-input :data-testid="column.name === 'shipByDate' ? 'bulk-ship-dates-date-input' : `bulk-ship-dates-${column.name}-input`"
          :label="translate(column.label ?? column.name)"
          label-placement="stacked"
          type="date"
          v-model="dates[column.name]"
        />
      </ion-item>
    </ion-list>

    <ion-fab vertical="bottom" horizontal="end" slot="fixed">
      <ion-fab-button data-testid="bulk-ship-dates-save-btn" :disabled="!canSave" @click="confirm()" :aria-label="translate('Save')">
        <ion-icon :icon="saveOutline" />
      </ion-fab-button>
    </ion-fab>
  </ion-content>
</template>

<script setup lang="ts">
import { IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonTitle, IonToolbar, modalController } from '@ionic/vue';
import { closeOutline, saveOutline } from 'ionicons/icons';
import { computed, reactive } from 'vue';
import { translate } from '@common';
import bulkActions from '@/config/bulkActions.json';

const props = defineProps<{
  unavailable?: string;
  orderCount: number;
}>();

const dateColumns = bulkActions.shipDates.columns.filter(column => column.type === 'timestamp');
const dates = reactive<Record<string, string>>({});
const canSave = computed(() => !props.unavailable && Object.values(dates).some(Boolean));

function dismiss() {
  modalController.dismiss(null, 'cancel');
}

function confirm() {
  if (canSave.value) modalController.dismiss({ ...dates }, 'confirm');
}
</script>

<style scoped>
ion-content {
  --padding-bottom: 80px;
}
</style>
