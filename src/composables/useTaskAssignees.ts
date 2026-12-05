import { ref } from 'vue';
import { api, commonUtil, logger } from '@common';
import bulkActions from '@/config/bulkActions.json';

type UserRow = {
  partyId: string;
  userLoginId: string;
  firstName?: string;
  lastName?: string;
  groupName?: string;
  statusId?: string;
};
export type TaskAssignee = { partyId: string; name: string; login: string };

async function fetchPeople() {
  const byParty = new Map<string, TaskAssignee>();
  const pageSize = 250;
  for (let pageIndex = 0; ; pageIndex++) {
    const response = await api({ url: 'oms/users', method: 'GET', params: {
      pageIndex, pageSize, orderByField: 'userLoginId',
      fields: 'partyId,userLoginId,firstName,lastName,groupName,statusId'
    } });
    if (commonUtil.hasError(response) || !Array.isArray(response.data)) throw new Error('Could not read OMS users');
    for (const row of response.data as UserRow[]) {
      if (!row.partyId || row.statusId === 'PARTY_DISABLED' || byParty.has(row.partyId)) continue;
      const name = [row.firstName, row.lastName].filter(Boolean).join(' ') || row.groupName || row.userLoginId;
      byParty.set(row.partyId, { partyId: row.partyId, name, login: row.userLoginId });
    }
    if (response.data.length < pageSize) break;
  }
  return [...byParty.values()].sort((a, b) => a.name.localeCompare(b.name) || a.login.localeCompare(b.login));
}

export function useTaskAssignees() {
  const people = ref<TaskAssignee[]>([]);
  const supportsAssignment = ref<boolean>();
  const loading = ref(false);
  const failed = ref(false);

  async function load() {
    if (loading.value || supportsAssignment.value !== undefined) return;
    loading.value = true;
    failed.value = false;
    try {
      const service = encodeURIComponent(bulkActions.createTasks.importServiceName);
      const [users, response] = await Promise.all([
        fetchPeople(),
        api({ url: `admin/services/${service}/parameters`, method: 'GET' }),
      ]);
      const inputs = response.data?.serviceInParameters;
      if (!Array.isArray(inputs)) throw new Error('Could not read order task parameters');
      people.value = users;
      supportsAssignment.value = inputs.some((input: { name: string }) => input.name === 'assigneePartyId');
    } catch (error) {
      failed.value = true;
      logger.error('Could not load task assignees', error);
    } finally {
      loading.value = false;
    }
  }
  return { people, supportsAssignment, loading, failed, load };
}
