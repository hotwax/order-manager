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
      <ion-fab-button data-testid="bulk-cancel-items-save-btn" :disabled="!!props.unavailable" @click="confirm()" :aria-label="translate('Confirm')">
        <ion-icon :icon="checkmarkOutline" />
      </ion-fab-button>
    </ion-fab>
  </ion-content>
</template>

<script setup lang="ts">
import { IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonTextarea, IonTitle, IonToolbar, modalController } from '@ionic/vue';
import { checkmarkOutline, closeOutline } from 'ionicons/icons';
import { ref } from 'vue';
import { translate } from '@common';

const props = defineProps<{
  unavailable?: string;
  orderCount: number;
}>();

const comment = ref('');

function dismiss() {
  modalController.dismiss(null, 'cancel');
}

function confirm() {
  if (props.unavailable) return;
  modalController.dismiss({ reason: 'NO_VARIANCE_LOG', comment: comment.value.trim() }, 'confirm');
}
</script>

<style scoped>
ion-content {
  --padding-bottom: 80px;
}
</style>
