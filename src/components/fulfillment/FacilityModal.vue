<template>
  <ion-header>
    <ion-toolbar>
      <ion-buttons slot="start">
        <ion-button @click="closeModal()" :aria-label="translate('Close')" :title="translate('Close')">
          <ion-icon slot="icon-only" :icon="closeOutline" />
        </ion-button>
      </ion-buttons>
      <ion-title>{{ props.title || translate('Park order') }}</ion-title>
    </ion-toolbar>
  </ion-header>

  <ion-content>
    <p v-if="props.unavailable" role="status" class="ion-padding-horizontal">{{ props.unavailable }}</p>
    <ion-searchbar
      @ionFocus="selectSearchBarText($event)"
      :placeholder="translate('Search facilities')"
      v-model="queryString"
    />
    <ion-radio-group v-model="selectedFacilityId">
      <ion-list>
        <div class="empty-state" v-if="isLoading">
          <ion-item lines="none">
            <ion-spinner color="secondary" name="crescent" slot="start" />
            {{ translate('Fetching facilities') }}
          </ion-item>
        </div>
        <div class="empty-state" v-else-if="!filteredFacilities.length">
          <p>{{ translate('No facilities found') }}</p>
        </div>
        <div v-else>
          <ion-item v-for="facility in filteredFacilities" :key="facility.facilityId">
            <ion-radio :value="facility.facilityId">
              <ion-label>
                {{ facility.facilityName }}
                <p>{{ facility.facilityId }}</p>
              </ion-label>
            </ion-radio>
          </ion-item>
        </div>
      </ion-list>
    </ion-radio-group>

    <ion-fab vertical="bottom" horizontal="end" slot="fixed">
      <ion-fab-button :disabled="!!props.unavailable || !selectedFacilityId" :aria-label="translate('Save')" @click="save">
        <ion-icon :icon="saveOutline" />
      </ion-fab-button>
    </ion-fab>
  </ion-content>
</template>

<script setup lang="ts">
import { IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonRadio, IonRadioGroup, IonSearchbar, IonSpinner, IonTitle, IonToolbar, modalController } from '@ionic/vue';
import { closeOutline, saveOutline } from 'ionicons/icons';
import { computed, onMounted, ref } from 'vue';
import { logger, translate } from '@common';
import { useOrderStore } from '@/store/order';

import { usePhysicalFacilityOptions } from '@/composables/usePhysicalFacilityOptions';

const props = defineProps<{ unavailable?: string; scope?: 'physical' | 'virtual'; title?: string }>();
const { fetchPhysicalFacilities } = usePhysicalFacilityOptions();

type Facility = {
  facilityId: string;
  facilityName: string;
  description?: string;
};

const facilities = ref<Facility[]>([]);
const isLoading = ref(false);
const selectedFacilityId = ref('');
const queryString = ref('');
const filteredFacilities = computed(() => {
  const search = queryString.value.trim().toLowerCase();
  if (!search) return facilities.value;
  return facilities.value.filter((facility) =>
    facility.facilityName?.toLowerCase().includes(search) ||
    facility.facilityId?.toLowerCase().includes(search)
  );
});

function closeModal(facilityId?: string) {
  modalController.dismiss(facilityId);
}

function save() {
  if (selectedFacilityId.value) {
    closeModal(selectedFacilityId.value);
  }
}

async function selectSearchBarText(event: any) {
  const element = await event.target.getInputElement();
  element.select();
}

async function loadFacilities() {
  isLoading.value = true;
  try {
    facilities.value = props.scope === 'physical' ? await fetchPhysicalFacilities() : await useOrderStore().fetchVirtualFacilities();
  } catch (error) {
    logger.error('Failed to fetch facilities', error);
  } finally {
    isLoading.value = false;
  }
}

onMounted(() => {
  loadFacilities();
});
</script>

