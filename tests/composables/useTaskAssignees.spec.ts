import { beforeEach, expect, it, vi } from 'vitest';
import { api } from '@common';
import { useTaskAssignees } from '@/composables/useTaskAssignees';

vi.mock('@common', () => ({ api: vi.fn(), commonUtil: { hasError: () => false }, logger: { error: vi.fn() } }));
beforeEach(() => vi.resetAllMocks());

it('pages the shared OMS assignee directory and displays the login when a name is missing', async () => {
  const page = Array.from({ length: 250 }, (_, n) => ({ partyId: String(n), username: 'user' + n }));
  vi.mocked(api).mockResolvedValueOnce({ data: page }).mockResolvedValueOnce({
    data: [{ partyId: 'OP', username: 'operator', firstName: 'Alex', lastName: 'Smith' }]
  });
  const { load, people, supportsAssignment } = useTaskAssignees();
  await load();
  expect(api).toHaveBeenNthCalledWith(2, { url: 'oms/taskAssignees', method: 'GET', params: { pageIndex: 1, pageSize: 250, orderByField: 'partyId' } });
  expect(people.value).toHaveLength(251);
  expect(people.value[0]).toEqual({ partyId: 'OP', name: 'Alex Smith', login: 'operator' });
  expect(people.value).toContainEqual({ partyId: '0', name: 'user0', login: 'user0' });
  expect(supportsAssignment.value).toBe(true);
});

it('keeps unsupported OMS versions unassigned and allows retry after a directory failure', async () => {
  vi.mocked(api).mockRejectedValueOnce({ response: { status: 404 } });
  const old = useTaskAssignees();
  await old.load();
  expect(old.supportsAssignment.value).toBe(false);
  expect(api).toHaveBeenCalledOnce();
  vi.mocked(api).mockRejectedValueOnce({ response: { status: 403 } });
  const current = useTaskAssignees();
  await current.load();
  expect(current.failed.value).toBe(true);
  vi.mocked(api).mockResolvedValueOnce({ data: [] });
  await current.load();
  expect(current.failed.value).toBe(false);
  expect(current.supportsAssignment.value).toBe(true);
});
