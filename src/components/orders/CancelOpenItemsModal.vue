<template>
  <ion-header>
    <ion-toolbar>
      <ion-buttons slot="start">
        <ion-button data-testid="bulk-cancel-items-close-btn" @click="dismiss()" :aria-label="translate('Close')">
          <ion-icon slot="icon-only" :icon="closeOutline" />
        </ion-button>
      </ion-buttons>
      <ion-title>{{ translate('Cancel open items') }}</ion-title>
    </ion-toolbar>
  </ion-header>

  <ion-content>
    <p v-if="props.unavailable" role="status" class="ion-padding-horizontal">{{ props.unavailable }}</p>
    <ion-list lines="none">
      <ion-item>
        <ion-label>
          {{ translate('Every open item of the {count} selected order(s) will be cancelled.', { count: props.orderCount }) }}
        </ion-label>
      </ion-item>
    </ion-list>

    <div v-if="!cancelReasons.length" class="empty-state">
      <p>{{ translate('No cancellation reasons found') }}</p>
    </div>

    <ion-radio-group v-else v-model="selectedReasonId">
      <ion-list lines="none">
        <ion-item v-for="reason in cancelReasons" :key="reason.enumId">
          <ion-radio label-placement="end" justify="start" :value="reason.enumId">
            <ion-label>{{ reason.description || reason.enumCode || reason.enumId }}</ion-label>
          </ion-radio>
        </ion-item>
      </ion-list>
    </ion-radio-group>

    <ion-list lines="none">
      <ion-item>
        <ion-textarea data-testid="bulk-cancel-items-comment-input"
          :label="translate('Comment')"
          label-placement="stacked"
          :placeholder="translate('Optional note recorded against each cancelled item')"
          :rows="3"
          v-model="comment"
        />
      </ion-item>
    </ion-list>

    <ion-fab vertical="bottom" horizontal="end" slot="fixed">
      <ion-fab-button data-testid="bulk-cancel-items-save-btn" :disabled="!!props.unavailable || !selectedReasonId" @click="confirm()" :aria-label="translate('Confirm')">
        <ion-icon :icon="checkmarkOutline" />
      </ion-fab-button>
    </ion-fab>
  </ion-content>
</template>

<script setup lang="ts">
import { IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonRadio, IonRadioGroup, IonTextarea, IonTitle, IonToolbar, modalController } from '@ionic/vue';
import { checkmarkOutline, closeOutline } from 'ionicons/icons';
import { computed, ref } from 'vue';
import { translate } from '@common';
import { useSeedData } from '@common/db';

const props = defineProps<{
  unavailable?: string;
  orderCount: number;
}>();

const seed = useSeedData();

const selectedReasonId = ref('');
const comment = ref('');

function dismiss() {
  modalController.dismiss(null, 'cancel');
}

function confirm() {
  if (!selectedReasonId.value) return;
  modalController.dismiss({ reason: selectedReasonId.value, comment: comment.value.trim() }, 'confirm');
}

const cancelReasons = computed(() => {
  const seen = new Set<string>();
  return [...seed.enumsByParentType('REPORT_AN_ISSUE'), ...seed.enumsByParentType('RPRT_NO_VAR_LOG')].filter((reason: any) => {
    if (seen.has(reason.enumId)) return false;
    seen.add(reason.enumId);

    return true;
  });
});
</script>

<style scoped>
ion-content {
  --padding-bottom: 80px;
}
</style>
