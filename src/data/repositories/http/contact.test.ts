import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpClient } from '@/data/api/httpClient';
import { HttpContactRepository } from './contact';

const input = { name: ' Jane Doe ', phone: '08031234567', email: 'jane@example.com', topic: 'Savings', message: 'Hello' };
const row = { id: 7, full_name: 'Jane Doe', phone_number: '08031234567', email: 'jane@example.com', topic: 'Savings', message: 'Hello', created_at: '2026-12-22T10:00:00+00:00' };

function setup(status: number, body: unknown) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, repo: new HttpContactRepository(new HttpClient('https://api.example.com/v1', () => null)) };
}

afterEach(() => vi.unstubAllGlobals());

describe('HttpContactRepository', () => {
  it('sends the form with the API field names', async () => {
    const { fetchMock, repo } = setup(201, { success: true, message: 'Thanks', data: null });
    expect(await repo.send(input)).toBe('Thanks');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.com/v1/contact');
    expect(JSON.parse(String(init?.body))).toEqual({
      full_name: 'Jane Doe', phone_number: '08031234567', email: 'jane@example.com', topic: 'Savings', message: 'Hello',
    });
  });

  it('maps field errors back to the form fields', async () => {
    const { repo } = setup(422, { success: false, message: 'Validation failed.', data: null, errors: { phone_number: ['Bad phone.'] } });
    await expect(repo.send(input)).rejects.toMatchObject({ fields: { phone: ['Bad phone.'] } });
  });

  it('maps the admin list and its pagination', async () => {
    const { repo } = setup(200, { success: true, message: '', data: [row], meta: { current_page: 2, last_page: 3, per_page: 15, total: 31 } });
    const page = await repo.list(2);
    expect(page.rows[0]).toMatchObject({ id: '7', name: 'Jane Doe', phone: '08031234567', message: 'Hello' });
    expect(page.meta).toMatchObject({ current_page: 2, last_page: 3, total: 31 });
  });
});
