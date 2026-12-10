<template>
  <BulkSelectionFooter :count="selectedOrderIds.length" :disabled="disabled" :build-csv="buildCsv"
    :filename="filename" :actions="[...(actions || []), ...orderActions]" />
</template>

<script setup lang="ts">
import BulkSelectionFooter, { type SelectionAction } from '@/components/common/BulkSelectionFooter.vue';
import { useOrderBulkActions, type ExistingActions } from '@/composables/useOrderBulkActions';

const props = defineProps<{
  selectedOrderIds: string[];
  disabled?: boolean;
  buildCsv: () => string;
  filename: string;
  actions?: SelectionAction[];
  existing?: ExistingActions;
}>();
const emit = defineEmits<{ submitted: [] }>();
const orderActions = useOrderBulkActions(() => props.selectedOrderIds, () => emit('submitted'), props);
</script>
