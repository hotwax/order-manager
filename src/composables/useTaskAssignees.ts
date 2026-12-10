import { ref } from 'vue';
import { api, commonUtil, logger } from '@common';

type UserRow = {
  partyId: string;
  username: string;
  firstName?: string;
  lastName?: string;
  groupName?: string;
};
export type TaskAssignee = { partyId: string; name: string; login: string };

async function fetchPeople() {
  const people: TaskAssignee[] = [];
  const pageSize = 250;
  for (let pageIndex = 0; ; pageIndex++) {
    const response = await api({ url: 'oms/taskAssignees', method: 'GET', params: {
      pageIndex, pageSize, orderByField: 'partyId'
    } });
    if (commonUtil.hasError(response) || !Array.isArray(response.data)) throw new Error('Could not read OMS users');
    for (const row of response.data as UserRow[]) {
      const login = row.username;
      const name = [row.firstName, row.lastName].filter(Boolean).join(' ') || row.groupName || login;
      people.push({ partyId: row.partyId, name, login });
    }
    if (response.data.length < pageSize) break;
  }
  return people.sort((a, b) => a.name.localeCompare(b.name) || a.login.localeCompare(b.login));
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
      people.value = await fetchPeople();
      supportsAssignment.value = true;
    } catch (error) {
      if ((error as { response?: { status: number } })?.response?.status === 404) {
        supportsAssignment.value = false;
        return;
      }
      failed.value = true;
      logger.error('Could not load task assignees', error);
    } finally {
      loading.value = false;
    }
  }
  return { people, supportsAssignment, loading, failed, load };
}
